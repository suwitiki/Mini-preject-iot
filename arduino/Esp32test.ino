#include <TFT_eSPI.h>
#include <TFT_eTouch.h>
#include <SPI.h>

// =====================================================
// TFT
// =====================================================

TFT_eSPI tft = TFT_eSPI();

// =====================================================
// TOUCH
// =====================================================

#define TOUCH_SCK  25
#define TOUCH_MISO 39
#define TOUCH_MOSI 32
#define TOUCH_CS   33
#define TOUCH_IRQ  36

SPIClass touchSPI(HSPI);

TFT_eTouch<TFT_eSPI> touch(
  tft,
  TOUCH_CS,
  TOUCH_IRQ,
  touchSPI
);

// =====================================================
// SENSOR DATA
// =====================================================

float temperature = 0.0;
float humidity = 0.0;
float lux = 0.0;
int soil = 0;

String receivedData = "";

// =====================================================
// PAGE
// =====================================================

int currentPage = 0;

unsigned long lastPageChange = 0;
const unsigned long pageInterval = 5000; // 5 วินาที
// 0 = HOME
// 1 = TEMPERATURE
// 2 = HUMIDITY
// 3 = LIGHT
// 4 = SOIL

// =====================================================
// TOUCH DELAY
// =====================================================

unsigned long lastTouch = 0;

const unsigned long touchDelay = 500;

// =====================================================
// SETUP
// =====================================================

void setup()
{
  // ---------------------------------------------------
  // UART
  // ---------------------------------------------------

  Serial.begin(115200);

  delay(1000);

  // ---------------------------------------------------
  // TFT
  // ---------------------------------------------------

  tft.init();

  tft.setRotation(1);

  // Backlight
  pinMode(21, OUTPUT);
  digitalWrite(21, HIGH);

  // ---------------------------------------------------
  // TOUCH SPI
  // ---------------------------------------------------

  touchSPI.begin(
    TOUCH_SCK,
    TOUCH_MISO,
    TOUCH_MOSI,
    TOUCH_CS
  );

  touch.init();

  // ---------------------------------------------------
  // หน้าแรก
  // ---------------------------------------------------

  drawPage();

  Serial.println();
  Serial.println("==============================");
  Serial.println("     SMART FARM ESP32");
  Serial.println("==============================");
  Serial.println("Waiting for UNO Q...");
}


// =====================================================
// LOOP
// =====================================================

void loop()
{
  receiveSensorData();
  checkTouch();
  autoSlide();
}


// =====================================================
// RECEIVE DATA FROM UNO Q
// =====================================================

void receiveSensorData()
{
  if (Serial.available())
  {
    receivedData = Serial.readStringUntil('\n');

    receivedData.trim();

    Serial.print("Received: ");
    Serial.println(receivedData);

    // -------------------------------------------------
    // หา comma
    // -------------------------------------------------

    int p1 = receivedData.indexOf(',');

    int p2 = receivedData.indexOf(
      ',',
      p1 + 1
    );

    int p3 = receivedData.indexOf(
      ',',
      p2 + 1
    );

    // -------------------------------------------------
    // ตรวจสอบข้อมูล
    // -------------------------------------------------

    if (
      p1 > 0 &&
      p2 > p1 &&
      p3 > p2
    )
    {
      // Temperature
      temperature =
        receivedData
        .substring(0, p1)
        .toFloat();

      // Humidity
      humidity =
        receivedData
        .substring(p1 + 1, p2)
        .toFloat();

      // Light
      lux =
        receivedData
        .substring(p2 + 1, p3)
        .toFloat();

      // Soil
      soil =
        receivedData
        .substring(p3 + 1)
        .toInt();

      // ------------------------------------------------
      // Serial Monitor
      // ------------------------------------------------

      Serial.println("-------------------------");

      Serial.print("Temperature : ");
      Serial.print(temperature);
      Serial.println(" C");

      Serial.print("Humidity    : ");
      Serial.print(humidity);
      Serial.println(" %");

      Serial.print("Light       : ");
      Serial.print(lux);
      Serial.println(" lux");

      Serial.print("Soil        : ");
      Serial.println(soil);

      Serial.println("-------------------------");

      // ------------------------------------------------
      // Update Screen
      // ------------------------------------------------

      drawPage();
    }
  }
}


// =====================================================
// TOUCH
// =====================================================

