"""สะพานระหว่างบอร์ด Arduino UNO Q กับฐานข้อมูลของหน้าเว็บ (รันบนคอมที่เสียบสาย USB)

UNO Q: Serial ของ sketch ออกขา D0/D1 (ไปจอ ESP32) ไม่ได้ออก USB
จึงคุยผ่าน arduino-router ฝั่ง Linux ของบอร์ด: adb forward tcp:7500 -> /var/run/arduino-router.sock
แล้วส่ง msgpack-RPC แบบเดียวกับ Bridge ใน Arduino_RouterBridge

บอร์ด -> ฐานข้อมูล (sketch เรียก Bridge.notify)
  save_data(temperature, soil)        -> INSERT sensor_data (timestamp, temperature, soil_moisture)
ฐานข้อมูล -> จอ ESP32 (ผ่านบอร์ด)
  ทุก 10 วินาที: อุณหภูมิ + ความชื้นดินล่าสุด (sensor_data) · ความสูงล่าสุด (plant_growth) · Day ของรอบปลูก
  เรียก set_display(temperature, soil, height, day) -> บอร์ดส่ง SCREEN,... ทาง Serial ให้ ESP32 (-1 = ไม่มีข้อมูล)
บอร์ด -> หน้าเว็บ (ไม่เก็บลงฐานข้อมูล)
  เรียก relay_state ทุก 0.5 วินาที = สถานะจริงของปั๊ม / ไฟ / พัดลม (ทั้ง AUTO และ MANUAL)
  เก็บในหน่วยความจำ แล้วให้เว็บอ่านที่ GET http://<คอมนี้>:8092/state (nginx: /api/board/state)
ฐานข้อมูล -> บอร์ด
  อ่าน device_settings ทุก 0.5 วินาที (ค่าที่ปุ่มหน้าเว็บ Devices / Home บันทึกไว้)
  เรียก set_state(mode, threshold, light, pump, duration, fan, fan_temp) ทันทีที่ค่าเปลี่ยน
  AUTO: ตั้งเวลาไฟตามนาฬิกาของคอมนี้ ทุกวัน light_on_time <= ตอนนี้ < light_off_time
        (ปิดก่อนเปิด = ข้ามเที่ยงคืน · ไม่ได้ตั้งครบทั้งคู่ = ดับ)
        คิดที่นี่ (บอร์ดไม่มีนาฬิกา) · พัดลม = บอร์ดเทียบ fan_temp เอง
  และส่งซ้ำทุก 5 วินาที (บอร์ดไม่ได้ยินเกิน 60 วินาที = ไฟดับ + กลับเป็น AUTO เอง)
  เทียบคำสั่งกับ relay_state ทุกรอบ: ส่งไปแล้ว 2 วินาทีรีเลย์ยังไม่ตรง = คำสั่งหาย ส่งซ้ำและบันทึกลง log

ฐานข้อมูล: DB_* จากไฟล์ .env โฟลเดอร์หลัก (Ai/growth_db.py อ่านให้) · DEVICE_ID ไม่ตั้ง = sunflower-01
adb: ใช้ตัวที่มากับ Arduino IDE เอง · ตั้ง ADB=<path> ถ้าอยู่ที่อื่น
รัน:  python bridge.py
"""
import json
import os
import shutil
import socket
import subprocess
import sys
import threading
import time
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

AI_DIR = Path(__file__).resolve().parent.parent / "Ai"
sys.path.insert(0, str(AI_DIR))
import growth_db  # noqa: E402

try:
    import msgpack
    import pymysql
except ImportError:
    sys.exit("ยังไม่ได้ติดตั้งไลบรารี — รัน pip install -r requirements.txt")

