// สถานะร่วมของทุกหน้า: หน้า Login, การตั้งค่าอุปกรณ์ และข้อมูล Dashboard
// เปิดผ่านเซิร์ฟเวอร์ = อ่าน/บันทึกฐานข้อมูลผ่าน Express API (js/api.js)
// เปิดเป็นไฟล์ (file://) = โหมดสาธิต ข้อมูลจำลอง
const $ = (s) => document.querySelector(s);
const deviceState = {
  mode: "auto",
  threshold: 25,
  duration: 30,
  growLight: true,
  waterPump: false,
  camera: true,
  fan: false, // พัดลม: AUTO = บอร์ดเปิดเองเมื่อเกิน fanTemp · MANUAL = ตามปุ่ม
  lightOnTime: null, // AUTO: เวลาเปิดไฟ "HH:MM" ทุกวัน (null = ไม่ตั้ง)
  lightOffTime: null, // AUTO: เวลาปิดไฟ "HH:MM" ทุกวัน
  fanTemp: 35, // AUTO: เปิดพัดลมเมื่ออุณหภูมิเกิน (°C)
  cameraOffMinutes: 0, // ปิด webcam เองหลังเปิดครบกี่นาที (0 = ไม่ปิด)
  cameraOffIn: null, // วินาทีที่เหลือก่อนปิด (เซิร์ฟเวอร์คิดให้)
};
// ชื่อผู้ใช้ที่ login อยู่ (null = ยังไม่ login) · ต้อง login ก่อนจึงเข้าหน้าอื่นได้
let loginUser = null;
function setLoginUser(user) {
  loginUser = user;
  window.dispatchEvent(new Event("authchange"));
}
const deviceQuery = () =>
  "deviceId=" + encodeURIComponent(window.analyticsConfig.deviceId);

// สถานะจริงของปั๊ม / ไฟ / พัดลม จากบอร์ด (bridge.py -> api/board/state) ไม่เก็บลงฐานข้อมูล
// null = อ่านไม่ได้ (ไม่ได้เปิด start-bridge.cmd หรือบอร์ดหลุด) -> แสดงค่าที่ตั้งไว้แทน
let boardState = null;
const actualOn = (key) => (boardState && key in boardState ? boardState[key] : deviceState[key]);

// ปุ่ม DEVICE STATUS หน้า Home ใช้ deviceState เดียวกับหน้า Devices (devices.js วาดใหม่จาก deviceschange)
// ไฟเขียว/แดงบนปุ่ม = สถานะจริงจากบอร์ด (AUTO บอร์ดเปิด/ปิดเองได้ ไม่ตรงกับปุ่มที่กดไว้)
function syncDevices() {
  const auto = deviceState.mode === "auto";
  const mode = $("#homeDeviceMode");
  mode.textContent = deviceState.mode.toUpperCase() + (boardState || Api.demo ? "" : " · OFFLINE");
  mode.title = boardState ? "ตั้งโหมดที่หน้า Devices" : "ยังไม่ได้เชื่อมต่อบอร์ด — เปิด start-bridge.cmd";
  document.querySelectorAll("[data-device]").forEach((button) => {
    const key = button.dataset.device;
    const on = actualOn(key),
      badge = button.querySelector("b"),
      locked = key !== "camera" && auto,
      cooling = deviceCoolingDown(key);
    if (badge) {
      badge.className = on ? "on" : "off";
      badge.querySelector(".sr-only").textContent = on ? "ON" : "OFF";
    }
    button.setAttribute("aria-pressed", String(on));
    // โหมด AUTO: ยังกดได้ (ขึ้นข้อความแนะนำ) แต่แสดงว่าล็อกอยู่
    button.classList.toggle("locked", locked);
    // ระหว่างหน่วงหลังกด: ปุ่มจาง กดไม่ได้ จนกว่าบอร์ดจะตอบสถานะจริงกลับมา
    button.classList.toggle("cooling", cooling);
    button.title = locked
      ? "โหมด AUTO · เลือก MANUAL ที่หน้า Devices เพื่อสั่งเปิด/ปิด"
      : cooling
        ? "กำลังส่งคำสั่ง… รอสักครู่"
        : "กดเพื่อเปิด/ปิด";
  });

  // ข้อความและภาพกล้องใช้สถานะเดียวกับ Devices
  $("#statusDevices").innerText =
    "Grow Light = " +
    (actualOn("growLight") ? "ON" : "OFF") +
    "\nPump Water = " +
    (actualOn("waterPump") ? "ON" : "OFF") +
    "\nCamera = " +
    (deviceState.camera ? "ON" : "OFF") +
    "\nFan = " +
    (actualOn("fan") ? "ON" : "OFF");
  $("#cameraPreview").hidden = !deviceState.camera;
  $("#cameraOff").hidden = deviceState.camera;
  scheduleCameraOff();
  window.dispatchEvent(new Event("deviceschange"));
}

