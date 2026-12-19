"""Real WebRTC in two independent Chrome contexts. No cloud tunnel or physical mic."""
from pathlib import Path
import os,subprocess,sys,time,tempfile,base64
from playwright.sync_api import sync_playwright
from urllib.parse import urlsplit
import pymupdf
root=Path(__file__).resolve().parents[1]
voice='--voice' in sys.argv
base='http://127.0.0.1:'+('3173' if voice else '3172')
env={**os.environ,'SAIG_PORT':base.split(':')[-1],'SAIG_CHECK_ONLY':'1' if not voice else '0','SAIG_VOICE':'on' if voice else 'off'}
usb='--usb-mock' in sys.argv
node=['node']+(['--import','./tests/usb-mock.mjs'] if usb else [])
random_port='--dynamic' in sys.argv
if random_port:env['SAIG_PORT']='0'
proc=subprocess.Popen(node+['server/main.js'],cwd=root,env=env,stdin=subprocess.PIPE,stdout=subprocess.PIPE if random_port else None)
try:
 if random_port:
    base=proc.stdout.readline().split()[-1].decode()
    assert base.startswith('http://127.0.0.1:') and not base.endswith(':0')
 with sync_playwright() as pw:
    b=pw.chromium.launch(channel='chrome',args=['--autoplay-policy=no-user-gesture-required'])
    host=b.new_page(viewport={'width':1366,'height':768})
    ph=b.new_page(viewport={'width':390,'height':844},is_mobile=True,has_touch=True)
    for page in (host,ph):
        page.set_default_timeout(9000)
        page.on('pageerror',lambda e:print('JS ERROR',e,flush=True))
    for i in range(110):
        try:
            h=host.request.get(base+'/api/health',timeout=4000).json()
            if not voice or h['asr'] and h['tts']:break
        except Exception:pass
        time.sleep(2)
    else:raise RuntimeError('Service not ready')
    print('Service ready',flush=True)
    if voice:
        time.sleep(13)
        clips=[]
        for text in ['我们是一家连锁餐饮企业，主要经营中式快餐。','我们目前一共有八家门店。']:
            res=host.request.post(base+'/api/voice/tts',data={'text':text,'turnId':'fixture'})
            assert res.ok
            clips.append(base64.b64encode(res.body()).decode())
    host.goto(base)
    host.click('.moreCalls summary')
    host.click('#pairMobile')
    host.click('#usb' if usb else '#preview')
    if usb:
        import cv2,numpy as np
        qr=host.locator('#qr')
        qr.wait_for()
        qr.evaluate('img=>img.decode()')
        img=cv2.imdecode(np.frombuffer(qr.screenshot(),np.uint8),1)
        url=cv2.QRCodeDetector().detectAndDecode(img)[0]
        assert url.startswith('http://127.0.0.1:')
    else:
        host.locator('#url').wait_for()
        url=host.get_attribute('#url','href')
    public=url.split('#')[0]
    assert host.request.get(public+'api/health').status==404
    assert host.request.get(public+'server/main.js').status==404
    assert host.request.post(public+'signal',headers={'origin':public[:-1]},data={'type':'offer'}).status==410
    if '--relay' in sys.argv:
        host.evaluate("RTCPeerConnection.prototype.setRemoteDescription=async()=>{}")
    ph.goto(url)
    try:ph.locator('#textMode:enabled').wait_for(timeout=21000)
    except Exception:
        print(host.inner_text('body')[-130:],ph.inner_text('body')[:180])
        raise
    print('Secure channel open',flush=True)
    assert ph.evaluate('window.mobileLink.connected')
    assert bool(ph.evaluate('window.mobileLink.relayed'))==(usb or '--relay' in sys.argv)
    assert bool(ph.evaluate('window.mobileLink.usb'))==usb
    assert ph.evaluate("window.mobileLink.api('model/check',{}).then(()=>false,e=>e.status===403)")
    assert ph.evaluate("window.mobileLink.api('sessions/unrelated').then(()=>false,e=>e.status===403)")
    if '--screens' in sys.argv:
        ph.screenshot(path=str(Path(tempfile.gettempdir())/'zhixu-home.png'))
    if voice:
        ph.evaluate("""async clips=>{
          const ctx=new AudioContext();await ctx.resume()
          const files=await Promise.all(clips.map(c=>ctx.decodeAudioData(Uint8Array.from(atob(c),x=>x.charCodeAt(0)).buffer)))
          let sink,idx=0,last=''
          navigator.mediaDevices.getUserMedia=async()=>{
            sink=ctx.createMediaStreamDestination()
            window.testTrack=sink.stream.getAudioTracks()[0]
            return sink.stream
          }
          setInterval(()=>{
            const state=document.querySelector('#callStatus')?.textContent
            if(state==='正在聆听'&&last!==state&&idx<files.length){
              const src=ctx.createBufferSource();src.buffer=files[idx++]
              src.connect(sink);src.start(ctx.currentTime+.45)
            }
            last=state
          },60)
        }""",clips)
        ph.click('#connectCall')
        ph.locator('#callCount').wait_for()
        for i in range(65):
            count=ph.inner_text('#callCount')
            state=ph.inner_text('#callStatus')
            if i%3==0: print(count,state,flush=True)
            if '3 /' in count or state in ('未能播报','未听清，已暂停','提交未确认','麦克风不可用'):break
            time.sleep(1)
        assert '3 /' in count,(count,state,ph.inner_text('#callDetail'))
    else:
        ph.click('#textMode')
        for i,text in enumerate(['主营连锁餐饮','8 家门店','巡店整改经常漏跟']):
            ph.fill('#callText',text)
            ph.click('#sendCall')
            ph.locator('#callCount').filter(has_text=str(i+2)+' /').wait_for()
    if '--screens' in sys.argv:ph.screenshot(path=str(Path(tempfile.gettempdir())/'zhixu-call.png'))
    ph.click('#finishCall')
    ph.locator('#confirm').wait_for()
    if voice:
        assert ph.evaluate('window.testTrack.readyState')=='ended'
        assert ph.locator('#confirm').is_disabled()
        ph.click('[data-edit=pain]')
        ph.fill('#editText','巡店整改经常遗漏')
        ph.click('#saveEdit')
        ph.locator('#editor').wait_for(state='hidden')
    ph.click('[data-edit=limits]')
    ph.fill('#editText','仅限 Excel 表格导入')
    ph.click('#saveEdit')
    ph.locator('#editor').wait_for(state='hidden')
    ph.click('#confirm')
    ph.click('#quoteTab')
    assert ph.locator('[data-rec]').count()==3
    assert ph.evaluate('document.documentElement.scrollWidth<=innerWidth')
    with ph.expect_download(timeout=30000) as event:ph.click('#download')
    with pymupdf.open(event.value.path(),filetype='pdf') as doc:
        assert 'Excel' in ''.join(p.get_text() for p in doc)
        print('PDF',len(doc),'pages')
    host.click('#close')
    ph.locator('#network').wait_for(timeout=28000)
    print('PASS USB mock' if usb else 'PASS relay' if '--relay' in sys.argv else 'PASS WebRTC', 'voice' if voice else 'text','hangup, edit, quote, PDF, disconnect')
    b.close()
finally:
    proc.stdin.close()
    if voice:proc.terminate()
    try:proc.wait(timeout=3)
    except subprocess.TimeoutExpired:proc.terminate()
