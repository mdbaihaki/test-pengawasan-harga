@echo off
cd /d "%~dp0"
set "CORS_ORIGIN=https://test-pengawasan-harga.vercel.app"
npm run dev > backend-dev.log 2>&1
