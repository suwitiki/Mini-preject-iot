// Board authentication: X-Device-Id + X-Api-Key headers, key created by add-device.js.
import crypto from "node:crypto";
import { pool } from "./db.js";

export const sha256 = (text) =>
  crypto.createHash("sha256").update(text).digest("hex");

function safeEqualHex(a, b) {
  const x = Buffer.from(String(a), "hex"),
    y = Buffer.from(String(b), "hex");
  return x.length === 32 && x.length === y.length && crypto.timingSafeEqual(x, y);
}

// Board routes: checks the API key, sets req.deviceId.
export async function requireDevice(req, res, next) {
  const id = req.get("X-Device-Id"),
    key = req.get("X-Api-Key");
  if (id && key) {
    const [rows] = await pool.execute(
      "SELECT api_key_hash FROM devices WHERE id = ?",
      [id],
    );
    if (rows.length && safeEqualHex(rows[0].api_key_hash, sha256(key))) {
      await pool.execute(
        "UPDATE devices SET last_seen_at = UTC_TIMESTAMP() WHERE id = ?",
        [id],
      );
      req.deviceId = id;
      return next();
    }
  }
  res.status(401).json({ error: "X-Device-Id หรือ X-Api-Key ไม่ถูกต้อง" });
}
