@echo off
rem Stand-in for pkg-config on Windows, used only when no real one is found.
rem The source fork asks for pkg-config while configuring even when its interface
rem is not built. This answers the version check and knows no packages.
if "%~1"=="--version" (
  echo 0.29.2
  exit /b 0
)
exit /b 1
