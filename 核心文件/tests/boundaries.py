"""Busy owner and judge. Run against an isolated local service."""
import os,subprocess,pymupdf
from playwright.sync_api import sync_playwright,expect
proc=subprocess.Popen(['node','server/main.js'],env={**os.environ,'SAIG_PORT':'0','SAIG_CHECK_ONLY':'1','SAIG_VOICE':'off'},stdin=subprocess.PIPE,stdout=subprocess.PIPE)
try:
 url=proc.stdout.readline().split()[-1].decode()
 with sync_playwright() as pw:
  b=pw.chromium.launch(channel='chrome')
  a=b.new_page(viewport={'width':360,'height':740},locale='zh-CN')
  a.set_default_timeout(5000)
  a.on('pageerror',lambda e:print(e))
  a.goto(url)
  def width():
   assert a.evaluate('document.documentElement.scrollWidth<=innerWidth'),a.evaluate('document.documentElement.scrollWidth')
  def click(sel):
   a.click(sel);a.wait_for_selector('body:not([aria-busy])')
  def edit(k,v):
   click('[data-edit='+k+']');a.fill('#editText',v);click('#saveEdit')
  width();click('#start');width()
  a.fill('#answer','我叫样例乙，手机号码是13800000000')
  assert '样例乙' not in a.evaluate('JSON.stringify(sessionStorage)')
  t='我们做机械加工，维修记录很难查找'
  a.fill('#answer',t);a.reload();expect(a.locator('#answer')).to_have_value(t)
  a.once('dialog',lambda d:d.accept());click('#home');click('.recent button')
  expect(a.locator('#answer')).to_have_value(t)
  a.route('**/turn',lambda r:r.abort(),times=1);click('#send')
  assert '1 /' in a.inner_text('.count')
  a.evaluate("()=>{const b=document.querySelector('#notice button');b.click();b.click()}")
  expect(a.locator('.count')).to_contain_text('2 /')
  click('#finish');click('#confirm')
  old=a.evaluate('r.pdfUrl')
  click('#backProfile');edit('data','记录'+('台账样例'*40));width()
  assert a.request.get(url+old).status==410
  a.once('dialog',lambda d:d.accept());click('#home')
  click('#start');assert '机械加工' not in a.inner_text('main')
  print('PASS 9 drafts, private text, retry, session isolation, stale PDF',flush=True)
  a.fill('#answer','保证多久回本');click('#send')
  assert '无法保证' in a.inner_text('main')
  for i in range(10):click('#skip')
  assert a.is_disabled('#confirm')
  edit('business','奶茶店');edit('goal','试点先解决差评处理慢');width()
  assert a.locator('#confirm').bounding_box()['y']>a.locator('.profile').bounding_box()['y']
  click('#confirm');width();assert a.locator('[data-rec]').count()==3
  click('#quoteTab');width()
  for x in a.evaluate('r.recommendations'):
   q=x['quote']
   for j in (0,1):
    n=sum(t['days'][j] for t in q['tasks'])
    assert n*[1200,1600][j]==q['fee'][j] and n+2==q['duration'][j]
  with a.expect_download(timeout=15000) as d:click('#download')
  with pymupdf.open(d.value.path(),filetype='pdf') as doc:
   text=''.join(x.get_text() for x in doc)
   assert len(doc)==5 and '回本' not in text and '回答依据' in text
  print('PASS 10 empty review, redline, edit, quote math, PDF, 360px')
  b.close()
finally:
 proc.stdin.close();proc.wait(timeout=10)
