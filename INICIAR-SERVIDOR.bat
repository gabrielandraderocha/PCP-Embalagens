@echo off
title PCP Embalagens - servidor
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0servidor\servidor.ps1" -Porta 8080
echo.
echo O servidor parou. Se apareceu algum erro acima, tire uma foto e envie.
pause
