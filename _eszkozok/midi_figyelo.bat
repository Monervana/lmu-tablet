@echo off
rem Kiirja, milyen jelet kuld a MIDI kontroller (hibakereseshez).
cd /d "%~dp0.."
where py >nul 2>nul
if errorlevel 1 (
  echo A Python nincs telepitve. Telepitsd a python.org-rol, aztan inditsd ujra.
  pause
  exit /b 1
)
set PYTHONPATH=%CD%
py _eszkozok\midi_figyelo.py
pause