DEVICE_ID = os.environ.get("DEVICE_ID") or "sunflower-01"
ROUTER_SOCKET = "/var/run/arduino-router.sock"
LOCAL_PORT = 7500
POLL_SECONDS = 0.5  # กดปุ่มบนเว็บ -> รีเลย์ทำงานภายใน ~1 วินาที (query ละ ~50 ms)
RESEND_SECONDS = 5  # บอร์ดรีเซ็ต/แฟลชใหม่ได้ค่าคืนภายใน 5 วินาที · ต้องน้อยกว่า COMMAND_TIMEOUT (60 วินาที)
VERIFY_SECONDS = 2  # ส่งคำสั่งแล้วรีเลย์ยังไม่ตรงภายในกี่วินาที = คำสั่งหาย ส่งซ้ำ (ต้องมากกว่า POLL_SECONDS)
DISPLAY_SECONDS = 10  # ส่งข้อมูลให้จอ ESP32 ทุกกี่วินาที
STATE_PORT = int(os.environ.get("BRIDGE_PORT", "8092"))  # หน้าเว็บอ่านสถานะจริงผ่าน nginx /api/board/
STALE_SECONDS = 3  # บอร์ดไม่ตอบ relay_state เกินนี้ = หน้าเว็บแสดงว่าไม่ได้เชื่อมต่อ
THAI = timezone(timedelta(hours=7))


# ข้อมูลบนจอ ESP32: ค่าเซนเซอร์ล่าสุด + ความสูงล่าสุด / Day ของต้นที่กำลังปลูก (Day แบบเดียวกับ backend/server/plants.js)
DISPLAY_SQL = """
    SELECT
      (SELECT temperature FROM sensor_data ORDER BY timestamp DESC LIMIT 1) AS temperature,
      (SELECT soil_moisture FROM sensor_data ORDER BY timestamp DESC LIMIT 1) AS soil,
      (SELECT g.height FROM plant_growth g WHERE g.plant_id = p.id
        ORDER BY g.recorded_at DESC, g.id DESC LIMIT 1) AS height,
      COALESCE(
        (SELECT g.day + DATEDIFF(CURDATE(), DATE(g.recorded_at)) FROM plant_growth g
          WHERE g.plant_id = p.id ORDER BY g.recorded_at DESC, g.id DESC LIMIT 1),
        DATEDIFF(CURDATE(), DATE(p.created_at)) + 1
      ) AS day
    FROM device_map dm JOIN plants p ON p.id = dm.plant_id
    WHERE dm.device_id = %s"""

# msgpack-RPC: [0, id, method, params] request · [1, id, error, result] response · [2, method, params] notify
REQUEST, RESPONSE, NOTIFY = 0, 1, 2


def thai_now():
    """เวลาไทยแบบไม่มี timezone: แบบเดียวกับที่ backend เก็บ (db.js timezone +07:00)"""
    return datetime.now(THAI).replace(tzinfo=None, microsecond=0)


LOG_PATH = Path(__file__).resolve().parent / "bridge.log"  # เก็บไว้ดูย้อนหลังตอนระบบรวน (ไม่เกิน ~1 MB)


def log(*parts):
    line = " ".join([time.strftime("%Y-%m-%d %H:%M:%S")] + [str(p) for p in parts])
    print(line[11:], flush=True)
    try:
        if LOG_PATH.exists() and LOG_PATH.stat().st_size > 1_000_000:
            LOG_PATH.replace(LOG_PATH.with_suffix(".old.log"))
        with LOG_PATH.open("a", encoding="utf-8") as f:
            print(line, file=f)
    except OSError:
        pass


# ---------- ฐานข้อมูล ----------
class Database:
    def __init__(self):
        self.conn = None
        self.settings_row_ready = False

    def cursor(self):
        if self.conn is None:
            self.conn = growth_db.connect()
            self.conn.autocommit(True)
        else:
            try:
                self.conn.ping()
            except pymysql.MySQLError:  # หลุดไปนาน: ต่อใหม่
                self.reset()
                return self.cursor()
        return self.conn.cursor(pymysql.cursors.DictCursor)

    def reset(self):
        try:
            if self.conn:
                self.conn.close()
        except pymysql.MySQLError:
            pass
        self.conn = None

    def settings(self):
        with self.cursor() as cur:
            # อุปกรณ์ที่ยังไม่เคยเปิดหน้า Devices ยังไม่มีแถว (backend settings.js ทำแบบเดียวกัน) · ทำครั้งเดียว
            if not self.settings_row_ready:
                cur.execute("INSERT IGNORE INTO device_settings (device_id) VALUES (%s)", (DEVICE_ID,))
                self.settings_row_ready = True
            cur.execute("SELECT * FROM device_settings WHERE device_id = %s", (DEVICE_ID,))
            row = cur.fetchone()
        if not row:
            raise RuntimeError(f"ไม่พบ {DEVICE_ID} ในตาราง device_settings")
        return row

    def display(self):
        """[temperature, soil, height, day] สำหรับจอ ESP32 · -1 = ไม่มีข้อมูล"""
        with self.cursor() as cur:
            cur.execute(DISPLAY_SQL, (DEVICE_ID,))
            row = cur.fetchone() or {}
        value = lambda key: -1.0 if row.get(key) is None else round(float(row[key]), 2)
        return [value("temperature"), value("soil"), value("height"), int(row["day"]) if row.get("day") else -1]

    def save_reading(self, temperature, soil):
        with self.cursor() as cur:
            cur.execute(
                "INSERT INTO sensor_data (timestamp, temperature, soil_moisture) VALUES (%s, %s, %s)",
                (thai_now(), temperature, soil),
            )


