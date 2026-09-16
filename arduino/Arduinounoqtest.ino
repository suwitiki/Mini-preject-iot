#include <Wire.h>
#include <Adafruit_SHT31.h>
#include <BH1750.h>

Adafruit_SHT31 sht31 = Adafruit_SHT31();
BH1750 lightMeter;

const int soilPin = A0;

void setup()
{
  // =========================
  // USB Serial Monitor
  // =========================
  Serial.begin(115200);

  // =========================
  // UART ไป ESP32
  // =========================
  Serial1.begin(115200);

  delay(1000);

  // =========================
  // เริ่ม I2C
  // =========================
  Wire.begin();

  // =========================
  // เริ่ม SHT31
  // =========================
  if (!sht31.begin(0x44))
  {
    Serial.println("SHT31 ERROR");
    Serial1.println("SHT31_ERROR");
  }
  else
  {
    Serial.println("SHT31 OK");
  }

  // =========================
  // เริ่ม BH1750
  // =========================
  if (lightMeter.begin(BH1750::CONTINUOUS_HIGH_RES_MODE))
  {
    Serial.println("BH1750 OK");
  }
  else
  {
    Serial.println("BH1750 ERROR");
    Serial1.println("BH1750_ERROR");
  }

  Serial.println("SYSTEM READY");
  Serial1.println("SYSTEM_READY");

  delay(1000);
}


void loop()
{
  // =========================
  // อ่าน SHT31
  // =========================

  float temperature = sht31.readTemperature();
  float humidity = sht31.readHumidity();


  // =========================
  // อ่าน BH1750
  // =========================

  float lux = lightMeter.readLightLevel();


  // =========================
  // อ่าน Soil Moisture
  // =========================

  int soilRaw = analogRead(soilPin);


  // =========================
  // แสดงข้อมูลบน Serial Monitor
  // =========================

  Serial.println("------------------------");

  Serial.print("Temperature : ");
  Serial.print(temperature);
  Serial.println(" C");

  Serial.print("Humidity    : ");
  Serial.print(humidity);
  Serial.println(" %");

  Serial.print("Light       : ");
  Serial.print(lux);
  Serial.println(" lux");

  Serial.print("Soil Raw    : ");
  Serial.println(soilRaw);


  // ==================================================
  // ส่งข้อมูลสำหรับ Python Data Logger
  //
  // รูปแบบ:
  //
  // DATA,temperature,humidity,lux,soilRaw
  //
  // ตัวอย่าง:
  //
  // DATA,27.45,68.20,12540.00,582
  // ==================================================

  Serial.print("DATA,");
  Serial.print(temperature, 2);
  Serial.print(",");
  Serial.print(humidity, 2);
  Serial.print(",");
  Serial.print(lux, 2);
  Serial.print(",");
  Serial.println(soilRaw);


  // ==================================================
  // ส่งข้อมูลไป ESP32 เหมือนเดิม
  // ==================================================

  Serial1.print(temperature, 2);
  Serial1.print(",");
  Serial1.print(humidity, 2);
  Serial1.print(",");
  Serial1.print(lux, 2);
  Serial1.print(",");
  Serial1.println(soilRaw);


  // อ่านทุก 2 วินาที
  delay(2000);
}