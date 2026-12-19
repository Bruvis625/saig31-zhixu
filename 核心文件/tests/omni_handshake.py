"""Live handshake test, fake device only. No real microphone access."""
import sys
from playwright.sync_api import sync_playwright,expect
if '--live' not in sys.argv: raise SystemExit('requires --live')
with sync_playwright() as p:
 b=p.chromium.launch(channel='msedge',headless=False,args=['--mute-audio','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--window-position=-2000,-2000'])
 a=b.new_page(locale='zh-CN')
 a.add_init_script("""window.events=[]
 const watch=ch=>ch.addEventListener('message',m=>{try{let e=JSON.parse(m.data);events.push([e.type,e.error?.code,e.error?.message?.replace(/sk-\\S+/g,'***').slice(0,200)])}catch{}})
 window.RTCPeerConnection=class extends RTCPeerConnection{
 constructor(...args){super(...args);this.addEventListener('datachannel',e=>watch(e.channel))}
 createDataChannel(...args){let c=super.createDataChannel(...args);watch(c);return c}}
 """)
 for i in range(3):
  import os
  a.goto('http://127.0.0.1:'+str(int(os.environ.get('SAIG_PORT',3131)))+'/omni.html')
  a.click('#connect')
  expect(a.locator('#state')).not_to_have_text('等待麦克风权限',timeout=15000)
  expect(a.locator('#state')).not_to_have_text('正在连接千问',timeout=35000)
  print(a.inner_text('#state'),a.inner_text('#detail'),a.evaluate('events.slice(0,6)'),flush=True)
  expect(a.locator('#state')).to_have_text(__import__('re').compile('已接通|千问正在回答|正在听你说|正在回答'))
  assert a.evaluate("events.some(e=>e[0]==='session.updated')&&!events.some(e=>e[0]==='error')")
  a.click('#pause')
 b.close()

