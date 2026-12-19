"""Read-only Windows endpoint check. No audio capture, network requests or call control."""
import ctypes as c
from datetime import datetime
import json, msvcrt, time, sys, winreg
from pathlib import Path

root=Path(__file__).resolve().parents[1]
result=root/'通话检测结果.json'
winmm=c.WinDLL('winmm')
class Caps(c.Structure):
    _fields_=[('mid',c.c_ushort),('pid',c.c_ushort),('version',c.c_uint),
              ('name',c.c_wchar*32),('formats',c.c_uint),('channels',c.c_ushort),
              ('reserved',c.c_ushort),('support',c.c_uint)]

def label(raw):
    tags=['HONOR','荣耀','WIN RT','Hands-Free','Hands Free','HF Audio','HFP','Bluetooth','蓝牙',
          'A2DP','Realtek','NVIDIA','Virtual','虚拟','Cable','Voicemeeter','耳机','麦克风','扬声器',
          '立体声混音','Nahimic','vivo','Phone Link','手机连接','Galaxy','USB']
    return ' '.join(x for x in tags if x.lower() in raw.lower()) or '其他设备'

def value(key,field,default=''):
    try:return winreg.QueryValueEx(key,field)[0]
    except OSError:return default

def snapshot():
    info={'proxy':None}
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER,r'Software\Microsoft\Windows\CurrentVersion\Internet Settings') as key:
            info['proxy']=bool(value(key,'ProxyEnable',0))
    except OSError:pass
    for flow,io in [('Capture','In'),('Render','Out')]:
        active=[]
        try:
            with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE,'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\MMDevices\\Audio\\'+flow) as base:
                for i in range(winreg.QueryInfoKey(base)[0]):
                    try:
                        with winreg.OpenKey(base,winreg.EnumKey(base,i)) as endpoint:
                            if not value(endpoint,'DeviceState',0)&1:continue
                            with winreg.OpenKey(endpoint,'Properties') as props:
                                active.append(label(' '.join(str(value(props,n)) for n in [
                                 '{a45c254e-df1c-4efd-8020-67d146a850e0},2','{b3f8fa53-0004-438e-9003-51a46e139bfc},6'])))
                    except OSError:continue
            info[flow]=sorted(active)
        except OSError:info[flow]=None
        items=[]
        for i in range(getattr(winmm,'wave'+io+'GetNumDevs')()):
            caps=Caps()
            size=c.sizeof(Caps)-(4 if io=='In' else 0)
            if getattr(winmm,'wave'+io+'GetDevCapsW')(i,c.byref(caps),size)==0:
                items.append(label(caps.name))
        info['wave'+io]=sorted(items)
    return info

def main():
    if '--check' in sys.argv:
        print(json.dumps(snapshot(),ensure_ascii=False))
        return
    print('知序 · 蓝牙通话设备检测\n只检查本机设备变化和系统代理开关。不录音，不读取号码，不联网。\n')
    print('请关闭代理并连接「手机连接」。通话前按回车开始。')
    input()
    rows=[]
    def record(tag):
        info=snapshot()
        if not tag and rows and rows[-1]['devices']==info:return
        rows.append(dict(time=datetime.now().isoformat(timespec='seconds'),stage=tag or '设备变化',devices=info))
        tmp=result.with_suffix('.tmp')
        tmp.write_text(json.dumps(rows,ensure_ascii=False,indent=2),encoding='utf8')
        tmp.replace(result)
        print(rows[-1]['stage'],'  输入',len(info['waveIn']),'  输出',len(info['waveOut']),flush=True)
    record('通话前')
    print('请用电脑接听一通测试来电并保持约 10 秒。接通时按一次回车，挂断后再按一次。\n若接不通，请按 F。等待期间设备变化会自动保存。')
    connected=False
    until=time.monotonic()+300
    while time.monotonic()<until:
        if msvcrt.kbhit():
            key=msvcrt.getwch()
            if key.lower()=='f':
                record('未接通')
                break
            if key=='\r':
                if connected:
                    time.sleep(2)
                    record('挂断后')
                    break
                connected=True
                record('通话中')
                print('请在电脑上确认双方听得见。挂断后按回车。')
        record('')
        time.sleep(.45)
    else:record('等待超时')
    print('结果已保存在核心文件中的「通话检测结果.json」。可以恢复代理并返回聊天。')

if __name__=='__main__':main()
