@echo off
chcp 65001 >nul
setlocal
set "dest=%~dp0核心文件\delivery\examples"
if not exist "%dest%" (echo 找不到资料，请完整解压后再试。 & pause & exit /b 1)
if "%SAIG_CHECK_ONLY%"=="1" (echo "%dest%" & exit /b 0)
start "" "%dest%"
