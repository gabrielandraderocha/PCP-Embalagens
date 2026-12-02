@echo off
net session >nul 2>&1
if errorlevel 1 (
  echo.
  echo Clique com o botao direito neste arquivo e escolha "Executar como administrador".
  echo.
  pause
  exit /b 1
)
netsh advfirewall firewall delete rule name="PCP Embalagens" >nul 2>&1
netsh advfirewall firewall add rule name="PCP Embalagens" dir=in action=allow protocol=TCP localport=8080 profile=domain,private
echo.
echo Pronto: a porta 8080 foi liberada no firewall para a rede interna.
pause
