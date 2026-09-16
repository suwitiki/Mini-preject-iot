// API ของ Garden-Dataset ที่รันด้วย Docker (PHP ที่ port 8080)
// เปลี่ยน URL ได้ก่อนโหลดไฟล์นี้ด้วย window.GARDEN_API_URL
window.Api = (() => {
  const baseUrl = (window.GARDEN_API_URL || "http://localhost:8080").replace(/\/$/, "");

  async function request(method, path, body) {
    const init = { method, headers: { Accept: "application/json" } };
    if (body !== undefined) {
      init.headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(body);
    }
    let response;
    try {
      // ฝั่ง PHP ใช้ชื่อไฟล์ตาม endpoint เช่น latest.php และ settings.php
      const [route, query = ""] = path.split("?", 2);
      response = await fetch(
        baseUrl + "/" + encodeURIComponent(route) + ".php" + (query ? "?" + query : ""),
        init,
      );
    } catch {
      throw new Error("เชื่อมต่อเซิร์ฟเวอร์ไม่ได้");
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.error || "HTTP " + response.status);
      error.status = response.status;
      throw error;
    }
    return data;
  }

  return {
    demo: false,
    get: (path) => request("GET", path),
    patch: (path, body) => request("PATCH", path, body),
  };
})();
