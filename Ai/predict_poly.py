import sys

import pandas as pd
import joblib

from growth_db import fetch_growth

# หน้าต่าง cmd ภาษาไทย (cp874) พิมพ์อีโมจิ 🟢🟡 ไม่ได้ และจะทำให้สคริปต์ล้ม
sys.stdout.reconfigure(encoding="utf-8", errors="replace")

print("========================================")
print(" SUNFLOWER AI GROWTH PREDICTION")
print(" Target Height = 10 cm")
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

TARGET_HEIGHT = 10.0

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
    # --------------------------------

    for days_ahead in range(1, 4):

        future_day = current_day + days_ahead

        X = pd.DataFrame({
            "Day": [future_day]
        })

        predicted_height = model.predict(X)[0]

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
