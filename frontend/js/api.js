// เรียก Express API ของโปรเจกต์นี้
// เปิดเป็นไฟล์ (file://) ไม่มีเซิร์ฟเวอร์ → demo = true ใช้ข้อมูลจำลอง ไม่บันทึกอะไร
window.Api = (() => {
  const demo = location.protocol === "file:";

  async function request(method, path, body) {
    const init = { method, headers: { Accept: "application/json" } };
    if (body !== undefined) {
      init.headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(body);
    }
    let response;
    try {
      response = await fetch("api/" + path, init);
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
    demo,
    get: (path) => request("GET", path),
    patch: (path, body) => request("PATCH", path, body),
  };
})();
