// Router ส่วนกลาง: โหลดท้ายสุด หลังสร้าง main ทุกหน้าครบ
function route() {
  if (document.getElementById("dashboardShell").hidden) return;
  const pages = ["dashboard", "analytics", "devices", "about"];
  const requested = location.hash.slice(1);
  const target = pages.includes(requested) ? requested : "dashboard";
  pages.forEach((id) => {
    document.getElementById(id).hidden = id !== target;
  });

  document.body.classList.toggle("about-mode", target === "about");  document.querySelectorAll("#mainNav a").forEach((link) => {
    const active = link.hash === "#" + target;
    link.classList.toggle("active", active);
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  
  document.getElementById("mainNav").classList.remove("open");
  document.getElementById("menuToggle").setAttribute("aria-expanded", "false");
  window.scrollTo(0, 0);
  if (target === "dashboard") drawChart();
  window.dispatchEvent(new CustomEvent("routechange", { detail: target }));
}
window.addEventListener("hashchange", route);
window.addEventListener("connectionchange", route);
route();
