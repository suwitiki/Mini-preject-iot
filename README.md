# 🌻 Green House

Smart Sunflower Sprout Monitoring System

## 📌 About

ระบบ IoT สำหรับตรวจสอบและควบคุมการปลูกต้นอ่อนทานตะวัน
โดยใช้ Arduino UNO Q เป็นบอร์ดประมวลผลหลักในระบบ

## ✨ Features

- 🌱 Soil Moisture Monitoring
- 🌡 Temperature Monitoring
- 💧 Humidity Monitoring
- 💡 Light Monitoring
- 💦 Automatic Watering
- 💡 Grow Light Control
- 📷 Live Camera
- 📊 Data Analysis
- 🌐 Web Dashboard

## 🏗 System Architecture

...

## 📁 Project Structure

...

## ▶️ เปิดใช้งาน

```powershell
cd ../Garden-Dataset; docker compose up -d   # API + MySQL
cd ../Green_House;    docker compose up -d   # เว็บที่ http://localhost:8082
cd backend;           npm run camera         # LIVE CAMERA — เปิดหน้าต่างนี้ทิ้งไว้
```

LIVE CAMERA ดับเบิลคลิก `start-camera.cmd` แทนก็ได้ · ปิดหน้าต่างนั้น = ภาพบนเว็บกลับไปเป็นภาพตัวอย่าง

กล้องเป็น USB ที่เสียบกับเครื่อง ซึ่ง Docker มองไม่เห็น จึงต้องรัน `npm run camera`
บนเครื่องนั้นเอง แล้ว nginx จะ proxy ให้ที่ `/api/camera` (ดู `nginx/default.conf`)

ต้องมี [Node.js](https://nodejs.org) 22+ และ ffmpeg (`winget install Gyan.FFmpeg`)
ดูชื่อกล้องด้วย `npm run camera -- --list` แล้วตั้ง `CAMERA_DEVICE` ใน `backend/.env`

## 🔧 Hardware

- Arduino UNO Q
- Soil Moisture Sensor
- SHT31 
- Light Sensor
- Relay Module
- Water Pump
- Grow Light
- OLED Display
- Webcam

## 💻 Software

- HTML
- CSS
- JavaScript
- Python
- C/C++
