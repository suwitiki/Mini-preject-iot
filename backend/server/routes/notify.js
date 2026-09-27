// Web alerts forwarded to a Telegram chat. Token/chat id stay on the server (TELEGRAM_* in .env).
// Only fixed alert types are accepted, so nobody can use this endpoint to send arbitrary text.
import { Router } from "express";
import { config } from "../config.js";

export const notifyRouter = Router();

const COOLDOWN_MS = 10 * 60000; // same alert at most once per 10 minutes (several open tabs = one message)
const lastSent = new Map();

const templates = {
  "camera-offline": () => "📷 ยังไม่ได้เปิดกล้อง — ต่อ LIVE CAMERA ไม่ได้ (เปิด start-camera.cmd บนเครื่องที่เสียบกล้อง)",
  "plant-missing": () => "⚠️ กล้องจับภาพพืชไม่ได้ — ตรวจว่ามีสิ่งกีดขวางหรือแสงสว่าง",
  "height-target": ({ cm }) =>
    typeof cm === "number" && cm > 0 && cm < 1000 ? `🎉 ต้นไม้สูงถึงเป้าหมาย ${cm} ซม. แล้ว` : null,
};

async function sendTelegram(text) {
  const { botToken, chatId } = config.telegram;
  const response = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(`Telegram HTTP ${response.status}: ${await response.text()}`);
}

// { type: "plant-missing" } | { type: "height-target", cm }
notifyRouter.post("/notify", async (req, res) => {
  if (!config.telegram.botToken || !config.telegram.chatId)
    return res.status(503).json({ error: "ยังไม่ได้ตั้ง TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID" });

  const body = req.body ?? {};
  const text = Object.hasOwn(templates, body.type) ? templates[body.type](body) : null;
  if (!text) return res.status(400).json({ error: "type ไม่ถูกต้อง" });

  const now = Date.now();
  if (now - (lastSent.get(body.type) ?? 0) < COOLDOWN_MS) return res.json({ sent: false });
  lastSent.set(body.type, now);

  try {
    await sendTelegram(text);
    res.json({ sent: true });
  } catch (error) {
    lastSent.delete(body.type);
    console.error("[telegram]", error.message);
    res.status(502).json({ error: "ส่ง Telegram ไม่สำเร็จ" });
  }
});
