// Analytics: สร้างหน้า คำนวณสถิติ และวาดกราฟจาก analytics-data.js
(() => {
  const icon = '<img src="assets/graph.svg" alt="">';
  const page = document.createElement("main");
  page.id = "analytics";
  page.className = "analytics-page";
  page.hidden = true;
  page.innerHTML = `

    <p class="analysis-message" id="analysisMessage" role="status"></p>
    <section class="analysis-card">
      <h2>${icon} SOIL MOISTURE ANALYSIS</h2>
      <div class="analysis-body">
        <div class="analysis-controls" aria-label="ช่วงเวลาวิเคราะห์">
          <button type="button" data-days="1" aria-pressed="true">24 Hours</button>
          <button type="button" data-days="3" aria-pressed="false">3 Days</button>
          <button type="button" data-days="7" aria-pressed="false">7 Days</button>
        </div>
        <div class="analysis-plot"><canvas id="soilAnalysis" role="img" aria-label="กราฟวิเคราะห์ความชื้นดิน"></canvas><div class="analysis-stats" id="soilStats"></div></div>
      </div>
    </section>
    
    <section class="analysis-card">
      <h2>${icon} Environmental Analysis</h2>
      <div class="analysis-body">
        <div class="analysis-controls" aria-label="เซนเซอร์">
          <button type="button" data-metric="temperature" aria-pressed="true">Temperature</button>
          <button type="button" data-metric="humidity" aria-pressed="false">Air Humidity</button>
          <button type="button" data-metric="soilMoisture" aria-pressed="false">Soil Moisture</button>
          <button type="button" data-metric="light" aria-pressed="false">Light</button>
        </div>
        <div class="analysis-plot"><canvas id="environmentAnalysis" role="img" aria-label="กราฟวิเคราะห์เซนเซอร์"></canvas><div class="analysis-stats" id="environmentStats"></div></div>
      </div>
    </section>
    
    <section class="analysis-card">
      <h2>${icon} Automation History</h2>
      <div class="analysis-history"><table><thead><tr><th scope="col">Time</th><th scope="col">Event</th><th scope="col">Device</th></tr></thead><tbody id="automationRows"></tbody></table></div>
    </section>`;

  document.getElementById("dashboardShell").appendChild(page);
  let days = 1,
    metric = "temperature",
    data = null,
    controller = null;
  const find = (id) => document.getElementById(id);
  const dateLabel = (timestamp) =>
    new Date(timestamp).toLocaleString("th-TH", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });

  function stats(id, key) {
    const box = find(id);
    box.replaceChildren();
    if (!data?.readings.length) {
      box.textContent = "ไม่มีข้อมูลในช่วงเวลานี้";
      return;
    }

    const values = data.readings.map((row) => row[key]),
      unit = key === "temperature" ? "°C" : "%";
    const min = values.reduce((a, b) => Math.min(a, b)),
      max = values.reduce((a, b) => Math.max(a, b));
    const lines = [
      "Minimum = " + min.toFixed(1) + unit,
      "Maximum = " + max.toFixed(1) + unit,
      "Average = " +
        (values.reduce((a, b) => a + b, 0) / values.length).toFixed(1) +
        unit,
      "Current = " + values[values.length - 1].toFixed(1) + unit,
      "Updated = " +
        dateLabel(data.readings[data.readings.length - 1].timestamp),
    ];

    if (key === "soilMoisture")
      lines.push(
        "Threshold = " + deviceState.threshold + "%",
        "Pump ON = " +
          data.events.filter(
            (e) => e.device.toLowerCase() === "pump" && e.action === "ON",
          ).length,
      );

    lines.forEach((line) => {
      const p = document.createElement("p");
      p.textContent = line;
      box.appendChild(p);
    });
  }
  
  function plot(id, key) {
    const canvas = find(id),
      ctx = canvas.getContext("2d"),
      w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || page.hidden) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!data?.readings.length) {
      ctx.fillStyle = "#59675e";
      ctx.font = "13px Kanit";
      ctx.fillText("ไม่มีข้อมูลในช่วงเวลานี้", 45, 80);
      return;
    }

    const rows = data.readings,
      left = 45,
      right = w - 20,
      top = 12,
      bottom = h - 32;
    const values = rows.map((r) => r[key]);
    const min =
      key === "temperature"
        ? Math.min(0, Math.floor(Math.min(...values) / 10) * 10)
        : 0;
    // ความชื้นและดินเป็นเปอร์เซ็นต์ 0–100 แต่ค่า Light จากเซนเซอร์
    // อาจเกิน 100 ได้ จึงขยายแกนเพื่อไม่ตัดจุดข้อมูลทิ้ง
    const max =
      key === "temperature"
        ? Math.max(50, Math.ceil(Math.max(...values) / 10) * 10)
        : key === "light"
          ? Math.max(100, Math.ceil(Math.max(...values) / 10) * 10)
          : 100;
    const y = (v) => bottom - ((v - min) / (max - min)) * (bottom - top);
    const start = Date.parse(rows[0].timestamp),
      end = Date.parse(rows[rows.length - 1].timestamp);
    const x = (t) =>
      left + ((Date.parse(t) - start) / (end - start || 1)) * (right - left);

    ctx.strokeStyle = "#8ba293";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(left, top);
    ctx.lineTo(left, bottom);
    ctx.lineTo(right, bottom);
    ctx.stroke();
    ctx.font = "10px Kanit";
    ctx.fillStyle = "#333";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (let i = 1; i <= 5; i++) {
      const value = min + ((max - min) * i) / 5;
      ctx.fillText(
        Math.round(value) + (key === "temperature" ? "°C" : "%"),
        left - 6,
        y(value),
      );
    }

    if (key === "soilMoisture") {
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = "#ff3547";
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(left, y(deviceState.threshold));
      ctx.lineTo(right, y(deviceState.threshold));
      ctx.stroke();
    }

    ctx.setLineDash([]);
    ctx.strokeStyle = "#ffbb00";
    ctx.lineWidth = 2;
    ctx.beginPath();
    rows.forEach((r, i) =>
      i
        ? ctx.lineTo(x(r.timestamp), y(r[key]))
        : ctx.moveTo(x(r.timestamp), y(r[key])),
    );
    
    ctx.stroke();
    if (rows.length === 1) {
      ctx.beginPath();
      ctx.arc(left, y(rows[0][key]), 3, 0, Math.PI * 2);
      ctx.fillStyle = "#f7ca39";
      ctx.fill();
    }

    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillStyle = "#333";
    const ticks = w < 480 ? 4 : 8;
    for (let i = 0; i <= ticks; i++) {
      const t = new Date(start + ((end - start) * i) / ticks);
      const label =
        days === 1
          ? t.toLocaleTimeString("en-GB", {
              hour: "2-digit",
              minute: "2-digit",
            })
          : t.toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit" });
      ctx.fillText(label, left + ((right - left) * i) / ticks, bottom + 10);
    }
  }

  function render() {
    plot("soilAnalysis", "soilMoisture");
    plot("environmentAnalysis", metric);
    stats("soilStats", "soilMoisture");
    stats("environmentStats", metric);
    const tbody = find("automationRows");
    tbody.replaceChildren();
    if (!data?.events.length) {
      const row = tbody.insertRow(),
        cell = row.insertCell();
      cell.colSpan = 3;
      cell.textContent = "ไม่มีประวัติในช่วงเวลานี้";
      return;
    }

    data.events.forEach((event) => {
      const row = tbody.insertRow();
      [
        dateLabel(event.timestamp),
        event.event,
        event.device + " " + event.action,
      ].forEach((text) => {
        row.insertCell().textContent = text;
      });
    });
  }

  async function refresh() {
    controller?.abort();
    controller = new AbortController();
    const active = controller;
    data = null;
    render();
    page.setAttribute("aria-busy", "true");
    find("analysisMessage").textContent = "กำลังโหลดข้อมูล…";
    try {
      const result = await window.AnalyticsData.load(days, active.signal);
      if (active !== controller) return;
      data = result;
      render();
      find("analysisMessage").textContent =
        window.analyticsConfig.mode === "mock"
          ? ""
          : "ข้อมูลจากอุปกรณ์ " + window.analyticsConfig.deviceId;
    } catch (error) {
      if (active !== controller || error.name === "AbortError") return;
      find("analysisMessage").textContent = error.message + " ";
      const retry = document.createElement("button");
      retry.type = "button";
      retry.textContent = "ลองอีกครั้ง";
      retry.addEventListener("click", refresh);
      find("analysisMessage").appendChild(retry);
    } finally {
      if (active === controller) page.setAttribute("aria-busy", "false");
    }
  }
  
  page.querySelectorAll("[data-days]").forEach((button) =>
    button.addEventListener("click", () => {
      days = Number(button.dataset.days);
      page
        .querySelectorAll("[data-days]")
        .forEach((b) => b.setAttribute("aria-pressed", String(b === button)));
      refresh();
    }),
  );

  page.querySelectorAll("[data-metric]").forEach((button) =>
    button.addEventListener("click", () => {
      metric = button.dataset.metric;
      page
        .querySelectorAll("[data-metric]")
        .forEach((b) => b.setAttribute("aria-pressed", String(b === button)));
      render();
    }),
  );
  
  // Router แจ้งเมื่อเปิดหน้า Analytics
  window.addEventListener("routechange", (event) => {
    if (event.detail === "analytics") {
      if (data) render();
      else refresh();
    }
  });
  window.addEventListener("resize", () => {
    if (!page.hidden) render();
  });
  window.addEventListener("fontsready", () => {
    if (!page.hidden) render();
  });
})();
