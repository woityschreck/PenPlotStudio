@echo off
rem Starts PenPlot Studio on http://127.0.0.1:5180 and opens it in the default browser.
cd /d "%~dp0"
start "" http://127.0.0.1:5180/
python serve.py 5180
