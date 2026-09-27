import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pool } from "./db.js";
import { boardRouter } from "./routes/board.js";
import { cameraRouter } from "./routes/camera.js";
import { dashboardRouter } from "./routes/dashboard.js";
import { notifyRouter } from "./routes/notify.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const app = express();
app.disable("x-powered-by");

app.use((req, res, next) => {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "same-origin",
  });
  next();
});

app.use(express.json({ limit: "16kb" }));

// A cross-site page can't send application/json without a CORS preflight (which we never allow),
// so requiring JSON on every write stops other websites from changing settings via a visitor's browser.
app.use("/api", (req, res, next) => {
  if (["GET", "HEAD"].includes(req.method) || req.is("application/json")) return next();
  res.status(415).json({ error: "ต้องส่ง body เป็น JSON (Content-Type: application/json)" });
});

app.get("/api/health", async (req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ ok: true, db: "up" });
  } catch {
    res.status(503).json({ ok: false, db: "down" });
  }
});

app.use("/api", boardRouter, dashboardRouter, cameraRouter, notifyRouter);
app.use("/api", (req, res) => res.status(404).json({ error: "ไม่พบ API นี้" }));

// Frontend: only these files are public. Server code and .env stay private.
for (const dir of ["css", "js", "assets"])
  app.use(`/${dir}`, express.static(path.join(root, dir)));
app.get("/", (req, res) => res.sendFile(path.join(root, "index.html")));

app.use((err, req, res, next) => {
  if (err.type === "entity.parse.failed")
    return res.status(400).json({ error: "JSON ไม่ถูกต้อง" });
  if (err.status >= 400 && err.status < 500)
    return res.status(err.status).json({ error: err.expose ? err.message : "คำขอไม่ถูกต้อง" });
  console.error(err);
  res.status(500).json({ error: "เซิร์ฟเวอร์ผิดพลาด ดู log ด้วย docker compose logs web" });
});
