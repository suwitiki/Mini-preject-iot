import pandas as pd
import joblib

from sklearn.preprocessing import PolynomialFeatures
from sklearn.linear_model import LinearRegression
from sklearn.pipeline import Pipeline
from sklearn.metrics import mean_absolute_error

print("================================")
print(" SUNFLOWER POLYNOMIAL REGRESSION")
print("================================")

# --------------------------------

# 1. Load Dataset

# --------------------------------

print("\nLoading dataset...")

data = pd.read_csv(
"dataset/sunflower_dataset.csv"
)

print("Dataset loaded!\n")
print(data)

# --------------------------------

# 2. เตรียมข้อมูล

# --------------------------------

X = data[["Day"]]
y = data["Height_cm"]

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
    f"Day {day}: "
    f"Actual = {actual:.2f} cm | "
    f"Predicted = {prediction:.2f} cm"
)


print(f"\nMAE = {mae:.4f} cm")

# --------------------------------

# 6. ทดลองทำนาย Day 8 - Day 14

# --------------------------------

print("\n================================")
print(" FUTURE GROWTH PREDICTION")
print("================================")

future_days = pd.DataFrame({
"Day": range(8, 15)
})

future_predictions = model.predict(future_days)

for day, height in zip(
future_days["Day"],
future_predictions
):


 print(
    f"Day {day}: "
    f"Predicted Height = {height:.2f} cm"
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
