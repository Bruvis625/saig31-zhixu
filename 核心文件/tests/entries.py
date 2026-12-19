"""Exercise the Windows launchers without opening Explorer windows."""
import os, subprocess, time
from pathlib import Path
from urllib.request import build_opener, ProxyHandler
from playwright.sync_api import sync_playwright

base=Path(__file__).resolve().parents[2]
env={**os.environ,'SAIG_CHECK_ONLY':'1','SAIG_VOICE':'off'}
def cmd(name):
    return ['cmd.exe','/d','/c',str(base/name)]
for filename in ['样例报告.bat','计时演示.bat','演示资料.bat']:
    out=subprocess.check_output(cmd(filename),env=env,timeout=10).decode('utf8').strip().strip('"')
    dest=Path(out)
    assert dest.exists() and dest.is_relative_to(base),out
    if filename=='样例报告.bat': assert len(list(dest.glob('*.pdf')))==3
    if filename=='演示资料.bat': assert len(list(dest.glob('*.png')))==5
    if filename=='计时演示.bat':
        with sync_playwright() as p:
            b=p.chromium.launch(channel='chrome')
            page=b.new_page(offline=True)
            page.goto(dest.as_uri())
            page.click('#play')
            page.locator('img').evaluate('img=>img.decode()')
            b.close()
    print('PASS',filename)
url=(base/'诊断主页.url').read_text().split('URL=')[1].strip()
opener=build_opener(ProxyHandler({}))
proc=subprocess.Popen(cmd('启动服务.bat'),env=env,stdin=subprocess.PIPE)
try:
    for i in range(20):
        try:
            url=(base/'诊断主页.url').read_text().split('URL=')[1].strip()
            with opener.open(url, timeout=1) as response:
                assert '知序' in response.read().decode()
            break
        except (OSError,IndexError):
            time.sleep(.2)
    else: raise RuntimeError('homepage not reachable')
    assert proc.poll() is None
    duplicate=subprocess.check_output(cmd('启动服务.bat'),env=env,stdin=subprocess.DEVNULL,timeout=10).decode('utf8')
    assert '诊断服务已在运行' in duplicate,duplicate
    print('PASS 启动服务.bat + 诊断主页.url + repeat')
finally:
    proc.stdin.close()
    proc.wait(timeout=8)
