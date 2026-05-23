@echo off
setlocal
cd /d "%~dp0"

set BACKEND_EXE=backend_dist\yst-backend.exe

echo ========================================
echo  BUILD ELECTRON EXE - YSt Adaptive Tools
echo ========================================
echo Thu muc hien tai: %CD%
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [LOI] Chua cai Node.js hoac terminal chua nhan lenh node.
  echo Tai Node.js LTS, cai xong mo lai PowerShell/CMD.
  goto :err
)

where npm >nul 2>nul
if errorlevel 1 (
  echo [LOI] Chua cai npm hoac terminal chua nhan lenh npm.
  goto :err
)

echo [1/7] Kiem tra Python va cai dependencies...
py -3 --version >nul 2>nul
if errorlevel 1 (
  echo [LOI] Chua cai Python hoac lenh py -3 chua dung.
  echo Cai Python 3 va tick Add Python to PATH.
  goto :err
)
py -3 -m pip install -r backend\requirements.txt
if errorlevel 1 (
  echo [LOI] Cai Python dependencies that bai.
  goto :err
)

echo.
echo [2/7] Cai PyInstaller de dong goi backend thanh file exe...
py -3 -m pip install pyinstaller
if errorlevel 1 (
  echo [LOI] Cai PyInstaller that bai.
  goto :err
)

echo.
echo [3/7] Rebuild C++ engine dang STATIC de tranh loi thieu DLL khi dong goi...
call engine\build_static.bat
if errorlevel 1 (
  echo [LOI] Build static engine loi. Hay cai MinGW/MSYS2 g++ roi chay lai.
  goto :err
)
if not exist engine\engine.exe (
  echo [LOI] Khong thay engine\engine.exe sau khi build static.
  goto :err
)

rem Fallback: neu compiler van tao exe dong, copy DLL MinGW can thiet vao engine\
for %%D in (libstdc++-6.dll libgcc_s_seh-1.dll libwinpthread-1.dll) do (
  if not exist "engine\%%D" (
    for /f "delims=" %%P in ('where %%D 2^>nul') do (
      if exist "%%P" copy /y "%%P" "engine\%%D" >nul
    )
  )
)

echo.
echo [4/7] Build backend Python thanh %BACKEND_EXE%...
if exist backend_dist rmdir /s /q backend_dist
if exist build\pyinstaller rmdir /s /q build\pyinstaller
py -3 -m PyInstaller ^
  --clean ^
  --noconfirm ^
  --onefile ^
  --name yst-backend ^
  --distpath backend_dist ^
  --workpath build\pyinstaller ^
  --specpath build\pyinstaller ^
  --hidden-import=engineio.async_drivers.threading ^
  --hidden-import=simple_websocket ^
  backend\app.py
if errorlevel 1 (
  echo [LOI] Build backend exe that bai.
  goto :err
)
if not exist %BACKEND_EXE% (
  echo [LOI] Khong thay %BACKEND_EXE% sau khi build.
  goto :err
)

echo.
echo [5/7] Cai / cap nhat Node/Electron dependencies va Socket.IO client...
call npm install
if errorlevel 1 goto :err
call npm run prepare:socket
if errorlevel 1 goto :err
if not exist frontend\vendor\socket.io.min.js (
  echo [LOI] Khong tao duoc frontend\vendor\socket.io.min.js
  goto :err
)

echo.
echo [6/7] Don cache electron-builder de tranh loi winCodeSign symbolic link...
if exist "%LOCALAPPDATA%\electron-builder\Cache\winCodeSign" rmdir /s /q "%LOCALAPPDATA%\electron-builder\Cache\winCodeSign"
if exist release rmdir /s /q release

echo.
echo [7/7] Build ban cai dat Windows...
call npm run dist
if errorlevel 1 goto :err

echo.
echo Kiem tra output...
if not exist release (
  echo [LOI] Build xong nhung khong thay thu muc release.
  goto :err
)

echo.
echo Hoan tat. File output nam trong thu muc:
echo %CD%\release
echo.
dir /b release

echo.
echo Cach test nhanh:
echo  1. Vao release\win-unpacked\
echo  2. Chay "YSt Adaptive Tools.exe"
echo  3. App se tu mo backend_dist\yst-backend.exe roi load giao dien.
echo.
echo Neu backend loi, xem log trong appData: %%APPDATA%%\YSt Adaptive Tools\logs\electron-backend.log
pause
exit /b 0

:err
echo.
echo Build loi. Hay keo len tren xem dong LOI cu the.
echo Neu thay loi "Cannot create symbolic link" tai winCodeSign:
echo  1. Dong cua so nay.
echo  2. Mo PowerShell/CMD bang Run as administrator.
echo  3. Chay lai: .\BUILD_ELECTRON_EXE.bat
echo Hoac bat Windows Developer Mode roi chay lai.
pause
exit /b 1
