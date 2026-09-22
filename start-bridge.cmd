@echo off
REM ARDUINO UNO Q BRIDGE: plug the board in by USB, double-click this file, then leave the window open.
REM It saves sensor data to the database and sends the web ON/OFF buttons to the board.
REM Talks to the board through adb (comes with the UNO Q package of Arduino IDE), not a COM port.
REM Closing it: after 60 seconds the board goes back to AUTO and turns the pump off.
REM Keep this file ASCII-only (see start-camera.cmd).
setlocal
chcp 65001 >nul
set PYTHONIOENCODING=utf-8
cd /d "%~dp0bridge"

python -c "import msgpack, pymysql" >nul 2>&1 || python -m pip install -r requirements.txt

python bridge.py

echo.
echo Bridge stopped.
pause