// ตั้งปิด webcam อัตโนมัติไว้: ถึงเวลาแล้วโหลดค่าตั้งใหม่ทันที (เซิร์ฟเวอร์ปิดให้ตอนอ่าน)
// ไม่ต้องรอรอบรีเฟรช 30 วินาที กล้องจึงปิดตรงเวลา
let cameraOffTimer = null;
function scheduleCameraOff() {
  clearTimeout(cameraOffTimer);
  if (deviceState.camera && deviceState.cameraOffIn != null)
    cameraOffTimer = setTimeout(refreshDashboard, (Math.max(0, deviceState.cameraOffIn) + 1) * 1000);
}

// เปลี่ยนบนหน้าจอทันที แล้วบันทึกลงเซิร์ฟเวอร์ ถ้าไม่สำเร็จจะคืนค่าเดิม
// กดรัว ๆ: ส่งทีละคำขอตามลำดับที่กด (saveQueue) ฐานข้อมูลจึงได้ค่าของครั้งสุดท้ายเสมอ
// และใช้คำตอบจากเซิร์ฟเวอร์เฉพาะของครั้งล่าสุด (saveVersion) ปุ่มจึงไม่เด้งกลับเป็นค่าเก่า
let saveQueue = Promise.resolve(),
  saveVersion = 0,
  savesPending = 0;
async function saveSettings(changes) {
  const before = {};
  for (const key in changes) before[key] = deviceState[key];
  Object.assign(deviceState, changes);
  const version = ++saveVersion;
  syncDevices();
  if (Api.demo) return true;
  savesPending++;
  const request = saveQueue.then(() => Api.patch("settings?" + deviceQuery(), changes));
  saveQueue = request.catch(() => {});
  try {
    const saved = await request;
    if (version === saveVersion) Object.assign(deviceState, saved);
    return true;
  } catch (error) {
    // คืนเฉพาะค่าที่คำขอนี้เปลี่ยน และเฉพาะเมื่อยังไม่มีการกดใหม่ทับ
    if (version === saveVersion) Object.assign(deviceState, before);
    toast("บันทึกไม่สำเร็จ: " + error.message);
    return false;
  } finally {
    savesPending--;
    syncDevices();
  }
}

// หน่วงหลังกดปุ่มอุปกรณ์: กันกดรัว ๆ และกันส่งคำสั่งถี่เกินไปจนบอร์ดตามไม่ทัน
// ระหว่างหน่วง ปุ่มทั้งหน้า Home และหน้า Devices ของอุปกรณ์ตัวนั้นจะกดไม่ได้
const TOGGLE_COOLDOWN_MS = 1500;
const toggleCooldownUntil = {}; // key -> เวลาที่กดได้อีกครั้ง (ms)
const toggleCooldownTimers = {};
const deviceCoolingDown = (key) => (toggleCooldownUntil[key] || 0) > Date.now();

function startToggleCooldown(key) {
  toggleCooldownUntil[key] = Date.now() + TOGGLE_COOLDOWN_MS;
  clearTimeout(toggleCooldownTimers[key]);
  toggleCooldownTimers[key] = setTimeout(() => {
    delete toggleCooldownUntil[key];
    syncDevices();
  }, TOGGLE_COOLDOWN_MS);
}

function toggleDevice(key) {
  if (key !== "camera" && deviceState.mode === "auto") {
    toast("เลือก MANUAL ที่หน้า Devices ก่อนควบคุมอุปกรณ์");
    return;
  }
  if (deviceCoolingDown(key)) return; // กดซ้ำระหว่างหน่วง: ไม่ส่งคำสั่งใหม่
  startToggleCooldown(key);
  saveSettings({ [key]: !deviceState[key] });
  // บอร์ดทำตามภายใน ~1 วินาที: อ่านสถานะจริงทันทีไม่ต้องรอรอบ 2 วินาที
  setTimeout(refreshBoard, 1200);
}

