// Web alerts forwarded to a Telegram chat. Token/chat id stay on the server (TELEGRAM_* in .env).
// Only fixed alert types are accepted, so nobody can use this endpoint to send arbitrary text.
import { Router } from "express";
import { sendAlert, telegramReady } from "../telegram.js";

export const notifyRouter = Router();

export const templates = {
  "camera-offline": () => "📷 ยังไม่ได้เปิดกล้อง — ต่อ LIVE CAMERA ไม่ได้ (เปิด start-camera.cmd บนเครื่องที่เสียบกล้อง)",
  "plant-missing": () => "⚠️ กล้องจับภาพพืชไม่ได้ — ตรวจว่ามีสิ่งกีดขวางหรือแสงสว่าง",
  "height-target": ({ cm }) =>
    typeof cm === "number" && cm > 0 && cm < 1000 ? `🎉 ต้นไม้สูงถึงเป้าหมาย ${cm} ซม. แล้ว` : null,
};

// { type: "camera-offline" | "plant-missing" } | { type: "height-target", cm }
notifyRouter.post("/notify", async (req, res) => {
  if (!telegramReady())
    return res.status(503).json({ error: "ยังไม่ได้ตั้ง TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID" });

  const body = req.body ?? {};
  const text = Object.hasOwn(templates, body.type) ? templates[body.type](body) : null;
  if (!text) return res.status(400).json({ error: "type ไม่ถูกต้อง" });

  try {
    res.json({ sent: await sendAlert(body.type, text) });
  } catch (error) {
    console.error("[telegram]", error.message);
    res.status(502).json({ error: "ส่ง Telegram ไม่สำเร็จ" });
  }
});
