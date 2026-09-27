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
    if (!warned) {
      toast("ต่อ LIVE CAMERA ไม่ได้ — แสดงภาพตัวอย่างแทน");
      Api.post("notify", { type: "camera-offline" }).catch(() => {}); // ส่งต่อไป Telegram
    }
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

  // แจ้งเตือนกลางบนจอเมื่อกล้องจับภาพพืชไม่ได้ (อ่าน api/vision/status เฉพาะตอนดูภาพสดจาก height_service)
  // ต้องหาไม่เจอติดกัน MISS_POLLS ครั้งจึงขึ้น กันเด้งแวบๆ · กด ✕ = ซ่อนจนกว่าจะจับพืชได้แล้วหลุดอีกรอบ
  const MISS_POLLS = 2;
  const alert = document.createElement("div");
  alert.className = "plant-alert";
  alert.setAttribute("role", "alert");
  alert.hidden = true;
  alert.innerHTML = `
    <svg class="plant-alert-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 1 21h22L12 2Zm1 15h-2v-2h2v2Zm0-4h-2V9h2v4Z"/></svg>
    <span class="plant-alert-text">กล้องจับภาพพืชไม่ได้ — ตรวจว่ามีสิ่งกีดขวางหรือแสงสว่าง</span>
    <button type="button" class="plant-alert-close" aria-label="ปิดการแจ้งเตือน">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>
    </button>`;
  document.body.appendChild(alert);
  let misses = 0,
    dismissed = false,
    alertTimer = null;

  function showAlert(on) {
    if (on === !alert.hidden) return;
    if (on) {
      Api.post("notify", { type: "plant-missing" }).catch(() => {}); // ส่งต่อไป Telegram (backend กันส่งซ้ำเอง)
      alert.hidden = false;
      requestAnimationFrame(() => alert.classList.add("show"));
    } else {
      alert.classList.remove("show");
      setTimeout(() => !alert.classList.contains("show") && (alert.hidden = true), 250);
    }
  }
  alert.querySelector(".plant-alert-close").addEventListener("click", () => {
    dismissed = true;
    showAlert(false);
  });

  async function checkPlant() {
    if (img.dataset.live !== "true" || !img.src.includes(SOURCES[0])) {
      misses = 0;
      return showAlert(false);
    }
    let status;
    try {
      const response = await fetch("api/vision/status", { cache: "no-store" });
      if (!response.ok) return;
      status = await response.json();
    } catch {
      return; // height_service ไม่ได้รัน: camera.js สลับไปภาพสดธรรมดาเอง ไม่ต้องเตือนเรื่องพืช
    }
    if (!status.frame) return; // ยังไม่ได้รับภาพ = ยังบอกไม่ได้ว่าเจอหรือไม่เจอ
    if (status.pixelHeight === null) misses++;
    else {
      misses = 0;
      dismissed = false;
    }
    showAlert(misses >= MISS_POLLS && !dismissed);
  }

  function watchPlant() {
    const live = img.dataset.live === "true";
    if (live === Boolean(alertTimer)) return;
    clearInterval(alertTimer);
    alertTimer = live ? setInterval(checkPlant, 3000) : null;
    if (!live) {
      misses = 0;
      showAlert(false);
    }
  }
  new MutationObserver(watchPlant).observe(img, { attributes: true, attributeFilter: ["data-live"] });

  window.addEventListener("deviceschange", update);
  window.addEventListener("routechange", update);
  // เข้า/ออกหน้า Connect
  new MutationObserver(update).observe($("#dashboardShell"), {
    attributes: true,
    attributeFilter: ["hidden"],
  });
  update();
})();
