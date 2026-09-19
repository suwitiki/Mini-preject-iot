import mysql from "mysql2/promise";
import { config } from "./config.js";

// Use Thailand timezone (UTC+7) for MySQL DATETIME values.
// decimalNumbers: DECIMAL columns come back as numbers instead of strings.
export const pool = mysql.createPool({

  ...config.db,

  timezone: "+07:00",

  decimalNumbers: true,

  connectionLimit: 10,

  waitForConnections: true,

});
