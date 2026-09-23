#include <Wire.h>
#include <Adafruit_SHT31.h>

// UNO Q: คุยกับฝั่ง Linux ของบอร์ดผ่าน arduino-router
// ไลบรารีนี้เปลี่ยน Serial ให้เป็น Monitor (ส่งข้อความไปฝั่ง Linux ไม่ออกขา D0/D1)
// จอ ESP32 ที่ต่อขา D0/D1 จึงต้องใช้ Serial1 (usart1: TX = D1, RX = D0)
#include <Arduino_RouterBridge.h>

#define ESP32_SERIAL Serial1

Adafruit_SHT31 sht31 = Adafruit_SHT31();


// ========================================
// PIN
// ========================================

#define SOIL_PIN A3

// Relay Active LOW (โมดูลใช้ไฟ 5V)
//
// ต้องใช้ขา D: รับไฟ 5V ได้ในโหมด digital
// ขา A0-A5 รับ 5V ไม่ได้ -> OFF ได้แค่ 3.3V Relay ไม่ตัด (อุปกรณ์ค้าง ON)

// Relay ตัวที่ 1
#define PUMP_RELAY  2   // D2
#define LIGHT_RELAY 3   // D3

// Relay ตัวที่ 2
#define FAN_RELAY   4   // D4


// ========================================
// เงื่อนไข (ค่าเริ่มต้น ก่อนได้รับค่าจากเว็บ)
// ========================================

#define DEFAULT_FAN_TEMP 35

// AUTO: ดินชื้นต่ำกว่า threshold = เปิดปั๊ม pumpDuration วินาที
//       อุณหภูมิเกิน fanTempOn = เปิดพัดลม
//       ไฟ: bridge.py คิดจากตั้งเวลาบนเว็บ (นาทีตั้งแต่บันทึก) แล้วส่งมา (light)
// หน้าเว็บ Devices การ์ด Plant / Automation ตั้งทับค่าเหล่านี้
#define DEFAULT_THRESHOLD 50
#define DEFAULT_PUMP_SECONDS 30


// ========================================
// เวลา
// ========================================

// อ่าน Sensor ทุก 1 นาที
#define SENSOR_INTERVAL 60000UL

// ส่ง Database ทุก 30 นาที 1800000
#define DATABASE_INTERVAL 60000UL

// bridge.py ส่งคำสั่ง set_state ซ้ำทุก 5 วินาที
// ไม่ได้รับเกิน 60 วินาที (bridge ปิด / สายหลุด) = กลับเป็น AUTO และปิดปั๊ม
#define COMMAND_TIMEOUT 60000UL


unsigned long lastSensorRead = 0;
unsigned long lastDatabaseSend = 0;
unsigned long lastCommand = 0;


// ========================================
// ตัวแปรเก็บค่าล่าสุด
// ========================================

float temperature = 0;

int soilRaw = 0;
int soilPercent = 0;


// ========================================
// ค่าจากเว็บ (ผ่าน bridge.py)
// ========================================

bool manualMode = false;
bool webConnected = false;

int soilThreshold = DEFAULT_THRESHOLD;
unsigned long pumpDurationMs = DEFAULT_PUMP_SECONDS * 1000UL;
int fanTempOn = DEFAULT_FAN_TEMP;

bool webLight = false;
bool webPump = false;
bool webFan = false;


// ========================================
// สถานะ Relay ตอนนี้
// ========================================

bool pumpOn = false;
bool lightOn = false;
bool fanOn = false;

unsigned long pumpStartedAt = 0;


// ========================================
// SETUP
// ========================================

