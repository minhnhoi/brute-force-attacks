@echo off
setlocal
cd /d "%~dp0"

echo [1/4] Cai Python dependencies...
py -m pip install -r backend\requirements.txt
if errorlevel 1 goto :err

echo [2/4] Build engine neu chua co engine.exe...
if not exist engine\engine.exe (
  call engine\build.bat
  if errorlevel 1 echo [WARN] Build engine loi. Hay cai MinGW/g++ roi chay lai engine\build.bat
)

echo [3/4] Cai Node/Electron dependencies...
if not exist node_modules (
  npm install
  if errorlevel 1 goto :err
)

echo [4/4] Mo app Electron dev...
npm run dev
exit /b 0

:err
echo.
echo Loi cai dat/chay app. Kiem tra Python, Node.js, npm va internet.
pause
exit /b 1
