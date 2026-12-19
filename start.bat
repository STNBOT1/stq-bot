@echo off
cd /d "%~dp0"
title STQ Bot
:loop
node src\bot.js
echo Bot stopped. Restarting in 10 seconds...
timeout /t 10 /nobreak >nul
goto loop
