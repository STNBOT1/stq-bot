@echo off
cd /d "%~dp0"
title STQ Bot - Install
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Installing it now...
  winget install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements
  echo.
  echo Node.js installed. Close this window and run install.bat again.
  pause
  exit /b
)
echo Installing bot packages...
call npm install
echo Installing the browser used to draw the cards...
call npx playwright install chromium
if not exist .env copy .env.example .env >nul
echo.
echo Done. Notepad will open: fill in your keys, save, then run test.bat
notepad .env
pause
