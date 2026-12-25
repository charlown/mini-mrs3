@echo off
setlocal
cd /d "%~dp0"

rem Build portable directory edition (no self-extraction): output GigadeviceStudio-portable\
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

call npx --yes electron-builder@26.18.0 --dir --win --x64
if errorlevel 1 (
  echo Build failed.
  exit /b 1
)

if exist "GigadeviceStudio-portable" rmdir /s /q "GigadeviceStudio-portable"
xcopy "dist\win-unpacked" "GigadeviceStudio-portable" /e /i /q /y >nul
if errorlevel 1 (
  echo Copy portable folder failed.
  exit /b 1
)
if exist "GigadeviceStudio-portable\Gigadevice Studio.exe" (
  ren "GigadeviceStudio-portable\Gigadevice Studio.exe" "GigadeviceStudio.exe"
)
echo.
echo Output: %~dp0GigadeviceStudio-portable\GigadeviceStudio.exe
endlocal
