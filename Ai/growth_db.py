"""อ่าน/บันทึกความสูงต้นในตาราง plant_growth บนฐานข้อมูล HostAtom

ใช้ค่า DB_HOST / DB_PORT / DB_USER / DB_PASS / DB_NAME จากไฟล์ .env ที่โฟลเดอร์หลักของโปรเจกต์
(ไฟล์เดียวกับที่ docker-compose ใช้) · ตั้งเป็น environment variable จะใช้ค่านั้นแทน
ต้นที่ใช้ = ต้นที่บอร์ดกำลังปลูกในตาราง device_map (ปุ่ม START บนหน้าเว็บสร้างต้นใหม่แล้วสลับให้)
DEVICE_ID = บอร์ดที่ใช้ (ไม่ตั้ง = sunflower-01) · PLANT_ID = บังคับใช้ต้นนี้แทน device_map

ใช้โดย train_poly.py, predict_poly.py และ vision/height_service.py (GET /predict, POST /capture)
"""
import os
from pathlib import Path

ENV_PATH = Path(__file__).resolve().parent.parent / ".env"


def db_settings():
    values = {}
    if ENV_PATH.exists():
        for line in ENV_PATH.read_text(encoding="utf-8-sig").splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                key, value = line.split("=", 1)
                values[key.strip()] = value.strip().strip('"').strip("'")
    get = lambda key, default=None: os.environ.get(key) or values.get(key) or default
    missing = [key for key in ("DB_HOST", "DB_USER", "DB_NAME") if not get(key)]
    if missing:
        raise RuntimeError(f"ยังไม่ได้ตั้ง {', '.join(missing)} ใน {ENV_PATH}")
    return {
        "host": get("DB_HOST"),
        "port": int(get("DB_PORT", "3306")),
        "user": get("DB_USER"),
        "password": get("DB_PASS", ""),
        "database": get("DB_NAME"),
    }


def connect():
    try:
        import pymysql
    except ImportError:
        raise RuntimeError("ยังไม่ได้ติดตั้ง pymysql — รัน pip install pymysql")
    try:
        return pymysql.connect(**db_settings(), charset="utf8mb4", connect_timeout=10)
    except pymysql.MySQLError as err:
        raise RuntimeError(f"ต่อฐานข้อมูลไม่ได้: {err}")


def plant(plant_id=None, conn=None):
    """Plant to use: plant_id, else PLANT_ID, else the plant device_map gives DEVICE_ID (the START button sets it)."""
    if plant_id or os.environ.get("PLANT_ID"):
        return int(plant_id or os.environ["PLANT_ID"])
    device = os.environ.get("DEVICE_ID") or "sunflower-01"
    own = conn is None
    conn = conn or connect()
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT plant_id FROM device_map WHERE device_id = %s", (device,))
            row = cur.fetchone()
    finally:
        if own:
            conn.close()
    if not row:
        raise RuntimeError(f"ไม่พบบอร์ด {device} ในตาราง device_map")
    return int(row[0])


def save_growth(height, recorded_at, plant_id=None):
    """Insert one measurement. Day = latest row's day + calendar days since it
    (no rows yet: calendar days since the plant was created by START, starting at day 1).

    recorded_at: เวลาไทยแบบไม่มี timezone (แบบเดียวกับที่ backend เก็บ) · คืนค่า {"id", "day"}
    """
    conn = connect()
    try:
        plant_id = plant(plant_id, conn)
        with conn.cursor() as cur:
            cur.execute(
                "SELECT day, recorded_at FROM plant_growth WHERE plant_id = %s ORDER BY recorded_at DESC, id DESC LIMIT 1",
                (plant_id,),
            )
            last = cur.fetchone()
            if last:
                day = max(1, last[0] + (recorded_at.date() - last[1].date()).days)
            else:
                cur.execute("SELECT created_at FROM plants WHERE id = %s", (plant_id,))
                created = cur.fetchone()
                day = max(1, (recorded_at.date() - created[0].date()).days + 1) if created and created[0] else 1
            cur.execute(
                "INSERT INTO plant_growth (plant_id, day, height, recorded_at) VALUES (%s, %s, %s, %s)",
                (plant_id, day, round(float(height), 2), recorded_at.replace(microsecond=0)),
            )
            row_id = cur.lastrowid
        conn.commit()
    finally:
        conn.close()
    return {"id": row_id, "day": day, "plantId": plant_id}


