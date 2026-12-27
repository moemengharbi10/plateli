@echo off
rem PLATELI V4 - test local : base en memoire, SMS et WhatsApp simules, aucun message reel, jamais la vraie base
cd /d "%~dp0"
title PLATELI V4 - test local
if not exist node_modules (
  echo Installation des dependances...
  call npm install || goto :err
)
set PLATELI_NO_ENV_FILE=1
set ADMIN_PASSWORD=
set SMS_PROVIDER=mock
set WHATSAPP_PROVIDER=mock
set ADMIN_PHONE_1=+21620000001
set ADMIN_PHONE_2=+21620000002
echo.
echo   Site  : http://localhost:3000
echo   Admin : http://localhost:3000/#admin   (mot de passe : admin123)
echo   Laissez cette fenetre ouverte. Pour arreter : Ctrl+C puis O.
echo.
start "" /min powershell -NoProfile -Command "Start-Sleep 3; Start-Process 'http://localhost:3000'; Start-Process 'http://localhost:3000/#admin'"
call npm start
goto :eof
:err
echo L installation a echoue : verifiez la connexion Internet puis relancez.
pause
