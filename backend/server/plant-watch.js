// Plant alert without the web page open: while any device has Camera = ON, ask height_service
// every POLL_MS whether it still sees the plant, and tell Telegram every time that changes
// (gone → "not found", back → "found again"). A few polls in a row are needed so one bad frame
// doesn't send a message. /status?watch=1 keeps height_service reading the camera while Camera = ON.
import { config } from "./config.js";
import { pool } from "./db.js";
import { templates } from "./routes/notify.js";
import { sendAlert, telegramReady } from "./telegram.js";

const POLL_MS = 1000;
const MISS_POLLS = 5; // ~5 s without the plant = gone
const SEEN_POLLS = 5; // ~5 s with the plant = back
const CAMERA_CHECK_MS = 10000; // Camera ON/OFF comes from the remote DB: don't ask it every second

let seen = null; // last state told to Telegram: true / false / null = not known yet
let streak = 0; // polls in a row that disagree with `seen`
let camera = { on: false, at: 0 };

async function cameraOn() {
  if (Date.now() - camera.at < CAMERA_CHECK_MS) return camera.on;
  const [rows] = await pool.query(
    "SELECT 1 FROM device_settings WHERE camera = TRUE AND (camera_off_at IS NULL OR camera_off_at > NOW()) LIMIT 1",
  );
  camera = { on: rows.length > 0, at: Date.now() };
  return camera.on;
}

async function check() {
  if (!telegramReady() || !(await cameraOn())) {
    seen = null; // camera off: start fresh next time, without a "found" message for the first frame
    streak = 0;
    return;
  }

  let status;
  try {
    const response = await fetch(`${config.visionUrl}/status?watch=1`, { signal: AbortSignal.timeout(3000) });
    if (!response.ok) return;
    status = await response.json();
  } catch {
    return; // height_service not running: nothing to judge
  }
  if (!status.frame) return; // camera still warming up / not connected

  const now = status.pixelHeight !== null;
  if (now === seen) return (streak = 0);
  if (++streak < (now ? SEEN_POLLS : MISS_POLLS)) return;

  const was = seen;
  seen = now;
  streak = 0;
  if (now && was === null) return; // plant already there when watching started: nothing to report
  const text = now ? "✅ พบต้นพืชแล้ว — กล้องกลับมาเห็นต้นพืชปกติ" : templates["plant-missing"]();
  // Telegram error = forget the change so the next poll tries again
  await sendAlert(now ? "plant-found" : "plant-missing", text, { cooldown: false }).catch((error) => {
    seen = was;
    throw error;
  });
}

export function startPlantWatch() {
  const tick = () =>
    check()
      .catch((error) => console.error("[plant-watch]", error.message))
      .finally(() => setTimeout(tick, POLL_MS));
  tick();
}
