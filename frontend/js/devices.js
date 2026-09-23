// Devices: การตั้งค่าอุปกรณ์ บันทึกลงฐานข้อมูลผ่าน saveSettings() ใน app.js
(() => {
  const page = document.createElement("main");
  page.id = "devices";
  page.className = "devices-page";
  page.hidden = true;
  // เลือกเวลาแบบ 24 ชั่วโมง (เวลาไทย) ด้วย select ชั่วโมง / นาที
  // (input type="time" แสดง AM/PM ตามภาษาของ Windows) · ชั่วโมง "--" = ไม่ตั้ง
  const pad = (n) => String(n).padStart(2, "0");
  const options = (count, blank) =>
    (blank ? '<option value="">--</option>' : "") +
    Array.from({ length: count }, (_, i) => '<option value="' + pad(i) + '">' + pad(i) + "</option>").join("");
  const timeSelect = (id, label) =>
    '<span class="time-select" id="' + id + '">' +
    '<select data-part="hour" aria-label="' + label + ' (ชั่วโมง)">' + options(24, true) + "</select> : " +
    '<select data-part="minute" aria-label="' + label + ' (นาที)">' + options(60, false) + "</select> น.</span>";
  const toggle = (key, label) =>
    '<button type="button" class="setting-toggle" data-control="' +
    key +
    '"><span class="sr-only">' +
    label +
    '</span><span class="control-label">ON</span></button>';

    page.innerHTML = `
    <!-- ทุกปุ่มอ่าน/เขียน deviceState แล้วบันทึกผ่าน PATCH api/settings -->
    <div class="settings-grid">
      <section class="settings-card">
        <h2><span aria-hidden="true">🌱</span>Plant / Automation</h2>
        <div class="settings-body">
          <div class="setting-row">
            <div>Soil Moisture Threshold<small>หาก Soil Moisture ต่ำกว่า</small></div>
            <div class="setting-value">
              <label for="soilThreshold">Threshold Settings</label>
              <input id="soilThreshold" type="number" min="0" max="100" step="1" value="25" required aria-label="Soil Moisture Threshold (%)"><span> %</span>
            </div>
          </div>
          <div class="setting-row">
            <div>Pump Duration<small>Pump ระยะเวลาเปิดปั๊ม</small></div>
            <div class="setting-value">
              <label for="pumpDuration">Pump Settings</label>
              <input id="pumpDuration" type="number" min="1" max="3600" step="1" value="30" required aria-label="Pump Duration (seconds)"><span> seconds</span>
            </div>
          </div>
          <div class="setting-row">
            <div>Grow Light ON<small>AUTO · เวลาเปิดไฟ (ทุกวัน)</small></div>
            <div class="setting-value">
              <label>Light Settings</label>
              ${timeSelect("lightOnTime", "เวลาเปิดไฟ")}
            </div>
          </div>
          <div class="setting-row">
            <div>Grow Light OFF<small>AUTO · เวลาปิดไฟ (ทุกวัน)</small></div>
            <div class="setting-value">
              <label>Light Settings</label>
              ${timeSelect("lightOffTime", "เวลาปิดไฟ")}
            </div>
          </div>
          <div class="setting-row">
            <div>Fan<small>AUTO · เปิดพัดลมเมื่ออุณหภูมิเกิน</small></div>
            <div class="setting-value">
              <label for="fanTemp">Fan Settings</label>
              <input id="fanTemp" type="number" min="0" max="60" step="1" value="35" required aria-label="เปิดพัดลมเมื่อเกิน (°C)"><span> °C</span>
            </div>
          </div>
        </div>
      </section>
      <section class="settings-card">
        <h2><img src="assets/toggles.svg" alt="">Device Control</h2>
        <div class="settings-body">
          <div class="setting-row"><strong>Mode</strong><div class="mode-buttons" aria-label="Control mode"><button type="button" data-mode="auto" aria-pressed="true">AUTO</button><button type="button" data-mode="manual" aria-pressed="false">MANUAL</button></div></div>
          <!-- ปุ่มเดียวกับ DEVICE STATUS หน้า Home: กดที่ไหนก็เปลี่ยน deviceState ตัวเดียวกัน -->
          <div class="setting-row"><div>Grow Light<small class="control-hint" id="lightHint"></small></div>${toggle("growLight", "Grow Light")}</div>
          <div class="setting-row"><div>Water Pump<small class="control-hint"></small></div>${toggle("waterPump", "Pump")}</div>
          <div class="setting-row"><div>Fan<small class="control-hint" id="fanHint"></small></div>${toggle("fan", "Fan")}</div>
          <p class="devices-note" id="controlNote"></p>
        </div>
      </section>
      <section class="settings-card">
        <h2><img src="assets/camera.svg" alt="">Camera Settings</h2>
        <div class="settings-body"><div class="setting-row"><strong>Camera</strong><strong>Status</strong></div><div class="setting-row"><span>Camera ON/OFF</span>${toggle("camera", "Camera")}</div></div>
      </section>
      <section class="settings-card">
        <h2><span aria-hidden="true">🔒</span>Login</h2>
        <div class="settings-body">
          <div class="setting-row"><strong>User</strong><strong>Status</strong></div>
          <div class="setting-row"><span id="devicesUser"></span><output id="devicesLoginStatus"></output></div>
          <div class="setting-row"><span>ออกจากระบบ</span><button type="button" class="devices-logout" id="devicesLogout">LOGOUT</button></div>
        </div>
      </section>
    </div>`;
  document.getElementById("dashboardShell").appendChild(page);
  const inputs = [
    ["soilThreshold", "threshold"],
    ["pumpDuration", "duration"],
    ["fanTemp", "fanTemp"],
  ];
  // ตั้งเวลาไฟ "HH:MM" · ชั่วโมง "--" = ไม่ตั้ง
  const timeInputs = [
    ["lightOnTime", "lightOnTime"],
    ["lightOffTime", "lightOffTime"],
  ];

  // เปลี่ยนข้อความและสถานะทุกปุ่มจากแหล่งข้อมูลเดียว
  function render() {
    const auto = deviceState.mode === "auto";
    page
      .querySelectorAll(".control-hint")
      .forEach((hint) => (hint.textContent = auto ? "AUTO · บอร์ดควบคุมเอง" : "MANUAL · กดเพื่อเปิด/ปิด"));
    if (auto) {
      document.getElementById("lightHint").textContent =
        deviceState.lightOnTime && deviceState.lightOffTime
          ? "AUTO · ติด " + deviceState.lightOnTime + " น. · ดับ " + deviceState.lightOffTime + " น. (ทุกวัน)"
          : "AUTO · ยังไม่ได้ตั้งเวลา (ไฟดับ)";
      document.getElementById("fanHint").textContent = "AUTO · เปิดเมื่อเกิน " + deviceState.fanTemp + "°C";
    }
    // ไม่ได้เชื่อมต่อบอร์ด = กดปุ่มได้แต่คำสั่งไปไม่ถึงรีเลย์ ต้องบอกให้เห็นชัด ไม่ใช่ขึ้น ON/OFF เฉย ๆ
    const offline = !Api.demo && !boardState;
    const note = document.getElementById("controlNote");
    note.classList.toggle("warn", offline);
    note.textContent = offline
      ? "⚠ ยังไม่ได้เชื่อมต่อบอร์ด — เปิด start-bridge.cmd ก่อน มิฉะนั้นปุ่มจะบันทึกค่าไว้เฉย ๆ รีเลย์ไม่ทำงาน"
      : auto
        ? "โหมด AUTO: ทำงานตามค่าในการ์ด Plant / Automation · เลือก MANUAL เพื่อสั่งเปิด/ปิดเอง"
        : "โหมด MANUAL: ปุ่มที่นี่และ DEVICE STATUS หน้า Home สั่งอุปกรณ์ตัวเดียวกัน";
    page.querySelectorAll("[data-control]").forEach((button) => {
      // AUTO: ปุ่มกดไม่ได้ แสดงสถานะจริงจากบอร์ดแทน · MANUAL: แสดงค่าที่กด
      const key = button.dataset.control,
        // หน่วงหลังกด: ปิดปุ่มไว้ชั่วครู่ กันกดซ้ำและกันส่งคำสั่งถี่เกินไป
        cooling = deviceCoolingDown(key),
        locked = key !== "camera" && auto,
        // ระหว่างหน่วง = แสดงค่าที่เพิ่งกด (กำลังส่ง) · พ้นหน่วงแล้ว = แสดงสถานะจริงจากบอร์ด
        // คำสั่งไหนไปไม่ถึงรีเลย์ ปุ่มจะเด้งกลับให้เห็น ไม่ใช่ขึ้นค่าที่กดค้างไว้ทั้งที่ไฟยังติด
        on = key === "camera" || cooling ? deviceState[key] : actualOn(key);
      button.setAttribute("aria-pressed", String(on));
      button.disabled = locked || cooling;
      button.classList.toggle("cooling", cooling);
      button.title = locked ? "เลือก MANUAL เพื่อควบคุมอุปกรณ์" : cooling ? "กำลังส่งคำสั่ง… รอสักครู่" : "";
      button.querySelector(".control-label").textContent = on ? "ON" : "OFF";
    });

    page
      .querySelectorAll("[data-mode]")
      .forEach((button) =>
        button.setAttribute(
          "aria-pressed",
          String(button.dataset.mode === deviceState.mode),
        ),
      );

    // ค่าที่โหลดจากเซิร์ฟเวอร์ (ไม่ทับช่องที่ผู้ใช้กำลังพิมพ์)
    timeInputs.forEach(([id, key]) => {
      const box = document.getElementById(id);
      if (box.contains(document.activeElement)) return;
      const [hour, minute] = (deviceState[key] || "").split(":");
      box.querySelector('[data-part="hour"]').value = hour || "";
      box.querySelector('[data-part="minute"]').value = minute || "00";
    });
    inputs.forEach(([id, key]) => {
      const input = document.getElementById(id);
      if (document.activeElement !== input) input.value = deviceState[key];
    });
  }

  page
    .querySelectorAll("[data-control]")
    .forEach((button) =>
      button.addEventListener("click", () =>
        toggleDevice(button.dataset.control),
      ),
    );
  page.querySelectorAll("[data-mode]").forEach((button) =>
    button.addEventListener("click", () => {
      if (button.dataset.mode !== deviceState.mode)
        saveSettings({ mode: button.dataset.mode });
    }),
  );
  inputs.forEach(([id, key]) => {
    document.getElementById(id).addEventListener("change", async (event) => {
      const input = event.target;
      if (!input.checkValidity()) {
        input.reportValidity();
        input.value = deviceState[key];
        return;
      }
      if (!(await saveSettings({ [key]: Number(input.value) }))) {
        input.value = deviceState[key];
        return;
      }
      window.dispatchEvent(new Event("settingschange"));
      toast(Api.demo ? "บันทึกการตั้งค่าในโหมดจำลองแล้ว" : "บันทึกการตั้งค่าแล้ว");
    });
  });
  timeInputs.forEach(([id, key]) => {
    const box = document.getElementById(id);
    box.addEventListener("change", async () => {
      const hour = box.querySelector('[data-part="hour"]').value,
        minute = box.querySelector('[data-part="minute"]').value;
      const value = hour ? hour + ":" + minute : null;
      if (await saveSettings({ [key]: value }))
        toast(Api.demo ? "บันทึกการตั้งค่าในโหมดจำลองแล้ว" : value ? "บันทึกเวลา " + value + " น. แล้ว" : "ยกเลิกเวลาแล้ว");
      render();
    });
  });
  // การ์ด Login: ผู้ใช้ที่ login อยู่ (login ที่หน้าแรก) · LOGOUT = ออกจากระบบทั้งเว็บ กลับไปหน้า Login
  function renderAuth() {
    document.getElementById("devicesUser").textContent = loginUser || "-";
    document.getElementById("devicesLoginStatus").textContent = loginUser ? "LOGGED IN" : "LOGGED OUT";
  }
  document.getElementById("devicesLogout").addEventListener("click", logout);

  window.addEventListener("authchange", renderAuth);
  window.addEventListener("deviceschange", render);
  window.addEventListener("connectionchange", render);
  renderAuth();
  render();
})();
