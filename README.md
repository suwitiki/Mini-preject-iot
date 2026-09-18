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

### 📏 วัดความสูง (ไม้บรรทัดเป็นตัวเทียบ)

เปิด `start-camera.cmd` ก่อน แล้วดับเบิลคลิก `start-height.cmd` (Python 3 + OpenCV — `vision/requirements.txt`)
เปิดหน้าต่างทิ้งไว้ ภาพหน้า Home จะมีตัวเลขความสูงซ้อน

1. หน้า **Home** กดปุ่ม **📏 ตั้งค่าวัดความสูง** บนหัว LIVE CAMERA (คลิกจุดต่างๆ บนภาพ LIVE CAMERA) · กราฟและภาพที่แคปไว้อยู่หน้า **Analytics**
2. ตั้งกล้องนิ่ง มองด้านข้าง วางไม้บรรทัดตั้งตรง **ห่างกล้องเท่ากับวัตถุ**
3. โหมด **กล่อง**: เอาวัตถุออก → *ถ่ายฉากเปล่า* → วางวัตถุ (ห้ามขยับกล้องหลังจากนี้) · โหมด **ต้นอ่อน**: หาสีเขียว ไม่ต้องถ่ายฉากเปล่า
4. ใส่ระยะจริง → *เลือก 2 จุดบนไม้บรรทัด* (เช่น ขีด 0 กับ 10 ซม.) → *คลิกเส้นฐาน* ที่ผิวโต๊ะ/ดิน
5. *แคปภาพ + วัดตอนนี้* หรือตั้งแคปอัตโนมัติ

ภาพเก็บที่ `vision/captures/<วันที่>/` (`HHMMSS.jpg` ภาพดิบ, `HHMMSS_measured.jpg` พร้อมเส้นวัด)
ค่าความสูงเก็บที่ `vision/data/heights.csv` · nginx proxy ให้ที่ `/api/vision/`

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
