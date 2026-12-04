@echo off
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\test-center\start-test-center.ps1" %*
if errorlevel 1 pause
