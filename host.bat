@echo off
setlocal
where.exe pwsh.exe >nul 2>nul
if errorlevel 1 goto windows_powershell
pwsh.exe -NoProfile -File "%~dp0host.ps1" %*
exit /b %ERRORLEVEL%

:windows_powershell
powershell.exe -NoProfile -File "%~dp0host.ps1" %*
exit /b %ERRORLEVEL%
