@echo off
rem Door monitor: one-click hosting with Docker on this computer or on another host over SSH.
rem
rem   host.bat                                  menu: pick the target and what to do
rem   host.bat --detached                       build and start in the background on this computer
rem   host.bat --logs                           build and start, then watch status and logs
rem   host.bat --stop                           stop the monitor (its data is kept)
rem   host.bat --set-password                   set a new page password (typed, never shown)
rem   host.bat --remote user@host               any of the above on a Docker host over SSH
rem   host.bat --port 8790                      host port
rem   host.bat --image name --tag 1.0.0         pull this image and version instead of building
rem   host.bat --skip-pull                      use an image already on the host: no build, no pull
setlocal
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\host.ps1" %*
set "code=%ERRORLEVEL%"
if "%~1"=="" pause
exit /b %code%
