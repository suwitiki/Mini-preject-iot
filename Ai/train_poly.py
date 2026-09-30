import pandas as pd
import joblib

from sklearn.preprocessing import PolynomialFeatures
from sklearn.linear_model import LinearRegression
from sklearn.pipeline import Pipeline
from sklearn.metrics import mean_absolute_error

from growth_db import fetch_all_growth, growth_rates

print("================================")
print(" SUNFLOWER POLYNOMIAL REGRESSION")
print("================================")

# --------------------------------

# 1. Load Dataset (ข้อมูลเก่าทุกรอบปลูกในตาราง plant_growth บนฐานข้อมูล · ดู growth_db.py)
# AI เรียนว่า "ต้นอายุเท่านี้ โตวันละกี่ ซม." ไม่ได้เอาความสูงของแต่ละรอบมาเฉลี่ยรวมกัน
# (ต้นแต่ละรอบสูงไม่เท่ากัน) · ตอนทำนายค่อยบวกการโตรายวันต่อจากความสูงจริงของต้นรอบนี้
# ช่วงที่ต้นเตี้ยลง (cm/วัน ติดลบ) = วัดผิด ไม่นำมาใช้ (vision/height_service.py ก็ train แบบนี้ทุกครั้งที่กดวิเคราะห์)

# --------------------------------

print("\nLoading plant_growth from database...")

rates = growth_rates(fetch_all_growth())

if len(rates) < 3:
    raise SystemExit("ข้อมูลเก่าในฐานข้อมูลยังไม่พอให้ AI เรียนรู้ — ต้องมีการโตรายวันอย่างน้อย 3 ช่วง")

# คอลัมน์ Day = อายุกลางช่วง (Day + เวลาที่วัด เช่น Day 1 18:00 = 1.75) · ชื่อเดิม โมเดลจึงใช้กับ predict_poly.py ได้
data = pd.DataFrame({
"Day": [a for a, _ in rates],
"Growth_cm_per_day": [g for _, g in rates],
})

print("Dataset loaded!\n")
print(data)

# --------------------------------

# 2. เตรียมข้อมูล

# --------------------------------

X = data[["Day"]]
y = data["Growth_cm_per_day"]

# --------------------------------

# 3. สร้าง Polynomial Regression

# --------------------------------

model = Pipeline([
("poly", PolynomialFeatures(degree=2)),
("regression", LinearRegression())
])

# --------------------------------

# 4. Train Model

# --------------------------------

print("\nTraining Polynomial Regression...")

model.fit(X, y)

# ทำนายนอกช่วงอายุที่มีข้อมูล ใช้อัตราการโตที่ขอบช่วงแทน (เส้นโค้งยกกำลัง 2 ที่ลากเกินข้อมูลจะพุ่ง/ดิ่ง)
model.age_range_ = (data["Day"].min(), data["Day"].max())

print("Training completed!")

# --------------------------------

# 5. ทดสอบ Model กับข้อมูลเดิม

# --------------------------------

predicted = model.predict(X)

mae = mean_absolute_error(y, predicted)

print("\n================================")
print(" MODEL RESULT")
print("================================")

for day, actual, prediction in zip(
data["Day"],
y,
predicted
):


 print(
    f"Day {day:.2f}: "
    f"Actual = {actual:.2f} cm/day | "
    f"Predicted = {prediction:.2f} cm/day"
)


print(f"\nMAE = {mae:.4f} cm/day")

# --------------------------------

# 6. ทดลองทำนายการโตรายวัน Day 1 - Day 10

# --------------------------------

print("\n================================")
print(" FUTURE GROWTH PREDICTION")
print("================================")

future_days = pd.DataFrame({
"Day": range(1, 11)
})

future_predictions = model.predict(future_days.clip(*model.age_range_)).clip(min=0)

for day, growth in zip(
future_days["Day"],
future_predictions
):


 print(
    f"Day {day}: "
    f"Predicted Growth = {growth:.2f} cm/day"
)


# --------------------------------

# 7. Save Model

# --------------------------------

model_file = "sunflower_poly_model.pkl"

joblib.dump(model, model_file)

print("\n================================")
print(" MODEL SAVED")
print("================================")

print(f"Model: {model_file}")
