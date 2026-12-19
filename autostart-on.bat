@echo off
cd /d "%~dp0"
echo Making the bot start automatically when you log in to Windows...
schtasks /create /tn "STQ Bot" /tr "\"%~dp0start.bat\"" /sc onlogon /f
echo Turning off sleep while plugged in...
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0
echo Done.
pause
