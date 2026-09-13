import mysql from "mysql2/promise";
import { config } from "./config.js";

// timezone "Z": JS Date <-> DATETIME are always converted as UTC, matching the schema.
// decimalNumbers: DECIMAL columns come back as numbers instead of strings.
export const pool = mysql.createPool({
  ...config.db,
  timezone: "Z",
  decimalNumbers: true,
  connectionLimit: 10,
  waitForConnections: true,
});
