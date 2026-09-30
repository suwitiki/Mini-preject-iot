// Everything configurable comes from environment variables (docker-compose.yml or .env).
const env = process.env;

export const config = {
  port: Number(env.PORT) || 3000,
  db: {
    host: env.DB_HOST || "127.0.0.1",
    // Outside Docker, talk to the container through its published port (DB_HOST_PORT).
    port: Number(env.DB_PORT || env.DB_HOST_PORT) || 3307,
    user: env.DB_USER || "sunflower_app",
    password: env.DB_PASS ?? "sunflower-dev",
    database: env.DB_NAME || "sunflower_iot",
  },
  // MJPEG stream from server/camera-service.js (npm run camera on the PC with the webcam).
  // แจ้งเตือนไป Telegram (routes/notify.js) — ว่าง = ปิด
  telegram: {
    botToken: env.TELEGRAM_BOT_TOKEN || "",
    chatId: env.TELEGRAM_CHAT_ID || "",
  },
  // vision/height_service.py (plant-watch.js ถามว่ายังเห็นต้นพืชไหม)
  visionUrl: env.VISION_URL || "http://127.0.0.1:8091",
  cameraUrl: env.CAMERA_URL || `http://127.0.0.1:${Number(env.CAMERA_PORT) || 8090}/stream`,
};
