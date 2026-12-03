@echo off
if not exist "%~dp0..\.cache" mkdir "%~dp0..\.cache"
powershell.exe -NoProfile -File "%~dp0diagnose-electron.ps1" > "%~dp0..\.cache\electron-interactive.log" 2>&1

