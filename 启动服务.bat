@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0核心文件" || (echo 找不到核心文件，请先完整解压。 & pause & exit /b 1)
where node.exe >nul 2>nul || (echo 请先安装 Node.js 24。 & pause & exit /b 1)
node -e "process.exit(Number(process.versions.node.split('.')[0])>=24?0:1)" || (echo 请升级到 Node.js 24 或更高版本。 & pause & exit /b 1)
set "SAIG_PORT=3131"
echo 启动后请保留此窗口，关闭窗口即可停止服务。
set "ENVFILE="
if exist ".env.local" set "ENVFILE=--env-file=.env.local"
node --disable-warning=ExperimentalWarning --import ./server/log.js %ENVFILE% server/main.js --open
if errorlevel 1 pause
