// สถานะร่วมของทุกหน้า: หน้า Connect จำลอง, การตั้งค่าอุปกรณ์ และข้อมูล Dashboard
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
// Login หน้า Devices (ตรวจรหัสใน devices.js): ชื่อผู้ใช้ที่ login อยู่ (null = ยังไม่ login)
let loginUser = null;
function setLoginUser(user) {
  loginUser = user;
  window.dispatchEvent(new Event("authchange"));
}
// ความชื้นดิน 24 ชม. จาก API ให้ dashboard-chart.js (null = ใช้ข้อมูลจำลอง)
let soilSeries = null;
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
  if (!loginUser) {
    toast("กรุณาเข้าสู่ระบบที่หน้า Devices ก่อน");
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
    const [latest, analytics, settings] = await Promise.all([
      Api.get("latest?" + query),
      Api.get("analytics?" + query + "&days=1"),
      Api.get("settings?" + query),
    ]);
    renderSensors(latest.reading);
    soilSeries = analytics.readings;
    Object.assign(deviceState, settings);
    dashboardFailed = false;
    syncDevices();
    drawChart();
  } catch (error) {
    // แจ้งครั้งเดียวจนกว่าจะโหลดสำเร็จ ไม่ให้ขึ้นซ้ำทุก 30 วินาที
    if (!dashboardFailed) toast("โหลดข้อมูล Dashboard ไม่สำเร็จ: " + error.message);
    dashboardFailed = true;
  }
}

// ---------- หน้า Connect (จำลอง ไม่ใช่ระบบ login) ----------
const connected = () => localStorage.getItem("sunflowerConnected") === "true";
function showDashboard() {
  document.body.classList.remove("auth-mode");
  $("#connectScreen").hidden = true;
  $("#dashboardShell").hidden = false;
  renderClock();
  syncDevices();
  drawChart();
  window.dispatchEvent(new Event("connectionchange"));
  refreshDashboard();
}
function showConnect() {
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
$("#connectForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const network = $("#network").value,
    password = $("#password").value,
    error = $("#formError");
  if (!network || password.length < 4) {
    error.textContent = "กรุณาเลือก Wi-Fi และกรอกรหัสผ่านอย่างน้อย 4 ตัวอักษร";
    return;
  }

  error.textContent = "";
  localStorage.setItem("sunflowerNetwork", network);
  localStorage.setItem("sunflowerConnected", "true");

  // ไม่บันทึกรหัสผ่าน: ฟอร์มนี้เป็น demo gate ไม่ใช่ระบบยืนยันตัวตนจริง
  $("#password").value = "";
  showDashboard();
  toast(`เชื่อมต่อ ${network} สำเร็จ`);
});
// กลับหน้า Connect ผ่าน CHANGE NETWORK
function logout() {
  localStorage.removeItem("sunflowerConnected");
  $("#connectForm").reset();
  $("#formError").textContent = "";
  $("#mainNav").classList.remove("open");
  $("#menuToggle").setAttribute("aria-expanded", "false");
  showConnect();
  window.scrollTo(0, 0);
  $("#network").focus();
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
window.addEventListener("resize", drawChart);
setInterval(() => {
  connected() ? renderClock() : updateAuthClock();
}, 1000);
setInterval(refreshDashboard, 30000);
connected() ? showDashboard() : showConnect();

// วาดใหม่เมื่อ Kanit โหลดเสร็จ
document.fonts.ready.then(() => {
  drawChart();
  window.dispatchEvent(new Event("fontsready"));
});
