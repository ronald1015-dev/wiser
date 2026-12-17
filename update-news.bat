@echo off
chcp 65001 >nul
echo ========================================================
echo   Wiser HK - 10 Major HK Media Direct News Updater
echo   (HK01 / on.cc / TVB / Now / MingPao / SingTao /
echo    Yahoo HK / RTHK / info.gov.hk / Transport Dept)
echo ========================================================
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\update_news.ps1"
echo.
echo Press any key to close...
pause >nul
