// จำลองความสูงต้นลงตาราง plant_growth (plant_id, day, height, recorded_at)
// 7 วันล่าสุดถึงวันนี้ = Day 1–7 · วันละ 2 ครั้ง (06:00 และ 18:00 เวลาไทย) · เวลาที่ยังมาไม่ถึงจะไม่ใส่
//   docker compose exec backend node server/scripts/seed-growth.js [plantId=1]
// รันซ้ำไม่ได้ถ้าต้นนั้นมีข้อมูลอยู่แล้ว (กันข้อมูลซ้ำ) — ลบของเดิมก่อนถ้าจะสร้างใหม่
import { pool } from "../db.js";

const plantId = Number(process.argv[2] ?? 1);
if (!Number.isInteger(plantId) || plantId < 1) {
  console.error("usage: seed-growth.js [plantId]");
  process.exit(1);
}

// ความสูงตอนเช้าของ Day 1–7 ตาม Ai/dataset/sunflower_dataset.csv (ชุดเดียวกับที่ใช้ train โมเดล AI)
const MORNING_CM = [3.2, 4.4, 5.8, 7.1, 8.3, 9.2, 10.4];
const HOURS = [6, 18],
  THAI = 7 * 3600000;
const now = Date.now();
const today = Math.floor((now + THAI) / 86400000) * 86400000 - THAI; // เที่ยงคืนวันนี้ (เวลาไทย)

const [[plant]] = await pool.query("SELECT COUNT(*) AS n FROM plants WHERE id = ?", [plantId]);
const [[existing]] = await pool.query("SELECT COUNT(*) AS n FROM plant_growth WHERE plant_id = ?", [plantId]);
if (!plant.n || existing.n) {
  console.error(
    !plant.n ? `ไม่พบต้น id ${plantId} ในตาราง plants` : `ต้น id ${plantId} มีข้อมูลใน plant_growth แล้ว ${existing.n} แถว`,
  );
  await pool.end();
  process.exit(1);
}

const rows = [];
MORNING_CM.forEach((morning, i) => {
  const day = i + 1;
  const next = MORNING_CM[i + 1] ?? morning + (morning - MORNING_CM[i - 1]); // Day 7: โตเท่าเมื่อวาน
  for (const hour of HOURS) {
    const t = today - (MORNING_CM.length - day) * 86400000 + hour * 3600000;
    if (t > now) continue;
    // 18:00 = ครึ่งทางไปยังความสูงเช้าวันถัดไป · ±0.05 ซม. ให้ดูเหมือนวัดจริง
    const height = morning + ((next - morning) * (hour - 6)) / 24 + (Math.random() - 0.5) * 0.1;
    rows.push([plantId, day, height.toFixed(2), new Date(t)]);
  }
});

await pool.query("INSERT INTO plant_growth (plant_id, day, height, recorded_at) VALUES ?", [rows]);
console.log(`เพิ่ม ${rows.length} แถวลง plant_growth ให้ต้น id ${plantId}`);
await pool.end();
