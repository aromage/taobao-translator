@echo off
chcp 65001 >nul
title Taobao Image Translator
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is required. Install it from https://nodejs.org and run this file again.
  pause
  exit /b 1
)
node "%~dp0helper\server.mjs"
pause