void setup() {

  Serial.begin(115200);

  ESP32_SERIAL.begin(115200);

  Wire.begin();


  // ======================================
  // Relay: เริ่มต้น OFF ทุกตัว (ดู relayWrite)
  // ======================================

  relayWrite(PUMP_RELAY, false);
  relayWrite(LIGHT_RELAY, false);
  relayWrite(FAN_RELAY, false);


  // ======================================
  // Bridge: ตั้ง Relay เป็น OFF ก่อน แล้วจึงรอคำสั่ง
  // bridge.py บนคอม (ผ่านสาย USB / adb)
  // เรียก set_state เมื่อกดปุ่มบนเว็บ
  // ======================================

  Bridge.begin();

  Bridge.provide_safe("set_state", setState);

  Bridge.provide_safe("relay_pins", relayPins);

  Bridge.provide_safe("relay_state", relayState);

  Bridge.provide_safe("set_display", setDisplay);


  // ======================================
  // SHT31
  // ======================================

  if (!sht31.begin(0x44)) {

    Serial.println("ERROR: SHT31 NOT FOUND!");

    while (1) {
      delay(1000);
    }
  }


  // ======================================
  // SYSTEM READY
  // ======================================

  Serial.println();
  Serial.println("======================================");
  Serial.println("       SUNFLOWER IOT CONTROLLER");
  Serial.println("======================================");

  Serial.println("SHT31         : OK");
  Serial.println("Soil Moisture : A3");
  Serial.println("Relay         : ACTIVE LOW");

  Serial.println("--------------------------------------");

  Serial.println("Pump Relay    : D2");
  Serial.println("Light Relay   : D3");
  Serial.println("Fan Relay     : D4");

  Serial.println("--------------------------------------");

  Serial.println("Sensor Read   : 1 Minute");
  Serial.println("Database Send : 30 Minutes");

  Serial.println("--------------------------------------");

  Serial.println("AUTO Fan      : Temperature > fan temp (web)");
  Serial.println("AUTO Light    : Timer from web");
  Serial.println("Mode          : AUTO (wait for web)");
  Serial.println("AUTO Pump     : Soil < threshold -> ON for duration");
  Serial.println("MANUAL        : Pump / Light / Fan follow web buttons");

  Serial.println("======================================");
  Serial.println();


  // ======================================
  // อ่าน Sensor ครั้งแรกทันที
  // ======================================

  readSensor();


  // เริ่มจับเวลาใหม่
  lastSensorRead = millis();
  lastDatabaseSend = millis();
}


// ========================================
// LOOP
// ========================================

void loop() {

  unsigned long currentTime = millis();


  // ======================================
  // เว็บเงียบเกิน 60 วินาที = กลับ AUTO
  // ======================================

  if (webConnected && currentTime - lastCommand >= COMMAND_TIMEOUT) {

    webConnected = false;

    Serial.println("WEB         : LOST -> AUTO");

    // ไฟดับทุกโหมด: ไฟมาจากคำสั่ง light ของ bridge.py (บอร์ดไม่มีนาฬิกา คิดเวลาเองไม่ได้)
    // ไม่ปิดที่นี่ = ไฟค้างสถานะเดิมตลอดจนกว่าเว็บจะกลับมา (กดปิดตอนสายหลุด ไฟก็ไม่ดับ)
    setLight(false, "Web lost, no light timer");

    if (manualMode) {

      manualMode = false;

      setPump(false, "Web lost, back to AUTO");

      applyAutoFan();
    }
  }


  // ======================================
  // AUTO: ปั๊มครบเวลา Pump Duration = ปิด
  // ======================================

  if (!manualMode && pumpOn && currentTime - pumpStartedAt >= pumpDurationMs) {

    setPump(false, "Pump duration done");
  }


  // ======================================
  // อ่าน Sensor ทุก 1 นาที
  // ======================================

  if (currentTime - lastSensorRead >= SENSOR_INTERVAL) {

    lastSensorRead = currentTime;

    readSensor();
  }


  // ======================================
  // ส่งข้อมูลทุก 30 นาที
  // ======================================

  if (currentTime - lastDatabaseSend >= DATABASE_INTERVAL) {

    lastDatabaseSend = currentTime;

    sendToPython();
  }
}


