@echo off
cd /d "%~dp0.."
node --env-file-if-exists=.env.development.local scripts/plaud-cloud-bridge.mjs
if errorlevel 1 pause
