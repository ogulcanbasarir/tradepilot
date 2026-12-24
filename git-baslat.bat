@echo off
title TradePilot Git kurulumu
cd /d "%~dp0"
where git >nul 2>nul || (echo Git bulunamadi. & pause & exit /b 1)
if exist .git (echo Git gecmisi zaten kurulu, bir sey degistirilmedi. & pause & exit /b 0)
if not exist tradepilot-gecmis.bundle (echo tradepilot-gecmis.bundle dosyasi bulunamadi. & pause & exit /b 1)
git init -q -b main || goto hata
git config core.autocrlf false
git config user.name >nul 2>nul || git config user.name "Ogulcan Basarir"
git config user.email >nul 2>nul || git config user.email "ogulcan@tradepilot.local"
git fetch -q tradepilot-gecmis.bundle main || goto hata
git reset -q --mixed FETCH_HEAD || goto hata
rem Yerine yenisi gelen iki eski dosya
if exist components\SupplierTable.tsx del components\SupplierTable.tsx
if exist components\TrendChart.tsx del components\TrendChart.tsx
echo.
echo Kayitli surumler:
git --no-pager log --oneline
echo.
echo Kaydedilmemis degisiklikler (bos olmali):
git status --short
echo.
echo Tamam. Git gecmisi kuruldu.
pause
exit /b 0
:hata
echo Kurulum tamamlanamadi. Bu pencerenin ekran goruntusunu gonder.
pause
exit /b 1
