import { pool } from "./db.js";

// API field -> [column, validator]. Only these columns can ever reach the UPDATE below.
const FIELDS = {
  mode: ["mode", (v) => v === "auto" || v === "manual"],
  threshold: ["threshold", (v) => Number.isInteger(v) && v >= 0 && v <= 100],
  duration: ["duration", (v) => Number.isInteger(v) && v >= 1 && v <= 3600],
  growLight: ["grow_light", (v) => typeof v === "boolean"],
  waterPump: ["water_pump", (v) => typeof v === "boolean"],
  camera: ["camera", (v) => typeof v === "boolean"],
  cameraOffMinutes: ["camera_off_minutes", (v) => Number.isInteger(v) && v >= 0 && v <= 10080], // นาที · 0 = ไม่ปิด · สูงสุด 7 วัน
};

const toSettings = (row) => ({
  mode: row.mode,
  threshold: row.threshold,
  duration: row.duration,
  growLight: Boolean(row.grow_light),
  waterPump: Boolean(row.water_pump),
  camera: Boolean(row.camera),
  cameraOffMinutes: row.camera_off_minutes,
  // วินาทีที่เหลือก่อนปิด webcam (null = ไม่ได้ตั้ง) · คิดใน MySQL ไม่ต้องสนเขตเวลาของ DATETIME
  cameraOffIn: row.camera_off_in,
  updatedAt: row.updated_at.toISOString(),
});

// ฐานข้อมูลที่สร้างก่อนมีตัวตั้งเวลาปิด webcam ยังไม่มีคอลัมน์เหล่านี้: เพิ่มให้ครั้งเดียวตอนเรียกครั้งแรก
let columnsReady = null;
function ensureColumns() {
  columnsReady ??= (async () => {
    for (const sql of [
      "ALTER TABLE device_settings ADD COLUMN camera_off_minutes SMALLINT UNSIGNED NOT NULL DEFAULT 0",
      "ALTER TABLE device_settings ADD COLUMN camera_off_at DATETIME NULL",
    ])
      await pool.execute(sql).catch((err) => {
        if (err.code !== "ER_DUP_FIELDNAME") throw err;
      });
  })().catch((err) => {
    columnsReady = null;
    throw err;
  });
  return columnsReady;
}

// Returns null when the device doesn't exist.
export async function getSettings(deviceId) {
  await ensureColumns();
  // Devices copied from the old PHP database have no settings row yet.
  await pool.execute("INSERT IGNORE INTO device_settings (device_id) VALUES (?)", [deviceId]);
  // ครบเวลาที่ตั้งไว้ = ปิด webcam (เช็กทุกครั้งที่หน้าเว็บ/บอร์ดอ่านค่าตั้ง)
  await pool.execute(
    "UPDATE device_settings SET camera = FALSE, camera_off_at = NULL WHERE device_id = ? AND camera_off_at <= NOW()",
    [deviceId],
  );
  const [rows] = await pool.execute(
    `SELECT *, TIMESTAMPDIFF(SECOND, NOW(), camera_off_at) AS camera_off_in
       FROM device_settings WHERE device_id = ?`,
    [deviceId],
  );
  return rows.length ? toSettings(rows[0]) : null;
}

// Returns { error } for bad input, otherwise { settings } (settings null = unknown device).
export async function updateSettings(deviceId, body) {
  const keys = Object.keys(body ?? {});
  if (!keys.length) return { error: "ไม่มีค่าที่ต้องการเปลี่ยน" };
  for (const key of keys)
    if (!FIELDS[key] || !FIELDS[key][1](body[key]))
      return { error: `ค่า ${key} ไม่ถูกต้อง` };

  const current = await getSettings(deviceId);
  if (!current) return { settings: null };
  const mode = body.mode ?? current.mode;
  if (mode === "auto" && ("growLight" in body || "waterPump" in body))
    return { error: "เปลี่ยนเป็นโหมด MANUAL ก่อนควบคุม Grow Light หรือ Pump" };

  const sets = keys.map((key) => `${FIELDS[key][0]} = ?`);
  const values = keys.map((key) => body[key]);
  // นับเวลาปิดใหม่ทุกครั้งที่เปิดกล้องหรือเปลี่ยนตัวตั้งเวลา · ปิดกล้องเอง = ยกเลิกเวลาที่ค้างอยู่
  if ("camera" in body || "cameraOffMinutes" in body) {
    const camera = body.camera ?? current.camera,
      minutes = body.cameraOffMinutes ?? current.cameraOffMinutes;
    if (camera && minutes) {
      sets.push("camera_off_at = NOW() + INTERVAL ? MINUTE");
      values.push(minutes);
    } else sets.push("camera_off_at = NULL");
  }
  await pool.execute(`UPDATE device_settings SET ${sets.join(", ")} WHERE device_id = ?`, [
    ...values,
    deviceId,
  ]);
  return { settings: await getSettings(deviceId) };
}