def fetch_growth(plant_id=None):
    """All measurements of one plant (default: the current planting round), oldest first: [{"day", "height", "recorded_at"}]."""
    conn = connect()
    try:
        plant_id = plant(plant_id, conn)
        with conn.cursor() as cur:
            cur.execute(
                "SELECT day, height, recorded_at FROM plant_growth WHERE plant_id = %s ORDER BY recorded_at, id",
                (plant_id,),
            )
            rows = [{"day": int(d), "height": float(h), "recorded_at": at} for d, h, at in cur.fetchall()]
    finally:
        conn.close()
    if not rows:
        raise RuntimeError(f"ต้นรอบนี้ (id {plant_id}) ยังไม่มีข้อมูลความสูง — กด 📷 แคปภาพ + วัดตอนนี้ ก่อน")
    return rows


def age(row):
    """Plant age in days including time of day: Day 1 at 06:00 = 1.25, at 18:00 = 1.75.

    Day เป็นจำนวนเต็ม ค่าที่วัดเช้ากับเย็นของวันเดียวกัน (ต่างกันราว 0.6 ซม.) จะถูกมองเป็นอายุเท่ากัน
    """
    at = row["recorded_at"]
    return row["day"] + (at.hour * 3600 + at.minute * 60 + at.second) / 86400


def growth_points(rows):
    """One training point per Day: mean age and mean height of that day's readings, oldest first.

    วัดซ้ำหลายครั้งในวันเดียว (เช่นกดแคป 8 ครั้งติดกัน) ไม่ทำให้วันนั้นมีน้ำหนักมากกว่าวันอื่น
    """
    by_day = {}
    for r in rows:
        by_day.setdefault(r["day"], []).append(r)
    return [
        (sum(map(age, rs)) / len(rs), sum(r["height"] for r in rs) / len(rs))
        for _, rs in sorted(by_day.items())
    ]


def growth_rates(rows):
    """Daily growth of every planting round in `rows`: [(age in the middle of the period, cm/day)].

    ใช้ความสูงเฉลี่ยรายวันของแต่ละรอบ (growth_points) เทียบวันต่อวันภายในรอบเดียวกัน · ช่วงที่ต้นเตี้ยลง
    (cm/วัน ติดลบ) = วัดผิด เช่นวัดผิดต้น ไม่นำมาใช้ ข้อมูลในฐานข้อมูลยังอยู่ครบ
    """
    by_plant = {}
    for r in rows:
        by_plant.setdefault(r["plant_id"], []).append(r)
    rates = []
    for plant_rows in by_plant.values():
        points = growth_points(plant_rows)
        for (a1, h1), (a2, h2) in zip(points, points[1:]):
            rate = (h2 - h1) / (a2 - a1)
            if rate >= 0:
                rates.append(((a1 + a2) / 2, rate))
    return rates


def fetch_all_growth():
    """Measurements of every plant / planting round, for training: [{"plant_id", "day", "height", "recorded_at"}].

    Day N is the same plant age in every round, so all rounds train one model together.
    """
    conn = connect()
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT plant_id, day, height, recorded_at FROM plant_growth ORDER BY plant_id, recorded_at, id")
            rows = [
                {"plant_id": int(p), "day": int(d), "height": float(h), "recorded_at": at}
                for p, d, h, at in cur.fetchall()
            ]
    finally:
        conn.close()
    if not rows:
        raise RuntimeError("ตาราง plant_growth ยังไม่มีข้อมูล")
    return rows
