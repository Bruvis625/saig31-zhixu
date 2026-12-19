@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0核心文件" || exit /b 1
echo 千问原生语音  /  阿里云百炼华北2（北京）
echo 配置后在浏览器点刷新配置，再用虚构资料试通话。
node server/llm/setup-omni.js
if errorlevel 1 (echo 配置失败，请检查输入。) else (echo 已加密保存在本机当前用户下。)
pause
