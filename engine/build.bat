@echo off
chcp 65001 >nul
echo Building C++ engine as STATIC exe...

where g++ >nul 2>nul
if %errorlevel% neq 0 (
    echo [ERROR] Khong tim thay g++.
    echo Hay cai MinGW-w64 / MSYS2 hoac dung Visual Studio Build Tools.
    echo Neu da cai MSYS2, mo MSYS2 UCRT64 hoac them C:\msys64\ucrt64\bin vao PATH.
    pause
    exit /b 1
)

g++ engine.cpp -O3 -std=c++17 -static -static-libgcc -static-libstdc++ -o engine.exe

if %errorlevel% neq 0 (
    echo [ERROR] Build failed.
    pause
    exit /b 1
)

echo [OK] Build done: engine.exe
echo [OK] Ban nay uu tien static de tranh loi 0xC0000135 / thieu DLL khi dong goi Electron.
pause