// ========================================
// RELAY
// ========================================
//
// Active LOW แบบ open-drain
//
// ON  = OUTPUT + LOW  (ดึงขาลง 0V)
// OFF = INPUT (ปล่อยขา) -> ตัวต้านทานบนโมดูลดึงขาขึ้นเต็ม 5V Relay ตัดสนิท
//
// ถ้าสั่ง HIGH จะได้แค่ 3.3V ไม่พอให้ Relay 5V ตัด
// ปล่อยขาได้เพราะขา D2-D4 รับ 5V ได้ (ห้ามใช้วิธีนี้กับขา A)
//
// ========================================

void relayWrite(int pin, bool on) {

  if (on) {

    pinMode(pin, OUTPUT);   // Zephyr: OUTPUT เริ่มที่ LOW ทันที
    digitalWrite(pin, LOW);

  } else {

    pinMode(pin, INPUT);
  }
}


// ========================================
// EVENT
// ========================================
//
// แสดงทาง Serial อย่างเดียว (ไม่เก็บประวัติเปิด/ปิดลงฐานข้อมูล)
// หน้าเว็บอ่านสถานะจริงจาก relay_state แทน
//
// ========================================

void sendEvent(const char* device, bool on, const char* reason) {

  Serial.print(device);
  Serial.print(on ? " -> ON (" : " -> OFF (");
  Serial.print(reason);
  Serial.println(")");
}


void setPump(bool on, const char* reason) {

  if (on == pumpOn) return;

  pumpOn = on;

  if (on) pumpStartedAt = millis();

  relayWrite(PUMP_RELAY, on);

  sendEvent("Pump", on, reason);
}


void setFan(bool on, const char* reason) {

  if (on == fanOn) return;

  fanOn = on;

  relayWrite(FAN_RELAY, on);

  sendEvent("Fan", on, reason);
}


// AUTO: เปิดพัดลมเมื่ออุณหภูมิเกิน fanTempOn (ตั้งจากเว็บ)
void applyAutoFan() {

  if (!isnan(temperature)) {

    setFan(temperature > fanTempOn, "Temperature");
  }
}


void setLight(bool on, const char* reason) {

  if (on == lightOn) return;

  lightOn = on;

  relayWrite(LIGHT_RELAY, on);

  sendEvent("Light", on, reason);
}


// ========================================
// COMMAND FROM WEB
// ========================================
//
// bridge.py เรียกผ่าน Bridge (ทำงานใน loop thread):
//
// set_state(mode, threshold, light, pump, duration, fan, fanTemp)
//
// ตัวอย่าง:
//
// set_state("manual", 25, true, false, 30, true, 35)
//
// mode      = auto / manual
// threshold = 0-100 %
// light     = ON / OFF (AUTO: bridge.py คิดจากตั้งเวลาบนเว็บให้แล้ว)
// pump      = ON / OFF (ใช้ตอน MANUAL)
// duration  = 1-3600 วินาที (ใช้ตอน AUTO)
// fan       = ON / OFF (ใช้ตอน MANUAL)
// fanTemp   = 0-60 C (ใช้ตอน AUTO: เกินค่านี้ = เปิดพัดลม)
//
// ========================================

