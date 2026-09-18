import { Router } from "express";
import { pool } from "../db.js";
import { getSettings, updateSettings } from "../settings.js";

export const dashboardRouter = Router();

const round1 = (n) => Math.round(Number(n) * 10) / 10;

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
  humidity: round1(row.humidity),
  soilMoisture: round1(row.soil_moisture),
  light: round1(row.light_intensity),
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
      MAX(sd.timestamp) AS last_seen_at
    FROM device_map dm
    LEFT JOIN sensor_data sd
      ON sd.plant_id = dm.plant_id
    GROUP BY dm.device_id, dm.plant_id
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
// ========================================

dashboardRouter.get("/latest", withDevice, async (req, res) => {
  const [rows] = await pool.execute(
    `
    SELECT
      timestamp,
      temperature,
      humidity,
      soil_moisture,
      light_intensity
    FROM sensor_data
    WHERE plant_id = (
      SELECT plant_id
      FROM device_map
      WHERE device_id = ?
    )
    ORDER BY timestamp DESC
    LIMIT 1
    `,
    [req.deviceId],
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
      AVG(sd.humidity) AS humidity,
      AVG(sd.soil_moisture) AS soil_moisture,
      AVG(sd.light_intensity) AS light_intensity
    FROM sensor_data sd
    WHERE sd.plant_id = (
      SELECT plant_id
      FROM device_map
      WHERE device_id = ?
    )
    AND sd.timestamp >= ?
    GROUP BY FLOOR(
      TIMESTAMPDIFF(
        SECOND,
        '1970-01-01',
        sd.timestamp
      ) / ?
    )
    ORDER BY timestamp
    `,
    [
      req.deviceId,
      since,
      (days * 86400) / 288,
    ],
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

  console.log("MYSQL RAW:", readings[0]);
  console.log("MYSQL TIMESTAMP:", readings[0]?.timestamp);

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