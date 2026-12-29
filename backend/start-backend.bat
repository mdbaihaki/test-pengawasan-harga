@echo off
rem Forwarding stub: the scheduled task 'KIRO Backend' still points here.
rem Delete this folder after the task is changed to apps\api\start-backend.bat.
call "%~dp0..\apps\api\start-backend.bat"
