@echo off
title Asif Outlook Sender
echo Starting the Outlook sender. Do not close this window.
if exist "%~dp0asif-outlook-sender.ps1" (
  powershell -STA -NoProfile -ExecutionPolicy Bypass -File "%~dp0asif-outlook-sender.ps1"
  pause
  exit /b 0
)
powershell -NoProfile -ExecutionPolicy Bypass -Command "Invoke-WebRequest -UseBasicParsing -Uri 'https://prm-swr.pages.dev/asif-outlook-sender.ps1' -OutFile ($env:TEMP + '\asif-outlook-sender.ps1')"
if errorlevel 1 (
  echo The file did not download.
  pause
  exit /b 1
)
powershell -STA -NoProfile -ExecutionPolicy Bypass -File "%TEMP%\asif-outlook-sender.ps1"
pause
