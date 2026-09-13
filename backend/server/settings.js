import { pool } from "./db.js";

// API field -> [column, validator]. Only these columns can ever reach the UPDATE below.
const FIELDS = {
  mode: ["mode", (v) => v === "auto" || v === "manual"],
  threshold: ["threshold", (v) => Number.isInteger(v) && v >= 0 && v <= 100],
  duration: ["pump_duration", (v) => Number.isInteger(v) && v >= 1 && v <= 3600],
  growLight: ["grow_light", (v) => typeof v === "boolean"],
  waterPump: ["water_pump", (v) => typeof v === "boolean"],
  camera: ["camera", (v) => typeof v === "boolean"],
};

const toSettings = (row) => ({
  mode: row.mode,
  threshold: row.threshold,
  duration: row.pump_duration,
  growLight: Boolean(row.grow_light),
  waterPump: Boolean(row.water_pump),
  camera: Boolean(row.camera),
  updatedAt: row.updated_at.toISOString(),
});

// Returns null when the device doesn't exist.
export async function getSettings(deviceId) {
  // Devices copied from the old PHP database have no settings row yet.
  await pool.execute("INSERT IGNORE INTO device_settings (device_id) VALUES (?)", [deviceId]);
  const [rows] = await pool.execute(
    "SELECT * FROM device_settings WHERE device_id = ?",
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

  const sets = keys.map((key) => `${FIELDS[key][0]} = ?`).join(", ");
  await pool.execute(`UPDATE device_settings SET ${sets} WHERE device_id = ?`, [
    ...keys.map((key) => body[key]),
    deviceId,
  ]);
  return { settings: await getSettings(deviceId) };
}
