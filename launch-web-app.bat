@echo off
setlocal
for /f "usebackq tokens=*" %%p in (`powershell -NoProfile -Command "$c = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1; if ($c) { $c.OwningProcess }"`) do (
	taskkill /PID %%p /F >nul 2>nul
)
start "Honolulu Restaurant Web App" "C:\Program Files\nodejs\node.exe" "%~dp0server.js"
endlocal