bool setState(String mode, int threshold, bool light, bool pump, int duration, bool fan, int fanTemp) {

  bool valid =
    (mode == "auto" || mode == "manual") &&
    threshold >= 0 && threshold <= 100 &&
    duration >= 1 && duration <= 3600 &&
    fanTemp >= 0 && fanTemp <= 60;

  if (!valid) {

    Serial.println("WEB         : BAD COMMAND");

    return false;
  }


  lastCommand = millis();

  if (!webConnected) {

    webConnected = true;

    Serial.println("WEB         : CONNECTED");
  }


  bool manual = mode == "manual";

  // แสดงเฉพาะตอนค่าเปลี่ยน (bridge ส่งซ้ำทุก 5 วินาที)
  bool changed =
    manual != manualMode ||
    threshold != soilThreshold ||
    light != webLight ||
    pump != webPump ||
    fan != webFan ||
    fanTemp != fanTempOn ||
    (unsigned long)duration * 1000UL != pumpDurationMs;

  manualMode = manual;
  soilThreshold = threshold;
  webLight = light;
  webPump = pump;
  webFan = fan;
  fanTempOn = fanTemp;
  pumpDurationMs = (unsigned long)duration * 1000UL;


  // ======================================
  // ทำตามคำสั่งทันที
  // ======================================

  // MANUAL: ไฟตามปุ่ม · AUTO: bridge.py ส่งผลจากตั้งเวลาบนเว็บมาใน light
  setLight(webLight, manualMode ? "Manual from web" : "Light timer");

  if (manualMode) {

    setPump(webPump, "Manual from web");

    setFan(webFan, "Manual from web");

  } else {

    applyAutoFan();
  }


  if (changed) {

    Serial.print("MODE        : ");
    Serial.println(manualMode ? "MANUAL" : "AUTO");

    Serial.print("Threshold   : ");
    Serial.print(soilThreshold);
    Serial.println(" %");

    Serial.print("Pump Time   : ");
    Serial.print(pumpDurationMs / 1000UL);
    Serial.println(" s");

    Serial.print("Fan Temp    : ");
    Serial.print(fanTempOn);
    Serial.println(" C");
  }

  return true;
}


// ========================================
// สถานะจริงของ Relay (bridge.py เรียกทุก 0.5 วินาที)
// ========================================
//
// คืนเป็นตัวเลขเดียว: 1 = ปั๊ม ON · 2 = ไฟ ON · 4 = พัดลม ON (บวกกัน)
// ตัวอย่าง 6 = ไฟ + พัดลม ON · ปั๊ม OFF
//
// ========================================

int relayState() {

  return (pumpOn ? 1 : 0) | (lightOn ? 2 : 0) | (fanOn ? 4 : 0);
}


// ========================================
// จอ ESP32 (bridge.py เรียกทุก 10 วินาที)
// ========================================
//
// ค่าจากฐานข้อมูล -> ส่งต่อทาง Serial1 (ขา D1 -> RX ของ ESP32) ให้ Esp32test.ino
//
// SCREEN,temperature,soil,height,day
//
// ตัวอย่าง:
//
// SCREEN,24.83,87.00,5.50,3
//
// -1 = ไม่มีข้อมูล (จอแสดง --)
//
// ========================================

bool setDisplay(float screenTemp, float screenSoil, float screenHeight, int screenDay) {

  ESP32_SERIAL.print("SCREEN,");
  ESP32_SERIAL.print(screenTemp, 2);
  ESP32_SERIAL.print(",");
  ESP32_SERIAL.print(screenSoil, 2);
  ESP32_SERIAL.print(",");
  ESP32_SERIAL.print(screenHeight, 2);
  ESP32_SERIAL.print(",");
  ESP32_SERIAL.println(screenDay);

  return true;
}


// ========================================
// ตรวจขา Relay (เรียก relay_pins ผ่าน Bridge)
// ========================================
//
// คืนสถานะที่สั่ง + ระดับไฟจริงบนขา (digitalRead)
// OFF แล้วขาอ่านได้ 0 = ยังไม่ได้ต่อสาย IN ของ Relay เข้าขานี้ หรือมีอะไรดึงขาลง
// (ขาอ่านได้ถูกแต่อุปกรณ์ไม่ตาม = ปัญหาที่ Relay / สายไฟ)
//
// ========================================

String relayPins() {

  String out = "";

  const char* names[] = { "Pump D2", "Light D3", "Fan D4" };
  int pins[] = { PUMP_RELAY, LIGHT_RELAY, FAN_RELAY };
  bool states[] = { pumpOn, lightOn, fanOn };

  for (int i = 0; i < 3; i++) {

    out += names[i];
    out += states[i] ? " ON" : " OFF";
    out += " pin=";
    out += digitalRead(pins[i]);
    out += "; ";
  }

  return out;
}


