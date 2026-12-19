@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
set "PYTHONUTF8=1"
python -X utf8 -I tests\call_devices.py
pause
