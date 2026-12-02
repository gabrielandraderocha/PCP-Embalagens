@echo off
powershell -NoProfile -ExecutionPolicy Bypass -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Startup')+'\PCP Embalagens servidor.lnk'); $s.TargetPath='%~dp0INICIAR-SERVIDOR.bat'; $s.WorkingDirectory='%~dp0'; $s.WindowStyle=7; $s.Save()"
echo.
echo Pronto: o servidor vai abrir sozinho (minimizado) quando este usuario entrar no Windows.
echo Para desfazer, apague o atalho "PCP Embalagens servidor" da pasta Inicializar (Win+R, digite shell:startup).
pause
