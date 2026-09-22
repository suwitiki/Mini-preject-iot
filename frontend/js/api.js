window.Api = (() => {
  const baseUrl = "/api";

  async function request(method, path, body) {
    const init = {
      method,
      headers: {
        Accept: "application/json",
      },
    };

    if (body !== undefined) {
      init.headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(body);
    }

    const cleanPath = path.replace(/^\/+/, "");
    const url = `${baseUrl}/${cleanPath}`;

    console.log("[API REQUEST]", method, url);

    let response;

    try {
       response = await fetch(url, {
    ...init,
    cache: "no-store",
  });
    } catch (error) {
      console.error("[API FETCH ERROR]", error);
      throw new Error("เชื่อมต่อเซิร์ฟเวอร์ไม่ได้");
    }

    console.log("[API STATUS]", response.status);

    const text = await response.text();

    console.log("[API RESPONSE]", text);

    let data = {};

    try {
      data = text ? JSON.parse(text) : {};
    } catch (error) {
      console.error("[API JSON ERROR]", error);
      // หน้า error HTML ของ nginx (502/504 เมื่อ service ปลายทางไม่ได้รัน): ส่ง status ต่อให้ผู้เรียกแยกกรณีได้
      const jsonError = new Error(
        response.ok ? "เซิร์ฟเวอร์ส่งข้อมูลไม่ใช่ JSON" : "HTTP " + response.status
      );
      jsonError.status = response.status;
      throw jsonError;
    }

    if (!response.ok) {
      const error = new Error(
        data.error || "HTTP " + response.status
      );
      error.status = response.status;
      throw error;
    }

    return data;
  }

  return {
    demo: false,
    get: (path) => request("GET", path),
    patch: (path, body) => request("PATCH", path, body),
    post: (path, body) => request("POST", path, body ?? {}),
  };
})();