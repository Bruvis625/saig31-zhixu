"""Real Silero + Whisper + GPT-SoVITS. No live microphone or external model."""
import os, subprocess, threading, time, socket
from pathlib import Path
from http.server import ThreadingHTTPServer
from playwright.sync_api import sync_playwright, expect
from realtime import Model, requests

service=ThreadingHTTPServer(('127.0.0.1',0),Model)
threading.Thread(target=service.serve_forever,daemon=True).start()
root=Path(__file__).resolve().parents[1]
with socket.socket() as sock:
    sock.bind(('127.0.0.1',0))
    port=sock.getsockname()[1]
base='http://127.0.0.1:'+str(port)
env={**os.environ,'SAIG_PORT':str(port),'SAIG_CHECK_ONLY':'1','LLM_MODEL':'test-model','LLM_API_KEY':'test',
     'LLM_BASE_URL':'http://127.0.0.1:'+str(service.server_port)}
proc=subprocess.Popen(['node','server/main.js'],cwd=root,env=env,stdin=subprocess.PIPE)
try:
    with sync_playwright() as p:
        b=p.chromium.launch(channel='chrome',args=['--autoplay-policy=no-user-gesture-required','--mute-audio'])
        page=b.new_page()
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        for _ in range(105):
            try:
                health=page.request.get(base+'/api/health').json()
                if _%10==0:print('audio',health,flush=True)
                if health['asr'] and health['tts']: break
            except Exception:pass
            time.sleep(2)
        else:raise RuntimeError('audio not ready')
        page.goto(base)
        page.click('#liveCall')
        page.evaluate("""async()=>{
          const ctx=new AudioContext()
          const clip=async text=>{
            const request=()=>fetch('/api/voice/tts',{method:'POST',body:JSON.stringify({text,line:true,turnId:'sample'})})
            let r=await request()
            if(!r.ok)r=await request()
            if(!r.ok)throw Error('sample failed '+r.status+' '+await r.text())
            return ctx.decodeAudioData(await r.arrayBuffer())
          }
          const samples=[]
          for(const t of ['我们做鲜花配送。','我们有八家门店。'])samples.push(await clip(t))
          const out=ctx.createMediaStreamDestination()
          window.track=out.stream.getAudioTracks()[0]
          navigator.mediaDevices.getUserMedia=async()=>out.stream
          const noise=ctx.createBuffer(1,ctx.sampleRate*3,ctx.sampleRate)
          let seed=121
          const raw=noise.getChannelData(0)
          for(let i=0;i<raw.length;i++){seed=(seed*16807)%2147483647;raw[i]=.012*(seed/2147483647-.5)}
          const bg=ctx.createBufferSource();bg.buffer=noise;bg.loop=true;bg.connect(out);bg.start()
          const osc=ctx.createOscillator(),hum=ctx.createGain()
          hum.gain.value=.006;osc.frequency.value=95;osc.connect(hum);hum.connect(out);osc.start()
          const marks=window.marks=[]
          window.say=(i,wait=0)=>{
            const src=ctx.createBufferSource();src.buffer=samples[i];src.connect(out)
            const now=performance.now();src.start(ctx.currentTime+wait)
            return now+(wait+src.buffer.duration)*1000
          }
          window.events=[]
          const prev=window.callUI.status
          window.callUI.status=(a,b,c)=>{events.push([a,Math.round(performance.now())]);prev(a,b,c)}
          const fetch0=window.fetch
          window.fetch=(url,...args)=>{
            if(url.endsWith('/asr'))marks.push(performance.now())
            return fetch0(url,...args)
          }
        }""")
        page.click('#connectLive')
        status=page.locator('#callStatus')
        expect(status).to_have_text('正在播报',timeout=30000)
        with page.expect_request('**/api/voice/asr',timeout=12000):
            page.evaluate('say(0)')
            expect(status).to_have_text('正在听你说',timeout=2800)
        expect(page.locator('#callCount')).to_contain_text('2 /',timeout=20000)
        print('automatic interruption',requests[-1]['input'],page.evaluate('events'))
        expect(status).to_have_text('正在聆听',timeout=25000)
        page.wait_for_timeout(3100)
        assert len(requests)==2,requests[-1]['input']
        # Speech with a continuous noise bed; a pause should end the turn without a click.
        with page.expect_request('**/api/voice/asr',timeout=12000):
            end=page.evaluate('say(1)')
        print('endpoint ms from end of WAV',round(page.evaluate('marks[1]')-end))
        page.wait_for_selector('#confirm',timeout=30000)
        print('second turn',requests[-1]['input'],page.evaluate('events'))
        assert len(requests)==3 and ('店' in requests[-1]['input'] or '家' in requests[-1]['input'])
        assert not errors,errors
        assert page.evaluate('track.readyState')=='ended'
        print('PASS no manual turn controls / real speech detector / background noise / automatic interruption / ASR / voice / review')
        b.close()
finally:
    proc.stdin.close()
    try:proc.wait(timeout=5)
    except subprocess.TimeoutExpired:proc.terminate()
    service.shutdown()
