// Endpoints used by the web dashboard. No login: anyone who can reach the server can use them.
import { Router } from "express";
import { pool } from "../db.js";
import { getSettings, updateSettings } from "../settings.js";

export const dashboardRouter = Router();

const round1 = (n) => Math.round(n * 10) / 10;
const toReading = (row) => ({
  timestamp: row.recorded_at.toISOString(),
  temperature: round1(row.temperature),
  humidity: round1(row.humidity),
  soilMoisture: round1(row.soil_moisture),
  light: round1(row.light),
});

async function deviceExists(id) {
  const [rows] = await pool.execute("SELECT 1 FROM devices WHERE id = ?", [id]);
  return rows.length > 0;
}

// Every dashboard route takes ?deviceId= and 404s for an unknown device.
async function withDevice(req, res, next) {
  const id = req.query.deviceId;
  if (typeof id !== "string" || !id)
    return res.status(400).json({ error: "ต้องระบุ deviceId" });
  if (!(await deviceExists(id)))
    return res.status(404).json({ error: `ไม่พบอุปกรณ์ ${id}` });
  req.deviceId = id;
  next();
}

dashboardRouter.get("/devices", async (req, res) => {
  const [rows] = await pool.execute(
    "SELECT id, name, last_seen_at FROM devices ORDER BY id",
  );
  res.json({
    devices: rows.map((row) => ({
      id: row.id,
      name: row.name,
      lastSeenAt: row.last_seen_at ? row.last_seen_at.toISOString() : null,
    })),
  });
});

dashboardRouter.get("/latest", withDevice, async (req, res) => {
  const [rows] = await pool.execute(
    `SELECT recorded_at, temperature, humidity, soil_moisture, light
       FROM sensor_readings
      WHERE device_id = ?
      ORDER BY recorded_at DESC
      LIMIT 1`,
    [req.deviceId],
  );
  res.json({ reading: rows.length ? toReading(rows[0]) : null });
});

// Averages readings into at most ~288 points so the chart stays light for 7 days of data.
dashboardRouter.get("/analytics", withDevice, async (req, res) => {
  const days = Number(req.query.days);
  if (![1, 3, 7].includes(days))
    return res.status(400).json({ error: "days ต้องเป็น 1, 3 หรือ 7" });
  const since = new Date(Date.now() - days * 86400000);
  const bucketSeconds = (days * 86400) / 288;

  const [readings] = await pool.execute(
    `SELECT MAX(recorded_at) AS recorded_at,
            AVG(temperature) AS temperature,
            AVG(humidity) AS humidity,
            AVG(soil_moisture) AS soil_moisture,
            AVG(light) AS light
       FROM sensor_readings
      WHERE device_id = ? AND recorded_at >= ?
      GROUP BY FLOOR(TIMESTAMPDIFF(SECOND, '1970-01-01', recorded_at) / ?)
      ORDER BY recorded_at`,
    [req.deviceId, since, bucketSeconds],
  );
  const [events] = await pool.execute(
    `SELECT recorded_at, event, device, action
       FROM automation_events
      WHERE device_id = ? AND recorded_at >= ?
      ORDER BY recorded_at DESC
      LIMIT 500`,
    [req.deviceId, since],
  );

  res.json({
    readings: readings.map(toReading),
    events: events.map((row) => ({
      timestamp: row.recorded_at.toISOString(),
      event: row.event,
      device: row.device,
      action: row.action,
    })),
  });
});

dashboardRouter.get("/settings", withDevice, async (req, res) => {
  res.json(await getSettings(req.deviceId));
});

// Partial update: send only the fields that changed, e.g. { "mode": "manual" }.
dashboardRouter.patch("/settings", withDevice, async (req, res) => {
  const { error, settings } = await updateSettings(req.deviceId, req.body);
  if (error) return res.status(400).json({ error });
  res.json(settings);
});
