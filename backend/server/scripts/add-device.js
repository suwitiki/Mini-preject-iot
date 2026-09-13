// Register a board and print its API key (shown once — put it in the board's firmware).
//   docker compose exec web node server/scripts/add-device.js <deviceId> [name]
//   docker compose exec web node server/scripts/add-device.js <deviceId> --rotate   (new key)
import crypto from "node:crypto";
import { sha256 } from "../auth.js";
import { pool } from "../db.js";

const args = process.argv.slice(2);
const rotate = args.includes("--rotate");
const [deviceId, name] = args.filter((arg) => arg !== "--rotate");
if (!deviceId || !/^[A-Za-z0-9_-]{1,64}$/.test(deviceId)) {
  console.error("usage: add-device.js <deviceId> [name] [--rotate]   (deviceId: A-Z a-z 0-9 _ - ไม่เกิน 64 ตัว)");
  process.exit(1);
}

const apiKey = crypto.randomBytes(24).toString("hex");
const [existing] = await pool.execute("SELECT 1 FROM devices WHERE id = ?", [deviceId]);

if (existing.length && !rotate) {
  console.error(`มีอุปกรณ์ ${deviceId} อยู่แล้ว ถ้าต้องการ key ใหม่ให้เพิ่ม --rotate (key เดิมจะใช้ไม่ได้ทันที)`);
  await pool.end();
  process.exit(1);
}

if (existing.length) {
  await pool.execute("UPDATE devices SET api_key_hash = ? WHERE id = ?", [sha256(apiKey), deviceId]);
  console.log(`เปลี่ยน API key ของ ${deviceId} แล้ว`);
} else {
  await pool.execute("INSERT INTO devices (id, name, api_key_hash) VALUES (?, ?, ?)", [
    deviceId,
    name || deviceId,
    sha256(apiKey),
  ]);
  await pool.execute("INSERT IGNORE INTO device_settings (device_id) VALUES (?)", [deviceId]);
  console.log(`สร้างอุปกรณ์ ${deviceId} แล้ว`);
}
console.log(`X-Device-Id: ${deviceId}`);
console.log(`X-Api-Key:   ${apiKey}   (แสดงครั้งเดียว)`);
await pool.end();
