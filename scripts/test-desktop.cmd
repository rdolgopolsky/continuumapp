@echo off
if not exist "%~dp0..\.cache" mkdir "%~dp0..\.cache"
powershell.exe -NoProfile -File "%~dp0test-desktop.ps1" %* > "%~dp0..\.cache\desktop-interactive.log" 2>&1

