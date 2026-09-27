// Plant Height: กราฟความสูงและภาพที่แคปไว้ (หน้า Analytics) + ตั้งค่าไม้บรรทัดบนภาพ LIVE CAMERA (หน้า Home)
// ข้อมูลมาจาก vision/height_service.py ผ่าน api/vision/ (ต้องรัน start-camera.cmd และ start-height.cmd)
(() => {
  const BASE = "api/vision/";
  const icon = '<img src="assets/graph.svg" alt="">';
  const page = document.getElementById("analytics");
  const card = document.createElement("div");
  card.innerHTML = `
    <section class="analysis-card">
      <h2>${icon} PLANT HEIGHT</h2>
      <div class="analysis-body">
        <label class="height-plant">Plant ID <select id="heightPlant">
          <option value="">ภาพจากกล้องทั้งหมด (ตามช่วงเวลา)</option>
        </select></label>
        <div class="analysis-controls" id="heightRange" aria-label="ช่วงเวลาความสูง">
          <button type="button" data-height-days="1" aria-pressed="false">24 Hours</button>
          <button type="button" data-height-days="7" aria-pressed="true">7 Days</button>
          <button type="button" data-height-days="30" aria-pressed="false">30 Days</button>
        </div>
        <div class="analysis-plot"><canvas id="heightChart" role="img" aria-label="กราฟความสูงย้อนหลัง"></canvas><div class="analysis-stats" id="heightStats"></div></div>
        <div class="height-actions">
          <h3 class="height-label">📷 ประวัติการแคปภาพ</h3>
          <span class="height-note" id="heightNote" role="status"></span>
        </div>
        <div class="height-gallery" id="heightGallery"></div>
      </div>
    </section>
    </section>`;
  page.append(...card.children);

  // ตั้งค่าอยู่ใต้ LIVE CAMERA หน้า Home: คลิกจุดบนภาพสดตัวเดียวกัน ไม่เปิดภาพซ้ำ
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "height-toggle";
  toggle.id = "heightSetupToggle";
  toggle.setAttribute("aria-expanded", "false");
  toggle.setAttribute("aria-controls", "heightSetup");
  toggle.textContent = "📏 ตั้งค่าวัดความสูง";
  document.querySelector(".camera-row .panel-title").appendChild(toggle);
  const cameraBody = document.querySelector(".camera-row .camera-body");
  cameraBody.insertAdjacentHTML("beforeend", '<svg id="heightMarks" aria-hidden="true" preserveAspectRatio="xMidYMid slice"></svg>');
  const setupPanel = document.createElement("section");
  setupPanel.className = "panel height-setup-panel";
  setupPanel.id = "heightSetup";
  setupPanel.hidden = true;
  setupPanel.innerHTML = `
    <h2 class="panel-title">${icon}HEIGHT SETUP<button type="button" class="ai-button title-button camera-power" id="heightCameraPower"></button></h2>
    <p class="height-live" id="heightLive" role="status">กำลังเชื่อมต่อ…</p>
    <div class="height-tools">
      <div>
        <p class="height-step">1. สิ่งที่วัด</p>
        <div class="analysis-controls" aria-label="สิ่งที่วัด">
          <button type="button" data-height-mode="box" aria-pressed="true">กล่อง / สิ่งของ</button>
          <button type="button" data-height-mode="plant" aria-pressed="false">ต้นอ่อน (สีเขียว)</button>
        </div>
        <button type="button" class="height-button" id="heightBackground">ถ่ายฉากเปล่า (เอาวัตถุออกก่อน)</button>
      </div>
      <div>
        <p class="height-step">2. สเกล: ใส่ความสูงจริงของวัตถุที่กล้องเห็นตอนนี้</p>
        <label class="height-field">สูงจริง <input id="heightRealCm" type="number" min="0.1" max="200" step="0.1" placeholder="12.5"> ซม.</label>
        <div class="height-row">
          <button type="button" class="height-button" id="heightCalibrate">ปรับเทียบ</button>
          <button type="button" class="height-button secondary" id="heightSamplesClear">ล้างค่าจริง</button>
        </div>
        <p class="height-hint" id="heightSamples"></p>
        <details class="height-more">
          <summary>หรือใช้ไม้บรรทัดจริงในภาพ</summary>
          <label class="height-field">ระยะระหว่าง 2 จุด <input id="heightRulerCm" type="number" min="0.1" max="200" step="0.1" value="10"> ซม.</label>
          <button type="button" class="height-button" data-height-tool="ruler">เลือก 2 จุดบนไม้บรรทัด</button>
        </details>
      </div>
      <div>
        <p class="height-step">3. เส้นฐาน = ผิวโต๊ะ / ผิวดิน</p>
        <button type="button" class="height-button" data-height-tool="baseline">คลิกเส้นฐาน</button>
        <p class="height-step">4. กรอบวัด (ไม่บังคับ)</p>
        <div class="height-row">
          <button type="button" class="height-button" data-height-tool="roi">เลือกกรอบ</button>
          <button type="button" class="height-button secondary" id="heightRoiClear">ใช้ทั้งภาพ</button>
        </div>
        <p class="height-step">5. เป้าหมายความสูงของต้นไม้</p>
        <label class="height-field">ตั้งเป้า <input id="heightTargetCm" type="number" min="0" max="200" step="0.5" placeholder="0"> ซม.</label>
        <div class="height-progress" id="heightTargetBar" hidden><span></span></div>
        <p class="height-hint" id="heightTargetNote"></p>
      </div>
      <div>
        <p class="height-step">6. แคปอัตโนมัติ</p>
        <label class="height-field">ทุก <select id="heightInterval">
          <option value="0">ปิด</option><option value="15">15 นาที</option><option value="30">30 นาที</option>
          <option value="60">1 ชั่วโมง</option><option value="180">3 ชั่วโมง</option><option value="360">6 ชั่วโมง</option><option value="1440">1 วัน</option>
        </select></label>
        <button type="button" class="height-button" id="heightCaptureHome">📷 แคปภาพ + วัดตอนนี้</button>
        <p class="height-step">7. ปิด webcam อัตโนมัติ</p>
        <label class="height-field">หลังเปิด <input id="heightCameraOff" type="number" min="0" max="10080" step="1" placeholder="0"> นาที</label>
        <p class="height-hint">ใส่ 0 = ไม่ปิดเอง · สูงสุด 10080 นาที (7 วัน)</p>
        <p class="height-hint" id="heightCameraOffAt"></p>
      </div>
    </div>`;
  document.querySelector(".camera-row").after(setupPanel);

  const find = (id) => document.getElementById(id);
  const stream = find("cameraPreview"),
    marks = find("heightMarks");
  let days = 7,
    plantId = null, // id = ต้นรอบนั้นจากตาราง plant_growth · "" = ประวัติจากกล้อง (heights.csv) · null = ยังไม่ได้เลือก (ใช้ต้นรอบนี้)
    rows = null,
    status = null,
    tool = null,
    points = [],
    pollTimer = null;

  async function call(path, body) {
    let response;
    try {
      response = await fetch(BASE + path, body === undefined ? {} : {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    } catch {
      throw new Error("ต่อโปรแกรมวัดความสูงไม่ได้");
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok)
      throw new Error(
        data.error || (response.status >= 502 ? "ยังไม่ได้เปิด start-height.cmd" : "HTTP " + response.status),
      );
    return data;
  }

  const cmText = (cm) => Number(cm).toFixed(1).replace(/\.0$/, "");

  const timeLabel = (timestamp) =>
    new Date(timestamp).toLocaleString("th-TH", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });

  // ---------- กราฟ + สถิติ + ภาพ ----------
  function plot() {
    const canvas = find("heightChart"),
      ctx = canvas.getContext("2d"),
      w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || page.hidden) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const points = (rows || []).filter((r) => r.heightCm !== null);
    if (!points.length) {
      ctx.fillStyle = "#59675e";
      ctx.font = "13px Kanit";
      ctx.fillText(rows ? "ยังไม่มีข้อมูลความสูงในช่วงเวลานี้" : "กำลังโหลด…", 45, 80);
      return;
    }

    const left = 45,
      right = w - 20,
      top = 12,
      bottom = h - 32;
    // เป้าหมายต้องอยู่ในกราฟด้วย ไม่งั้นเส้นเป้าหมายจะหลุดขอบบนตอนต้นยังเตี้ย
    const target = status?.config?.target_cm || 0;
    const max = Math.max(5, Math.ceil(Math.max(target, ...points.map((r) => r.heightCm)) / 5) * 5);
    const y = (v) => bottom - (v / max) * (bottom - top);
    // ต้นที่เลือก: แกน X = อายุต้น (Day 1 เริ่มที่ 0, เวลาในวันเลื่อนไปทางขวา) · กล้อง: แกน X = เวลา N วันล่าสุด
    const dayOf = (r) => {
      const t = new Date(r.timestamp);
      return r.day - 1 + (t.getHours() * 3600 + t.getMinutes() * 60 + t.getSeconds()) / 86400;
    };
    const lastDay = plantId ? Math.max(...points.map((r) => r.day)) : 0;
    const end = plantId ? lastDay : Date.now(),
      start = plantId ? 0 : end - days * 86400000;
    const at = (r) => (plantId ? dayOf(r) : Date.parse(r.timestamp));
    const x = (r) => left + ((at(r) - start) / (end - start)) * (right - left);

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
    for (let i = 1; i <= 5; i++) ctx.fillText(Math.round((max * i) / 5) + " cm", left - 6, y((max * i) / 5));

    ctx.strokeStyle = "#52a401";
    ctx.lineWidth = 2;
    ctx.lineJoin = "round";
    ctx.beginPath();
    points.forEach((r, i) => (i ? ctx.lineTo(x(r), y(r.heightCm)) : ctx.moveTo(x(r), y(r.heightCm))));
    ctx.stroke();
    ctx.fillStyle = "#52a401";
    for (const r of points) {
      ctx.beginPath();
      ctx.arc(x(r), y(r.heightCm), 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // เส้นเป้าหมายความสูง (ตั้งในแผง HEIGHT SETUP ข้อ 5)
    if (target) {
      ctx.save();
      ctx.setLineDash([6, 4]);
      ctx.strokeStyle = "#e07b00";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(left, y(target));
      ctx.lineTo(right, y(target));
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = "#e07b00";
      ctx.font = "10px Kanit";
      ctx.textAlign = "right";
      ctx.textBaseline = "bottom";
      ctx.fillText("เป้าหมาย " + cmText(target) + " cm", right, y(target) - 3);
      ctx.restore();
    }

    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillStyle = "#333";
    if (plantId) {
      // ป้ายกลางช่องของแต่ละวัน · วันเยอะเกินที่: ข้ามทีละ step
      const step = Math.ceil(lastDay / (w < 480 ? 5 : 12));
      for (let d = 1; d <= lastDay; d += step)
        ctx.fillText("Day " + d, left + ((d - 0.5) / lastDay) * (right - left), bottom + 10);
      return;
    }
    const ticks = w < 480 ? 4 : 8;
    for (let i = 0; i <= ticks; i++) {
      const t = new Date(start + ((end - start) * i) / ticks);
      const label =
        days === 1
          ? t.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })
          : t.toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit" });
      ctx.fillText(label, left + ((right - left) * i) / ticks, bottom + 10);
    }
  }

  function renderStats() {
    const box = find("heightStats");
    box.replaceChildren();
    const points = (rows || []).filter((r) => r.heightCm !== null);
    if (!points.length) return;
    const values = points.map((r) => r.heightCm);
    const last = points[points.length - 1];
    [
      ...(plantId ? ["Day = " + last.day] : []),
      (plantId ? "Last = " : "Current = ") + last.heightCm.toFixed(1) + " cm",
      "Minimum = " + Math.min(...values).toFixed(1) + " cm",
      "Maximum = " + Math.max(...values).toFixed(1) + " cm",
      "Growth = " + (last.heightCm - values[0] >= 0 ? "+" : "") + (last.heightCm - values[0]).toFixed(1) + " cm",
      "Samples = " + points.length,
      "Updated = " + timeLabel(last.timestamp),
    ].forEach((line) => {
      const p = document.createElement("p");
      p.textContent = line;
      box.appendChild(p);
    });
  }

  function renderGallery() {
    const gallery = find("heightGallery");
    gallery.replaceChildren();
    // ต้นที่เลือก: ทุกภาพของรอบนั้น · กล้อง: 6 ภาพล่าสุด
    for (const row of (rows || []).slice(plantId ? 0 : -6).reverse()) {
      const link = document.createElement("a");
      link.href = BASE + "captures/" + row.image;
      link.target = "_blank";
      link.rel = "noopener";
      const img = document.createElement("img");
      img.src = BASE + "captures/" + row.image.replace(".jpg", "_measured.jpg");
      img.alt = "ภาพวันที่ " + timeLabel(row.timestamp);
      img.loading = "lazy";
      // ค่าที่ไม่ได้มาจากกล้อง (ข้อมูลจำลอง) หรือยังไม่ได้เปิด start-height.cmd = ไม่มีภาพให้โหลด
      img.addEventListener("error", () => {
        const empty = document.createElement("span");
        empty.className = "height-noimage";
        empty.textContent = "ไม่มีภาพ";
        img.replaceWith(empty);
        link.removeAttribute("href");
      });
      const caption = document.createElement("span");
      caption.textContent =
        (row.day ? "Day " + row.day + " · " : "") +
        timeLabel(row.timestamp) + " · " + (row.heightCm === null ? "วัดไม่ได้" : row.heightCm.toFixed(1) + " cm");
      link.append(img, caption);
      gallery.appendChild(link);
    }
  }

  function render() {
    plot();
    renderStats();
    renderGallery();
  }

  async function refresh() {
    find("heightRange").hidden = Boolean(plantId);
    try {
      if (plantId) {
        const plant = await Api.get("plants/" + plantId + "/growth");
        rows = plant.rows;
        find("heightNote").textContent = "ต้นที่ " + plant.id + " (Plant ID " + plant.id + ") · " + (rows.length ? rows.length + " ค่าจากตาราง plant_growth" : "ยังไม่มีข้อมูลความสูง");
      } else {
        rows = (await call("history?days=" + days)).rows;
        find("heightNote").textContent = "";
      }
    } catch (error) {
      rows = [];
      find("heightNote").textContent = error.message;
    }
    render();
  }

  // ---------- ตั้งค่า ----------
  function frameSize() {
    return status?.frame || { width: stream.naturalWidth || 640, height: stream.naturalHeight || 480 };
  }

  function drawMarks() {
    const { width, height } = frameSize();
    marks.setAttribute("viewBox", `0 0 ${width} ${height}`);
    marks.innerHTML = points
      .map(([px, py]) => `<circle cx="${px}" cy="${py}" r="6" fill="#ff3547" stroke="#fff" stroke-width="2"/>`)
      .join("");
    cameraBody.classList.toggle("picking", Boolean(tool));
    setupPanel.querySelectorAll("[data-height-tool]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.heightTool === tool)));
  }

  // เป้าหมายความสูง: แถบความคืบหน้า + ข้อความ · เส้นประบนภาพวาดฝั่ง height_service (annotate)
  let targetToasted = false;
  function renderTarget() {
    const target = status?.config?.target_cm || 0,
      now = status?.heightCm ?? null,
      bar = find("heightTargetBar"),
      fill = bar.firstElementChild,
      note = find("heightTargetNote");
    bar.hidden = !target;
    note.classList.toggle("done", Boolean(target && now !== null && now >= target));
    if (!target) {
      note.textContent = "ใส่ 0 = ไม่ตั้งเป้าหมาย · ตั้งแล้วจะขึ้นเส้นประบนภาพให้เห็นว่าต้องสูงถึงไหน";
      targetToasted = false;
      return;
    }
    if (now === null) {
      fill.style.width = "0%";
      note.textContent = `เป้าหมาย ${cmText(target)} ซม. · ยังวัดความสูงไม่ได้`;
      return;
    }
    const percent = Math.max(0, Math.min(100, (now / target) * 100));
    fill.style.width = percent.toFixed(0) + "%";
    if (now >= target) {
      note.textContent = `🎉 ถึงเป้าหมายแล้ว ${cmText(now)} / ${cmText(target)} ซม.`;
      // เด้งบอกครั้งเดียวตอนถึงเป้า (ตกลงมาต่ำกว่าเป้าแล้วขึ้นใหม่จึงเด้งอีกครั้ง)
      if (!targetToasted) {
        toast(`ต้นไม้สูงถึงเป้าหมาย ${cmText(target)} ซม. แล้ว`);
        Api.post("notify", { type: "height-target", cm: target }).catch(() => {});
      }
      targetToasted = true;
    } else {
      note.textContent =
        `${cmText(now)} / ${cmText(target)} ซม. (${percent.toFixed(0)}%) · เหลืออีก ${cmText(target - now)} ซม.`;
      targetToasted = false;
    }
  }

  function renderStatus() {
    if (!status) return;
    const cfg = status.config;
    setupPanel
      .querySelectorAll("[data-height-mode]")
      .forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.heightMode === cfg.mode)));
    find("heightBackground").hidden = cfg.mode !== "box";
    if (cfg.ruler && document.activeElement !== find("heightRulerCm")) find("heightRulerCm").value = cfg.ruler.cm;
    if (document.activeElement !== find("heightInterval")) find("heightInterval").value = String(cfg.interval_min);
    if (document.activeElement !== find("heightTargetCm")) find("heightTargetCm").value = cmText(cfg.target_cm || 0);
    renderTarget();

    const lines = [];
    if (tool === "ruler") lines.push(`คลิกจุดที่ ${points.length + 1} บนไม้บรรทัด`);
    else if (tool === "baseline") lines.push("คลิกที่ผิวโต๊ะ / ผิวดิน");
    else if (tool === "roi") lines.push(points.length ? "คลิกมุมล่างขวา" : "คลิกมุมบนซ้าย");
    else if (status.cmPerPx === null) lines.push("ยังไม่ได้ตั้งสเกล — ใส่ความสูงจริงของวัตถุแล้วกดปรับเทียบ");
    else lines.push(status.heightCm === null ? "ความสูง: --" : `ความสูงตอนนี้ ${status.heightCm.toFixed(1)} ซม.`);
    if (status.message) lines.push(status.message);
    if (status.nextCaptureAt) lines.push("แคปอัตโนมัติครั้งถัดไป " + timeLabel(status.nextCaptureAt));
    const live = find("heightLive");
    // มี message = วัดไม่ได้ (ไม่พบวัตถุ / ต่อกล้องไม่ได้ / ต้องถ่ายฉากเปล่า) ขึ้นแถบแดงให้เห็นว่าไม่ได้วัดอยู่
    live.classList.toggle("warn", Boolean(status.message));
    live.textContent = (status.message ? "⚠ " : "") + lines.join(" · ");

    const samples = cfg.samples.length;
    find("heightSamples").textContent = samples
      ? `ใช้ค่าจริง ${samples} ครั้ง` +
        (status.scaleErrorCm === null
          ? " — วางวัตถุขนาดอื่นแล้วใส่เพิ่มเพื่อให้แม่นขึ้น"
          : ` · คลาดเฉลี่ย ±${status.scaleErrorCm.toFixed(2)} ซม.`)
      : cfg.ruler
        ? "ตอนนี้ใช้สเกลจากไม้บรรทัด"
        : "";
  }

  async function poll() {
    try {
      status = await call("status");
    } catch (error) {
      // ต่อบริการวัดความสูงไม่ได้ (ยังไม่ได้เปิด start-height.cmd) ก็ถือว่าวัดไม่ได้เหมือนกัน
      const live = find("heightLive");
      live.classList.add("warn");
      live.textContent = "⚠ " + error.message;
      return; // ไม่วาดทับด้วย status เก่า ไม่งั้นข้อความเตือนหายทันทีที่วาดใหม่
    }
    renderStatus();
  }

  async function save(changes, done) {
    try {
      status = await call("config", changes);
      renderStatus();
      if (done) toast(done);
    } catch (error) {
      toast("บันทึกไม่สำเร็จ: " + error.message);
    }
  }

  stream.addEventListener("click", (event) => {
    if (!tool) return;
    if (!stream.src.includes(BASE)) {
      toast("ยังไม่ได้รับภาพวัดความสูง — เปิด start-camera.cmd และ start-height.cmd");
      return;
    }
    // ภาพใช้ object-fit: cover (ขยายเต็มกรอบแล้วตัดขอบ) จึงต้องหักส่วนที่ถูกตัดออกก่อนแปลงเป็นพิกเซลของภาพ
    const rect = stream.getBoundingClientRect(),
      { width, height } = frameSize(),
      scale = Math.max(rect.width / width, rect.height / height);
    const x = Math.round((event.clientX - rect.left - (rect.width - width * scale) / 2) / scale),
      y = Math.round((event.clientY - rect.top - (rect.height - height * scale) / 2) / scale);
    points.push([Math.max(0, Math.min(width - 1, x)), Math.max(0, Math.min(height - 1, y))]);
    const current = tool;
    if (current === "baseline") {
      save({ baseline_y: points[0][1] }, "ตั้งเส้นฐานแล้ว");
    } else if (points.length < 2) {
      drawMarks();
      renderStatus();
      return;
    } else if (current === "ruler") {
      const cm = Number(find("heightRulerCm").value);
      if (!(cm > 0)) toast("ใส่ระยะจริงบนไม้บรรทัดก่อน");
      else save({ ruler: { p1: points[0], p2: points[1], cm } }, "ตั้งไม้บรรทัดแล้ว");
    } else if (current === "roi") {
      const [[x1, y1], [x2, y2]] = points;
      save({ roi: [Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1)] }, "ตั้งกรอบวัดแล้ว");
    }
    tool = null;
    points = [];
    drawMarks();
    renderStatus();
  });

  setupPanel.querySelectorAll("[data-height-tool]").forEach((button) =>
    button.addEventListener("click", () => {
      tool = tool === button.dataset.heightTool ? null : button.dataset.heightTool;
      points = [];
      drawMarks();
      renderStatus();
    }),
  );
  setupPanel.querySelectorAll("[data-height-mode]").forEach((button) =>
    button.addEventListener("click", () => save({ mode: button.dataset.heightMode })),
  );
  find("heightCalibrate").addEventListener("click", (event) =>
    busy(event.currentTarget, async () => {
      const cm = Number(find("heightRealCm").value);
      if (!(cm > 0)) throw new Error("ใส่ความสูงจริงที่วัดด้วยตลับเมตร/ไม้บรรทัดก่อน");
      const measuredBefore = status?.heightCm;
      status = await call("calibrate", { cm });
      renderStatus();
      find("heightRealCm").value = "";
      toast(
        (measuredBefore == null ? "" : `เดิมวัดได้ ${measuredBefore.toFixed(1)} ซม. → `) +
          `ปรับเทียบกับ ${cm} ซม. แล้ว`,
      );
    }),
  );
  find("heightSamplesClear").addEventListener("click", () => save({ samples: [] }, "ล้างค่าจริงแล้ว"));
  find("heightRoiClear").addEventListener("click", () => save({ roi: null }, "ใช้ทั้งภาพแล้ว"));
  find("heightInterval").addEventListener("change", (event) =>
    save({ interval_min: Number(event.target.value) }, "ตั้งเวลาแคปอัตโนมัติแล้ว"),
  );
  find("heightTargetCm").addEventListener("change", async (event) => {
    const input = event.target;
    if (!input.checkValidity()) {
      input.reportValidity();
      renderStatus();
      return;
    }
    const cm = Number(input.value || 0);
    targetToasted = false;
    await save({ target_cm: cm }, cm ? `ตั้งเป้าหมาย ${cmText(cm)} ซม. แล้ว` : "ยกเลิกเป้าหมายแล้ว");
    plot(); // เส้นเป้าหมายในกราฟ PLANT HEIGHT หน้า Analytics
  });
  // ปุ่มเปิด/ปิดกล้องข้างหัวข้อ HEIGHT SETUP = สวิตช์ Camera เดียวกับหน้า Devices
  function renderCameraPower() {
    const button = find("heightCameraPower");
    button.textContent = deviceState.camera ? "⏻ ปิดกล้อง" : "📷 เปิดกล้อง";
    button.setAttribute("aria-pressed", String(deviceState.camera));
  }
  find("heightCameraPower").addEventListener("click", async () => {
    const on = !deviceState.camera;
    if (await saveSettings({ camera: on })) toast(on ? "เปิดกล้องแล้ว" : "ปิดกล้องแล้ว");
  });
  window.addEventListener("deviceschange", renderCameraPower);
  renderCameraPower();

  // ตัวตั้งเวลาปิด webcam เก็บใน device_settings เดียวกับสวิตช์ Camera (ไม่ใช่ใน height_service)
  function renderCameraOff() {
    const input = find("heightCameraOff");
    if (document.activeElement !== input) input.value = String(deviceState.cameraOffMinutes || 0);
    find("heightCameraOffAt").textContent =
      deviceState.camera && deviceState.cameraOffIn != null
        ? "จะปิดกล้อง " + timeLabel(Date.now() + deviceState.cameraOffIn * 1000)
        : deviceState.cameraOffMinutes && !deviceState.camera
          ? "กล้องปิดอยู่ — เปิดกล้องแล้วจะเริ่มนับใหม่"
          : "";
  }
  find("heightCameraOff").addEventListener("change", async (event) => {
    const input = event.target,
      minutes = Number(input.value || 0);
    if (!input.checkValidity()) {
      input.reportValidity();
      renderCameraOff();
      return;
    }
    if (await saveSettings({ cameraOffMinutes: minutes }))
      toast(minutes ? `ตั้งปิด webcam หลัง ${minutes} นาทีแล้ว` : "ยกเลิกปิด webcam อัตโนมัติแล้ว");
    renderCameraOff();
  });
  window.addEventListener("deviceschange", renderCameraOff);
  renderCameraOff();

  find("heightRulerCm").addEventListener("change", (event) => {
    const cm = Number(event.target.value);
    if (status?.config.ruler && cm > 0) save({ ruler: { ...status.config.ruler, cm } }, "แก้ระยะไม้บรรทัดแล้ว");
  });

  async function busy(button, work) {
    button.disabled = true;
    try {
      await work();
    } catch (error) {
      toast(error.message);
    } finally {
      button.disabled = false;
    }
  }
  find("heightBackground").addEventListener("click", (event) =>
    busy(event.currentTarget, async () => {
      status = await call("background", {});
      renderStatus();
      toast("เก็บภาพฉากเปล่าแล้ว — วางวัตถุได้เลย");
    }),
  );
  find("heightCaptureHome").addEventListener("click", (event) =>
    busy(event.currentTarget, async () => {
      toast("กำลังวัด…");
      const row = await call("capture", {});
      if (row.heightCm === null) toast(row.message);
      else if (!row.growth) toast(`บันทึกภาพแล้ว ${row.heightCm.toFixed(1)} ซม. แต่${row.message}`);
      else {
        // ส่งลงตาราง plant_growth แล้ว: ช่อง Height / Day บนหน้า Home ใช้ค่าล่าสุดนี้เลย
        setPlantHeight(row.heightCm);
        setPlantDay(row.growth.day);
        toast(`บันทึกแล้ว ${row.heightCm.toFixed(1)} ซม. · Day ${row.growth.day}`);
      }
      if (!page.hidden) await refresh();
    }),
  );

  // ตัวเลือก Plant ID: ต้นทุกรอบ (ใหม่สุดก่อน) แล้วตามด้วยภาพจากกล้องทั้งหมด
  // เปิดครั้งแรก = ต้นรอบนี้ · ตัวที่เลือกไว้ยังคงเลือกอยู่หลังโหลดใหม่
  async function loadPlants() {
    const select = find("heightPlant"),
      camera = [...select.options].find((o) => o.value === "");
    let plants;
    try {
      plants = (await Api.get("plants?deviceId=" + encodeURIComponent(window.analyticsConfig.deviceId))).plants;
    } catch {
      plantId ??= "";
      return;
    }
    select.replaceChildren();
    for (const plant of plants) {
      const option = document.createElement("option");
      option.value = String(plant.id);
      option.textContent =
        "ต้นที่ " + plant.id + (plant.current ? " (รอบนี้)" : "") + " · " +
        (plant.samples ? plant.samples + " ค่า ถึง Day " + plant.lastDay : "ยังไม่มีข้อมูล");
      select.appendChild(option);
    }
    select.appendChild(camera);
    const current = plants.find((p) => p.current);
    plantId ??= current ? String(current.id) : "";
    select.value = plantId === "" || plants.some((p) => String(p.id) === plantId) ? plantId : "";
    plantId = select.value;
  }
  find("heightPlant").addEventListener("change", (event) => {
    plantId = event.target.value;
    refresh();
  });

  page.querySelectorAll("[data-height-days]").forEach((button) =>
    button.addEventListener("click", () => {
      days = Number(button.dataset.heightDays);
      page
        .querySelectorAll("[data-height-days]")
        .forEach((b) => b.setAttribute("aria-pressed", String(b === button)));
      refresh();
    }),
  );

  // อ่านสถานะทุก 2 วินาทีเฉพาะตอนเปิด HEIGHT SETUP อยู่หน้า Home
  function updatePolling() {
    const active = !setupPanel.hidden && !$("#dashboardShell").hidden && !$("#dashboard").hidden;
    if (active === Boolean(pollTimer)) return;
    if (active) {
      poll();
      pollTimer = setInterval(poll, 2000);
    } else {
      clearInterval(pollTimer);
      pollTimer = null;
      tool = null;
      points = [];
      drawMarks();
    }
  }
  toggle.addEventListener("click", () => {
    setupPanel.hidden = !setupPanel.hidden;
    toggle.setAttribute("aria-expanded", String(!setupPanel.hidden));
    updatePolling();
  });

  window.addEventListener("routechange", (event) => {
    updatePolling();
    if (event.detail === "analytics") loadPlants().then(refresh);
  });
  new MutationObserver(updatePolling).observe($("#dashboardShell"), { attributes: true, attributeFilter: ["hidden"] });
  window.addEventListener("resize", () => !page.hidden && plot());
  window.addEventListener("fontsready", () => !page.hidden && plot());
})();
