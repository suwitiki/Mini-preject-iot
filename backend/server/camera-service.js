// USB webcam → MJPEG over HTTP, for LIVE CAMERA on the dashboard.
// Runs on Windows itself (Docker Desktop can't see USB cameras); Express in Docker proxies it at /api/camera.
//   npm run camera              start it (keep this terminal open)
//   npm run camera -- --list    show camera names for CAMERA_DEVICE
// Settings in .env: CAMERA_DEVICE (default "HD video"), CAMERA_PORT (8090), CAMERA_FPS (10),
// CAMERA_WIDTH (640), CAMERA_HOST (0.0.0.0), FFMPEG_PATH (default: winget's ffmpeg, else ffmpeg on PATH).
// The camera is only opened while someone is watching, and released 5 seconds after the last viewer leaves.
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const env = process.env;
const FFMPEG = findFfmpeg();
const DEVICE = env.CAMERA_DEVICE || "HD video";
// Listen on every interface: the nginx container reaches us through host.docker.internal,
// which arrives from the Docker network, not from 127.0.0.1. Set CAMERA_HOST=127.0.0.1 to keep it local.
const HOST = env.CAMERA_HOST || "0.0.0.0";
const PORT = Number(env.CAMERA_PORT) || 8090;
const FPS = Number(env.CAMERA_FPS) || 10;
const WIDTH = Number(env.CAMERA_WIDTH) || 640;
const IDLE_MS = 5000;
const SOI = Buffer.from([0xff, 0xd8]), // JPEG start / end markers
  EOI = Buffer.from([0xff, 0xd9]);

function noFfmpeg() {
  console.error(
    "ไม่พบ ffmpeg — ติดตั้งด้วย `winget install Gyan.FFmpeg` แล้วเปิด terminal ใหม่ (หรือตั้ง FFMPEG_PATH ใน .env)",
  );
  process.exit(1);
}

// winget puts ffmpeg under WinGet\Packages and only adds it to PATH for terminals opened afterwards,
// so look there first; otherwise fall back to ffmpeg on PATH.
function findFfmpeg() {
  if (env.FFMPEG_PATH) return env.FFMPEG_PATH;
  const root = path.join(env.LOCALAPPDATA || "", "Microsoft", "WinGet", "Packages");
  try {
    for (const pkg of fs.readdirSync(root).filter((name) => name.startsWith("Gyan.FFmpeg")))
      for (const build of fs.readdirSync(path.join(root, pkg))) {
        const exe = path.join(root, pkg, build, "bin", "ffmpeg.exe");
        if (fs.existsSync(exe)) return exe;
      }
  } catch {}
  return "ffmpeg";
}

// Video cameras DirectShow knows about: [{ name, alt }]. alt is the unique device path.
function listDevices() {
  return new Promise((resolve) => {
    const ffmpeg = spawn(FFMPEG, ["-hide_banner", "-list_devices", "true", "-f", "dshow", "-i", "dummy"]);
    let output = "";
    ffmpeg.stderr.on("data", (data) => (output += data));
    ffmpeg.on("error", noFfmpeg);
    ffmpeg.on("close", () => {
      const devices = [];
      let current = null;
      for (const line of output.split(/\r?\n/)) {
        const video = line.match(/"(.+)"\s*\(video\)/);
        const alt = line.match(/Alternative name "(.+)"/);
        if (video) devices.push((current = { name: video[1], alt: null }));
        else if (line.includes("(audio)")) current = null;
        else if (alt && current && !current.alt) current.alt = alt[1];
      }
      resolve(devices);
    });
  });
}

// Match CAMERA_DEVICE ignoring case and extra spaces (some webcams are named "HD video  "),
// then open it by its device path, which is unique and has no spaces.
async function resolveInput() {
  const want = DEVICE.trim().toLowerCase();
  const found = (await listDevices()).find((d) => d.name.trim().toLowerCase() === want);
  return found && (found.alt || found.name);
}

// PowerShell drops the `--` in `npm run camera -- --list`, so npm keeps --list and passes it as npm_config_list.
if (process.argv.includes("--list") || env.npm_config_list === "true") {
  const devices = await listDevices();
  console.log(
    devices.length
      ? "กล้องที่พบ (ใส่ชื่อใน CAMERA_DEVICE):\n" + devices.map((d) => `  ${JSON.stringify(d.name)}`).join("\n")
      : "ไม่พบกล้อง",
  );
} else startServer();

