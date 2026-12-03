@echo off
chcp 65001 >nul
cd /d "%~dp0"

set "NODE="
where node >nul 2>&1 && set "NODE=node"
if not defined NODE if exist "%LOCALAPPDATA%\Programs\cursor\resources\app\resources\helpers\node.exe" (
  set "NODE=%LOCALAPPDATA%\Programs\cursor\resources\app\resources\helpers\node.exe"
)
if not defined NODE (
  echo Node.js가 없습니다. https://nodejs.org 에서 LTS를 설치한 뒤 다시 실행하세요.
  pause
  exit /b 1
)

echo 전시 서버를 시작합니다. 이 창을 닫으면 서버도 꺼집니다.
"%NODE%" exhibit-server.mjs
echo.
echo 서버가 종료되었습니다.
pause
