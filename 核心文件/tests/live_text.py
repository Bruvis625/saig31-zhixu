"""Opt-in test with a configured cloud provider and fictional business facts only."""
import sys,time,pymupdf
from pathlib import Path
from playwright.sync_api import sync_playwright
assert sys.argv[1]=='--live'
base=(Path(__file__).resolve().parents[2]/'诊断主页.url').read_text().split('URL=')[1].strip().rstrip('/')
assert base.startswith('http://127.0.0.1:')
with sync_playwright() as p:
 b=p.chromium.launch(channel="chrome")
 a=b.new_page(locale='zh-CN')
 a.goto(base)
 a.set_default_timeout(50000)
 a.click('#liveCall')
 start=time.monotonic()
 a.click('#typeLive')
 def status():
  a.wait_for_selector('body:not([aria-busy])')
  assert 'deepseek-flash' in a.inner_text('.state')
  assert '本轮未完成' not in a.inner_text('main')
  print(a.inner_text('.state'),flush=True)
 status()
 for t in ['我们开了八家餐厅，每天排班都要改，周末请假没人顶班','不是八家，刚说错了，是五家','现在店长在群里问谁能来，再改表格','有排班表和请假记录，店长审批，只能导入文件']:
  a.fill('#callText',t);a.click('#sendCall');status()
 a.click('#finishCall');status()
 assert '八家' not in a.inner_text('.profile')
 a.check('#aiReport');a.click('#confirm');status()
 print(a.inner_text('.origin'))
 with a.expect_download() as d:a.click('#download')
 with pymupdf.open(d.value.path(),filetype='pdf') as doc:
  doc[0].get_pixmap()
  print('seconds',round(time.monotonic()-start,3),'pages',len(doc),flush=True)
  text=''.join(x.get_text() for x in doc)
  assert '八家' not in text and '五家' in text and len(doc)==5
  assert '实时模型细化' in text
  for x in a.evaluate('r.recommendations'):
   print(x['title'],x['inputs'],x['steps'],x['exceptions'],x['acceptance'])
 b.close()
