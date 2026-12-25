@echo off
rem Double-click to install the usage-band mod on Windows (runs setup.ps1).
rem Remove it again with:  setup.cmd -Uninstall
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup.ps1" %*
pause