void checkTouch()
{
  uint16_t x = 0;
  uint16_t y = 0;
  uint16_t z1 = 0;
  uint16_t z2 = 0;
  uint16_t rz = 0;

  if (!touch.getRaw(x, y, z1, z2, rz))
    return;

  if (millis() - lastTouch < touchDelay)
    return;

  Serial.print("Touch X = ");
  Serial.print(x);
  Serial.print("  Y = ");
  Serial.println(y);

  // =========================
  // กดขวา → หน้าเพิ่ม
  // 0 → 1 → 2 → 3 → 4
  // =========================
  if (y > 1800)
  {
    currentPage++;

    if (currentPage > 4)
      currentPage = 0;
  }

  // =========================
  // กดซ้าย → หน้าลด
  // 4 → 3 → 2 → 1 → 0
  // =========================
  else
  {
    currentPage--;

    if (currentPage < 0)
      currentPage = 4;
  }

  drawPage();

  // รีเซ็ตเวลา Auto Slide
  lastPageChange = millis();

  lastTouch = millis();
}

void autoSlide()
{
  if (millis() - lastPageChange >= pageInterval)
  {
    currentPage++;

    if (currentPage > 4)
      currentPage = 0;

    drawPage();

    lastPageChange = millis();
  }
}

// =====================================================
// MAIN PAGE
// =====================================================

void drawPage()
{
  tft.fillScreen(TFT_BLACK);

  // Header
  drawHeader();

  // ---------------------------------------------------
  // PAGE
  // ---------------------------------------------------

  if (currentPage == 0)
  {
    drawHome();
  }

  else if (currentPage == 1)
  {
    drawTemperature();
  }

  else if (currentPage == 2)
  {
    drawHumidity();
  }

  else if (currentPage == 3)
  {
    drawLight();
  }

  else if (currentPage == 4)
  {
    drawSoil();
  }

  // ---------------------------------------------------
  // Navigation
  // ---------------------------------------------------

  drawNavigation();
}


// =====================================================
// HEADER
// =====================================================

void drawHeader()
{
  tft.setTextColor(
    TFT_GREEN,
    TFT_BLACK
  );

  tft.setTextSize(2);

  tft.setCursor(10, 8);

  tft.println("SMART FARM");

  tft.drawLine(
    0,
    32,
    319,
    32,
    TFT_DARKGREY
  );
}


// =====================================================
// HOME
// =====================================================

void drawHome()
{

  drawHomeIcon(160, 70);
  // -------------------------------
  // SMART GARDEN
  // -------------------------------

  tft.setTextColor(
    TFT_GREEN,
    TFT_BLACK
  );

  tft.setTextSize(3);

  tft.setCursor(125, 120);

  tft.println("HOME");

  tft.setCursor(112, 155);

  tft.println("STATUS");

  // -------------------------------
  // Subtitle
  // -------------------------------

  tft.setTextColor(
    TFT_LIGHTGREY,
    TFT_BLACK
  );

  tft.setTextSize(1);

  tft.setCursor(115, 195);

  tft.println("PLANT MONITORING");
}

// =====================================================
// TEMPERATURE PAGE
// =====================================================

void drawTemperature()
{
  drawThermometerIcon(
    160,
    65
  );

  tft.setTextColor(
    TFT_YELLOW,
    TFT_BLACK
  );

  tft.setTextSize(2);

  tft.setCursor(93, 110);

  tft.println("TEMPERATURE");

  tft.setTextSize(4);

  tft.setCursor(120, 145);

  tft.print(temperature, 1);

  tft.setTextSize(2);

  tft.print(" C");
}


// =====================================================
// HUMIDITY PAGE
// =====================================================

void drawHumidity()
{
  drawDropIcon(
    160,
    62
  );

  tft.setTextColor(
    TFT_CYAN,
    TFT_BLACK
  );

  tft.setTextSize(2);

  tft.setCursor(110, 110);

  tft.println("HUMIDITY");

  tft.setTextSize(4);

  tft.setCursor(120, 145);

  tft.print(humidity, 1);

  tft.setTextSize(2);

  tft.print(" %");
}


// =====================================================
// LIGHT PAGE
// =====================================================

void drawLight()
{
  drawSunIcon(
    160,
    70
  );

  tft.setTextColor(
    TFT_ORANGE,
    TFT_BLACK
  );

  tft.setTextSize(2);

  tft.setCursor(135, 110);

  tft.println("LIGHT");

  tft.setTextSize(4);

  tft.setCursor(120, 145);

  tft.print(lux, 0);

  tft.setTextSize(2);

  tft.print(" lux");
}


// =====================================================
// SOIL PAGE
// =====================================================

void drawSoil()
{
  drawPlantIcon(
    160,
    60
  );

  tft.setTextColor(
    TFT_GREEN,
    TFT_BLACK
  );

  tft.setTextSize(2);

  tft.setCursor(130, 110);

  tft.println("SOIL");

  tft.setTextSize(4);

  tft.setCursor(120, 145);

  tft.println(soil);

}