def light_on_schedule(on_time, off_time, now=None):
    """ตั้งเวลาไฟทุกวัน · on_time / off_time = คอลัมน์ TIME (pymysql ให้เป็น timedelta · None = ไม่ตั้ง)
    ติดช่วง on <= ตอนนี้ < off · off น้อยกว่า on = ข้ามเที่ยงคืน · ไม่ครบทั้งคู่หรือเท่ากัน = ดับ"""
    if on_time is None or off_time is None:
        return False
    now = now or datetime.now(THAI)
    minute = lambda t: int(t.total_seconds()) // 60 % 1440
    on, off, current = minute(on_time), minute(off_time), now.hour * 60 + now.minute
    if on == off:
        return False
    return on <= current < off if on < off else current >= on or current < off


def board_state(row):
    """แถว device_settings -> อาร์กิวเมนต์ของ set_state ใน Arduinounoqtest.ino"""
    duration = row.get("duration", row.get("pump_duration")) or 30  # HostAtom = duration · schema.sql = pump_duration
    manual = row["mode"] == "manual"
    # คอลัมน์ fan / light_on_time / light_off_time / fan_temp backend เพิ่มให้ตอนเปิดเว็บครั้งแรก
    if manual:
        light = bool(row["grow_light"])
    else:
        light = light_on_schedule(row.get("light_on_time"), row.get("light_off_time"))
    return [
        "manual" if manual else "auto",
        int(row["threshold"]),
        light,
        bool(row["water_pump"]),
        int(duration),
        bool(row.get("fan", 0)),
        int(row.get("fan_temp", 35)),
    ]


# ---------- ข้อความจากบอร์ด ----------
def handle_board(method, params, db):
    if method == "save_data" and len(params) == 2:
        temperature, soil = float(params[0]), float(params[1])
        if not (-40 <= temperature <= 85 and 0 <= soil <= 100):
            log("ค่าเกินช่วง ไม่บันทึก:", params)
            return
        db.save_reading(round(temperature, 2), soil)
        log(f"บันทึก sensor_data: {temperature:.2f} °C · ดิน {soil:.0f} %")
    else:
        log("ข้อความที่ไม่รู้จักจากบอร์ด:", method, params)


# ---------- สถานะจริงของ Relay (อยู่ในหน่วยความจำ ไม่เก็บลงฐานข้อมูล) ----------
class RelayState:
    def __init__(self):
        self.lock = threading.Lock()
        self.bits, self.read_at = None, 0.0

    def update(self, bits):
        with self.lock:
            changed = bits != self.bits
            self.bits, self.read_at = bits, time.monotonic()
        return changed

    def snapshot(self):
        with self.lock:
            bits, read_at = self.bits, self.read_at
        connected = bits is not None and time.monotonic() - read_at < STALE_SECONDS
        if not connected:
            return {"connected": False}
        # บิตเดียวกับ relayState() ใน Arduinounoqtest.ino · ชื่อเดียวกับ deviceState ในหน้าเว็บ
        return {"connected": True, "waterPump": bool(bits & 1), "growLight": bool(bits & 2), "fan": bool(bits & 4)}


