@echo off
rem Archive Viewer: starts the local viewer and opens the browser. Close this window to stop.
title Archive Viewer
set OPEN_BROWSER=1
"%~dp0runtime\node.exe" "%~dp0app\bin\launch.mjs"
if errorlevel 1 pause
