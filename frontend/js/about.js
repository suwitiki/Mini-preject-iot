// About: แก้ข้อมูลสมาชิกที่ members — [ชื่อ, รหัสนักศึกษา, ลิงก์ Instagram]
// ใส่ลิงก์เต็ม เช่น "https://www.instagram.com/username/" ถ้าเว้นว่างปุ่ม following จะแจ้งว่ายังไม่มีลิงก์
(() => {
  const members = [
    ["สิทธิชัย มะโนรัตน์", "67543206109-0", "https://www.instagram.com/newxf_12?utm_source=ig_web_button_share_sheet&stkn=ZDNlZDc0MzIxNw=="],
    ["ณัฐพงศ์ ช่วยจอง", "67543206095-1", "https://www.instagram.com/winneui/?utm_source=ig_web_button_share_sheet"],
    ["ณัฐพงศ์ สีสด", "67543206094-4", "https://www.instagram.com/modxx_048?utm_source=ig_web_button_share_sheet&stkn=ZDNlZDc0MzIxNw=="],
    ["เหมันต์ ประวัง", "67543206111-6", "https://www.instagram.com/localhost.yxdo_?utm_source=ig_web_button_share_sheet&stkn=ZDNlZDc0MzIxNw=="],
    ["สุวิติ แก่นบุดดี", "67543206110-8", "https://www.instagram.com/sk4hxd?stkn=MWprdW1ha2Q2ZzEzMg%3D%3D&utm_source=qr"],
  ];

  const page = document.createElement("main");
  page.id = "about";
  page.className = "about-page";
  page.hidden = true;
  page.innerHTML = `
    <header class="about-intro"><h1>SUNFLOWER IOT</h1><p>Smart plant monitoring &amp; automation system</p></header>
    <section class="about-project" aria-labelledby="projectTitle">
      <div class="about-card">
        <h2 id="projectTitle">About the project</h2>
        <p class="about-desc"><span>ระบบดูแลต้นไม้อัจฉริยะ</span><wbr><span>ที่เชื่อมเซนเซอร์เข้ากับแดชบอร์ดบนเว็บ</span> <span>เพื่อติดตามอุณหภูมิ ความชื้น และแสง</span> <span>พร้อมควบคุมปั๊มน้ำและไฟปลูกต้นไม้</span><wbr><span>แบบอัตโนมัติ</span> <span>รวมถึงวิเคราะห์แนวโน้มย้อนหลัง</span><wbr><span>ผ่านกราฟและสถิติ</span> <span>เพื่อให้ผู้ใช้เข้าใจสภาพของต้นไม้</span><wbr><span>ได้ดียิ่งขึ้น</span></p>
        <p class="about-desc"><span>นอกจากการติดตามแล้ว</span> <span>ระบบยังควบคุมอุปกรณ์ได้อัตโนมัติ</span></p>
      </div>
      <ul class="about-features">
        <li>Real-time monitoring</li><li>Auto watering</li><li>History &amp; analytics</li><li>Live camera view</li>
      </ul>
      <h2>How it works</h2>
      <ol class="about-flow">
        <li>Arduino</li><li>Backend API</li><li>Database</li><li class="current">Dashboard</li>
      </ol>
    </section>
    <section class="about-team" aria-labelledby="teamTitle">
      <h2 id="teamTitle">DEVELOPED BY</h2>
      <div class="member-grid"></div>
    </section>`;

  members.forEach(([name, studentId, instagram], i) => {
    const card = document.createElement("article");
    card.className = "member-card member-" + (i + 1);
    card.innerHTML = `
      <div class="member-cover" aria-hidden="true"></div>
      <img class="member-photo" src="assets/member-${i + 1}.png" alt="${name}" width="113" height="113"> 
      <h3>${name}</h3>
      <p class="member-details">${studentId}<br>หลักสูตรวิศวะกรรมคอมพิวเตอร์<br>มหาวิทยาลัยเทคโนโลยีราชมงคล<br>ล้านนา เชียงใหม่</p>
      <button type="button" class="member-follow" aria-label="Following ${name}">following</button>`;
    
    // ปุ่ม following เปิด Instagram ของสมาชิกในแท็บใหม่
    card.querySelector("button").addEventListener("click", () => {
      if (instagram) window.open(instagram, "_blank", "noopener");
      else toast("ยังไม่ได้เพิ่มลิงก์โปรไฟล์ของ " + name);
    });
    page.querySelector(".member-grid").appendChild(card);
  });
  document.getElementById("dashboardShell").appendChild(page);
})();
