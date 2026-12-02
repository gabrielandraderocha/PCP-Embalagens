@echo off
title PCP Embalagens - servidor (Python)
cd /d "%~dp0"
python "%~dp0servidor\servidor.py" 8080
if errorlevel 9009 echo Python nao esta instalado neste computador. Use o INICIAR-SERVIDOR.bat.
pause
