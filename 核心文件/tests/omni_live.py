"""Opt-in live test with synthetic Chinese audio only. Uses billable provider API."""
import subprocess,base64,sys,time
from playwright.sync_api import sync_playwright
if '--live' not in sys.argv:raise SystemExit('explicit --live required')
def say(t):
 cmd="""$ProgressPreference='SilentlyContinue'
Add-Type -AssemblyName System.Speech
$s=New-Object System.Speech.Synthesis.SpeechSynthesizer
$s.SelectVoice('Microsoft Huihui Desktop')
$m=New-Object IO.MemoryStream
$s.SetOutputToWaveStream($m)
$s.Speak('"""+t+"""')
$s.SetOutputToNull()
[Convert]::ToBase64String($m.ToArray())"""
 return subprocess.check_output(['powershell.exe','-NoProfile','-EncodedCommand',base64.b64encode(cmd.encode('utf-16le')).decode()]).strip().decode()
timing='--timing' in sys.argv
youth='--youth' in sys.argv
clips=[say(s) for s in (['嗯，我们是做餐饮的。','排班总是缺人，怎么办？'] if timing else ['我们机构为青少年做成长咨询，主要帮孩子梳理个人经历。','最耗时的就是经历梳理。'] if youth else ['我们开了八家餐厅，最头疼的就是每天排班，经常要临时换人，你建议怎么做？','我们现在用电子表格排班，店长每天要花两个小时，能举个具体例子吗？'])]

