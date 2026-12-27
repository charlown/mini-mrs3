@echo off
setlocal
cd /d "%~dp0"

rem Build single-file portable exe (runtime: minielectron v34.5.8)
set "ELECTRON_RUN_AS_NODE="
set "CSC_IDENTITY_AUTO_DISCOVERY=false"
set "ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/"
set "PATH=%PATH%;%SystemRoot%\System32\WindowsPowerShell\v1.0"

if not exist "build\electron-dist\electron.exe" (
  mkdir "build\electron-dist" >nul 2>nul
  copy /y "..\miniblink132_261127\minielectron-v34.5.8-win32-x64.exe" "build\electron-dist\electron.exe" >nul
  if errorlevel 1 (
    echo Missing runtime: ..\miniblink132_261127\minielectron-v34.5.8-win32-x64.exe
    exit /b 1
  )
)

call npx --yes electron-builder@26.18.0 --win portable --x64
if errorlevel 1 (
  echo Build failed.
  exit /b 1
)

copy /y "dist\RTTForGigadeviceStudio.exe" "RTTForGigadeviceStudio.exe" >nul
echo.
echo Output: %~dp0RTTForGigadeviceStudio.exe
endlocal
