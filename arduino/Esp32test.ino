#include <TFT_eSPI.h>
#include <TFT_eTouch.h>
#include <SPI.h>

// ====================================================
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

// ค่าจากฐานข้อมูล (bridge.py -> UNO Q -> Serial)
// -1 = ยังไม่มีข้อมูล (จอแสดง --)

float temperature = -1;
float soil = -1;
float height = -1;
int day = -1;

String receivedData = "";

// =====================================================
// PAGE
// =====================================================

int currentPage = 0;

unsigned long lastPageChange = 0;
const unsigned long pageInterval = 5000; // 5 วินาที
// 0 = HOME
// 1 = TEMPERATURE
// 2 = SOIL
// 3 = HEIGHT
// 4 = DAY

const int LAST_PAGE = 4;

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

  // readStringUntil ไม่ค้างรอนาน (จอ / ปุ่มสัมผัสยังลื่น)
  Serial.setTimeout(100);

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
//
// รูปแบบ (Arduinounoqtest.ino ส่งทุก 10 วินาที):
//
// SCREEN,temperature,soil,height,day
//
// ตัวอย่าง:
//
// SCREEN,24.83,87.00,5.50,3
//
// บรรทัดอื่นจาก UNO Q (ข้อความ debug) ไม่สนใจ
//
// =====================================================

void receiveSensorData()
{
  if (Serial.available())
  {
    receivedData = Serial.readStringUntil('\n');

    receivedData.trim();

    if (!receivedData.startsWith("SCREEN,"))
      return;

    Serial.print("Received: ");
    Serial.println(receivedData);

    // -------------------------------------------------
    // หา comma (หลัง SCREEN,)
    // -------------------------------------------------

    int p0 = receivedData.indexOf(',');

    int p1 = receivedData.indexOf(
      ',',
      p0 + 1
    );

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
      p1 > p0 &&
      p2 > p1 &&
      p3 > p2
    )
    {
      // Temperature
      temperature =
        receivedData
        .substring(p0 + 1, p1)
        .toFloat();

      // Soil
      soil =
        receivedData
        .substring(p1 + 1, p2)
        .toFloat();

      // Height
      height =
        receivedData
        .substring(p2 + 1, p3)
        .toFloat();

      // Day
      day =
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

      Serial.print("Soil        : ");
      Serial.print(soil);
      Serial.println(" %");

      Serial.print("Height      : ");
      Serial.print(height);
      Serial.println(" cm");

      Serial.print("Day         : ");
      Serial.println(day);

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

    if (currentPage > LAST_PAGE)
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
      currentPage = LAST_PAGE;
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

    if (currentPage > LAST_PAGE)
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
    drawSoil();
  }

  else if (currentPage == 3)
  {
    drawHeight();
  }

  else if (currentPage == 4)
  {
    drawDay();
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

  drawValue(temperature, 1, " C");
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

  drawValue(soil, 0, " %");
}


// =====================================================
// HEIGHT PAGE
// =====================================================

void drawHeight()
{
  drawRulerIcon(
    160,
    65
  );

  tft.setTextColor(
    TFT_CYAN,
    TFT_BLACK
  );

  tft.setTextSize(2);

  tft.setCursor(125, 110);

  tft.println("HEIGHT");

  drawValue(height, 1, " cm");
}


// =====================================================
// DAY PAGE
// =====================================================

void drawDay()
{
  drawCalendarIcon(
    160,
    65
  );

  tft.setTextColor(
    TFT_ORANGE,
    TFT_BLACK
  );

  tft.setTextSize(2);

  tft.setCursor(142, 110);

  tft.println("DAY");

  tft.setTextSize(4);

  tft.setCursor(135, 145);

  if (day < 0)
  {
    tft.print("--");
  }
  else
  {
    tft.print(day);
  }
}


// =====================================================
// VALUE (ตัวเลขใหญ่ + หน่วย · -1 = ยังไม่มีข้อมูล)
// =====================================================

void drawValue(
  float value,
  int decimals,
  const char* unit
)
{
  tft.setTextSize(4);

  tft.setCursor(120, 145);

  if (value < 0)
  {
    tft.print("--");
    return;
  }

  tft.print(value, decimals);

  tft.setTextSize(2);

  tft.print(unit);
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

  tft.print("/");

  tft.print(LAST_PAGE);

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
// RULER ICON
// =====================================================

void drawRulerIcon(
  int cx,
  int cy
)
{
  // Body
  tft.drawRect(
    cx - 8,
    cy - 22,
    16,
    44,
    TFT_CYAN
  );

  // Marks (ยาวสลับสั้น)
  for (int i = 0; i < 5; i++)
  {
    int y = cy - 16 + i * 8;

    tft.drawLine(
      cx - 8,
      y,
      cx - (i % 2 == 0 ? 0 : 3),
      y,
      TFT_CYAN
    );
  }
}


// =====================================================
// CALENDAR ICON
// =====================================================

void drawCalendarIcon(
  int cx,
  int cy
)
{
  // Page
  tft.drawRect(
    cx - 18,
    cy - 16,
    36,
    34,
    TFT_ORANGE
  );

  // Top bar
  tft.fillRect(
    cx - 18,
    cy - 16,
    36,
    9,
    TFT_ORANGE
  );

  // Rings
  tft.fillRect(cx - 10, cy - 21, 3, 7, TFT_ORANGE);
  tft.fillRect(cx + 7, cy - 21, 3, 7, TFT_ORANGE);

  // Days
  for (int r = 0; r < 2; r++)
  {
    for (int c = 0; c < 3; c++)
    {
      tft.fillRect(
        cx - 12 + c * 10,
        cy - 2 + r * 9,
        5,
        5,
        TFT_ORANGE
      );
    }
  }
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