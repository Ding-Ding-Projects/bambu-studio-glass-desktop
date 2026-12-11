@echo off
rem See scripts\build.ps1. Flags: /s silent, /run start after build (build.bat only).
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\build.ps1" %*
exit /b %ERRORLEVEL%
