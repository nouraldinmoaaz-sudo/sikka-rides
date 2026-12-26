@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Starting SIKKA Production Server on http://localhost:8765 ...
echo Owner Database Dashboard: http://localhost:8765/admin
python -X utf8 server.py
pause
