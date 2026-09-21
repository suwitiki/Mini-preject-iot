import { pool } from "./db.js";

// รอบปลูก: ต้นที่อุปกรณ์กำลังปลูกอยู่ = device_map.plant_id
// ความสูงที่วัดได้ลงตาราง plant_growth ของต้นนี้ (vision/height_service.py → Ai/growth_db.py อ่าน device_map เหมือนกัน)

// Day ของต้น: มีข้อมูลความสูงแล้ว = Day ล่าสุด + วันปฏิทินที่ผ่านไป (แบบเดียวกับ save_growth ใน Ai/growth_db.py)
// ยังไม่มี = วันที่กด START เป็น Day 1 · วันเริ่มปลูก = วันของ Day 1 · คิดใน MySQL ใช้วันตามเวลาของฐานข้อมูล
const PLANT_SQL = `
  SELECT t.*, DATE_FORMAT(CURDATE() - INTERVAL (t.day - 1) DAY, '%Y-%m-%d') AS started_on
  FROM (
    SELECT p.id, p.name,
      COALESCE(
        (SELECT g.day + DATEDIFF(CURDATE(), DATE(g.recorded_at)) FROM plant_growth g
          WHERE g.plant_id = p.id ORDER BY g.recorded_at DESC, g.id DESC LIMIT 1),
        DATEDIFF(CURDATE(), DATE(p.created_at)) + 1
      ) AS day,
      (SELECT COUNT(*) FROM plant_growth g WHERE g.plant_id = p.id) AS samples
    FROM device_map dm JOIN plants p ON p.id = dm.plant_id
    WHERE dm.device_id = ?
  ) t`;

// null = อุปกรณ์นี้ไม่มีใน device_map
export async function getActivePlant(deviceId) {
  const [rows] = await pool.execute(PLANT_SQL, [deviceId]);
  if (!rows.length) return null;
  const row = rows[0];
  return {
    id: row.id,
    name: row.name,
    startedOn: row.started_on,
    day: Number(row.day),
    samples: Number(row.samples),
  };
}

// ปุ่ม START: สร้างต้นใหม่ (Day 1 = วันนี้) แล้วให้อุปกรณ์ใช้ต้นนั้น · ข้อมูลต้นเก่ายังอยู่ครบ
export async function startPlant(deviceId) {
  const [result] = await pool.execute(
    "INSERT INTO plants (name, description, created_at) VALUES ('', ?, NOW())",
    [`รอบปลูกจากปุ่ม START (${deviceId})`],
  );
  const id = result.insertId;
  await pool.execute("UPDATE plants SET name = ? WHERE id = ?", [`Plant ${id}`, id]);
  await pool.execute("UPDATE device_map SET plant_id = ? WHERE device_id = ?", [id, deviceId]);
  return getActivePlant(deviceId);
}
