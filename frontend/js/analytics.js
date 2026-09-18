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
          <button type="button" data-days="1" aria-pressed="true">
            24 Hours
          </button>

          <button type="button" data-days="3" aria-pressed="false">
            3 Days
          </button>

          <button type="button" data-days="7" aria-pressed="false">
            7 Days
          </button>
        </div>

        <div class="analysis-plot">
          <canvas
            id="soilAnalysis"
            role="img"
            aria-label="กราฟวิเคราะห์ความชื้นดิน"
          ></canvas>

          <div class="analysis-stats" id="soilStats"></div>
        </div>

      </div>
    </section>


    <section class="analysis-card">

      <h2>${icon} Environmental Analysis</h2>

      <div class="analysis-body">

        <div class="analysis-controls" aria-label="เซนเซอร์">

          <button
            type="button"
            data-metric="temperature"
            aria-pressed="true"
          >
            Temperature
          </button>

          <button
            type="button"
            data-metric="humidity"
            aria-pressed="false"
          >
            Air Humidity
          </button>

          <button
            type="button"
            data-metric="soilMoisture"
            aria-pressed="false"
          >
            Soil Moisture
          </button>

          <button
            type="button"
            data-metric="light"
            aria-pressed="false"
          >
            Light
          </button>

        </div>

        <div class="analysis-plot">

          <canvas
            id="environmentAnalysis"
            role="img"
            aria-label="กราฟวิเคราะห์เซนเซอร์"
          ></canvas>

          <div class="analysis-stats" id="environmentStats"></div>

        </div>

      </div>
    </section>


    <section class="analysis-card">

      <h2>${icon} Automation History</h2>

      <div class="analysis-history">

        <table>

          <thead>
            <tr>
              <th scope="col">Time</th>
              <th scope="col">Event</th>
              <th scope="col">Device</th>
            </tr>
          </thead>

          <tbody id="automationRows"></tbody>

        </table>

      </div>

    </section>
  `;


  document.getElementById("dashboardShell").appendChild(page);


  let days = 1;
  let metric = "temperature";
  let data = null;
  let controller = null;


  const find = (id) => document.getElementById(id);


  // =========================================================
  // FORMAT DATE
  // =========================================================

  const dateLabel = (timestamp) =>
    new Date(timestamp).toLocaleString("th-TH", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });


  // =========================================================
  // GET UNIT
  // =========================================================

  function getUnit(key) {

    if (key === "temperature") {
      return "°C";
    }

    if (key === "light") {
      return " lux";
    }

    return "%";
  }


  // =========================================================
  // STATISTICS
  // =========================================================

  function stats(id, key) {

    const box = find(id);

    box.replaceChildren();

    if (!data?.readings?.length) {

      box.textContent = "ไม่มีข้อมูลในช่วงเวลานี้";

      return;
    }


    const values = data.readings
      .map((row) => Number(row[key]))
      .filter((value) => Number.isFinite(value));


    if (!values.length) {

      box.textContent = "ไม่มีข้อมูลในช่วงเวลานี้";

      return;
    }


    const unit = getUnit(key);


    const min = Math.min(...values);

    const max = Math.max(...values);

    const average =
      values.reduce((a, b) => a + b, 0) / values.length;

    const current = values[values.length - 1];


    const lines = [

      "Minimum = " +
        min.toFixed(1) +
        unit,

      "Maximum = " +
        max.toFixed(1) +
        unit,

      "Average = " +
        average.toFixed(1) +
        unit,

      "Current = " +
        current.toFixed(1) +
        unit,

      "Updated = " +
        dateLabel(
          data.readings[data.readings.length - 1].timestamp
        ),
    ];


    if (key === "soilMoisture") {

      lines.push(
        "Threshold = " +
          deviceState.threshold +
          "%",

        "Pump ON = " +
          data.events.filter(
            (e) =>
              e.device.toLowerCase() === "pump" &&
              e.action === "ON"
          ).length
      );
    }


    lines.forEach((line) => {

      const p = document.createElement("p");

      p.textContent = line;

      box.appendChild(p);
    });
  }


  // =========================================================
  // GRAPH
  // =========================================================

  function plot(id, key) {

    const canvas = find(id);

    const ctx = canvas.getContext("2d");

    const w = canvas.clientWidth;

    const h = canvas.clientHeight;


    if (!w || page.hidden) {
      return;
    }


    const dpr = window.devicePixelRatio || 1;


    canvas.width = w * dpr;

    canvas.height = h * dpr;


    ctx.setTransform(
      dpr,
      0,
      0,
      dpr,
      0,
      0
    );


    // =======================================================
    // NO DATA
    // =======================================================

    if (!data?.readings?.length) {

      ctx.fillStyle = "#59675e";

      ctx.font = "13px Kanit";

      ctx.fillText(
        "ไม่มีข้อมูลในช่วงเวลานี้",
        45,
        80
      );

      return;
    }


    // =======================================================
    // PREPARE DATA
    // =======================================================

    const rows = data.readings.filter((row) => {

      const value = Number(row[key]);

      const time = Date.parse(row.timestamp);

      return (
        Number.isFinite(value) &&
        Number.isFinite(time)
      );
    });


    if (!rows.length) {

      ctx.fillStyle = "#59675e";

      ctx.font = "13px Kanit";

      ctx.fillText(
        "ไม่มีข้อมูลสำหรับกราฟนี้",
        45,
        80
      );

      return;
    }


    // =======================================================
    // GRAPH AREA
    // =======================================================

    const left = 55;

    const right = w - 20;

    const top = 12;

    const bottom = h - 35;


    const values = rows.map((r) => Number(r[key]));


    // =======================================================
    // Y AXIS RANGE
    // =======================================================

    let min;
    let max;


    if (key === "temperature") {

      // Temperature:
      // ให้แกนเริ่มจาก 0 และอย่างน้อยถึง 50°C

      min = 0;

      max = Math.max(
        50,
        Math.ceil(Math.max(...values) / 10) * 10
      );

    } else if (key === "light") {

      // Light:
      // เริ่ม 0 และขยายตามค่า lux จริง

      min = 0;

      max = Math.max(
        100,
        Math.ceil(Math.max(...values) / 10) * 10
      );

    } else {

      // Humidity / Soil Moisture

      min = 0;

      max = 100;
    }


    // =======================================================
    // Y POSITION
    // =======================================================

    const y = (value) => {

      return (
        bottom -
        ((value - min) / (max - min)) *
          (bottom - top)
      );
    };


    // =======================================================
    // X TIMESTAMP
    // =======================================================

    const start = Date.parse(rows[0].timestamp);

    const end = Date.parse(
      rows[rows.length - 1].timestamp
    );


    const x = (timestamp) => {

      const time = Date.parse(timestamp);

      return (
        left +
        ((time - start) /
          (end - start || 1)) *
          (right - left)
      );
    };


    // =======================================================
    // AXIS
    // =======================================================

    ctx.strokeStyle = "#8ba293";

    ctx.lineWidth = 1;

    ctx.beginPath();

    ctx.moveTo(left, top);

    ctx.lineTo(left, bottom);

    ctx.lineTo(right, bottom);

    ctx.stroke();


    // =======================================================
    // Y AXIS LABEL
    // =======================================================

    ctx.font = "10px Kanit";

    ctx.fillStyle = "#333";

    ctx.textAlign = "right";

    ctx.textBaseline = "middle";


    // 0, 10, 20, 30, 40, 50
    // หรือปรับตาม max จริง

    const yTicks = 5;


    for (let i = 0; i <= yTicks; i++) {

      const value =
        min +
        ((max - min) * i) / yTicks;


      let unit = getUnit(key);


      ctx.fillText(
        Math.round(value) + unit,
        left - 8,
        y(value)
      );
    }


    // =======================================================
    // SOIL MOISTURE THRESHOLD
    // =======================================================

    if (
      key === "soilMoisture" &&
      deviceState?.threshold != null
    ) {

      const threshold =
        Number(deviceState.threshold);


      if (
        threshold >= min &&
        threshold <= max
      ) {

        ctx.setLineDash([3, 3]);

        ctx.strokeStyle = "#ff3547";

        ctx.lineWidth = 0.7;

        ctx.beginPath();

        ctx.moveTo(
          left,
          y(threshold)
        );

        ctx.lineTo(
          right,
          y(threshold)
        );

        ctx.stroke();

        ctx.setLineDash([]);
      }
    }


    // =======================================================
    // SENSOR LINE
    // =======================================================

    ctx.setLineDash([]);

    ctx.strokeStyle = "#ffbb00";

    ctx.lineWidth = 2;

    ctx.beginPath();


    rows.forEach((row, index) => {

      const px = x(row.timestamp);

      const py = y(Number(row[key]));


      if (index === 0) {

        ctx.moveTo(px, py);

      } else {

        ctx.lineTo(px, py);
      }
    });


    ctx.stroke();


    // =======================================================
    // SINGLE DATA POINT
    // =======================================================

    if (rows.length === 1) {

      ctx.beginPath();

      ctx.arc(
        left,
        y(Number(rows[0][key])),
        3,
        0,
        Math.PI * 2
      );

      ctx.fillStyle = "#f7ca39";

      ctx.fill();
    }


        // =======================================================
    // X AXIS LABEL
    // =======================================================

    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillStyle = "#333";
    ctx.font = "10px Kanit";


    // =======================================================
    // 24 HOURS
    // แสดงทุก 10 นาที
    // =======================================================

    if (days === 1) {

      const startTime = start;
      const endTime = end;

      const interval = 10 * 60 * 1000; // 10 นาที

      // ปัดเวลาเริ่มต้นลงให้ตรงหลัก 10 นาที
      const firstTime =
        Math.ceil(startTime / interval) * interval;

      for (
        let time = firstTime;
        time <= endTime;
        time += interval
      ) {

        const date = new Date(time);

        const label =
          date.toLocaleTimeString(
            "en-GB",
            {
              hour: "2-digit",
              minute: "2-digit",
              hour12: false,
            }
          );

        const px = x(
          date.toISOString()
        );

        // ไม่วาด label ถ้าชิดกันเกินไป
        if (
          px < left ||
          px > right
        ) {
          continue;
        }

        ctx.fillText(
          label,
          px,
          bottom + 10
        );
      }


    // =======================================================
    // 3 / 7 DAYS
    // แสดงเฉพาะ DD/MM
    // =======================================================

    } else {

      const oneDay =
        24 * 60 * 60 * 1000;

      // เริ่มจากวันแรกของข้อมูล
      const firstDate =
        new Date(start);

      firstDate.setHours(
        0,
        0,
        0,
        0
      );

      for (
        let time = firstDate.getTime();
        time <= end;
        time += oneDay
      ) {

        const date =
          new Date(time);

        const label =
          date.toLocaleDateString(
            "en-GB",
            {
              day: "2-digit",
              month: "2-digit",
            }
          );

        const px = x(
          date.toISOString()
        );

        if (
          px < left ||
          px > right
        ) {
          continue;
        }

        ctx.fillText(
          label,
          px,
          bottom + 10
        );
      }
    }
  }

  // =========================================================
  // RENDER
  // =========================================================

  function render() {

    plot(
      "soilAnalysis",
      "soilMoisture"
    );

    plot(
      "environmentAnalysis",
      metric
    );


    stats(
      "soilStats",
      "soilMoisture"
    );

    stats(
      "environmentStats",
      metric
    );



    // =======================================================
    // AUTOMATION HISTORY
    // =======================================================

    const tbody = find("automationRows");

    tbody.replaceChildren();


    if (!data?.events?.length) {

      const row = tbody.insertRow();

      const cell = row.insertCell();

      cell.colSpan = 3;

      cell.textContent =
        "ไม่มีประวัติในช่วงเวลานี้";

      return;
    }


    data.events.forEach((event) => {

      const row = tbody.insertRow();


      [
        dateLabel(event.timestamp),

        event.event,

        event.device +
          " " +
          event.action,

      ].forEach((text) => {

        row.insertCell().textContent = text;
      });
    });
  }


  // =========================================================
  // LOAD DATA
  // =========================================================

  async function refresh() {

    controller?.abort();

    controller =
      new AbortController();


    const active = controller;


    data = null;

    render();


    page.setAttribute(
      "aria-busy",
      "true"
    );


    find("analysisMessage").textContent =
      "กำลังโหลดข้อมูล…";


    try {

      const result =
        await window.AnalyticsData.load(
          days,
          active.signal
        );


      if (active !== controller) {
        return;
      }


      data = result;


      render();


      find("analysisMessage").textContent =
        window.analyticsConfig.mode === "mock"
          ? ""
          : "ข้อมูลจากอุปกรณ์ " +
            window.analyticsConfig.deviceId;


    } catch (error) {

      if (
        active !== controller ||
        error.name === "AbortError"
      ) {
        return;
      }


      find("analysisMessage").textContent =
        error.message + " ";


      const retry =
        document.createElement("button");


      retry.type = "button";

      retry.textContent =
        "ลองอีกครั้ง";


      retry.addEventListener(
        "click",
        refresh
      );


      find("analysisMessage")
        .appendChild(retry);


    } finally {

      if (active === controller) {

        page.setAttribute(
          "aria-busy",
          "false"
        );
      }
    }
  }


  // =========================================================
  // DAYS BUTTON
  // =========================================================

  page
    .querySelectorAll("[data-days]")
    .forEach((button) => {

      button.addEventListener(
        "click",
        () => {

          days =
            Number(button.dataset.days);


          page
            .querySelectorAll("[data-days]")
            .forEach((b) => {

              b.setAttribute(
                "aria-pressed",
                String(b === button)
              );
            });


          refresh();
        }
      );
    });


  // =========================================================
  // SENSOR BUTTON
  // =========================================================

  page
    .querySelectorAll("[data-metric]")
    .forEach((button) => {

      button.addEventListener(
        "click",
        () => {

          metric =
            button.dataset.metric;


          page
            .querySelectorAll("[data-metric]")
            .forEach((b) => {

              b.setAttribute(
                "aria-pressed",
                String(b === button)
              );
            });


          render();
        }
      );
    });


  // =========================================================
  // ROUTER
  // =========================================================

  window.addEventListener(
    "routechange",
    (event) => {

      if (
        event.detail === "analytics"
      ) {

        if (data) {

          render();

        } else {

          refresh();
        }
      }
    }
  );


  // =========================================================
  // RESIZE
  // =========================================================

  window.addEventListener(
    "resize",
    () => {

      if (!page.hidden) {

        render();
      }
    }
  );


  // =========================================================
  // FONT READY
  // =========================================================

  window.addEventListener(
    "fontsready",
    () => {

      if (!page.hidden) {

        render();
      }
    }
  );

})();