@echo off
rem Csak a tabletes kijelzo, MIDI es gombok nelkul.
cd /d "%~dp0.."
py telemetria.py
pause
