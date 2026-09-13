// กราฟความชื้นดิน 24 ชม. บน Dashboard: ใช้ soilSeries จาก API (app.js) หรือข้อมูลจำลองเมื่อเปิดเป็นไฟล์
const DEMO_SOIL = [72, 65, 32, 27, 23, 18, 15, 94, 82, 70, 15, 56, 94];
const DAY_MS = 86400000;

function drawChart() {
  const canvas = $("#moistureChart");
  if (!canvas || $("#dashboardShell").hidden) return;
  const ctx = canvas.getContext("2d"),
    ratio = window.devicePixelRatio || 1;
  const w = canvas.clientWidth,
    h = canvas.clientHeight;
  if (!w || !h) return;
  canvas.width = Math.round(w * ratio);
  canvas.height = Math.round(h * ratio);
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  const pad = { l: 42, r: 18, t: 14, b: 30 },
    cw = w - pad.l - pad.r,
    ch = h - pad.t - pad.b;
  const y = (value) => pad.t + ch * (1 - value / 100);
  const end = Date.now(),
    start = end - DAY_MS;
  const x = (time) => pad.l + ((time - start) / DAY_MS) * cw;
  ctx.font = "600 11px Kanit";
  ctx.fillStyle = "#222";
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (const value of [100, 80, 60, 40, 20])
    ctx.fillText(value + "%", pad.l - 8, y(value));
  ctx.strokeStyle = "#777";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(pad.l, pad.t - 5);
  ctx.lineTo(pad.l, y(0));
  ctx.lineTo(w - pad.r, y(0));
  ctx.stroke();
  ctx.setLineDash([3, 3]);
  ctx.strokeStyle = "#ff3547";
  ctx.beginPath();
  ctx.moveTo(pad.l, y(deviceState.threshold));
  ctx.lineTo(w - pad.r, y(deviceState.threshold));
  ctx.stroke();

  const points = soilSeries
    ? soilSeries.map((row) => [Date.parse(row.timestamp), row.soilMoisture])
    : DEMO_SOIL.map((value, i) => [start + (i * DAY_MS) / (DEMO_SOIL.length - 1), value]);
  ctx.setLineDash([]);
  ctx.strokeStyle = "#ffbb00";
  ctx.lineWidth = 2;
  ctx.lineJoin = "round";
  ctx.beginPath();
  points.forEach(([time, value], i) => {
    // บอร์ดหยุดส่งเกิน 2 ชม. = เว้นช่วง ไม่ลากเส้นข้าม
    if (i === 0 || time - points[i - 1][0] > 2 * 3600000) ctx.moveTo(x(time), y(value));
    else ctx.lineTo(x(time), y(value));
  });
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.fillStyle = "#222";
  if (!points.length) {
    ctx.fillStyle = "#777";
    ctx.fillText("ยังไม่มีข้อมูลใน 24 ชั่วโมงที่ผ่านมา", pad.l + cw / 2, pad.t + ch / 2);
    ctx.fillStyle = "#222";
  }

  // ป้ายเวลาจริงทุก 2 ชม. ย้อนหลัง 24 ชม. จนถึงตอนนี้
  ctx.textBaseline = "top";
  const tick = new Date(start);
  tick.setMinutes(0, 0, 0);
  do tick.setHours(tick.getHours() + 1);
  while (tick.getHours() % 2);
  for (; +tick <= end; tick.setHours(tick.getHours() + 2)) {
    const hour = tick.getHours(),
      tx = x(+tick);
    if ((w < 480 && hour % 4 !== 0) || tx > w - pad.r - 14) continue;
    ctx.fillText(String(hour).padStart(2, "0") + ":00", tx, y(0) + 9);
  }
}