// อ่านสถานะจริงทุก 2 วินาที (ใช้ fetch ตรง ไม่ผ่าน Api เพื่อไม่ให้ console เต็มไปด้วย log)
async function refreshBoard() {
  if (Api.demo || !connected()) return;
  let next = null;
  try {
    const response = await fetch("api/board/state", { cache: "no-store" });
    const state = response.ok ? await response.json() : null;
    if (state && state.connected) next = state;
  } catch {
    // bridge ไม่ได้รัน: แสดงค่าที่ตั้งไว้ + OFFLINE
  }
  if (JSON.stringify(next) !== JSON.stringify(boardState)) {
    boardState = next;
    syncDevices();
  }
}

// ---------- ข้อมูล Dashboard จากฐานข้อมูล (รีเฟรชทุก 30 วินาที) ----------
function renderSensors(reading) {
  const show = (id, value, unit) =>
    ($(id).textContent = reading ? value + unit : "--");
  show("#sensorTemp", reading?.temperature, "°C");
  show("#sensorSoil", reading?.soilMoisture, "%");
  $("#sensorsPanel").title = reading
    ? "อัปเดตล่าสุด " + new Date(reading.timestamp).toLocaleString("th-TH")
    : "ยังไม่มีข้อมูลจากบอร์ด";
}

let dashboardFailed = false;
async function refreshDashboard() {
  if (Api.demo || !connected()) return;
  const query = deviceQuery(),
    version = saveVersion;
  try {
    const [latest, settings] = await Promise.all([
      Api.get("latest?" + query),
      Api.get("settings?" + query),
    ]);
    renderSensors(latest.reading);
    // มีการกดปุ่มระหว่างโหลด = ค่าที่โหลดมาเก่าแล้ว ไม่เอามาทับ
    if (version === saveVersion && !savesPending) Object.assign(deviceState, settings);
    dashboardFailed = false;
    syncDevices();
    refreshPlant();
  } catch (error) {
    // แจ้งครั้งเดียวจนกว่าจะโหลดสำเร็จ ไม่ให้ขึ้นซ้ำทุก 30 วินาที
    if (!dashboardFailed) toast("โหลดข้อมูล Dashboard ไม่สำเร็จ: " + error.message);
    dashboardFailed = true;
  }
}

// ---------- หน้า Login (ตรวจรหัสในเบราว์เซอร์ จำไว้ใน sessionStorage จนกว่าจะปิดแท็บ) ----------
const LOGIN = { user: "Greenhouse", pass: "122333" };
const connected = () => Boolean(loginUser);
function showDashboard() {
  document.body.classList.remove("auth-mode");
  $("#connectScreen").hidden = true;
  $("#dashboardShell").hidden = false;
  renderClock();
  syncDevices();
  window.dispatchEvent(new Event("connectionchange"));
  refreshDashboard();
}
function showLogin() {
  document.body.classList.add("auth-mode");
  document.body.classList.remove("analytics-mode", "about-mode");
  $("#connectScreen").hidden = false;
  $("#dashboardShell").hidden = true;
  updateAuthClock();
}
function updateAuthClock() {
  const now = new Date();
  $("#authClock").textContent = now.toLocaleTimeString("th-TH", {
    hour12: false,
  });
}
function renderClock() {
  const now = new Date();
  $("#lastUpdated").textContent = now.toLocaleTimeString("th-TH", {
    hour12: false,
  });
}

