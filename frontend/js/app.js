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
  cameraOffMinutes: 0, // ปิด webcam เองหลังเปิดครบกี่นาที (0 = ไม่ปิด)
  cameraOffIn: null, // วินาทีที่เหลือก่อนปิด (เซิร์ฟเวอร์คิดให้)
};
// ชื่อผู้ใช้ที่ login อยู่ (null = ยังไม่ login) · ต้อง login ก่อนจึงเข้าหน้าอื่นได้
let loginUser = null;
function setLoginUser(user) {
  loginUser = user;
  renderLoginStatus();
  window.dispatchEvent(new Event("authchange"));
}
// ช่อง Login ใน DEVICE STATUS หน้า Home: ชื่อผู้ใช้ที่ login อยู่ + ไฟเขียว/แดง
function renderLoginStatus() {
  const badge = document.querySelector('[data-device="login"] b');
  document.getElementById("homeLoginLabel").textContent = loginUser ? "Login: " + loginUser : "Login";
  badge.className = loginUser ? "on" : "off";
  badge.querySelector(".sr-only").textContent = loginUser ? "LOGGED IN" : "LOGGED OUT";
}
const deviceQuery = () =>
  "deviceId=" + encodeURIComponent(window.analyticsConfig.deviceId);

function syncDevices() {
  document.querySelectorAll("[data-device]").forEach((button) => {
    const key = button.dataset.device;
    if (key === "login") return;
    const on = deviceState[key],
      badge = button.querySelector("b");
    if (badge) {
      badge.className = on ? "on" : "off";
      badge.querySelector(".sr-only").textContent = on ? "ON" : "OFF";
    }
    button.setAttribute("aria-pressed", String(on));
  });

  // ข้อความและภาพกล้องใช้สถานะเดียวกับ Devices
  $("#statusDevices").innerText =
    "Grow Light = " +
    (deviceState.growLight ? "ON" : "OFF") +
    "\nPump Water = " +
    (deviceState.waterPump ? "ON" : "OFF") +
    "\nCamera = " +
    (deviceState.camera ? "ON" : "OFF");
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
async function saveSettings(changes) {
  const before = { ...deviceState };
  Object.assign(deviceState, changes);
  syncDevices();
  if (Api.demo) return true;
  try {
    Object.assign(deviceState, await Api.patch("settings?" + deviceQuery(), changes));
    syncDevices();
    return true;
  } catch (error) {
    Object.assign(deviceState, before);
    syncDevices();
    toast("บันทึกไม่สำเร็จ: " + error.message);
    return false;
  }
}

function toggleDevice(key) {
  if (key === "login") {
    toast(loginUser ? "Login เป็น " + loginUser + " อยู่ · ออกจากระบบได้ที่หน้า Devices" : "ยังไม่ได้ login");
    return;
  }
  if (key !== "camera" && deviceState.mode === "auto") {
    toast("เลือก MANUAL ที่หน้า Devices ก่อนควบคุมอุปกรณ์");
    return;
  }
  saveSettings({ [key]: !deviceState[key] });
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
  const query = deviceQuery();
  try {
    const [latest, settings] = await Promise.all([
      Api.get("latest?" + query),
      Api.get("settings?" + query),
    ]);
    renderSensors(latest.reading);
    Object.assign(deviceState, settings);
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
const LOGIN = { user: "suwiti", pass: "122333" };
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
// ปุ่มสั่ง AI: train ใหม่จาก plant_growth ทุกรอบปลูก แล้วทำนาย 3 วันข้างหน้าจากความสูงล่าสุดของต้นรอบนี้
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
    "โตวันละ " + result.growthRate.toFixed(2) + " cm · ข้อมูลจาก " + result.heightSource,
  ];
  // height_service รุ่นเก่า (ยังไม่ได้เปิด start-height.cmd ใหม่) ไม่ส่งสองค่านี้มา
  if (result.trainedRows != null && result.modelMaeCm != null)
    lines.push(
      "AI เรียนรู้จาก " + result.trainedRows + " ค่า (ทุกรอบปลูก) · คลาดเฉลี่ย ±" + result.modelMaeCm.toFixed(2) + " cm",
    );
  if (result.ready) {
    lines.push("🟢 พร้อมเก็บเกี่ยว — ต้นสูงถึงเป้าหมายแล้ว");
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
// ความสูงที่วัดหลังจากนั้นลงต้นใหม่ · ข้อมูลรอบก่อนยังอยู่ และ AI ใช้ train รวมกันทุกรอบ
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
loginUser = sessionStorage.getItem("sunflowerUser");
renderLoginStatus();
connected() ? showDashboard() : showLogin();

// แจ้งหน้าอื่นวาดใหม่เมื่อ Kanit โหลดเสร็จ
document.fonts.ready.then(() => {
  window.dispatchEvent(new Event("fontsready"));
});