function startServer() {
  const viewers = new Set();
  let ffmpeg = null,
    starting = false,
    idleTimer = null,
    latest = null,
    lastError = "";

  function send(res, frame) {
    if (res.writableLength > 1e6) return; // slow viewer: drop frames instead of piling up memory
    res.write(`--frame\r\nContent-Type: image/jpeg\r\nContent-Length: ${frame.length}\r\n\r\n`);
    res.write(frame);
    res.write("\r\n");
  }

  // Ending the responses lets the dashboard notice and switch back to the placeholder image.
  function dropViewers() {
    for (const res of viewers) res.end();
    viewers.clear();
  }

  async function startCapture() {
    if (ffmpeg || starting) return;
    starting = true;
    const input = await resolveInput();
    starting = false;
    if (!viewers.size) return; // everyone left while we were looking for the camera
    if (!input) {
      lastError = `ไม่พบกล้อง "${DEVICE}" — ดูชื่อด้วย npm run camera -- --list แล้วตั้ง CAMERA_DEVICE ใน .env`;
      console.error(lastError);
      return dropViewers();
    }

    lastError = "";
    console.log(`เปิดกล้อง "${DEVICE}"`);
    ffmpeg = spawn(FFMPEG, [
      "-hide_banner", "-loglevel", "error",
      "-f", "dshow", "-rtbufsize", "64M", "-i", `video=${input}`,
      "-an", "-vf", `fps=${FPS},scale=${WIDTH}:-2`, "-q:v", "7",
      "-f", "mjpeg", "pipe:1",
    ]);

    // ffmpeg writes JPEGs back to back; cut them apart at the start/end markers.
    let buffer = Buffer.alloc(0);
    ffmpeg.stdout.on("data", (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      for (;;) {
        const start = buffer.indexOf(SOI);
        const end = start < 0 ? -1 : buffer.indexOf(EOI, start + 2);
        if (end < 0) {
          buffer = start < 0 ? Buffer.alloc(0) : buffer.subarray(start);
          break;
        }
        latest = Buffer.from(buffer.subarray(start, end + 2));
        buffer = buffer.subarray(end + 2);
        for (const res of viewers) send(res, latest);
      }
    });
    ffmpeg.stderr.on("data", (data) => (lastError = String(data).trim().split("\n").pop()));
    ffmpeg.on("error", noFfmpeg);
    ffmpeg.on("close", (code) => {
      ffmpeg = null;
      latest = null;
      if (code) console.error(`กล้องหยุดทำงาน: ${lastError || "exit " + code}`);
      else console.log("ปิดกล้อง");
      dropViewers();
    });
  }

  const server = http.createServer((req, res) => {
    const path = req.url.split("?")[0];
    if (path === "/stream") {
      res.writeHead(200, {
        "Content-Type": "multipart/x-mixed-replace; boundary=frame",
        "Cache-Control": "no-store",
        Connection: "close",
      });
      viewers.add(res);
      clearTimeout(idleTimer);
      startCapture();
      if (latest) send(res, latest);
      res.on("close", () => {
        viewers.delete(res);
        if (viewers.size) return;
        clearTimeout(idleTimer);
        idleTimer = setTimeout(() => !viewers.size && ffmpeg?.kill(), IDLE_MS);
      });
      return;
    }
    if (path === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(
        JSON.stringify({ device: DEVICE, capturing: Boolean(ffmpeg), viewers: viewers.size, lastError }),
      );
    }
    res.writeHead(404).end();
  });

  server.on("error", (err) => {
    if (err.code !== "EADDRINUSE") throw err;
    console.error(`พอร์ต ${PORT} ถูกใช้อยู่ — มีโปรแกรมกล้องเปิดอยู่แล้ว หรือเปลี่ยน CAMERA_PORT ใน .env`);
    process.exit(1);
  });
  server.listen(PORT, HOST, () =>
    console.log(`LIVE CAMERA พร้อม: http://${HOST}:${PORT}/stream (กล้อง "${DEVICE}") — เปิดหน้าต่างนี้ทิ้งไว้`),
  );
}
