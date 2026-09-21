// จำลองข้อมูลเซนเซอร์ลงตาราง sensor_data (timestamp, temperature, soil_moisture)
// วันละ 5 ครั้ง (06:00 09:00 12:00 15:00 18:00 เวลาไทย) ย้อนหลัง N วันถึงวันนี้ · เวลาที่ยังมาไม่ถึงจะไม่ใส่
//   docker compose exec backend node server/scripts/seed-mock.js [days=7]
// รันซ้ำได้: ถ้ามีข้อมูลอยู่แล้วจะเพิ่มต่อจากแถวล่าสุด ไม่ซ้ำเวลาเดิม
import { pool } from "../db.js";

const days = Number(process.argv[2] ?? 7);
if (!Number.isInteger(days) || days < 1 || days > 60) {
  console.error("usage: seed-mock.js [days 1–60]");
  process.exit(1);
}

const HOURS = [6, 9, 12, 15, 18], // เวลาไทยที่บันทึกในแต่ละวัน
  THAI = 7 * 3600000,
  THRESHOLD = 25; // ดินแห้งกว่านี้ = ปั๊มรดน้ำ ความชื้นกระโดดขึ้น (ตรงกับ device_settings.threshold)
const now = Date.now();
const today = Math.floor((now + THAI) / 86400000) * 86400000 - THAI; // เที่ยงคืนวันนี้ (เวลาไทย)
const [[{ last }]] = await pool.query("SELECT MAX(timestamp) AS last FROM sensor_data");

const rows = [];
let soil = 70,
  prev = null;
for (let d = days - 1; d >= 0; d--)
  for (const hour of HOURS) {
    const t = today - d * 86400000 + hour * 3600000;
    if (t > now || (last && t <= last.getTime())) continue;
    const sun = Math.max(0, Math.sin(((hour - 6) / 12) * Math.PI)); // 06:00/18:00 = 0 · เที่ยง 1
    const temperature = 24 + sun * 10 + (Math.random() - 0.5) * 1.5; // ~24°C เช้า/ค่ำ ถึง ~34°C เที่ยง

    // ดินแห้ง ~1.5–3.6%/ชม. ตามเวลาที่ผ่านไปจากครั้งก่อน (ข้ามคืน 12 ชม. แห้งมากกว่าช่วง 3 ชม. กลางวัน)
    if (prev !== null) soil -= (1.5 + sun * 2.1) * ((t - prev) / 3600000);
    if (soil < THRESHOLD) soil = 85 + Math.random() * 10;
    prev = t;
    rows.push([new Date(t), temperature.toFixed(2), Math.max(0, soil + (Math.random() - 0.5)).toFixed(2)]);
  }

if (!rows.length) {
  console.log("sensor_data มีข้อมูลถึงปัจจุบันแล้ว ไม่ต้องเพิ่ม");
} else {
  // pool.query (ไม่ใช่ execute) แตก `VALUES ?` เป็น insert หลายแถวในคำสั่งเดียว
  await pool.query("INSERT INTO sensor_data (timestamp, temperature, soil_moisture) VALUES ?", [rows]);
  console.log(
    `เพิ่ม ${rows.length} แถวลง sensor_data (${rows[0][0].toISOString()} ถึง ${rows.at(-1)[0].toISOString()})`,
  );
}
await pool.end();
