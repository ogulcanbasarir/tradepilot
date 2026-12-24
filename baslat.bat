@echo off
title TradePilot
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js bulunamadi. Bilgisayari yeniden baslatip tekrar dene. & pause & exit /b 1)
if not exist node_modules (
  echo Ilk kurulum yapiliyor, birkac dakika surebilir...
  call npm install || (echo Kurulum basarisiz oldu. Bu pencerenin ekran goruntusunu gonder. & pause & exit /b 1)
)
echo.
echo Site hazir olunca tarayicida http://localhost:3000 adresini ac.
echo Durdurmak icin bu pencereyi kapat.
echo.
call npm run dev
pause
