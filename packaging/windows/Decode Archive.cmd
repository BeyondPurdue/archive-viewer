@echo off
rem Decode Archive: choose a copy of an archive disk folder, then the viewer opens. Sources are only read.
title Archive Viewer - decode
set OPEN_BROWSER=1
"%~dp0runtime\node.exe" "%~dp0app\bin\launch.mjs" decode
if errorlevel 1 pause