with sync_playwright() as p:
 b=p.chromium.launch(channel='msedge',args=['--mute-audio','--autoplay-policy=no-user-gesture-required'])
 a=b.new_page()
 a.add_init_script("""window.evts=[];window.log=[]
 navigator.mediaDevices.getUserMedia=async()=>{
 const ac=new AudioContext(),dest=ac.createMediaStreamDestination()
 await ac.resume()
 window.say=async data=>{let s=ac.createBufferSource();s.buffer=await ac.decodeAudioData(Uint8Array.from(atob(data),c=>c.charCodeAt(0)).buffer);s.connect(dest);const samples=s.buffer.getChannelData(0),rate=s.buffer.sampleRate
 let lo=0,hi=samples.length-1
 while(Math.abs(samples[lo])<.012&&lo<hi)lo++
 while(Math.abs(samples[hi])<.012&&hi>lo)hi--
 s.start(ac.currentTime+.05,lo/rate,Math.min(samples.length-lo,hi-lo+Math.floor(rate*.12))/rate)
 await new Promise(resolve=>s.onended=resolve)
 log.push(['user-end',performance.now()-Math.min(120,(samples.length-hi)*1000/rate)])}
 return dest.stream}
 const watch=ch=>ch.addEventListener('message',m=>{try{let e=JSON.parse(m.data);if(/speech_|response.created|response.done|transcription.completed/.test(e.type))log.push([e.type,performance.now()]);if(!e.type.endsWith('.delta'))evts.push([e.type,e.error?.code,e.error?.message?.replace(/sk-\\S+/g,'***').slice(0,150)])}catch{}})
 window.RTCPeerConnection=class extends RTCPeerConnection{
 constructor(...args){super(...args);window.pc=this;this.addEventListener('datachannel',e=>watch(e.channel))}
 createDataChannel(...args){let c=super.createDataChannel(...args);watch(c);return c}}
 """)
 import os
 a.goto('http://127.0.0.1:'+str(int(os.environ.get('SAIG_PORT',3131)))+'/omni.html')
 a.evaluate('''()=>{
   const speaker=document.querySelector('#speaker')
   window.levels=new Set([speaker.volume])
   speaker.addEventListener('volumechange',()=>levels.add(speaker.volume))
 }''')
 a.click('#connect')
 def wait(expr,timeout,arg=None):
  end=time.monotonic()+timeout/1000
  while time.monotonic()<end:
   if a.evaluate(expr,arg):return
   a.wait_for_timeout(200)
  raise TimeoutError
 def info():
  print(a.evaluate("""async()=>[state.innerText,detail.innerText,window.pc?.connectionState,evts.splice(0).filter(e=>e[0]=='error'),document.querySelector('#history').innerText,window.pc&&[...(await pc.getStats()).values()].filter(s=>s.type=='inbound-rtp').map(s=>[s.packetsReceived,s.totalAudioEnergy]),document.querySelector('#speaker').muted]"""),flush=True)
 try:
  wait("document.querySelector('#history .assistant')!==null||window.pc?.connectionState==='closed'",timeout=48000)
  assert a.locator('#history .assistant').count() and not a.locator('#permission').count()
  info()
  a.evaluate("log.length=0")
  if timing:
   a.evaluate("""()=>{let energy=0,last=-1000
   setInterval(async()=>{
    if(!window.pc||pc.connectionState!=='connected')return
    const stat=[...(await pc.getStats()).values()].find(s=>s.type==='inbound-rtp')
    if(!stat)return
    const now=performance.now(),audio=document.querySelector('#speaker')
    if(stat.totalAudioEnergy-energy>.000005&&!audio.paused&&!audio.muted){
     if(now-last>550)log.push(['voice',now])
     last=now;window.lastVoice=now
    }
    energy=stat.totalAudioEnergy
   },50)}""")
   wait("!document.querySelector('#speaker').muted && state.innerText.includes('已接通')",timeout=32000)
   a.wait_for_timeout(1200)
   a.evaluate('s=>say(s)',clips[0]);a.wait_for_timeout(900);a.evaluate('s=>say(s)',clips[1])
   wait("log.some(([t,x])=>t==='voice'&&x>log.filter(([k])=>k==='user-end').at(-1)[1])",timeout=18000)
   if '--idle' in sys.argv:
    wait("log.filter(([t])=>t==='response.done').length>=2 && log.some(([t,x])=>t==='voice'&&x>log.filter(([k])=>k==='user-end').at(-1)[1]+13500)",timeout=40000)
    a.wait_for_timeout(1500)
   else:a.wait_for_timeout(3000)
   words=''.join(a.locator('#history .user').all_text_contents())
   assert '餐饮' in words and '缺人' in words and '怎么办' in words,words
   assert a.evaluate("!log.some(([t,x])=>t==='voice'&&x>log.filter(([k])=>k==='user-end')[0][1]&&x<log.filter(([k])=>k==='user-end')[1][1])")
   raise SystemExit(0)
  wait("state.innerText.includes('已接通')||!document.querySelector('#setup').hidden",timeout=34000)
  info()
  assert '已接通' in a.inner_text('#state')
  wait("document.querySelector('#history .assistant')!==null",timeout=16000)
  a.wait_for_timeout(4500);info()
  opening=a.locator('#history .assistant').first.inner_text()
  assert ''.join(opening.split())=='千问您好，我是知序，企业AI诊断顾问。您公司主要做什么业务？',opening
  energy=a.evaluate("async()=>[...(await pc.getStats()).values()].find(s=>s.type==='inbound-rtp').totalAudioEnergy")
  assert energy>0
  for i,clip in enumerate(clips):
   a.evaluate('s=>say(s)',clip)
   wait("n=>document.querySelectorAll('#history .assistant').length>=n||pc.connectionState=='closed'",arg=i+2,timeout=45000)
   a.wait_for_timeout(6500);info()
   assert a.locator('#history .user').count()>=i+1
   current=a.evaluate("async()=>!document.querySelector('#speaker').muted&&[...(await pc.getStats()).values()].find(s=>s.type==='inbound-rtp').totalAudioEnergy")
   answer=a.locator('#history .assistant').last.inner_text()
   assert not any(t in answer for t in ['压到几分钟','声音断了','重复最后一句','上周末']),answer
   if youth:
    assert not any(t in answer for t in ['简历','背调','背景核实','工作经验','履历']),answer
   else:assert any(t in answer for t in ['班','岗','表','人选','换人','缺人','请假','员工']),answer
   assert current>energy
   energy=current
  assert a.locator('#history .assistant').count()>=3
  levels=a.evaluate('[...window.levels]')
  print('WebRTC playback volume settings',levels)
  assert len(levels)==1,levels
 finally:
  if timing:print(a.evaluate("log.map(([t,x])=>[t,Math.round(x)])"))
  info();b.close()

