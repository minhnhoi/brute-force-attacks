@echo off
setlocal
cd /d "%~dp0"

echo ========================================
echo  RUN WEB TEST - YSt Adaptive Tools
echo ========================================
echo Thu muc hien tai: %CD%
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [LOI] Chua cai Node.js / npm.
  pause
  exit /b 1
)
where npm >nul 2>nul
if errorlevel 1 (
  echo [LOI] Chua nhan lenh npm.
  pause
  exit /b 1
)

echo [1/4] Cai/cap nhat Node deps de lay Socket.IO client local...
call npm install
if errorlevel 1 goto :err
call npm run prepare:socket
if errorlevel 1 goto :err

echo.
echo [2/4] Cai Python deps...
py -3 --version >nul 2>nul
if errorlevel 1 (
  echo [LOI] Chua cai Python hoac lenh py -3 chua dung.
  pause
  exit /b 1
)
py -3 -m pip install -r backend\requirements.txt
if errorlevel 1 goto :err

echo.
echo [3/4] Kiem tra file Socket.IO client...
if not exist frontend\vendor\socket.io.min.js (
  echo [LOI] Thieu frontend\vendor\socket.io.min.js
  echo Chay lai: npm install
  pause
  exit /b 1
)

echo.
echo [4/4] Mo backend web tai http://127.0.0.1:5000
echo Kiem tra backend: http://127.0.0.1:5000/api/health
echo.
start "" http://127.0.0.1:5000
py -3 backend\app.py
pause
exit /b 0

:err
echo.
echo [LOI] Chay web test that bai. Keo len tren xem dong loi cu the.
pause
exit /b 1