def state_mismatch(state, snapshot):
    """คำสั่งล่าสุดไม่ตรงกับรีเลย์จริงตรงไหน (None = ตรงแล้ว หรือยังอ่านสถานะจริงไม่ได้)

    ไฟ: ตรงเสมอทั้ง AUTO/MANUAL (AUTO บริดจ์คิดเวลาให้แล้วส่งไปเป็น light)
    ปั๊ม/พัดลม: ดูเฉพาะ MANUAL เพราะ AUTO บอร์ดเปิด/ปิดเองตามดิน/อุณหภูมิ
    ใช้จับกรณีคำสั่งหายกลางทาง (adb/arduino-router หลุดตอนกดปุ่ม) แล้วส่งซ้ำ"""
    if not snapshot.get("connected"):
        return None
    mode, _threshold, light, pump, _duration, fan, _fan_temp = state
    checks = [("Light", light, snapshot["growLight"])]
    if mode == "manual":
        checks += [("Pump", pump, snapshot["waterPump"]), ("Fan", fan, snapshot["fan"])]
    on = lambda value: "ON" if value else "OFF"
    differ = [f"{name} สั่ง {on(want)} แต่จริง {on(actual)}" for name, want, actual in checks if want != actual]
    return " · ".join(differ) or None


def describe(bits):
    on = lambda mask: "ON" if bits & mask else "OFF"
    return f"Pump {on(1)} · Light {on(2)} · Fan {on(4)}"


