-- SUNFLOWER IOT (MySQL 8)
-- Docker runs this automatically the first time the mysql-data volume is created.
-- All DATETIME columns are stored in UTC (the server runs with --default-time-zone=+00:00).
-- devices / sensor_readings / automation_events keep the same columns as the old PHP version,
-- so board API keys and data copied from XAMPP keep working.

CREATE TABLE IF NOT EXISTS devices (
  id VARCHAR(64) NOT NULL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  api_key_hash CHAR(64) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at DATETIME NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- What the dashboard asks the board to do; the board reads it from GET /api/device/settings.
CREATE TABLE IF NOT EXISTS device_settings (
  device_id VARCHAR(64) NOT NULL PRIMARY KEY,
  mode ENUM('auto', 'manual') NOT NULL DEFAULT 'auto',
  threshold TINYINT UNSIGNED NOT NULL DEFAULT 25,
  pump_duration SMALLINT UNSIGNED NOT NULL DEFAULT 30,
  grow_light BOOLEAN NOT NULL DEFAULT TRUE,
  water_pump BOOLEAN NOT NULL DEFAULT FALSE,
  camera BOOLEAN NOT NULL DEFAULT TRUE,
  fan BOOLEAN NOT NULL DEFAULT FALSE,
  -- AUTO: ตั้งเวลาไฟตามนาฬิกา ทุกวัน (ปิดก่อนเปิด = ข้ามเที่ยงคืน · NULL = ไม่ตั้ง)
  -- เปิดพัดลมเมื่ออุณหภูมิเกิน fan_temp (°C)
  light_on_time TIME NULL,
  light_off_time TIME NULL,
  fan_temp TINYINT UNSIGNED NOT NULL DEFAULT 35,
  -- ปิด webcam อัตโนมัติหลังเปิดครบกี่นาที (0 = ไม่ปิดเอง) · camera_off_at = เวลาที่จะปิด
  camera_off_minutes SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  camera_off_at DATETIME NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_settings_device FOREIGN KEY (device_id) REFERENCES devices (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sensor_readings (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  device_id VARCHAR(64) NOT NULL,
  recorded_at DATETIME NOT NULL,
  temperature DECIMAL(5,2) NOT NULL,
  humidity DECIMAL(5,2) NOT NULL,
  soil_moisture DECIMAL(5,2) NOT NULL,
  light DECIMAL(5,2) NOT NULL,
  INDEX idx_readings_device_time (device_id, recorded_at),
  CONSTRAINT fk_readings_device FOREIGN KEY (device_id) REFERENCES devices (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS automation_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  device_id VARCHAR(64) NOT NULL,
  recorded_at DATETIME NOT NULL,
  event VARCHAR(100) NOT NULL,
  device ENUM('Pump', 'Light') NOT NULL,
  action ENUM('ON', 'OFF') NOT NULL,
  INDEX idx_events_device_time (device_id, recorded_at),
  CONSTRAINT fk_events_device FOREIGN KEY (device_id) REFERENCES devices (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
