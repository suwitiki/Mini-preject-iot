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

        <div class="analysis-controls" data-card="soil" aria-label="ช่วงเวลาวิเคราะห์ความชื้นดิน">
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

      <h2>${icon} TEMPERATURE ANALYSIS</h2>

      <div class="analysis-body">

        <div class="analysis-controls" data-card="temp" aria-label="ช่วงเวลาวิเคราะห์อุณหภูมิ">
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
            id="temperatureAnalysis"
            role="img"
            aria-label="กราฟวิเคราะห์อุณหภูมิ"
          ></canvas>

          <div class="analysis-stats" id="temperatureStats"></div>

        </div>

      </div>
    </section>
  `;


  document.getElementById("dashboardShell").appendChild(page);


  // แต่ละการ์ดเลือกช่วงเวลาและโหลดข้อมูลของตัวเอง
  const cards = {
    soil: {
      key: "soilMoisture",
      canvas: "soilAnalysis",
      stats: "soilStats",
      days: 1,
      data: null,
      controller: null,
    },
    temp: {
      key: "temperature",
      canvas: "temperatureAnalysis",
      stats: "temperatureStats",
      days: 1,
      data: null,
      controller: null,
    },
  };


  const find = (id) => document.getElementById(id);

  const FAN_ON_C = 35; // พัดลมเปิดเมื่ออุณหภูมิเกินค่านี้ (°C)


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

  function stats(card) {

    const { data, key } = card;

    const box = find(card.stats);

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


    // เงื่อนไขเปิดอุปกรณ์: ปั๊มน้ำใช้ค่า threshold ที่ตั้งในหน้า Devices · พัดลมเปิดเมื่อร้อนกว่า FAN_ON_C
    if (key === "soilMoisture") {

      lines.push("Pump ON = < " + deviceState.threshold + "%");
    }

    if (key === "temperature") {

      lines.push("Fan ON = > " + FAN_ON_C + "°C");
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

  function plot(card) {

    const { data, days, key } = card;

    const canvas = find(card.canvas);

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
    // SENSOR LINE
    // =======================================================

    ctx.setLineDash([]);

    // เส้น + พื้นไล่สีใต้เส้น: Soil Moisture สีฟ้า, อุณหภูมิสีส้ม
    const rgb =
      key === "soilMoisture" ? "30, 136, 229" : "251, 140, 0";

    const color = `rgb(${rgb})`;

    const tracePath = () => {

      ctx.beginPath();

      rows.forEach((row, index) => {

        const px = x(row.timestamp);

        const py = y(Number(row[key]));

        if (index === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
    };


    tracePath();


    const fill = ctx.createLinearGradient(0, top, 0, bottom);

    fill.addColorStop(0, `rgba(${rgb}, 0.25)`);

    fill.addColorStop(1, `rgba(${rgb}, 0)`);

    ctx.save();

    ctx.lineTo(x(rows[rows.length - 1].timestamp), bottom);

    ctx.lineTo(x(rows[0].timestamp), bottom);

    ctx.closePath();

    ctx.fillStyle = fill;

    ctx.fill();

    ctx.restore();

    // วาดเส้นใหม่อีกรอบ (path เดิมถูกปิดเป็นพื้นที่ไปแล้ว)
    tracePath();


    ctx.strokeStyle = color;

    ctx.lineWidth = 2;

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

      ctx.fillStyle = color;

      ctx.fill();
    }


        // =======================================================
    // X AXIS LABEL
    // =======================================================

    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillStyle = "#333";
    ctx.font = "10px Kanit";


    // ระยะห่างขั้นต่ำระหว่าง label (px) กันตัวหนังสือทับกัน
    const minLabelGap = 50;

    const pxPerMs =
      (right - left) / (end - start || 1);

    // offset ของ timezone เครื่อง เพื่อให้ปัดตรงหลักเวลาท้องถิ่น
    const tzOffset =
      new Date(start).getTimezoneOffset() * 60 * 1000;


    // =======================================================
    // 24 HOURS
    // เลือกช่วง label อัตโนมัติตามความกว้างกราฟ
    // =======================================================

    if (days === 1) {

      const startTime = start;
      const endTime = end;

      const minute = 60 * 1000;

      const steps = [
        10, 15, 30, 60, 120, 180, 360, 720,
      ].map((m) => m * minute);

      const interval =
        steps.find((s) => s * pxPerMs >= minLabelGap) ||
        steps[steps.length - 1];

      // ปัดเวลาเริ่มต้นขึ้นให้ตรงหลักของ interval (เวลาท้องถิ่น)
      const firstTime =
        Math.ceil((startTime - tzOffset) / interval) *
          interval +
        tzOffset;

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

      const dayMs =
        24 * 60 * 60 * 1000;

      // ข้ามวันถ้าจอแคบจน label ชนกัน
      const oneDay =
        Math.max(
          1,
          Math.ceil(minLabelGap / (dayMs * pxPerMs))
        ) * dayMs;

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

  function render(card) {

    plot(card);

    stats(card);
  }


  const renderAll = () =>
    Object.values(cards).forEach(render);


  // =========================================================
  // LOAD DATA
  // =========================================================

  async function refresh(card) {

    card.controller?.abort();

    card.controller =
      new AbortController();


    const active = card.controller;


    card.data = null;

    render(card);


    page.setAttribute(
      "aria-busy",
      "true"
    );


    find("analysisMessage").textContent =
      "กำลังโหลดข้อมูล…";


    try {

      const result =
        await window.AnalyticsData.load(
          card.days,
          active.signal
        );


      if (active !== card.controller) {
        return;
      }


      card.data = result;


      render(card);


      find("analysisMessage").textContent =
        window.analyticsConfig.mode === "mock"
          ? ""
          : "ข้อมูลจากอุปกรณ์ " +
            window.analyticsConfig.deviceId;


    } catch (error) {

      if (
        active !== card.controller ||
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
        () => refresh(card)
      );


      find("analysisMessage")
        .appendChild(retry);


    } finally {

      if (active === card.controller) {

        page.setAttribute(
          "aria-busy",
          "false"
        );
      }
    }
  }


  // =========================================================
  // DAYS BUTTON (แยกตามการ์ด)
  // =========================================================

  page
    .querySelectorAll("[data-card]")
    .forEach((group) => {

      const card = cards[group.dataset.card];

      const buttons =
        group.querySelectorAll("[data-days]");


      buttons.forEach((button) => {

        button.addEventListener(
          "click",
          () => {

            card.days =
              Number(button.dataset.days);


            buttons.forEach((b) => {

              b.setAttribute(
                "aria-pressed",
                String(b === button)
              );
            });


            refresh(card);
          }
        );
      });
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

        Object.values(cards).forEach((card) => {

          if (card.data) {

            render(card);

          } else {

            refresh(card);
          }
        });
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

        renderAll();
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

        renderAll();
      }
    }
  );

})();