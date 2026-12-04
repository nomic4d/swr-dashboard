@echo off
title Asif Outlook Sender
echo Outlook sender start ho raha hai. Is window ko band mat karo.
powershell -NoProfile -ExecutionPolicy Bypass -Command "Invoke-WebRequest -UseBasicParsing -Uri 'https://prm-swr.pages.dev/asif-outlook-sender.ps1' -OutFile ($env:TEMP + '\asif-outlook-sender.ps1')"
if errorlevel 1 (
  echo File download nahi hui.
  pause
  exit /b 1
)
powershell -STA -NoProfile -ExecutionPolicy Bypass -File "%TEMP%\asif-outlook-sender.ps1"
pause
