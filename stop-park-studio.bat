@echo off
rem Stop the Park Studio server listening on 127.0.0.1:8792 cleanly.
chcp 65001 >nul
setlocal

powershell -NoProfile -Command "$conns = Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort 8792 -State Listen -ErrorAction SilentlyContinue; if (-not $conns) { Write-Host '[INFO] Park Studio (127.0.0.1:8792) is not running.'; exit 0 }; $pids = $conns | Select-Object -ExpandProperty OwningProcess -Unique; foreach ($p in $pids) { Write-Host ('[INFO] Stopping PID ' + $p + '...'); Stop-Process -Id $p -Force -ErrorAction SilentlyContinue }; Write-Host '[OK] Stopped.'"

for /l %%i in (1,1,15) do (
  curl -s --noproxy "*" -o nul -m 1 http://127.0.0.1:8792/api/health
  if errorlevel 1 exit /b 0
  ping -n 2 127.0.0.1 >nul
)
echo [WARN] Port 8792 still responded after 15s.
exit /b 1
