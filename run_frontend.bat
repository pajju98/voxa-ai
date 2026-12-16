@echo off
echo Starting SmartVoice Frontend (Vite + React)...
cd frontend
if not exist node_modules (
    echo Installing npm dependencies...
    npm install
)
npm run dev
pause
