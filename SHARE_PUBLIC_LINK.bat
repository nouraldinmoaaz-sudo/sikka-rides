@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Starting SIKKA Public HTTPS Link (Serveo)...
ssh -T -o StrictHostKeyChecking=no -o ServerAliveInterval=30 -R 80:127.0.0.1:8765 serveo.net
pause
