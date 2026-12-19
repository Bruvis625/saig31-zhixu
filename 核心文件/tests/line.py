"""Mock only device and voice boundaries. No phone actions or real microphone."""
from pathlib import Path
import io,os,subprocess,time,wave
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
proc=subprocess.Popen(['node','server/main.js'],cwd=root,env={**os.environ,'SAIG_PORT':'0','SAIG_CHECK_ONLY':'1','SAIG_VOICE':'off'},stdin=subprocess.PIPE,stdout=subprocess.PIPE)
try:
    url=proc.stdout.readline().split()[-1].decode()
    wav=io.BytesIO()
    with wave.open(wav,'wb') as f:
        f.setparams((1,2,16000,0,'NONE',''))
        f.writeframes(bytes(3200))
    with sync_playwright() as pw:
        b=pw.chromium.launch(channel='chrome',args=['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'])
        p=b.new_page()
        p.set_default_timeout(30000)
        p.add_init_script("""let n=0;AnalyserNode.prototype.getFloatTimeDomainData=function(a){a.fill((n++%44)<9?0.25:0)}""")
        replies=['我同意','我们是餐饮连锁企业，巡店整改经常遗漏','结束访谈','确认']
        prompts=[]
        def handle(r):
            path=r.request.url.split('/api/')[-1]
            if path=='line':return r.fulfill(json={'state':'idle' if r.request.post_data_json['action']=='check' else 'talk','id':'test'})
            if path=='health':return r.fulfill(json={'tts':True,'asr':True,'pdf':True})
            if path=='voice/tts':
                prompts.append(r.request.post_data_json['text'])
                return r.fulfill(body=wav.getvalue(),content_type='audio/wav')
            if path=='voice/asr':return r.fulfill(json={'text':replies.pop(0)})
            r.continue_()
        p.route('**/api/**',handle)
        p.on('pageerror',lambda e:print(e,flush=True))
        p.goto(url+'/line.html')
        p.check('#agree')
        p.click('#arm')
        try:p.locator('#status').filter(has_text='诊断完成').wait_for()
        except Exception:
            print(p.inner_text('body')[-350:],prompts)
            raise
        assert not replies and '请挂断' in prompts[-1]
        assert '工作日' in prompts[-2]
        link=p.get_attribute('#report','href')
        assert p.request.get(url+link).body().startswith(b'%PDF')
        print('PASS simulated inbound call through oral confirmation, spoken quote and PDF')
        b.close()
finally:
    proc.stdin.close()
    proc.wait(timeout=10)