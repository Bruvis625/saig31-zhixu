"""Exercise the online call's sound check using real synthesis and ASR.
No hardware microphone, no model key, no call and no cloud requests.
"""
import os, subprocess, time
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

base='http://127.0.0.1:3165'
root=Path(__file__).resolve().parents[1]
env={k:v for k,v in os.environ.items() if not k.startswith(('LLM_', 'SAIG_'))}
proc=subprocess.Popen(['node','server/main.js'],cwd=root,env={**env,'SAIG_PORT':'3165','SAIG_CHECK_ONLY':'1'},stdin=subprocess.PIPE)
try:
    with sync_playwright() as p:
        b=p.chromium.launch(channel='chrome',args=['--autoplay-policy=no-user-gesture-required','--mute-audio'])
        page=b.new_page()
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.on('request',lambda r:errors.append('unexpected call') if '/sessions' in r.url else None)
        for i in range(100):
            try:
                health=page.request.get(base+'/api/health').json()
                if health['asr'] and health['tts']:break
            except Exception:pass
            time.sleep(2)
        else:raise RuntimeError('voice services unavailable')
        page.goto(base)
        page.click('#liveCall')
        page.click('#voiceSample')
        expect(page.locator('#voiceCheck')).to_contain_text('定制音色已就绪',timeout=40000)
        page.evaluate("""async()=>{
            const ctx=new AudioContext()
            const req=await fetch('/api/voice/tts',{method:'POST',body:JSON.stringify({text:'我们做生鲜配送，每天有上百个订单。',line:true,turnId:'check'})})
            const clip=await ctx.decodeAudioData(await req.arrayBuffer())
            const devices=[{label:'vivo Hands-Free',deviceId:'default'},{label:'Realtek 麦克风',deviceId:'real'}]
            navigator.mediaDevices.enumerateDevices=async()=>devices.map(x=>({...x,kind:'audioinput'}))
            window.tracks=[]
            navigator.mediaDevices.getUserMedia=async o=>{
                const dest=ctx.createMediaStreamDestination(), track=dest.stream.getAudioTracks()[0]
                const d=devices[o.audio.deviceId?.exact==='real'?1:0]
                Object.defineProperty(track,'label',{value:d.label})
                track.getSettings=()=>({deviceId:d.deviceId})
                window.tracks.push(track)
                const src=ctx.createBufferSource(),gain=ctx.createGain()
                src.buffer=clip
                gain.gain.value=d.deviceId==='real'?0.025:0
                src.connect(gain);gain.connect(dest)
                src.start(ctx.currentTime+.5)
                return dest.stream
            }
        }""")
        page.click('#testMic')
        expect(page.locator('#voiceCheck')).to_contain_text('听到你说',timeout=35000)
        text=page.inner_text('#voiceCheck')
        print(text,flush=True)
        assert '配送' in text or '订单' in text,text
        assert page.locator('#audioInput').input_value()=='real'
        assert page.evaluate("tracks.length===2 && tracks.every(t=>t.readyState==='ended')")
        assert not errors,errors
        print('PASS custom voice preview, input switching, quiet speech, actual WebM recording, transcription and device release')
        b.close()
finally:
    proc.stdin.close()
    try:proc.wait(timeout=6)
    except subprocess.TimeoutExpired:proc.terminate()
