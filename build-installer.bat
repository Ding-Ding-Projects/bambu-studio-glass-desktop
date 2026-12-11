@echo off
rem See scripts\build-installer.ps1. Flags: /s silent, /run start after build (build.bat only).
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\build-installer.ps1" %*
exit /b %ERRORLEVEL%
