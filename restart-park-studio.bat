@echo off
rem Restart Park Studio server (stop existing 8792 process, start fresh in background, verify /api/health).
chcp 65001 >nul
setlocal

echo [1/3] Stopping existing Park Studio server...
call "%~dp0stop-park-studio.bat"

echo [2/3] Starting Park Studio server in background...
call "%~dp0start-park-studio-server.bat"

echo [3/3] Waiting for http://127.0.0.1:8792/api/health ...
for /l %%i in (1,1,30) do (
  curl -s --noproxy "*" -o nul -m 2 http://127.0.0.1:8792/api/health
  if not errorlevel 1 (
    echo [OK] Park Studio restarted and healthy: http://127.0.0.1:8792/
    exit /b 0
  )
  ping -n 2 127.0.0.1 >nul
)
echo [ERROR] Park Studio did not become healthy within 30s. Check %USERPROFILE%\.park-studio\logs\server.log
exit /b 1
