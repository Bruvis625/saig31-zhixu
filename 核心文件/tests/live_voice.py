"""Explicit opt-in. Use synthetic audio only. Run against an already started local service."""
import sys,time,json,statistics
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
assert sys.argv[1]=='--live'
base=(Path(__file__).resolve().parents[2]/'诊断主页.url').read_text().split('URL=')[1].strip().rstrip('/')
assert base.startswith('http://127.0.0.1:')
with sync_playwright() as pw:
 b=pw.chromium.launch(channel='chrome',args=['--autoplay-policy=no-user-gesture-required','--mute-audio'])
 a=b.new_page(locale='zh-CN')
 a.set_default_timeout(30000)
 a.on('pageerror',lambda e:print('error',e))
 def wait(expr,timeout=30000):
  start=time.monotonic()
  while not a.evaluate(expr):
   if time.monotonic()-start>timeout/1000:raise TimeoutError(expr)
   a.wait_for_timeout(40)
 a.goto(base)
 a.click('#liveCall')
 a.evaluate("""async()=>{
 const ctx=new AudioContext(), clips=[]
 window.heard=[]
 const connect=AudioBufferSourceNode.prototype.connect
 AudioBufferSourceNode.prototype.connect=function(dest,...args){
   if(dest===this.context.destination){
     let meter=this.context.meter
     if(!meter){
       const ac=this.context
       meter=ac.meter=ac.createAnalyser()
       const data=new Float32Array(meter.fftSize)
       setInterval(()=>{
        if(ac.state!=='running')return
        meter.getFloatTimeDomainData(data)
        if(data.some(x=>Math.abs(x)>.002)&&performance.getEntriesByName('voice:reply').length>=heard.length)
          heard.push(Math.round(performance.now()))
       },8)
     }
     connect.call(this,meter)
   }
   return connect.call(this,dest,...args)
 }
 window.loadClip=async (text,data)=>{
  if(data){clips.push(await ctx.decodeAudioData(Uint8Array.from(atob(data),c=>c.charCodeAt(0)).buffer));return}
  const r=await fetch('/api/voice/tts',{method:'POST',body:JSON.stringify({text,line:true,turnId:crypto.randomUUID()})})
  if(!r.ok)throw Error('TTS fixture '+r.status)
  clips.push(await ctx.decodeAudioData(await r.arrayBuffer()))
 }
 window.say=i=>{
  const src=ctx.createBufferSource();src.buffer=clips[i];src.connect(window.sink);src.start()
 }
 window.selected=[]
 navigator.mediaDevices.enumerateDevices=async()=>['default','second'].map(deviceId=>({kind:'audioinput',deviceId,label:deviceId}))
 navigator.mediaDevices.getUserMedia=async opts=>{
   window.selected.push(opts.audio.deviceId?.exact||'default')
   window.sink=ctx.createMediaStreamDestination()
   window.track=sink.stream.getAudioTracks()[0]
   return sink.stream
 }
}""")
 texts=['我们做鲜花配送。','节日订单太多，经常漏送。','现在店长每天手工核对订单。','我们有八家门店。','有订单表和签收记录。']
 if '--fixture' in sys.argv:
  import base64
  for i in range(len(texts)):
   data=base64.b64encode((Path(sys.argv[sys.argv.index('--fixture')+1])/f'{i}.wav').read_bytes()).decode()
   a.evaluate('data=>loadClip(null,data)',data)
 else:
  for t in texts:a.evaluate('t=>loadClip(t)',t)
 if '--cold' in sys.argv:
  a.click('#connectLive')
  wait('!!window.track && document.querySelector("#callStatus").innerText==="准备播报"')
  a.wait_for_timeout(300)
  a.evaluate('say(0)')
  wait("heard.length>0 && performance.getEntriesByName('voice:reply').length>0",timeout=78000)
  print('cold',a.inner_text('#callQuestion'),a.evaluate("""[...['last','asr','reply'].map(k=>Math.round(performance.getEntriesByName('voice:'+k).at(-1).startTime)),heard[0]]"""),flush=True)
  a.click('#finishCall');a.wait_for_selector('#confirm')
  assert a.evaluate('track.readyState')=='ended'
  b.close()
  sys.exit()
 a.click('#testMic');a.wait_for_timeout(150);print(a.inner_text('#voiceCheck'),flush=True);wait('!!window.track');a.wait_for_timeout(400);a.evaluate('say(0)')
 expect(a.locator('#testMic')).to_have_text('重新试音')
 print(a.inner_text('#voiceCheck'),flush=True)
 assert a.evaluate('track.readyState')=='ended'
 a.select_option('#audioInput','second');a.click('#voiceSample')
 expect(a.locator('#voiceCheck')).to_contain_text('已就绪')
 a.click('#connectLive');wait('heard.length>0')
 assert a.evaluate('window.selected.join()')=='default,second'
 rows=[]
 for i,t in enumerate(texts):
  a.evaluate('i=>say(i)',i)
  try:wait(f'heard.length>={i+2}',timeout=21000)
  except Exception:
   print('FAIL',a.inner_text('main')[:350],flush=True);raise
  row=a.evaluate("""i=>[...['last','asr','reply'].map(k=>Math.round(performance.getEntriesByName('voice:'+k).at(-1).startTime)),heard[i+1]]""",i)
  rows.append(row[-1]-row[0])
  print(t,a.locator('#callHistory .caller span').last.inner_text(),a.inner_text('#callQuestion'),row,rows[-1],flush=True)
  a.wait_for_timeout(450)
 a.click('#pauseCall')
 assert a.evaluate('track.readyState')=='ended'
 a.reload();a.wait_for_selector('#callText')
 assert a.evaluate('!window.track')
 print('median ms',statistics.median(rows),'slow',max(rows),flush=True)
 b.close()