// ข้อความแจ้งผล
function toast(message) {
  const el = $("#toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(window.toastTimer);
  window.toastTimer = setTimeout(() => el.classList.remove("show"), 2200);
}
$("#loginForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const username = $("#loginUser").value.trim(),
    password = $("#loginPass").value,
    error = $("#formError");
  if (username !== LOGIN.user || password !== LOGIN.pass) {
    $("#loginPass").value = "";
    error.textContent = "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง";
    return;
  }

  // ไม่บันทึกรหัสผ่าน เก็บแค่ชื่อผู้ใช้ที่ login อยู่
  error.textContent = "";
  $("#loginForm").reset();
  sessionStorage.setItem("sunflowerUser", username);
  setLoginUser(username);
  showDashboard();
  toast("เข้าสู่ระบบแล้ว");
});
// ออกจากระบบ (ปุ่ม LOGOUT หน้า Devices) = กลับหน้า Login
function logout() {
  sessionStorage.removeItem("sunflowerUser");
  setLoginUser(null);
  $("#loginForm").reset();
  $("#formError").textContent = "";
  $("#mainNav").classList.remove("open");
  $("#menuToggle").setAttribute("aria-expanded", "false");
  showLogin();
  window.scrollTo(0, 0);
  $("#loginUser").focus();
  toast("ออกจากระบบแล้ว");
}

document.querySelectorAll("[data-device]").forEach((button) =>
  button.addEventListener("click", () => {
    toggleDevice(button.dataset.device);
  }),
);

// ช่อง Height / Day ของแผง ENVIRONMENTAL SENSORS (ยังไม่ต่อข้อมูล เรียกเมื่อมีค่า)
function setPlantHeight(cm) {
  $("#sensorHeight").textContent =
    cm === null || cm === undefined ? "--" : Number(cm).toFixed(1) + " cm";
}
function setPlantDay(day) {
  $("#sensorDay").textContent =
    day === null || day === undefined ? "--" : "Day " + day;
}

// ---------- การ์ด AI ANALYSIS ----------
// ข้อความผลวิเคราะห์ (ขึ้นบรรทัดใหม่ด้วย backslash-n)
function setAiInsight(text) {
  $("#aiInsight").textContent = text || "ยังไม่มีข้อมูลจาก AI";
}
// ปุ่มสั่ง AI: เรียนรู้การโตรายวันจากข้อมูลเก่าทุกรอบใน plant_growth แล้วทำนาย 3 วันข้างหน้าต่อจากความสูงล่าสุดของต้นรอบนี้
// (vision/height_service.py GET /predict ต้องรัน start-height.cmd อยู่)
async function runAiAnalysis() {
  if (Api.demo) {
    toast("โหมดสาธิตยังไม่มี AI");
    return;
  }
  setAiInsight("กำลังวิเคราะห์…");
  let result;
  try {
    result = await Api.get("vision/predict");
  } catch (error) {
    setAiInsight("");
    // nginx ตอบ 502/504 เมื่อ height_service ไม่ได้รัน · 404 = height_service ตัวเก่าที่ยังไม่มี /predict
    if (error.status >= 502)
      throw new Error("ต่อระบบวัดความสูงไม่ได้ — เปิด start-height.cmd ก่อน");
    if (error.status === 404)
      throw new Error("ระบบวัดความสูงเป็นรุ่นเก่า — ปิดหน้าต่าง start-height.cmd แล้วเปิดใหม่");
    throw error;
  }
  const cm = (value) => value.toFixed(2) + " cm";
  setPlantHeight(result.heightCm);
  setPlantDay(result.day);
  const lines = [
    "Day " + result.day + " · สูง " + cm(result.heightCm) + " (เป้าหมาย " + cm(result.targetCm) + ")",
    "โตวันละ " + result.growthRate.toFixed(2) + " cm",
  ];
  // การโตรายวันที่ AI เรียนจากข้อมูลเก่าทุกรอบในฐานข้อมูล · คลาดเฉลี่ย null = ข้อมูลยังน้อยเกินจะทดสอบได้
  if (result.predictions.length)
    lines.push(
      "AI คาดว่าโตวันละ ~" + result.avgGrowthCm.toFixed(2) + " cm · คลาดเฉลี่ย " +
        (result.modelMaeCm != null ? "±" + result.modelMaeCm.toFixed(2) + " cm/วัน" : "ยังประเมินไม่ได้"),
    );
  if (result.ready) {
    lines.push("🟢 พร้อมเก็บเกี่ยว — ต้นสูงถึงเป้าหมายแล้ว");
  } else if (result.aiNote) {
    // ข้อมูลเก่าในฐานข้อมูลยังมีการโตรายวันไม่ถึง 3 ช่วง: AI ยังทำนายไม่ได้
    lines.push("🟡 ยังไม่พร้อม · " + result.aiNote);
  } else {
    lines.push("AI ทำนาย:");
    result.predictions.forEach((p) =>
      lines.push("  Day " + p.day + " → " + cm(p.heightCm)),
    );
    lines.push(
      result.reachDay
        ? "🟡 ยังไม่พร้อม · คาดว่าถึงเป้าหมายราว Day " +
            result.reachDay + " (อีก " + result.daysRemaining + " วัน)"
        : "🟡 ยังไม่พร้อม · AI คาดว่ายังไม่ถึงเป้าหมายใน 3 วันนี้",
    );
  }
  setAiInsight(lines.join("\n"));
}
$("#aiRunButton").addEventListener("click", async () => {
  const button = $("#aiRunButton");
  button.disabled = true;
  try {
    await runAiAnalysis();
  } catch (error) {
    toast("วิเคราะห์ไม่สำเร็จ: " + error.message);
  } finally {
    button.disabled = false;
  }
});

