@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0核心文件\bluetooth" || exit /b 1
if not exist LocalApp\probe.exe call build.cmd
if not exist LocalApp\probe.exe goto done
if /I "%~1"=="--check" (
  LocalApp\probe.exe --status
  exit /b
)
if /I "%~1"=="--trace" (
  LocalApp\probe.exe --trace 90
  exit /b
)
echo.
echo 知序  /  vivo X100s 本地蓝牙通话
echo 不用手机连接、不扫码。不会自动拨号、接听或改默认音频。
echo.
echo D  只读排查断连 90 秒，不开麦、不要求线路权限
echo C  启动本机注册版，检查蓝牙直连
echo R  注册本机测试版，仅首次需要，将另行确认
echo T  检查已有通话音频，输入 TEST 后才测试声音
echo Q  退出
choice /C DCRTQ /N /M "请选择 D、C、R、T 或 Q："
if errorlevel 5 exit /b
if errorlevel 4 goto watch
if errorlevel 3 goto register
if errorlevel 2 goto connect
if errorlevel 1 goto trace
exit /b
:trace
LocalApp\probe.exe --trace 90
goto done
:watch
echo 直接按回车即可检查已连接的通话端点。
LocalApp\probe.exe --watch
goto done
:register
call 注册本机测试版.cmd
if errorlevel 1 exit /b 1
:connect
powershell.exe -NoProfile -Command "$ErrorActionPreference='Stop';try{$pkg=Get-AppxPackage -Name SAIG.Zhixu.BluetoothProbe;if(!$pkg){exit 2};if($pkg.InstallLocation -ne (Resolve-Path '.\LocalApp').Path){exit 3};Start-Process -FilePath explorer.exe -ArgumentList ('shell:AppsFolder\'+$pkg.PackageFamilyName+'!Probe');exit 0}catch{exit 1}"
if errorlevel 3 (
  echo 检测到另一目录的注册版，请从原目录启动。
  goto done
)
if errorlevel 2 (
  echo 尚未注册。请重新运行此入口，选择 R 查看本地注册说明。
  goto done
)
if errorlevel 1 (
  echo Windows 无法查询或启动注册版。请从开始菜单打开「知序蓝牙通话检测」。
  goto done
)
echo 请在新窗口输入 C 并回车。若显示拒绝访问，请保留错误信息，不用拨号。
exit /b
:done
pause
