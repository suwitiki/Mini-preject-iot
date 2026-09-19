// LIVE CAMERA: ภาพสดจาก USB webcam (server/camera-service.js ต้องรันอยู่)
// เปิด vision/height_service.py ด้วย = ภาพมีเส้นและตัวเลขความสูง (api/vision/stream) ถ้าไม่มีจะใช้ภาพสดธรรมดา (api/camera)
// ดึงภาพเฉพาะตอนอยู่หน้า Home และ Camera = ON เพื่อให้กล้องปิดเองเมื่อไม่มีคนดู
// เปิดเป็นไฟล์ หรือต่อกล้องไม่ได้ = แสดงภาพตัวอย่างเดิม แล้วลองใหม่ทุก 15 วินาที
(() => {
  const img = $("#cameraPreview");
  const PLACEHOLDER = img.getAttribute("src"),
    PLACEHOLDER_ALT = img.alt;
  const SOURCES = ["api/vision/stream", "api/camera"];
  let source = 0,
    retryAt = 0,
    warned = false;

  const wanted = () =>
    !Api.demo &&
    deviceState.camera &&
    !$("#dashboardShell").hidden &&
    !$("#dashboard").hidden &&
    Date.now() >= retryAt;

  function update() {
    const live = wanted();
    if (live === (img.dataset.live === "true")) return;
    img.dataset.live = String(live);
    if (live) source = 0;
    // เปลี่ยน src = ปิดการเชื่อมต่อสตรีมเดิม เซิร์ฟเวอร์จึงรู้ว่าเลิกดูแล้ว
    img.src = live ? SOURCES[source] + "?t=" + Date.now() : PLACEHOLDER;
    img.alt = live ? "ภาพสดจากกล้อง" : PLACEHOLDER_ALT;
  }

  img.addEventListener("load", () => {
    if (img.dataset.live === "true") warned = false;
  });
  img.addEventListener("error", () => {
    if (img.dataset.live !== "true") return;
    if (source < SOURCES.length - 1) {
      img.src = SOURCES[++source] + "?t=" + Date.now();
      return;
    }
    retryAt = Date.now() + 15000;
    update();
    if (!warned) toast("ต่อ LIVE CAMERA ไม่ได้ — แสดงภาพตัวอย่างแทน");
    warned = true;
    setTimeout(update, 15000);
  });

  // คลิกภาพ = ดูเต็มจอ (ปุ่ม ✕ หรือ Esc เพื่อกลับ) ใช้ <img> ตัวเดิม สตรีมจึงไม่ถูกเปิดซ้ำ
  // เบราว์เซอร์ที่ไม่รองรับ Fullscreen API (เช่น Safari บน iPhone) ใช้ class .zoomed คลุมทั้งจอแทน
  const body = img.closest(".camera-body");
  const exit = document.createElement("button");
  exit.type = "button";
  exit.className = "camera-fullscreen-exit";
  exit.setAttribute("aria-label", "ออกจากโหมดเต็มจอ");
  exit.textContent = "✕";
  body.appendChild(exit);

  const zoomed = () => document.fullscreenElement === body || body.classList.contains("zoomed");
  // เต็มจอแสดงภาพแบบ contain เส้นวัดความสูงจึงต้องย่อแบบ meet ให้ทับภาพตรงกัน
  const fitMarks = (on) =>
    document
      .getElementById("heightMarks")
      ?.setAttribute("preserveAspectRatio", on ? "xMidYMid meet" : "xMidYMid slice");

  function overlay(on) {
    body.classList.toggle("zoomed", on);
    document.body.style.overflow = on ? "hidden" : "";
    fitMarks(on);
  }
  function openFullscreen() {
    // กำลังคลิกจุดตั้งค่าวัดความสูงอยู่ = ปล่อยให้ height.js จัดการคลิกนั้น
    if (body.classList.contains("picking")) return;
    if (!body.requestFullscreen) return overlay(true);
    body.requestFullscreen().then(() => fitMarks(true), () => overlay(true));
  }
  function closeFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen();
    else overlay(false);
  }

  // คลิกไอคอนกล้องบนหัวข้อ LIVE CAMERA = เปิดเต็มจอเช่นกัน (ห่อไอคอนเป็นปุ่มเพื่อให้กดด้วยคีย์บอร์ดได้)
  const icon = document.querySelector(".camera-row .panel-title img");
  if (icon) {
    const iconButton = document.createElement("button");
    iconButton.type = "button";
    iconButton.className = "camera-zoom-button";
    iconButton.setAttribute("aria-label", "ดูภาพกล้องเต็มจอ");
    icon.replaceWith(iconButton);
    iconButton.appendChild(icon);
    iconButton.addEventListener("click", () => (zoomed() ? closeFullscreen() : openFullscreen()));
  }

  img.addEventListener("click", () => (zoomed() ? closeFullscreen() : openFullscreen()));
  exit.addEventListener("click", closeFullscreen);
  document.addEventListener("fullscreenchange", () => {
    if (!document.fullscreenElement) fitMarks(false);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && body.classList.contains("zoomed")) overlay(false);
  });

  window.addEventListener("deviceschange", update);
  window.addEventListener("routechange", update);
  // เข้า/ออกหน้า Connect
  new MutationObserver(update).observe($("#dashboardShell"), {
    attributes: true,
    attributeFilter: ["hidden"],
  });
  update();
})();
