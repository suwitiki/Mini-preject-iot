@echo off
REM LIVE CAMERA: double-click this file, then leave the window open.
REM Closing it makes the website fall back to the placeholder image.
REM The webcam is USB and Docker cannot see it, so this runs on Windows itself.
REM Keep this file ASCII-only: cmd.exe parses it in the OEM codepage and
REM UTF-8 Thai bytes decode into characters that break the lines apart.
setlocal
chcp 65001 >nul
cd /d "%~dp0backend"

REM Node installed but this terminal predates it? Fall back to the install path.
set "NODE=node"
where node >nul 2>&1 || set "NODE=%ProgramFiles%\nodejs\node.exe"

"%NODE%" server/camera-service.js

echo.
echo Camera service stopped.
pause
