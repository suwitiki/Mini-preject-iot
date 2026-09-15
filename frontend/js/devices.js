// Devices: การตั้งค่าอุปกรณ์ บันทึกลงฐานข้อมูลผ่าน saveSettings() ใน app.js
(() => {
  const page = document.createElement("main");
  page.id = "devices";
  page.className = "devices-page";
  page.hidden = true;
  const toggle = (key, label) =>
    '<button type="button" class="setting-toggle" data-control="' +
    key +
    '"><span class="sr-only">' +
    label +
    '</span><span class="control-label">ON</span></button>';

    page.innerHTML = `
    <!-- ต้อง login ก่อนจึงเห็นการตั้งค่า (เซิร์ฟเวอร์ตรวจรหัสที่ POST api/login) -->
    <form class="connect-card devices-login" id="devicesLogin" hidden>
      <span class="connect-logo brand-mark" aria-hidden="true">🔒</span>
      <h1>DEVICES LOGIN</h1>
      <p>เข้าสู่ระบบก่อนตั้งค่าอุปกรณ์</p>
      <label for="loginUser">Username</label>
      <input id="loginUser" autocomplete="username" required>
      <label for="loginPass">Password</label>
      <input id="loginPass" type="password" autocomplete="current-password" required>
      <p class="form-error" id="loginError"></p>
      <button class="connect-button" type="submit">LOGIN</button>
    </form>
    <div id="devicesSettings" hidden>
    <div class="devices-user"><span id="devicesUser"></span><button type="button" class="devices-logout" id="devicesLogout">LOGOUT</button></div>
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
          <div class="setting-row"><strong>Automation Mode</strong><button type="button" class="automation-mode" id="automationMode">AUTO</button></div>
        </div>
      </section>
      <section class="settings-card">
        <h2><img src="assets/toggles.svg" alt="">Device Control</h2>
        <div class="settings-body">
          <div class="setting-row"><strong>Device</strong><div class="mode-buttons" aria-label="Control mode"><button type="button" data-mode="auto" aria-pressed="true">AUTO</button><button type="button" data-mode="manual" aria-pressed="false">MANUAL</button></div></div>
          <div class="setting-row"><span>Grow Light</span><output id="growLightMode">AUTO</output><div class="manual-control" hidden>${toggle("growLight", "Grow Light")}</div></div>
          <div class="setting-row"><span>Water Pump</span><output id="pumpMode">AUTO</output><div class="manual-control" hidden>${toggle("waterPump", "Pump")}</div></div>
        </div>
      </section>
      <section class="settings-card">
        <h2><img src="assets/camera.svg" alt="">Camera Settings</h2>
        <div class="settings-body"><div class="setting-row"><strong>Camera</strong><strong>Status</strong></div><div class="setting-row"><span>Camera ON/OFF</span>${toggle("camera", "Camera")}</div></div>
      </section>
      <section class="settings-card">
        <h2><img src="assets/wifi.svg" alt="">Wi-Fi Network</h2>
        <div class="settings-body"><div class="setting-row"><strong>Wi-Fi Network</strong><strong>Status</strong></div><div class="setting-row"><span id="deviceNetwork"></span><output>CONNECTED</output></div><button type="button" class="change-network" id="changeNetwork">CHANGE NETWORK</button></div>
      </section>
    </div>
    </div>`;
  document.getElementById("dashboardShell").appendChild(page);
  const inputs = [
    ["soilThreshold", "threshold"],
    ["pumpDuration", "duration"],
  ];

  // เปลี่ยนข้อความและสถานะทุกปุ่มจากแหล่งข้อมูลเดียว
  function render() {
    page
      .querySelectorAll(".manual-control")
      .forEach((row) => (row.hidden = deviceState.mode === "auto"));
    document.getElementById("automationMode").textContent =
      deviceState.mode.toUpperCase();
    page.querySelectorAll("[data-control]").forEach((button) => {
      const key = button.dataset.control,
        on = deviceState[key];
      button.setAttribute("aria-pressed", String(on));
      button.disabled = key !== "camera" && deviceState.mode === "auto";
      button.title = button.disabled ? "เลือก MANUAL เพื่อควบคุมอุปกรณ์" : "";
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

    document.getElementById("growLightMode").textContent =
      deviceState.mode.toUpperCase();
    document.getElementById("pumpMode").textContent =
      deviceState.mode.toUpperCase();
    document.getElementById("deviceNetwork").textContent =
      localStorage.getItem("sunflowerNetwork") || "เครือข่ายที่เชื่อมต่อ";

    // ค่าที่โหลดจากเซิร์ฟเวอร์ (ไม่ทับช่องที่ผู้ใช้กำลังพิมพ์)
    inputs.forEach(([id, key]) => {
      const input = document.getElementById(id);
      if (document.activeElement !== input) input.value = deviceState[key];
    });
    document
      .querySelector("#dashboardMoisture .chart-note")
      .lastElementChild.replaceChildren(
        "If Soil moisture is below " + deviceState.threshold + "%",
        document.createElement("br"),
        "Turn on the water pump.",
      );
    document
      .getElementById("moistureChart")
      .setAttribute(
        "aria-label",
        "กราฟความชื้นดินย้อนหลัง 24 ชั่วโมง เส้นสีเหลืองคือความชื้น เส้นสีแดงคือเกณฑ์ " +
          deviceState.threshold +
          " เปอร์เซ็นต์",
      );
  }

  // ปุ่ม Automation Mode และตัวเลือก AUTO/MANUAL ใช้สถานะเดียวกัน
  document.getElementById("automationMode").addEventListener("click", () => {
    saveSettings({ mode: deviceState.mode === "auto" ? "manual" : "auto" });
  });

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
      drawChart();
      toast(Api.demo ? "บันทึกการตั้งค่าในโหมดจำลองแล้ว" : "บันทึกการตั้งค่าแล้ว");
    });
  });
  document.getElementById("changeNetwork").addEventListener("click", () => {
    localStorage.removeItem("sunflowerNetwork");
    logout();
  });
  // ---------- Login: ยังไม่ login เห็นแค่ฟอร์ม, login แล้วเห็นการตั้งค่า ----------
  // ตรวจรหัสในเบราว์เซอร์ (ไม่ผ่าน backend) จำไว้ใน sessionStorage จนกว่าจะปิดแท็บ
  const LOGIN = { user: "suwiti", pass: "122333" };
  const loginForm = document.getElementById("devicesLogin"),
    loginError = document.getElementById("loginError");
  function renderAuth() {
    loginForm.hidden = Boolean(loginUser);
    document.getElementById("devicesSettings").hidden = !loginUser;
    document.getElementById("devicesUser").textContent = loginUser
      ? "เข้าสู่ระบบเป็น " + loginUser
      : "";
  }
  loginForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const username = document.getElementById("loginUser").value.trim(),
      password = document.getElementById("loginPass").value;
    if (username !== LOGIN.user || password !== LOGIN.pass) {
      document.getElementById("loginPass").value = "";
      loginError.textContent = "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง";
      return;
    }
    loginForm.reset();
    loginError.textContent = "";
    sessionStorage.setItem("sunflowerDevicesUser", username);
    setLoginUser(username);
    toast("เข้าสู่ระบบแล้ว");
  });
  document.getElementById("devicesLogout").addEventListener("click", () => {
    sessionStorage.removeItem("sunflowerDevicesUser");
    setLoginUser(null);
    toast("ออกจากระบบแล้ว");
  });

  window.addEventListener("authchange", renderAuth);
  window.addEventListener("deviceschange", render);
  window.addEventListener("connectionchange", render);
  setLoginUser(sessionStorage.getItem("sunflowerDevicesUser"));
  render();
})();
