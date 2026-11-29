@echo off
title VectorOS
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0iniciar-vectoros.ps1"
if errorlevel 1 (
    pause
    exit /b 1
)