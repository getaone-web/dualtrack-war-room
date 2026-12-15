@echo off
chcp 65001 >nul
title 雙軌投資戰情室 · DualTrack Desk

cd /d "%~dp0"
if exist "%LOCALAPPDATA%\Programs\node-portable\node.exe" (
  set "PATH=%LOCALAPPDATA%\Programs\node-portable;%PATH%"
)

where node >nul 2>nul
if errorlevel 1 (
  echo [錯誤] 找不到 Node.js，請先安裝 Node.js 22 LTS 或確認 %LOCALAPPDATA%\Programs\node-portable 存在。
  pause
  exit /b 1
)

cd /d "%~dp0frontend"

if not exist "node_modules" (
  echo [1/3] 首次啟動，正在安裝前端套件...
  call npm.cmd install
  if errorlevel 1 (
    echo [錯誤] npm install 失敗。
    pause
    exit /b 1
  )
)

if not exist "dist" (
  echo [2/3] 正在建置戰情室正式版...
  call npm.cmd run build
  if errorlevel 1 (
    echo [錯誤] 建置失敗。
    pause
    exit /b 1
  )
)

echo [3/3] 正在啟動雙軌投資戰情室 (http://127.0.0.1:4173/) ...
echo 提示：關閉此視窗即可停止本機伺服器。
start "" cmd /c "ping -n 3 127.0.0.1 >nul && start http://127.0.0.1:4173/"
call npx.cmd vite preview --port 4173 --host 127.0.0.1
