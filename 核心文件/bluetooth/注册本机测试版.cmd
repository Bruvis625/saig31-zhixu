@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0" || exit /b 1
echo 知序蓝牙通话检测  /  仅注册到当前 Windows 用户
echo 本地测试版声明桌面应用、通话线路管理、蓝牙和麦克风能力。
echo 该操作需要 Windows 开发者模式，不会自动修改系统设置或安装证书。
echo 若不希望启用开发者模式，可按 N 退出，使用 D 做只读排查。
echo 注册后请勿移动 LocalApp，可在 Windows 设置的已安装应用中卸载。
choice /C YN /N /M "确认注册此应用？按 Y 继续，N 退出："
if errorlevel 2 exit /b 1
if not errorlevel 1 exit /b 1
call build.cmd || goto failed
powershell.exe -NoProfile -Command "$ErrorActionPreference='Stop';try{$dir=(Resolve-Path '.\LocalApp').Path;$old=Get-AppxPackage -Name SAIG.Zhixu.BluetoothProbe;if($old -and $old.InstallLocation -ne $dir){Write-Host '已注册其他目录的版本，请先核对。';exit 1};Add-AppxPackage -Register (Join-Path $dir 'AppxManifest.xml');$pkg=Get-AppxPackage -Name SAIG.Zhixu.BluetoothProbe;if(!$pkg -or $pkg.InstallLocation -ne $dir){exit 1};exit 0}catch{Write-Host $_.Exception.Message;exit 1}"
if errorlevel 1 goto failed
echo 已注册。请从「蓝牙通话验证」选 C 或打开开始菜单中的「知序蓝牙通话检测」。
exit /b 0
:failed
echo 注册未完成。可在 Windows 设置中搜索「开发者模式」核对状态，无需开启设备门户或设备发现。
pause
exit /b 1
