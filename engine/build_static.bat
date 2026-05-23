@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

echo Building STATIC C++ engine...
echo Thu muc engine: %CD%

where g++ >nul 2>nul
if errorlevel 1 (
    if exist "C:\msys64\ucrt64\bin\g++.exe" set "PATH=C:\msys64\ucrt64\bin;%PATH%"
)
where g++ >nul 2>nul
if errorlevel 1 (
    if exist "C:\msys64\mingw64\bin\g++.exe" set "PATH=C:\msys64\mingw64\bin;%PATH%"
)

where g++ >nul 2>nul
if errorlevel 1 (
    echo [ERROR] Khong tim thay g++.
    echo Goi y: cai MSYS2, mo MSYS2 UCRT64, chay: pacman -S --needed mingw-w64-ucrt-x86_64-gcc
    echo Hoac them C:\msys64\ucrt64\bin vao PATH roi chay lai file nay.
    pause
    exit /b 1
)

echo Compiler dang dung:
where g++

if exist engine.exe del /f /q engine.exe
g++ engine.cpp -O3 -std=c++17 -static -static-libgcc -static-libstdc++ -o engine.exe

if errorlevel 1 (
    echo [ERROR] Build static engine failed.
    pause
    exit /b 1
)

if not exist engine.exe (
    echo [ERROR] Build xong nhung khong thay engine.exe.
    pause
    exit /b 1
)

echo [OK] Build done: %CD%\engine.exe
echo [OK] Neu truoc do app bao code 3221225781 thi hay dong goi lai Electron sau khi build static.
pause
endlocal
