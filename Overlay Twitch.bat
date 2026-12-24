@echo off
chcp 65001 >nul
title Overlay Twitch
cd /d "%~dp0"
set "NODE=node"
node -e "process.exit(+process.versions.node.split('.')[0]<22?1:0)" >nul 2>&1 && goto run
set "NODE=%~dp0moteur\node.exe"
if exist "%NODE%" goto run
echo Premier lancement : telechargement du moteur Node.js, environ 90 Mo...
set "ARCH=x64"
if /i "%PROCESSOR_ARCHITECTURE%"=="ARM64" set "ARCH=arm64"
if not exist moteur mkdir moteur
curl -fL# -o "moteur\node.tmp" "https://nodejs.org/dist/v24.24.0/win-%ARCH%/node.exe" || goto fail
move /y "moteur\node.tmp" "%NODE%" >nul
:run
"%NODE%" serveur.mjs
if errorlevel 1 pause
exit /b
:fail
echo Telechargement impossible. Verifie ta connexion internet, puis relance.
pause
