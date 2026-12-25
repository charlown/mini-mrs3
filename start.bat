@echo off
setlocal
cd /d "%~dp0"
set "ELECTRON_RUN_AS_NODE="
"..\miniblink132_261127\minielectron-v34.5.8-win32-x64.exe" . %*
exit /b %ERRORLEVEL%
