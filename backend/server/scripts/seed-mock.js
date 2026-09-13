// Fill a device with fake history (one reading every 10 minutes) for testing the dashboard.
//   docker compose exec web node server/scripts/seed-mock.js <deviceId> [days=7]
import { pool } from "../db.js";

const [deviceId, daysArg = "7"] = process.argv.slice(2);
const days = Number(daysArg);
if (!deviceId || !Number.isInteger(days) || days < 1 || days > 60) {
  console.error("usage: seed-mock.js <deviceId> [days 1–60]");
  process.exit(1);
}
const [found] = await pool.execute("SELECT 1 FROM devices WHERE id = ?", [deviceId]);
if (!found.length) {
  console.error(`ไม่พบอุปกรณ์ ${deviceId} — สร้างก่อนด้วย add-device.js`);
  await pool.end();
  process.exit(1);
}

const STEP = 10 * 60000,
  THRESHOLD = 25;
const end = Math.floor(Date.now() / STEP) * STEP;
const readings = [],
  events = [];
let soil = 70;
let lightOn = false;

for (let t = end - days * 86400000; t <= end; t += STEP) {
  const at = new Date(t);
  const hour = (at.getUTCHours() + 7 + at.getUTCMinutes() / 60) % 24; // Thai time
  const sun = Math.max(0, Math.sin(((hour - 6) / 12) * Math.PI)); // 0 at night, 1 at noon
  const temperature = 24 + sun * 10 + (Math.random() - 0.5) * 1.5;
  const humidity = 85 - sun * 30 + (Math.random() - 0.5) * 4;
  const light = Math.min(100, sun * 95 + Math.random() * 5);

  soil -= 0.25 + sun * 0.35;
  if (soil < THRESHOLD) {
    events.push([deviceId, at, `Soil < ${THRESHOLD}%`, "Pump", "ON"]);
    events.push([deviceId, new Date(t + 30000), `Soil > ${THRESHOLD}%`, "Pump", "OFF"]);
    soil = 85 + Math.random() * 10;
  }
  // Grow light fills in when it's dim during the day.
  const wantLight = hour >= 6 && hour < 18 && light < 30;
  if (wantLight !== lightOn) {
    events.push([deviceId, at, wantLight ? "Low light" : "Sunshine", "Light", wantLight ? "ON" : "OFF"]);
    lightOn = wantLight;
  }
  readings.push([deviceId, at, temperature.toFixed(2), humidity.toFixed(2), soil.toFixed(2), light.toFixed(2)]);
}

// pool.query (not execute) expands `VALUES ?` into a multi-row insert.
for (let i = 0; i < readings.length; i += 1000)
  await pool.query(
    "INSERT INTO sensor_readings (device_id, recorded_at, temperature, humidity, soil_moisture, light) VALUES ?",
    [readings.slice(i, i + 1000)],
  );
if (events.length)
  await pool.query(
    "INSERT INTO automation_events (device_id, recorded_at, event, device, action) VALUES ?",
    [events],
  );

console.log(`เพิ่ม ${readings.length} readings และ ${events.length} events ให้ ${deviceId} (${days} วัน)`);
await pool.end();
