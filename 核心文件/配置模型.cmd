@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
echo 请粘贴 DeepSeek API 密钥并按回车。输入不会显示，仅保存在本机当前用户下。
node server/llm/setup.js
if errorlevel 1 (echo 配置失败，请检查密钥格式。) else (echo 已保存。请重启诊断服务，在首页点击测试模型。)
pause
