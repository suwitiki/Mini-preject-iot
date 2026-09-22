import { Router } from "express";
import { pool } from "../db.js";
import { getSettings, updateSettings } from "../settings.js";
import { getActivePlant, getPlantGrowth, listPlants, startPlant } from "../plants.js";

export const dashboardRouter = Router();

// null = ไม่มีคอลัมน์นั้นในฐานข้อมูล (sensor_data บน HostAtom มีแค่ temperature, soil_moisture)
const round1 = (n) => (n === null || n === undefined ? null : Math.round(Number(n) * 10) / 10);

const toThaiISOString = (value) => {
  if (!value) return null;

  const d = new Date(value);

  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  const hour = String(d.getHours()).padStart(2, "0");
  const minute = String(d.getMinutes()).padStart(2, "0");
  const second = String(d.getSeconds()).padStart(2, "0");

  return `${year}-${month}-${day}T${hour}:${minute}:${second}+07:00`;
};

const toReading = (row) => ({
  timestamp: row.timestamp,
  temperature: round1(row.temperature),
  humidity: null,
  soilMoisture: round1(row.soil_moisture),
  light: null,
});

async function deviceExists(id) {
  const [rows] = await pool.execute(
    "SELECT 1 FROM device_map WHERE device_id = ?",
    [id],
  );

  return rows.length > 0;
}

async function withDevice(req, res, next) {
  const id = req.query.deviceId;

  if (typeof id !== "string" || !id) {
    return res.status(400).json({
      error: "ต้องระบุ deviceId",
    });
  }

  if (!(await deviceExists(id))) {
    return res.status(404).json({
      error: `ไม่พบอุปกรณ์ ${id}`,
    });
  }

  req.deviceId = id;
  next();
}


// ========================================
// GET /api/devices
// ดึงรายการ Device จาก device_map
// ========================================

dashboardRouter.get("/devices", async (req, res) => {
  const [rows] = await pool.execute(`
    SELECT
      dm.device_id AS id,
      CONCAT('Plant ', dm.plant_id) AS name,
      (SELECT MAX(timestamp) FROM sensor_data) AS last_seen_at
    FROM device_map dm
    ORDER BY dm.device_id
  `);

  res.json({
    devices: rows.map((row) => ({
      id: row.id,
      name: row.name,
      lastSeenAt: row.last_seen_at
        ? row.last_seen_at
        : null,
    })),
  });
});


// ========================================
// GET /api/latest?deviceId=xxx
// sensor_data ไม่มีคอลัมน์บอกอุปกรณ์/ต้น: ทุกแถวเป็นของบอร์ดตัวเดียว (deviceId ใช้ตรวจว่ามีอุปกรณ์นี้เท่านั้น)
// ========================================

dashboardRouter.get("/latest", withDevice, async (req, res) => {
  const [rows] = await pool.execute(
    `
    SELECT timestamp, temperature, soil_moisture
    FROM sensor_data
    ORDER BY timestamp DESC
    LIMIT 1
    `,
  );

  res.json({
    reading: rows.length ? toReading(rows[0]) : null,
  });
});


// ========================================
// GET /api/analytics
// ========================================

dashboardRouter.get("/analytics", withDevice, async (req, res) => {
  const days = Number(req.query.days);

  if (![1, 3, 7].includes(days)) {
    return res.status(400).json({
      error: "days ต้องเป็น 1, 3 หรือ 7",
    });
  }

  const since = new Date(Date.now() - days * 86400000);

  const [readings] = await pool.execute(
    `
    SELECT
      MAX(sd.timestamp) AS timestamp,
      AVG(sd.temperature) AS temperature,
      AVG(sd.soil_moisture) AS soil_moisture
    FROM sensor_data sd
    WHERE sd.timestamp >= ?
    GROUP BY FLOOR(
      TIMESTAMPDIFF(
        SECOND,
        '1970-01-01',
        sd.timestamp
      ) / ?
    )
    ORDER BY timestamp
    `,
    [since, (days * 86400) / 288],
  );

  const [events] = await pool.execute(
    `
    SELECT
      timestamp,
      event,
      device,
      action
    FROM automation_events
    WHERE device_id = ?
      AND timestamp >= ?
    ORDER BY timestamp DESC
    LIMIT 500
    `,
    [req.deviceId, since],
  );

  res.json({
    readings: readings.map(toReading),

    events: events.map((row) => ({
      timestamp: row.timestamp,
      event: row.event,
      device: row.device,
      action: row.action,
    })),
  });
});


// ========================================
// SETTINGS
// ========================================

dashboardRouter.get("/settings", withDevice, async (req, res) => {
  res.json(await getSettings(req.deviceId));
});


dashboardRouter.patch("/settings", withDevice, async (req, res) => {
  const { error, settings } = await updateSettings(
    req.deviceId,
    req.body,
  );

  if (error) {
    return res.status(400).json({
      error,
    });
  }

  res.json(settings);
});

// ========================================
// PLANT (รอบปลูก · ปุ่ม START การ์ด STATUS)
// ========================================

// ต้นที่อุปกรณ์กำลังปลูก (device_map.plant_id) + Day ปัจจุบัน
dashboardRouter.get("/plant", withDevice, async (req, res) => {
  res.json({ plant: await getActivePlant(req.deviceId) });
});

// เริ่มรอบปลูกใหม่: สร้างต้นใหม่ใน plants แล้วสลับ device_map ไปใช้ต้นนั้น
dashboardRouter.post("/plant/start", withDevice, async (req, res) => {
  res.json({ plant: await startPlant(req.deviceId) });
});

// ต้นทุกรอบ + ความสูงของต้นที่เลือก (การ์ด PLANT HEIGHT หน้า Analytics ดูรอบเก่าย้อนหลัง)
dashboardRouter.get("/plants", withDevice, async (req, res) => {
  res.json({ plants: await listPlants(req.deviceId) });
});

dashboardRouter.get("/plants/:id/growth", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: "id ต้นต้องเป็นตัวเลข" });
  }
  const plant = await getPlantGrowth(id);
  if (!plant) {
    return res.status(404).json({ error: `ไม่พบต้น id ${id}` });
  }
  res.json(plant);
});
