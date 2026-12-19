@echo off
setlocal
cd /d "%~dp0"
call npm run build
if errorlevel 1 exit /b 1
node scripts/isolated.mjs
exit /b %errorlevel%
