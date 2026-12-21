@echo off
title SonicRetroARCH arcade manager
cd /d "%~dp0"
set "CHECK=import sys; sys.exit(sys.version_info < (3, 8))"
set "PY="
rem The ready-to-run download brings its own Python.
if exist "%~dp0python\python.exe" set PY="%~dp0python\python.exe"
if defined PY goto start
py -3 -c "%CHECK%" >nul 2>nul && set "PY=py -3"
if not defined PY python -c "%CHECK%" >nul 2>nul && set "PY=python"
if not defined PY goto nopython
:start
rem Stay open only when something went wrong.
%PY% server.py %* || pause
exit /b

:nopython
echo Python 3.8 or newer is needed. Get it from https://www.python.org/downloads/
echo Tick "Add python.exe to PATH" in the installer, then start this file again.
pause
exit /b 1
