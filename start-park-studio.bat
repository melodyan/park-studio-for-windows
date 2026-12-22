@echo off
chcp 65001 >nul
setlocal
set "ROOT=%~dp0park-studio"
cd /d "%ROOT%"

if not exist "%ROOT%\.venv\Scripts\python.exe" (
  echo [ERROR] Python venv not found: %ROOT%\.venv
  echo Rebuild:
  echo   cd /d "%ROOT%"
  echo   python -m venv .venv
  echo   .venv\Scripts\python.exe -m pip install -e .
  pause
  exit /b 1
)

rem If server is already running, just open the page.
curl -s --noproxy "*" -o nul -m 2 http://127.0.0.1:8792/api/health
if not errorlevel 1 (
  start "" "http://127.0.0.1:8792/"
  exit /b 0
)

call "%~dp0start-park-studio-server.bat"

for /l %%i in (1,1,30) do (
  curl -s --noproxy "*" -o nul -m 2 http://127.0.0.1:8792/api/health
  if not errorlevel 1 goto ready
  ping -n 2 127.0.0.1 >nul
)
echo [WARN] Server not responding after 30s, opening page anyway.

:ready
start "" "http://127.0.0.1:8792/"
exit /b 0
