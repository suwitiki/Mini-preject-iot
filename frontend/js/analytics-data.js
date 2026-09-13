// Opened as a local file there is no Express server to call, so fall back to demo data.
// deviceId is also used by the Dashboard (app.js) for latest readings and settings.
window.analyticsConfig = {
  mode: location.protocol === "file:" ? "mock" : "api",
  baseUrl: "api",
  deviceId: "sunflower-01",
};

window.AnalyticsData = (() => {
  function validate(data) {
    if (!data || !Array.isArray(data.readings) || !Array.isArray(data.events))
      throw new Error("รูปแบบข้อมูลไม่ถูกต้อง");
    const keys = ["temperature", "humidity", "soilMoisture", "light"];
    data.readings.forEach((row) => {
      if (
        !Number.isFinite(Date.parse(row.timestamp)) ||
        keys.some((key) => !Number.isFinite(row[key]))
      )
        throw new Error("ข้อมูลเซนเซอร์ไม่ครบหรือเวลาไม่ถูกต้อง");
    });

    data.events.forEach((row) => {
      if (
        !Number.isFinite(Date.parse(row.timestamp)) ||
        ["event", "device", "action"].some(
          (key) => typeof row[key] !== "string",
        )
      )
        throw new Error("รูปแบบประวัติอุปกรณ์ไม่ถูกต้อง");
    });

    return {
      readings: [...data.readings].sort(
        (a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp),
      ),
      events: [...data.events].sort(
        (a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp),
      ),
    };
  }

  function mock(days) {
    const end = new Date();
    end.setMinutes(0, 0, 0);
    const soil = [72, 65, 32, 27, 23, 18, 15, 94, 82, 70, 15, 56, 94];
    const temp = [36, 33, 16, 17, 19, 20, 24, 26, 28, 30, 24, 27, 30];
    const readings = Array.from({ length: days * 12 + 1 }, (_, i) => ({
      timestamp: new Date(+end - (days * 12 - i) * 7200000).toISOString(),
      temperature: temp[i % 13],
      humidity: 55 + ((i * 7) % 30),
      soilMoisture: soil[i % 13],
      light: 10 + ((i * 9) % 80),
    }));

    const events = Array.from({ length: days }, (_, day) =>
      [
        { event: "Soil < 25%", device: "Pump", action: "ON" },
        { event: "Soil > 25%", device: "Pump", action: "OFF" },
        { event: "Sunshine", device: "Light", action: "ON" },
        { event: "Sunshine – 30 minutes", device: "Light", action: "OFF" },
      ].map((row, i) => ({
        ...row,
        timestamp: new Date(
          +end - day * 86400000 - (4 - i) * 1800000,
        ).toISOString(),
      })),
    ).flat();
    return validate({ readings, events });
  }

  async function load(days, signal) {
    if (![1, 3, 7].includes(days)) throw new Error("ช่วงเวลาไม่ถูกต้อง");
    const config = window.analyticsConfig;
    if (config.mode === "mock") return mock(days);
    const url = new URL(
      config.baseUrl.replace(/\/$/, "") + "/analytics",
      location.href,
    );
    
    url.search = new URLSearchParams({ deviceId: config.deviceId, days });
    const response = await fetch(url, {
      signal,
      headers: { Accept: "application/json" },
    });
    if (!response.ok)
      throw new Error("โหลดข้อมูลไม่สำเร็จ (HTTP " + response.status + ")");
    return validate(await response.json());
  }
  return { load };
})();
