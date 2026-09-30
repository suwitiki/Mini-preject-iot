import json
import sys
from pathlib import Path

import pandas as pd
import joblib

from growth_db import age, fetch_growth

# เป้าหมายความสูงใช้ค่าเดียวกับที่ตั้งในแผง HEIGHT SETUP ของเว็บ (vision/config.json)
# ยังไม่ได้ตั้ง / อ่านไฟล์ไม่ได้ = 10 ซม. เหมือนเดิม (ตรงกับ TARGET_CM ใน vision/height_service.py)
def target_height(default=10.0):
    try:
        cfg = json.loads((Path(__file__).resolve().parent.parent / "vision" / "config.json").read_text("utf-8"))
        return float(cfg.get("target_cm") or 0) or default
    except (OSError, ValueError):
        return default


TARGET_HEIGHT = target_height()

# หน้าต่าง cmd ภาษาไทย (cp874) พิมพ์อีโมจิ 🟢🟡 ไม่ได้ และจะทำให้สคริปต์ล้ม
sys.stdout.reconfigure(encoding="utf-8", errors="replace")

print("========================================")
print(" SUNFLOWER AI GROWTH PREDICTION")
print(f" Target Height = {TARGET_HEIGHT:g} cm")
print("========================================")

# --------------------------------

# 1. Load AI Model

# --------------------------------

model = joblib.load("sunflower_poly_model.pkl")

print("\nAI Model loaded successfully!")

# --------------------------------

# 2. ข้อมูลปัจจุบัน = แถวล่าสุดในตาราง plant_growth (ดู growth_db.py)

# --------------------------------

latest = fetch_growth()[-1]

current_day = latest["day"]
current_height = latest["height"]

print("\n----------------------------------------")
print(f"Recorded At    : {latest['recorded_at']:%Y-%m-%d %H:%M}")
print(f"Current Day    : Day {current_day}")
print(f"Current Height : {current_height:.2f} cm")
print(f"Target Height  : {TARGET_HEIGHT:.2f} cm")
print("----------------------------------------")

# --------------------------------

# 3. ตรวจสอบค่าจริงก่อน

# --------------------------------

if current_height >= TARGET_HEIGHT:

    print("\n========================================")
    print(" HARVEST STATUS")
    print("========================================")

    print("🟢 READY TO HARVEST")
    print(f"Actual Height = {current_height:.2f} cm")
    print(f"Target Height = {TARGET_HEIGHT:.2f} cm")
    print("The plant has reached 10 cm.")

else:

    print("\n========================================")
    print(" AI FUTURE GROWTH PREDICTION")
    print("========================================")

    predictions = []

    # --------------------------------
    # 4. ทำนาย 3 วันข้างหน้า
    # โมเดล (train_poly.py) ให้ "โตวันละกี่ ซม." ตามอายุต้น (Day + เวลาที่วัด) จากข้อมูลเก่าทุกรอบ
    # โตวันที่ n = อัตราตอนกลางวันนั้น บวกสะสมต่อจากความสูงที่วัดจริงล่าสุด · ต้นไม้ไม่เตี้ยลง
    # อายุที่เลยช่วงข้อมูลใช้อัตราที่ขอบช่วง (ตรงกับ daily_growth() ใน vision/height_service.py)
    # --------------------------------

    current_age = age(latest)
    low, high = model.age_range_
    predicted_height = current_height

    for days_ahead in range(1, 4):

        future_day = current_day + days_ahead

        X = pd.DataFrame({
            "Day": [min(max(current_age + days_ahead - 0.5, low), high)]
        })

        predicted_height += max(0.0, model.predict(X)[0])

        predictions.append({
            "day": future_day,
            "height": predicted_height
        })

        if days_ahead == 1:
            label = "Tomorrow"
        else:
            label = f"{days_ahead} days later"

        print(
            f"{label:<15} "
            f"Day {future_day:<3} → "
            f"{predicted_height:.2f} cm"
        )

    # --------------------------------
    # 5. ตรวจสอบว่า AI คาดการณ์ถึง 10 cm หรือไม่
    # --------------------------------

    predicted_target = None

    for prediction in predictions:
        if prediction["height"] >= TARGET_HEIGHT:
            predicted_target = prediction
            break

    print("\n========================================")
    print(" GROWTH STATUS")
    print("========================================")

    print("🟡 NOT READY YET")

    if predicted_target is not None:

        days_remaining = predicted_target["day"] - current_day

        print(
            f"Expected to reach 10 cm "
            f"around Day {predicted_target['day']}"
        )
        print(
            f"Estimated remaining time: "
            f"{days_remaining} day(s)"
        )

    else:

        print(
            "The AI does not predict reaching "
            "10 cm within the next 3 days."
        )

print("\n========================================")
print(" END")
print("========================================")
