// LIVE CAMERA: forwards the MJPEG stream from server/camera-service.js (running on Windows)
// so the browser only ever talks to this server, never to the camera port directly.
import { Router } from "express";
import { Readable } from "node:stream";
import { config } from "../config.js";

export const cameraRouter = Router();

cameraRouter.get("/camera", async (req, res) => {
  // Viewer left (tab closed, Camera OFF, other page) → drop the upstream so the webcam can switch off.
  const abort = new AbortController();
  res.on("close", () => abort.abort());

  let upstream;
  try {
    upstream = await fetch(config.cameraUrl, { signal: abort.signal });
  } catch {
    return res.status(503).json({ error: "ต่อกล้องไม่ได้ — รัน npm run camera บนเครื่องที่เสียบ webcam" });
  }
  if (!upstream.ok || !upstream.body)
    return res.status(502).json({ error: "โปรแกรมกล้องตอบกลับผิดพลาด" });

  res.set({
    "Content-Type": upstream.headers.get("content-type"),
    "Cache-Control": "no-store",
  });
  Readable.fromWeb(upstream.body)
    .on("error", () => res.end())
    .pipe(res);
});
