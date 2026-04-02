$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

Write-Host "[1/3] 检查 Node.js 与 npm ..."
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host "未检测到 Node.js，请先安装 Node.js 18+：https://nodejs.org/" -ForegroundColor Red
  Read-Host "按回车退出"
  exit 1
}
if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
  Write-Host "未检测到 npm，请重新安装 Node.js。" -ForegroundColor Red
  Read-Host "按回车退出"
  exit 1
}

Write-Host "[2/3] 安装依赖（首次会稍慢）..."
if (-not (Test-Path "node_modules")) {
  npm install
} else {
  Write-Host "已存在 node_modules，跳过安装。"
}

Write-Host "[3/3] 启动游戏开发服务器..."
Start-Process "http://localhost:5173"
npm run dev
