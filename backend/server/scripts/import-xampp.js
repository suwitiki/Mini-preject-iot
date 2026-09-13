// Copy devices, readings and events from the old XAMPP database into the Docker MySQL.
// Run it on this PC (not inside Docker — XAMPP's root user only accepts local connections):
//   npm install
//   npm run import-xampp
// Only reads from XAMPP. Safe to run again: rows keep their ids, so copies are skipped.
// Source defaults (override with SRC_DB_HOST / SRC_DB_PORT / SRC_DB_USER / SRC_DB_PASS / SRC_DB_NAME):
//   127.0.0.1:3306, root, no password, database sunflower_iot
import mysql from "mysql2/promise";
import { pool as target } from "../db.js";

const env = process.env;
const source = await mysql.createConnection({
  host: env.SRC_DB_HOST || "127.0.0.1",
  port: Number(env.SRC_DB_PORT) || 3306,
  user: env.SRC_DB_USER || "root",
  password: env.SRC_DB_PASS ?? "",
  database: env.SRC_DB_NAME || "sunflower_iot",
  timezone: "Z",
  decimalNumbers: true,
});

const [devices] = await source.query("SELECT id, name, api_key_hash, created_at FROM devices");
for (const d of devices) {
  await target.execute(
    "INSERT IGNORE INTO devices (id, name, api_key_hash, created_at) VALUES (?, ?, ?, ?)",
    [d.id, d.name, d.api_key_hash, d.created_at],
  );
  await target.execute("INSERT IGNORE INTO device_settings (device_id) VALUES (?)", [d.id]);
}
console.log(`devices: ${devices.length}`);

// Copy in id order, 1000 rows at a time.
async function copy(table, columns) {
  let lastId = 0,
    copied = 0;
  for (;;) {
    const [rows] = await source.query(
      `SELECT id, ${columns.join(", ")} FROM ${table} WHERE id > ? ORDER BY id LIMIT 1000`,
      [lastId],
    );
    if (!rows.length) break;
    const [result] = await target.query(
      `INSERT IGNORE INTO ${table} (id, ${columns.join(", ")}) VALUES ?`,
      [rows.map((row) => [row.id, ...columns.map((c) => row[c])])],
    );
    copied += result.affectedRows;
    lastId = rows[rows.length - 1].id;
  }
  console.log(`${table}: เพิ่มใหม่ ${copied} แถว`);
}

await copy("sensor_readings", ["device_id", "recorded_at", "temperature", "humidity", "soil_moisture", "light"]);
await copy("automation_events", ["device_id", "recorded_at", "event", "device", "action"]);

await source.end();
await target.end();
