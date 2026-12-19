@echo off
setlocal
cd /d "%~dp0"
set "fw=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319"
if not exist "LocalApp" mkdir LocalApp
"%fw%\csc.exe" /utf8output /nologo /r:System.Drawing.dll /r:System.ServiceProcess.dll /platform:x64 /out:LocalApp\probe.exe /r:"%fw%\System.Runtime.WindowsRuntime.dll" Link.cs Probe.cs || exit /b 1
copy /y "AppxManifest.xml" "LocalApp\AppxManifest.xml" >nul || exit /b 1
LocalApp\probe.exe --assets || exit /b 1
LocalApp\probe.exe --self-test