def serve_state(relays):
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            if self.path.split("?")[0] != "/state":
                self.send_error(404)
                return
            body = json.dumps(relays.snapshot()).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):  # ไม่พิมพ์ทุกคำขอ (เว็บถามทุก 2 วินาที)
            pass

    # 0.0.0.0: nginx ใน Docker ต่อเข้ามาผ่าน host.docker.internal
    server = ThreadingHTTPServer(("0.0.0.0", STATE_PORT), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    log(f"สถานะจริงของอุปกรณ์: http://127.0.0.1:{STATE_PORT}/state")


# ---------- adb + arduino-router ----------
def adb_path():
    found = os.environ.get("ADB") or shutil.which("adb")
    if found:
        return found
    tools = Path(os.environ.get("LOCALAPPDATA", "")) / "Arduino15/packages/arduino/tools/adb"
    candidates = sorted(tools.glob("*/adb.exe")) + sorted(tools.glob("*/adb"))
    if not candidates:
        sys.exit("ไม่พบ adb — ติดตั้งบอร์ด UNO Q ใน Arduino IDE หรือตั้ง ADB=<path>")
    return str(candidates[-1])


def adb_forward(adb):
    """เปิดทาง localhost:7500 -> socket ของ arduino-router บนบอร์ด (adb หลุดบ่อยเมื่อ Arduino IDE เปิดอยู่)"""
    for _ in range(5):
        result = subprocess.run(
            [adb, "forward", f"tcp:{LOCAL_PORT}", f"localfilesystem:{ROUTER_SOCKET}"],
            capture_output=True, text=True,
        )
        if result.returncode == 0:
            return
        subprocess.run([adb, "reconnect"], capture_output=True)
        time.sleep(3)
    raise ConnectionError("adb ต่อบอร์ดไม่ได้: " + (result.stderr.strip() or result.stdout.strip()))


class Router:
    def __init__(self):
        self.sock = socket.create_connection(("127.0.0.1", LOCAL_PORT), timeout=5)
        self.sock.settimeout(0.1)
        self.unpacker = msgpack.Unpacker(raw=False)
        self.next_id = 1
        self.pending = {}  # id -> ชื่อ method ที่รอคำตอบ
        self.backlog = []  # ข้อความที่มาระหว่าง call() รอคำตอบ

    def close(self):
        self.sock.close()

    def request(self, method, params):
        msg_id = self.next_id
        self.next_id += 1
        self.pending[msg_id] = method
        self.sock.sendall(msgpack.packb([REQUEST, msg_id, method, params]))
        return msg_id

    def call(self, method, params, timeout=5):
        """รอคำตอบ (ใช้ตอน $/register) · ข้อความอื่นที่มาระหว่างรอจะเก็บคืนให้ messages()"""
        msg_id = self.request(method, params)
        deadline, backlog = time.monotonic() + timeout, []
        while time.monotonic() < deadline:
            for message in self.messages():
                if message[0] == RESPONSE and message[1] == msg_id:
                    self.backlog = backlog
                    if message[2]:
                        raise ConnectionError(f"{method}: {message[2]}")
                    return message[3]
                backlog.append(message)
        raise ConnectionError(f"{method}: router ไม่ตอบ")

    def messages(self):
        if self.backlog:
            queued, self.backlog = self.backlog, []
            return queued
        try:
            data = self.sock.recv(4096)
        except socket.timeout:
            return []
        if not data:
            raise ConnectionError("router ปิดการเชื่อมต่อ")
        self.unpacker.feed(data)
        return list(self.unpacker)

    def reply(self, msg_id, result):
        self.sock.sendall(msgpack.packb([RESPONSE, msg_id, None, result]))


def run():
    adb, db, relays = adb_path(), Database(), RelayState()
    log(f"DEVICE_ID = {DEVICE_ID} · adb = {adb}")
    serve_state(relays)
    while True:
        router = None
        try:
            adb_forward(adb)
            router = Router()
            router.call("$/register", ["save_data"])
            log("ต่อบอร์ด UNO Q ผ่าน arduino-router แล้ว")
            bridge_loop(router, db, relays)
        except (OSError, ConnectionError) as error:
            log("การเชื่อมต่อบอร์ดหลุด:", error, "· ลองใหม่ใน 5 วินาที")
            time.sleep(5)
        finally:
            if router:
                router.close()


def bridge_loop(router, db, relays):
    last_state, last_sent, last_poll, last_display = None, 0.0, 0.0, 0.0
    while True:
        for message in router.messages():
            kind = message[0]
            if kind in (REQUEST, NOTIFY):
                method, params = (message[2], message[3]) if kind == REQUEST else (message[1], message[2])
                try:
                    handle_board(method, list(params), db)
                except (pymysql.MySQLError, RuntimeError, ValueError, TypeError) as error:
                    log("บันทึกลงฐานข้อมูลไม่สำเร็จ:", error)
                    db.reset()
                if kind == REQUEST:
                    router.reply(message[1], True)
            elif kind == RESPONSE:
                method = router.pending.pop(message[1], "?")
                if method == "relay_state" and not message[2]:
                    if relays.update(int(message[3])):
                        log("สถานะจริง:", describe(int(message[3])))
                elif message[2]:
                    # sketch เก่า (ยังไม่มี set_state) หรือบอร์ดกำลังรีเซ็ต
                    log(f"บอร์ดตอบ {method} ผิดพลาด:", message[2])
                    last_state = None

        now = time.monotonic()
        if now - last_poll < POLL_SECONDS:
            continue
        last_poll = now
        router.request("relay_state", [])
        if now - last_display >= DISPLAY_SECONDS:
            last_display = now
            try:
                router.request("set_display", db.display())
            except (pymysql.MySQLError, RuntimeError) as error:
                log("อ่านข้อมูลสำหรับจอไม่ได้:", error)
                db.reset()
        try:
            state = board_state(db.settings())
        except (pymysql.MySQLError, RuntimeError) as error:
            log("อ่านค่าตั้งจากฐานข้อมูลไม่ได้:", error)
            db.reset()
            continue
        # ส่งไปแล้วแต่รีเลย์ไม่ตรง = คำสั่งหาย (ลิงก์หลุดตอนกด) ส่งซ้ำทันทีไม่ต้องรอครบ RESEND_SECONDS
        mismatch = state_mismatch(state, relays.snapshot()) if now - last_sent >= VERIFY_SECONDS else None
        if state != last_state or mismatch or now - last_sent >= RESEND_SECONDS:
            router.request("set_state", state)
            if state != last_state:
                mode, threshold, light, pump, duration, fan, fan_temp = state
                on = lambda value: "ON" if value else "OFF"
                log(
                    f"เว็บ -> บอร์ด: {mode.upper()} · Threshold {threshold}% · {duration}s · "
                    f"Light {on(light)} · Pump {on(pump)} · Fan {on(fan)} (AUTO > {fan_temp}°C)"
                )
            elif mismatch:
                log("รีเลย์ไม่ตรงกับคำสั่ง:", mismatch, "· ส่ง set_state ซ้ำ")
            last_state, last_sent = state, now


if __name__ == "__main__":
    try:
        run()
    except KeyboardInterrupt:
        log("หยุดแล้ว")
