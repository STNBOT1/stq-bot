@echo off
cd /d "%~dp0"
title STQ Bot - Approve
node src\approve.js %1
pause
