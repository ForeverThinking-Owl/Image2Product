@echo off
setlocal DisableDelayedExpansion
chcp 65001 >nul
set "PATH=%SystemRoot%\System32;%SystemRoot%\System32\WindowsPowerShell\v1.0;%SystemRoot%"
set "I2P_SOURCE=%~dp0"
set "I2P_STAGE="
set "I2P_CACHE=%LOCALAPPDATA%\Image2Project\Engines\Downloads"
set "I2P_ARCHIVE=cpython-3.12.16+20261215-x86_64-pc-windows-msvc-install_only_stripped.tar.gz"
set "I2P_HASH=51ce1061f62891598a63d3adefd55d4e6381ac82f2d2dbc7fe352511789831da"
echo Image2Project - Windows x64 preview
if not defined LOCALAPPDATA goto fail
echo This sets up the workspace, CAD models and engineering drawings for your account.
if exist "%I2P_SOURCE%offline\." (
  echo Offline kit. No downloads required.
) else (
  echo Online setup downloads verified dependencies from GitHub, Node.js and PyPI.
)
echo No photos or projects are sent. You will choose the application to connect.
if /i not "%PROCESSOR_ARCHITECTURE%"=="AMD64" goto fail
set "I2P_MODE="
if /i "%~1"=="--check-cad" (
  set "I2P_MODE=--check-cad"
  goto begin
)
if /i "%~1"=="--verify-local" (
  set "I2P_MODE=--verify-local"
  if not defined I2P_HOME goto fail
  if not exist "%I2P_SOURCE%offline\." goto fail
  goto begin
)
"%SystemRoot%\System32\choice.exe" /C YN /N /M "Continue? [Y/N] "
if not "%errorlevel%"=="1" exit /b 1
:begin
cd /d "%SystemRoot%\System32" || goto fail
if not exist "%I2P_CACHE%" mkdir "%I2P_CACHE%"
if not exist "%I2P_CACHE%" goto fail
set "I2P_TMP=%I2P_CACHE%\stage-%RANDOM%-%RANDOM%-%RANDOM%"
mkdir "%I2P_TMP%" || goto fail
set "I2P_STAGE=%I2P_TMP%"
set "I2P_FILE=%I2P_CACHE%\%I2P_ARCHIVE%"
powershell.exe -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; if((Get-FileHash -LiteralPath (Join-Path $env:I2P_SOURCE 'checks/check-local.py')).Hash -ne '@CHECKS@' -or (Get-FileHash -LiteralPath (Join-Path $env:I2P_SOURCE 'checks/local-cases.json')).Hash -ne '@CASES@' -or (Get-FileHash -LiteralPath (Join-Path $env:I2P_SOURCE 'windows-wheels.sha256')).Hash -ne '@WHEELS@' -or (Get-FileHash -LiteralPath (Join-Path $env:I2P_SOURCE 'windows-runtime.py')).Hash -ne '@RUNTIME@' -or (Get-FileHash -LiteralPath (Join-Path $env:I2P_SOURCE 'Image2Project-G44.mjs')).Hash -ne '@PAYLOAD@'){throw 'Extract all files from a verified installer'}" || goto fail
if /i "%I2P_MODE%"=="--verify-local" if not exist "%I2P_SOURCE%offline\." goto fail
if exist "%I2P_SOURCE%offline\." goto bundled
if exist "%I2P_FILE%" goto verify
:bundled
if exist "%I2P_SOURCE%offline\%I2P_ARCHIVE%" (
  copy /b "%I2P_SOURCE%offline\%I2P_ARCHIVE%" "%I2P_STAGE%\runtime.tar.gz" >nul || goto fail
) else (
  if exist "%I2P_SOURCE%offline\." goto fail
  curl.exe -q --fail --location --proto "=https" --proto-redir "=https" --connect-timeout 30 --max-time 600 --retry 2 -o "%I2P_STAGE%\runtime.tar.gz" "https://github.com/astral-sh/python-build-standalone/releases/download/20261215/cpython-3.12.16%%2B20261215-x86_64-pc-windows-msvc-install_only_stripped.tar.gz" || goto fail
)
set "I2P_FILE=%I2P_STAGE%\runtime.tar.gz"
:verify
powershell.exe -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; if((Get-FileHash -LiteralPath $env:I2P_FILE).Hash -ne $env:I2P_HASH){throw 'Python archive verification failed'}" || goto fail
if exist "%I2P_STAGE%\runtime.tar.gz" copy /b "%I2P_FILE%" "%I2P_CACHE%\%I2P_ARCHIVE%" >nul
rem Older Windows tar builds cannot read non-ASCII command-line paths.
if not exist "%I2P_STAGE%\runtime.tar.gz" copy /b "%I2P_FILE%" "%I2P_STAGE%\runtime.tar.gz" >nul || goto fail
cd /d "%I2P_STAGE%" || goto fail
"%SystemRoot%\System32\tar.exe" -xzf runtime.tar.gz || goto fail
cd /d "%SystemRoot%\System32" || goto fail
"%I2P_STAGE%\python\python.exe" -X utf8 -IB "%I2P_SOURCE%windows-runtime.py" %I2P_MODE% || goto fail
rmdir /s /q "%I2P_STAGE%"
if not defined I2P_MODE pause
exit /b 0
:fail
cd /d "%SystemRoot%\System32"
if defined I2P_STAGE rmdir /s /q "%I2P_STAGE%"
echo Setup incomplete. Check the message above, Windows x64, disk space and download access.
echo Keep any existing projects. See INSTALL.md for offline files and recovery.
if not defined I2P_MODE pause
exit /b 1
