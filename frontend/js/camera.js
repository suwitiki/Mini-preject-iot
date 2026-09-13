// LIVE CAMERA: ภาพสดจาก USB webcam ผ่าน api/camera (server/camera-service.js ต้องรันอยู่)
// ดึงภาพเฉพาะตอนอยู่หน้า Home และ Camera = ON เพื่อให้กล้องปิดเองเมื่อไม่มีคนดู
// เปิดเป็นไฟล์ หรือต่อกล้องไม่ได้ = แสดงภาพตัวอย่างเดิม แล้วลองใหม่ทุก 15 วินาที
(() => {
  const img = $("#cameraPreview");
  const PLACEHOLDER = img.getAttribute("src"),
    PLACEHOLDER_ALT = img.alt;
  let retryAt = 0,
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
    // เปลี่ยน src = ปิดการเชื่อมต่อสตรีมเดิม เซิร์ฟเวอร์จึงรู้ว่าเลิกดูแล้ว
    img.src = live ? "api/camera?t=" + Date.now() : PLACEHOLDER;
    img.alt = live ? "ภาพสดจากกล้อง" : PLACEHOLDER_ALT;
  }

  img.addEventListener("load", () => {
    if (img.dataset.live === "true") warned = false;
  });
  img.addEventListener("error", () => {
    if (img.dataset.live !== "true") return;
    retryAt = Date.now() + 15000;
    update();
    if (!warned) toast("ต่อ LIVE CAMERA ไม่ได้ — แสดงภาพตัวอย่างแทน");
    warned = true;
    setTimeout(update, 15000);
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
