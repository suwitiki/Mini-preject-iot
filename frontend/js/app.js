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
};
// ชื่อผู้ใช้ที่ login อยู่ (null = ยังไม่ login) · ต้อง login ก่อนจึงเข้าหน้าอื่นได้
let loginUser = null;
function setLoginUser(user) {
  loginUser = user;
  window.dispatchEvent(new Event("authchange"));
}
const deviceQuery = () =>
  "deviceId=" + encodeURIComponent(window.analyticsConfig.deviceId);

function syncDevices() {
  document.querySelectorAll("[data-device]").forEach((button) => {
    const key = button.dataset.device;
    if (key === "wifi") return;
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
  window.dispatchEvent(new Event("deviceschange"));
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
  if (key === "wifi") {
    toast("Wi-Fi เชื่อมต่ออยู่แล้ว");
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
  show("#sensorHumidity", reading?.humidity, "%");
  show("#sensorSoil", reading?.soilMoisture, "%");
  show("#sensorLight", reading?.light, "%");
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

// แท็บสถานะต้นไม้
const plantTabs = Array.from(
  document.querySelectorAll('.plant-tabs [role="tab"]'),
);
function selectPlantTab(selected) {
  plantTabs.forEach((tab) => {
    const active = tab === selected;
    tab.setAttribute("aria-selected", String(active));
    tab.tabIndex = active ? 0 : -1;
    document.getElementById(tab.getAttribute("aria-controls")).hidden = !active;
  });
}

plantTabs.forEach((tab, index) => {
  tab.addEventListener("click", () => selectPlantTab(tab));
  tab.addEventListener("keydown", (event) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const next =
      plantTabs[
        event.key === "Home"
          ? 0
          : event.key === "End"
            ? plantTabs.length - 1
            : (index + 1) % plantTabs.length
      ];
    selectPlantTab(next);
    next.focus();
  });
});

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
connected() ? showDashboard() : showLogin();

// แจ้งหน้าอื่นวาดใหม่เมื่อ Kanit โหลดเสร็จ
document.fonts.ready.then(() => {
  window.dispatchEvent(new Event("fontsready"));
});
