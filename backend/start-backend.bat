@echo off
cd /d "%~dp0"
npm run dev > backend-dev.log 2>&1
