@echo off
REM PLANT HEIGHT: double-click this file AFTER start-camera.cmd, then leave the window open.
REM It reads the live camera, measures height against the ruler, and saves photos to vision\captures.
REM Keep this file ASCII-only (see start-camera.cmd).
setlocal
chcp 65001 >nul
cd /d "%~dp0vision"

python -c "import cv2, numpy, sklearn, joblib, pandas, pymysql" >nul 2>&1 || python -m pip install -r requirements.txt

python height_service.py

echo.
echo Height service stopped.
pause