// =====================================================
// NAVIGATION
// =====================================================

void drawNavigation()
{
  tft.setTextSize(2);

  tft.setTextColor(
    TFT_WHITE,
    TFT_BLACK
  );

  // -----------------------------------------------
  // LEFT
  // -----------------------------------------------

  tft.setCursor(10, 215);

  tft.print("<");

  // -----------------------------------------------
  // PAGE
  // -----------------------------------------------

  tft.setCursor(145, 215);

  tft.print(currentPage);

  tft.print("/4");

  // -----------------------------------------------
  // RIGHT
  // -----------------------------------------------

  tft.setCursor(300, 215);

  tft.print(">");
}


// =====================================================
// THERMOMETER ICON
// =====================================================

void drawThermometerIcon(
  int cx,
  int cy
)
{
  tft.drawRoundRect(
    cx - 5,
    cy - 18,
    10,
    32,
    5,
    TFT_YELLOW
  );

  tft.fillCircle(
    cx,
    cy + 18,
    9,
    TFT_YELLOW
  );

  tft.fillCircle(
    cx,
    cy + 18,
    5,
    TFT_RED
  );

  tft.drawLine(
    cx,
    cy - 10,
    cx,
    cy + 12,
    TFT_RED
  );
}


// =====================================================
// WATER DROP ICON
// =====================================================

void drawDropIcon(
  int cx,
  int cy
)
{
  // Drop outline
  tft.drawCircle(
    cx,
    cy + 8,
    14,
    TFT_CYAN
  );

  tft.fillTriangle(
    cx,
    cy - 20,
    cx - 14,
    cy + 5,
    cx + 14,
    cy + 5,
    TFT_CYAN
  );

  tft.fillCircle(
    cx,
    cy + 8,
    8,
    TFT_BLUE
  );
}


// =====================================================
// SUN ICON
// =====================================================

void drawSunIcon(
  int cx,
  int cy
)
{
  // Center
  tft.fillCircle(
    cx,
    cy,
    14,
    TFT_ORANGE
  );

  // Rays
  tft.drawLine(
    cx,
    cy - 28,
    cx,
    cy - 18,
    TFT_ORANGE
  );

  tft.drawLine(
    cx,
    cy + 18,
    cx,
    cy + 28,
    TFT_ORANGE
  );

  tft.drawLine(
    cx - 28,
    cy,
    cx - 18,
    cy,
    TFT_ORANGE
  );

  tft.drawLine(
    cx + 18,
    cy,
    cx + 28,
    cy,
    TFT_ORANGE
  );

  tft.drawLine(
    cx - 20,
    cy - 20,
    cx - 13,
    cy - 13,
    TFT_ORANGE
  );

  tft.drawLine(
    cx + 13,
    cy - 13,
    cx + 20,
    cy - 20,
    TFT_ORANGE
  );

  tft.drawLine(
    cx - 20,
    cy + 20,
    cx - 13,
    cy + 13,
    TFT_ORANGE
  );

  tft.drawLine(
    cx + 13,
    cy + 13,
    cx + 20,
    cy + 20,
    TFT_ORANGE
  );
}


// =====================================================
// PLANT ICON
// =====================================================

void drawPlantIcon(
  int cx,
  int cy
)
{
  // Stem
  tft.drawLine(
    cx,
    cy - 5,
    cx,
    cy + 25,
    TFT_GREEN
  );

  // Left leaf
  tft.fillCircle(
    cx - 10,
    cy,
    9,
    TFT_GREEN
  );

  // Right leaf
  tft.fillCircle(
    cx + 10,
    cy - 8,
    9,
    TFT_GREEN
  );

  // Pot
  tft.drawRect(
    cx - 15,
    cy + 25,
    30,
    12,
    TFT_BROWN
  );

  // Soil
  tft.fillRect(
    cx - 15,
    cy + 25,
    30,
    5,
    TFT_BROWN
  );
}


// =====================================================
// HOME ICON
// =====================================================

void drawHomeIcon(
  int cx,
  int cy
)
{
  // Roof
  tft.fillTriangle(
    cx,
    cy - 20,
    cx - 25,
    cy + 2,
    cx + 25,
    cy + 2,
    TFT_GREEN
  );

  // House
  tft.fillRect(
    cx - 18,
    cy + 2,
    36,
    25,
    TFT_GREEN
  );

  // Door
  tft.fillRect(
    cx - 5,
    cy + 12,
    10,
    15,
    TFT_BLACK
  );
}