// ---------- รอบปลูก (การ์ด STATUS) ----------
// ต้นที่กำลังปลูก = device_map.plant_id ในฐานข้อมูล · กด START = สร้างต้นใหม่ (Day 1 วันนี้) แล้วสลับไปใช้ต้นนั้น
// ความสูงที่วัดหลังจากนั้นลงต้นใหม่ · ข้อมูลรอบก่อนยังอยู่ และ AI ใช้เรียนว่าต้นโตวันละเท่าไร
const GROW_DAYS = 7;
let activePlant = null;
function renderGrowDay() {
  const label = $("#growDay");
  if (!activePlant) {
    label.innerText = Api.demo ? "โหมดสาธิต · ไม่มีข้อมูลรอบปลูก" : "กำลังโหลดรอบปลูก…";
    return;
  }
  const { name, day, startedOn } = activePlant,
    since = new Date(startedOn + "T00:00:00").toLocaleDateString("th-TH");
  label.innerText =
    "🌱 " + name + " · วันที่ " + day + " / " + GROW_DAYS +
    (day > GROW_DAYS ? " (เกินแล้ว)" : "") +
    "\nเริ่มปลูก " + since;
}
async function refreshPlant() {
  if (Api.demo || !connected()) return;
  try {
    activePlant = (await Api.get("plant?" + deviceQuery())).plant;
  } catch {
    // ข้อความเดิมค้างไว้ รอบหน้าลองใหม่ (refreshDashboard แจ้งปัญหาการเชื่อมต่อแล้ว)
  }
  renderGrowDay();
}
$("#growStartButton").addEventListener("click", async () => {
  if (Api.demo) {
    toast("โหมดสาธิตเริ่มรอบปลูกไม่ได้");
    return;
  }
  const current = activePlant ? activePlant.name + " (วันที่ " + activePlant.day + ")" : "ต้นเดิม";
  if (
    !confirm(
      "เริ่มปลูกรอบใหม่ใช่ไหม?\n\nจะสร้างต้นใหม่ เริ่มนับ Day 1 วันนี้\nข้อมูลของ " +
        current +
        " ยังเก็บไว้ครบ และ AI ยังใช้เรียนรู้ต่อ",
    )
  )
    return;
  const button = $("#growStartButton");
  button.disabled = true;
  try {
    activePlant = (await Api.post("plant/start?" + deviceQuery())).plant;
    renderGrowDay();
    setPlantHeight(null);
    setPlantDay(activePlant.day);
    setAiInsight("");
    toast("เริ่มปลูก " + activePlant.name + " แล้ว · Day 1");
  } catch (error) {
    toast("เริ่มรอบปลูกไม่สำเร็จ: " + error.message);
  } finally {
    button.disabled = false;
  }
});
renderGrowDay();

$("#menuToggle").addEventListener("click", () => {
  const nav = $("#mainNav"),
    open = nav.classList.toggle("open");
  $("#menuToggle").setAttribute("aria-expanded", open);
});
setInterval(() => {
  connected() ? renderClock() : updateAuthClock();
}, 1000);
setInterval(refreshDashboard, 30000);
setInterval(refreshBoard, 2000);
loginUser = sessionStorage.getItem("sunflowerUser");
connected() ? showDashboard() : showLogin();

// แจ้งหน้าอื่นวาดใหม่เมื่อ Kanit โหลดเสร็จ
document.fonts.ready.then(() => {
  window.dispatchEvent(new Event("fontsready"));
});
