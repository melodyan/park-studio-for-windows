@echo off
rem Park Studio background server launcher (no browser, silent via pythonw.exe). Used by Windows Startup shortcut.
chcp 65001 >nul
setlocal
set "ROOT=%~dp0park-studio"
cd /d "%ROOT%"

set "PY=%ROOT%\.venv\Scripts\pythonw.exe"
if not exist "%PY%" set "PY=%ROOT%\.venv\Scripts\python.exe"
if not exist "%PY%" exit /b 1

set "PYTHONUTF8=1"
set "PYTHONIOENCODING=utf-8"
rem Hide GPU so faster-whisper device=auto falls back to CPU (no cuBLAS12/cuDNN installed)
set "CUDA_VISIBLE_DEVICES=-1"

rem Already running? Exit silently.
curl -s --noproxy "*" -o nul -m 2 http://127.0.0.1:8792/api/health
if not errorlevel 1 exit /b 0

start "" "%PY%" -m park_studio.server serve --host 127.0.0.1 --port 8792
exit /b 0
