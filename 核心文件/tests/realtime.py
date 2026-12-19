"""Integration test with an isolated model endpoint and synthetic microphone."""
import io, json, os, socket, subprocess, threading, wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

requests=[]
class Model(BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def do_POST(self):
        assert self.path=='/chat/completions'
        body=json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        data=json.loads(body['messages'][-1]['content'])
        requests.append(data)
        if 'tasks' in data:
            plans=[dict(code=x['code'],title='鲜花'+x['title'],inputs='匿名订单',steps=['读取订单','核对异常','人工确认'],outputExample=x['title']+'样单待核',acceptance=x['title']+'缺失字段时转交人工',exceptions='不确定时转人工',basis=['pain']) for x in data['tasks']]
            payload=json.dumps({'choices':[{'message':{'content':json.dumps({'plans':plans},ensure_ascii=False)}}]}).encode()
            self.send_response(200)
            self.send_header('Content-Length',str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
            return
        t=data['input']
        if t=='断线测试':
            self.send_error(503)
            return
        if data['opening']:
            out=['您好，我是知序。',{},'business','您做什么业务？']
        elif t=='保持追问' and data['remaining']>0:
            out=['好的。',{},'pain','能举一个例子吗？']
        elif t=='这个问题是什么意思?':
            out=['比如您经营哪类门店。',{},'business','您能举个例子吗？']
        elif t=='我们做鲜花配送' or '配送' in t or ('花' in t and '送' in t):
            out=['鲜花有时效要求。',{'business':t,'size':'无依据字段'},'pain','配送中最困扰您的是什么？']
        else:
            out=['建议先把漏单汇总成清单，请核对画像。',{'pain':t},'','']
        data=json.dumps(dict(zip(['reply','facts','next','question'],out)),ensure_ascii=False)
        payload=json.dumps({'choices':[{'message':{'content':data}}]}).encode()
        self.send_response(200)
        self.send_header('Content-Type','application/json')
        self.send_header('Content-Length',str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

def tone():
    buf=io.BytesIO()
    with wave.open(buf,'wb') as w:
        w.setparams((1,2,16000,0,'NONE',''))
        w.writeframes(bytes(32000))
    return buf.getvalue()

def verify(page,url):
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(url)
    if not page.is_visible('#liveCall'):page.click('.moreCalls summary')
    page.click('#liveCall')
    assert not requests
    page.click('#typeLive')
    expect(page.locator('#callQuestion')).to_have_text('您好，我是知序，企业 AI 诊断顾问。您公司主要做什么业务？')
    expect(page.locator('.state')).to_contain_text('test-model')
    def answer(t):
        page.fill('#callText',t)
        page.click('#sendCall')
        page.wait_for_selector('body:not([aria-busy])')
    answer('这个问题是什么意思？')
    expect(page.locator('#callQuestion')).to_contain_text('经营哪类门店')
    expect(page.locator('[data-edit="business"]')).to_contain_text('待确认')
    answer('我们做鲜花配送')
    expect(page.locator('#callQuestion')).to_contain_text('鲜花有时效')
    assert '这个问题' in str(requests[-1]['history'])
    expect(page.locator('[data-edit="size"]')).to_contain_text('待确认')
    before=len(requests)
    answer('负责人叫样例甲，店址在示例路三号')
    assert len(requests)==before
    expect(page.locator('#callDetail')).to_contain_text('未发送')
    answer('断线测试')
    expect(page.locator('#callDetail')).to_contain_text('503')
    expect(page.locator('#callCount')).to_contain_text('3 / 10')
    answer('节日经常漏单')
    assert requests[-1]['known']=={'business':'我们做鲜花配送'}
    assert '断线测试' not in str(requests[-1]['history'])
    expect(page.locator('.hangup')).to_contain_text('清单')
    page.check('#aiReport')
    page.click('#confirm')
    page.wait_for_selector('[data-rec]')
    expect(page.locator('.origin')).to_contain_text('实时模型细化')
    expect(page.locator('[data-rec="0"]')).to_contain_text('鲜花')
    assert 'tasks' in requests[-1]
    sid=page.evaluate("JSON.parse(sessionStorage.getItem('diagnosis')).id")
    session=page.request.get(url+'/api/sessions/'+sid).json()
    pdf=page.request.get(url+'/api/reports/'+session['reportId']+'.pdf')
    assert pdf.body().startswith(b'%PDF')
    assert not errors,errors
    print('PASS consent, model Q&A, context, evidence, privacy, retry, review, PDF')
    page.evaluate('sessionStorage.clear()')
    page.goto(url)
    if not page.is_visible('#liveCall'):page.click('.moreCalls summary')
    page.click('#liveCall')
    page.click('#typeLive')
    page.wait_for_selector('#callText')
    count=len(requests)
    answer('不要把这条消息发到网上')
    page.fill('#answer','我们做餐饮')
    page.click('#send')
    page.wait_for_selector('body:not([aria-busy])')
    assert len(requests)==count
    expect(page.locator('.state')).to_contain_text('已撤回')
    page.evaluate('sessionStorage.clear()')
    page.goto(url)
    page.route('**/api/voice/tts',lambda r:r.fulfill(body=tone(),content_type='audio/wav'))
    page.route('**/api/voice/asr',lambda r:r.fulfill(json={'text':'我们做鲜花配送'}))
    page.route('**/api/voice/vad',lambda r:r.fulfill(json={'scores':[0.95 if len(set(r.request.post_data_json['pcm']))>2 else 0.0]*3}))
    page.add_init_script("""navigator.mediaDevices.getUserMedia=async()=>{
        const ctx=new AudioContext(),out=ctx.createMediaStreamDestination();
        window.micTrack=out.stream.getAudioTracks()[0]; window.pulse=(duration=0.6)=>{let osc=ctx.createOscillator();osc.connect(out);osc.start();osc.stop(ctx.currentTime+duration)};
        return out.stream
    }""")
    page.reload()
    if not page.is_visible('#liveCall'):page.click('.moreCalls summary')
    page.click('#liveCall')
    page.click('#connectLive')
    status=page.locator('#callStatus')
    expect(status).to_have_text('正在播报')
    page.click('#interruptCall')
    expect(status).to_have_text('正在聆听')
    count=len(requests)
    page.evaluate('pulse(3.6)')
    expect(page.locator('#callTranscript')).to_contain_text('配送…',timeout=6000)
    assert len(requests)==count
    expect(page.locator('#callQuestion')).to_contain_text('鲜花有时效',timeout=9000)
    expect(status).to_have_text('正在聆听')
    assert len(requests)==count+1
    # An incomplete clause and its continuation must produce a single model request.
    parts=iter(['我们主要是……然后……','做鲜花配送'])
    page.route('**/api/voice/asr',lambda r:r.fulfill(json={'text':next(parts)}),times=2)
    page.evaluate('pulse()')
    expect(page.locator('#callTranscript')).to_contain_text('然后')
    page.evaluate('pulse()')
    expect(page.locator('#callCount')).to_contain_text('3 /')
    assert len(requests)==count+2 and '然后' in requests[-1]['input'] and '鲜花' in requests[-1]['input']
    count+=1
    expect(status).to_have_text('正在聆听')
    page.route('**/api/voice/asr',lambda r:r.fulfill(json={'text':'只允许内网处理'}))
    page.evaluate('pulse()')
    page.wait_for_selector('#answer')
    assert len(requests)==count+1
    assert page.evaluate('micTrack.readyState')=='ended'
    page.click('#finish')
    page.wait_for_selector('#confirm')
    assert page.locator('#confirm').is_disabled()
    assert not errors,errors
    print('PASS mock audio, interrupt, silence detection, ASR to dialogue to playback, hangup')
    api=url+'/api/sessions'
    assert page.request.post(api,data={'realtime':True}).status==400
    s=page.request.post(api,data={'realtime':True,'cloudConsent':True}).json()
    route=api+'/'+s['id']+'/turn'
    for n in range(10):
        body={'revision':n,'turnId':str(n),'action':'answer','text':'保持追问'}
        s=page.request.post(route,data=body).json()
        assert s['revision']==n+1
        assert s['askedCount']==min(n+2,10)
        if not n:
            count=len(requests)
            assert page.request.post(route,data=body).json()==s and count==len(requests)
    assert s['status']=='review' and not s['nextQuestion']
    print('PASS explicit consent, duplicate submission, ten-question limit')

if __name__=='__main__':
    service=ThreadingHTTPServer(('127.0.0.1',0),Model)
    threading.Thread(target=service.serve_forever,daemon=True).start()
    with socket.socket() as sock:
        sock.bind(('127.0.0.1',0))
        port=sock.getsockname()[1]
    env={**os.environ,'SAIG_NO_WARM':'1','SAIG_VOICE':'off','SAIG_PORT':str(port),
        'LLM_BASE_URL':'http://127.0.0.1:'+str(service.server_port),'LLM_MODEL':'test-model','LLM_API_KEY':'test'}
    proc=subprocess.Popen(['node','server/main.js'],cwd=Path(__file__).resolve().parents[1],env=env,stdout=subprocess.PIPE)
    try:
        assert proc.stdout.readline()
        with sync_playwright() as p:
            b=p.chromium.launch(channel='chrome',args=['--autoplay-policy=no-user-gesture-required'])
            page=b.new_page()
            page.set_default_timeout(8000)
            verify(page,'http://127.0.0.1:'+str(port))
            b.close()
    finally:
        proc.terminate()
        proc.wait(timeout=10)
        service.shutdown()
