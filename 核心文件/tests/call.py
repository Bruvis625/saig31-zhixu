"""Local audio smoke test. No telephone line, hardware capture or external model."""
import os, subprocess, time
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
base='http://127.0.0.1:3162'
proc=subprocess.Popen(['node','server/main.js'],cwd=root,env={**os.environ,'SAIG_PORT':'3162'})
try:
 with sync_playwright() as pw:
    b=pw.chromium.launch(channel='chrome',args=['--autoplay-policy=no-user-gesture-required'])
    page=b.new_page(viewport={'width':1366,'height':768})
    page.on('pageerror',lambda e:print('browser error',str(e)[:120],flush=True))
    page.on('response',lambda r:print(r.url.split('/')[-1],r.status,flush=True) if '/voice/' in r.url else None)
    for i in range(100):
        try:
            state=page.request.get(base+'/api/health').json()
            if state['asr'] and state['tts']:break
        except Exception:pass
        time.sleep(2)
    else: raise RuntimeError('Voice not ready')
    print('Ready',state,flush=True)
    time.sleep(10)
    page.goto(base)
    page.click('.moreCalls summary')
    page.click('#callStart')
    page.locator('#devices .ready').first.wait_for()
    page.evaluate("""async()=>{
      const ctx=new AudioContext();await ctx.resume()
      const clips=[]
      for(const text of ['我们是一家连锁餐饮企业，主要经营中式快餐。','我们目前一共有八家门店。']){
        const r=await fetch('/api/voice/tts',{method:'POST',body:JSON.stringify({text,turnId:crypto.randomUUID()})})
        if(!r.ok)throw Error('fixture not available')
        clips.push(await ctx.decodeAudioData(await r.arrayBuffer()))
      }
      let sink=null,idx=0,previous=''
      navigator.mediaDevices.getUserMedia=async()=>{
        sink=ctx.createMediaStreamDestination()
        window.testTrack=sink.stream.getAudioTracks()[0]
        return sink.stream
      }
      setInterval(()=>{
        const now=document.querySelector('#callStatus')?.textContent
        if(now==='正在聆听'&&previous!==now&&idx<clips.length){
          const src=ctx.createBufferSource();src.buffer=clips[idx++]
          src.connect(sink);src.start(ctx.currentTime+.45)
        }
        previous=now
      },60)
    }""")
    page.click('#connectCall')
    for _ in range(60):
        status=page.inner_text('#callStatus')
        print(status,page.inner_text('#callCount'),flush=True)
        if page.locator('#callCount').inner_text().startswith('3') or '3 /' in page.inner_text('#callCount'):break
        if status in ['未能播报','未听清，已暂停','提交未确认','麦克风不可用']:break
        time.sleep(1)
    assert '这项业务的规模有多大' in page.inner_text('#callHistory')
    print('capture',page.inner_text('#callHistory')[:200],flush=True)
    assert page.inner_text('#callCount').count('3')>0
    page.click('#pauseCall')
    assert page.evaluate("window.testTrack.readyState")== 'ended'
    page.click('#finishCall')
    page.locator('#confirm').wait_for(timeout=5000)
    assert page.locator('#confirm').is_disabled()
    page.click('[data-edit=pain]')
    page.fill('#editText','巡店整改经常遗漏')
    page.click('#saveEdit')
    page.click('#confirm')
    page.locator('#download').wait_for(timeout=5000)
    assert page.locator('[data-rec]').count()==3
    print('PASS two automatic turns / microphone released / review / three recommendations')
    b.close()
finally:
    proc.terminate()
    proc.wait(timeout=8)