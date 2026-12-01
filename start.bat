@echo off
rem Starts PenPlot Studio on http://127.0.0.1:5180 and opens it in the default browser.
rem Keep the window open while you work; closing it stops PenPlot Studio.
cd /d "%~dp0"
title PenPlot Studio

set "PY="
where python >nul 2>nul && python -c "import sys" >nul 2>nul && set "PY=python"
if not defined PY where py >nul 2>nul && set "PY=py -3"
if not defined PY (
  echo.
  echo  Python was not found.
  echo.
  echo  Install Python 3 from https://www.python.org/downloads/
  echo  and tick "Add python.exe to PATH" in the installer.
  echo  Or run in a terminal:  winget install Python.Python.3.12
  echo.
  echo  Then double-click start.bat again.
  echo.
  pause
  exit /b 1
)

%PY% serve.py 5180 --open
if errorlevel 2 (
  echo  PenPlot Studio was already running - it has been opened in your browser.
  timeout /t 5 >nul
  exit /b 0
)
if errorlevel 1 (
  echo.
  echo  PenPlot Studio stopped with an error ^(see above^).
  echo.
  pause
)
