@echo off
if /i "%~1"=="-Web" goto web
start "" "%SystemRoot%\System32\wscript.exe" //B //NoLogo "%~dp0start-continuum.vbs" %*
exit /b 0
:web
powershell.exe -NoLogo -NoProfile -File "%~dp0start-continuum.ps1" %*
if errorlevel 1 pause
