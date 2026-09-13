// Endpoints called by the Arduino/ESP board. Auth: X-Device-Id + X-Api-Key headers.
import { Router } from "express";
import { requireDevice } from "../auth.js";
import { pool } from "../db.js";
import { getSettings } from "../settings.js";

export const boardRouter = Router();

const inRange = (v, min, max) =>
  typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;

// Optional ISO 8601 timestamp with a timezone; missing = now. Rejects clocks >5 min ahead.
function parseTimestamp(value) {
  if (value === undefined || value === null) return new Date();
  if (typeof value !== "string" || !/(Z|[+-]\d{2}:?\d{2})$/i.test(value)) return null;
  const time = Date.parse(value);
  if (!Number.isFinite(time) || time > Date.now() + 5 * 60000) return null;
  return new Date(time);
}

// { temperature, humidity, soilMoisture, light, timestamp? }
boardRouter.post("/readings", requireDevice, async (req, res) => {
  const body = req.body ?? {};
  const at = parseTimestamp(body.timestamp);
  const valid =
    inRange(body.temperature, -40, 85) &&
    ["humidity", "soilMoisture", "light"].every((key) => inRange(body[key], 0, 100));
  if (!valid || !at)
    return res.status(400).json({
      error:
        "ต้องมี temperature (-40–85), humidity, soilMoisture, light (0–100) เป็นตัวเลข และ timestamp ต้องเป็น ISO 8601 ที่มี timezone",
    });

  const [result] = await pool.execute(
    `INSERT INTO sensor_readings
       (device_id, recorded_at, temperature, humidity, soil_moisture, light)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [req.deviceId, at, body.temperature, body.humidity, body.soilMoisture, body.light],
  );
  res.status(201).json({ id: result.insertId });
});

// { event, device: "Pump" | "Light", action: "ON" | "OFF", timestamp? }
boardRouter.post("/events", requireDevice, async (req, res) => {
  const body = req.body ?? {};
  const at = parseTimestamp(body.timestamp);
  const valid =
    typeof body.event === "string" &&
    body.event.trim().length >= 1 &&
    body.event.length <= 100 &&
    ["Pump", "Light"].includes(body.device) &&
    ["ON", "OFF"].includes(body.action);
  if (!valid || !at)
    return res.status(400).json({
      error: "ต้องมี event (1–100 ตัวอักษร), device เป็น Pump หรือ Light, action เป็น ON หรือ OFF",
    });

  const [result] = await pool.execute(
    `INSERT INTO automation_events (device_id, recorded_at, event, device, action)
     VALUES (?, ?, ?, ?, ?)`,
    [req.deviceId, at, body.event.trim(), body.device, body.action],
  );
  res.status(201).json({ id: result.insertId });
});

// The board polls this to follow what the dashboard set (mode, threshold, manual ON/OFF).
boardRouter.get("/device/settings", requireDevice, async (req, res) => {
  res.json(await getSettings(req.deviceId));
});
