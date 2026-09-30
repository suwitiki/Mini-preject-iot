// Send alerts to the Telegram chat in TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID (.env).
import { config } from "./config.js";

const COOLDOWN_MS = 10 * 60000; // same alert at most once per 10 minutes (web tabs + plant-watch = one message)
const lastSent = new Map();

export const telegramReady = () => Boolean(config.telegram.botToken && config.telegram.chatId);

// Returns true when sent, false when skipped by the cooldown. Throws when Telegram rejects it.
// cooldown: false = always send (plant-watch already sends only when the state changes).
export async function sendAlert(key, text, { cooldown = true } = {}) {
  const now = Date.now();
  if (cooldown && now - (lastSent.get(key) ?? 0) < COOLDOWN_MS) return false;
  lastSent.set(key, now);

  const { botToken, chatId } = config.telegram;
  try {
    const response = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error(`Telegram HTTP ${response.status}: ${await response.text()}`);
    return true;
  } catch (error) {
    lastSent.delete(key);
    throw error;
  }
}