// ========================================
// READ SENSOR
// ========================================

void readSensor() {

  // ======================================
  // Temperature
  // ======================================

  temperature = sht31.readTemperature();


  // ======================================
  // Soil Moisture
  // ======================================

  soilRaw = analogRead(SOIL_PIN);


  soilPercent = map(
    soilRaw,
    1023,
    0,
    0,
    100
  );


  soilPercent = constrain(
    soilPercent,
    0,
    100
  );


  // ======================================
  // แสดง Sensor
  // ======================================

  Serial.println();
  Serial.println("--------------- SENSOR ---------------");


  // Temperature
  if (isnan(temperature)) {

    Serial.println("Temperature : ERROR");

  } else {

    Serial.print("Temperature : ");
    Serial.print(temperature, 2);
    Serial.println(" C");
  }


  // Soil
  Serial.print("Soil Raw    : ");
  Serial.println(soilRaw);

  Serial.print("Soil Moist. : ");
  Serial.print(soilPercent);
  Serial.println(" %");


  // ======================================
  // FAN CONTROL
  // ======================================
  //
  // AUTO   : เกิน fanTempOn = เปิด
  // MANUAL : ทำตามปุ่มบนเว็บ (setState)
  //
  // ======================================

  if (!manualMode) {

    applyAutoFan();
  }

  Serial.print("FAN         : ");
  Serial.println(fanOn ? "ON" : "OFF");


  // ======================================
  // PUMP CONTROL
  // ======================================
  //
  // AUTO   : ดินแห้งกว่า threshold = เปิดปั๊ม
  //          ครบ Pump Duration แล้ว loop() ปิดให้
  // MANUAL : ทำตามปุ่มบนเว็บ (setState)
  //
  // ======================================

  if (!manualMode && !pumpOn && soilPercent < soilThreshold) {

    setPump(true, "Soil below threshold");
  }

  Serial.print("MODE        : ");
  Serial.println(manualMode ? "MANUAL" : "AUTO");

  Serial.print("PUMP        : ");
  Serial.println(pumpOn ? "ON" : "OFF");


  // ======================================
  // LIGHT
  // ======================================

  Serial.print("LIGHT       : ");
  Serial.println(lightOn ? "ON" : "OFF");


  // ======================================
  // SOIL STATUS
  // ======================================

  if (soilPercent < soilThreshold) {

    Serial.println("SOIL STATUS : DRY");

  }

  else if (soilPercent >= soilThreshold + 20) {

    Serial.println("SOIL STATUS : WET");

  }

  else {

    Serial.println("SOIL STATUS : NORMAL");
  }


  Serial.println("--------------------------------------");
}


// ========================================
// SEND TO PYTHON
// ========================================
//
// Bridge: save_data(temperature, soil_moisture) -> bridge.py บันทึก sensor_data
// Serial (Monitor): บรรทัด DATA ไว้ดู debug · จอ ESP32 ใช้ SCREEN จาก setDisplay แทน
//
// รูปแบบ:
//
// DATA,temperature,soil_moisture
//
// ตัวอย่าง:
//
// DATA,26.35,60
//
// ========================================

void sendToPython() {

  // อ่านอุณหภูมิไม่ได้ = ไม่บันทึกลงฐานข้อมูล
  if (!isnan(temperature)) {

    Bridge.notify("save_data", temperature, soilPercent);
  }

  Serial.println();
  Serial.println("============= DATABASE ===============");

  Serial.println("Sending data to Python...");


  // ======================================
  // Temperature
  // ======================================

  Serial.print("DATA,");

  if (isnan(temperature)) {

    Serial.print("0");

  } else {

    Serial.print(temperature, 2);
  }


  // ======================================
  // Soil Moisture
  // ======================================

  Serial.print(",");

  Serial.println(soilPercent);


  Serial.println("======================================");
}
