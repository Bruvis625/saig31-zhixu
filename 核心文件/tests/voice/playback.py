"""Use synthetic responses and capture the audio element output in a headless browser."""
from pathlib import Path
import json, os, subprocess, time
from datetime import datetime
from playwright.sync_api import sync_playwright

root=Path(__file__).resolve().parents[2]
origin='http://127.0.0.1:3157'
out=Path(__file__).with_name("playback.json")
node=subprocess.Popen(['node','server/main.js'],cwd=root,env={**os.environ,
    'SAIG_PORT':'3157','SAIG_START_TTS':'1','SAIG_MEASURE':'1'})
doc={'timestamp':datetime.now().astimezone().isoformat(),
     'method':'本机合成虚构回答，以 WAV 上传开始为零点。Chrome 无头浏览器调用实际 ASR、访谈和未缓存的 TTS，捕获音频元素输出的首段非静音信号。单位毫秒。无真人、物理扬声器、云端模型或人工停顿。失败按无限耗时统计。',
     'rows':[]}
try:
 with sync_playwright() as p:
    b=p.chromium.launch(channel='chrome',args=['--autoplay-policy=no-user-gesture-required'])
    page=b.new_page()
    page.goto(origin)
    for _ in range(100):
        h=page.request.get(origin+'/api/health').json()
        if h['tts'] and h['asr']: break
        time.sleep(2)
    else: raise RuntimeError('Speech not ready')
    page.evaluate("""async()=>{
       window.ctx=new AudioContext()
       await ctx.resume()
       window.post=async(path,body)=>{
         const r=await fetch('/api/'+path,{method:'POST',body:body instanceof FormData?body:JSON.stringify(body)})
         if(!r.ok)throw new Error((await r.json()).code)
         return path==='voice/tts'?r.blob():r.json()
       }
    }""")
    time.sleep(12)
    groups=[
      ['我们主要经营连锁餐饮门店。','现在一共经营八家餐厅。','巡店整改经常遗漏问题。','目前店长在群里发照片。','我们有电子表格和巡店记录。'],
      ['我们主要生产精密零件。','车间里一共有六十名员工。','询价单上的规格经常不齐全。','工程师逐份查看客户的要求。','主要是已经脱敏的规格表。'],
      ['我们主营跨境电商业务。','我们团队总共有十二个人。','售后请求经常分错小组。','现在由主管先看邮件再分派。','我们有双语工单和邮件记录。'],
      ['我们主要提供物业管理服务。','目前团队总共有三十名员工。','报修记录经常找不到。','客服接完电话手工登记。','我们保存了历史维修记录。']]
    for group in groups:
        page.evaluate("async()=>{window.testSession=await post('sessions',{mode:'live'})}")
        for answer in group:
            row=page.evaluate("""async answer=>{
              let r={},start,el,url,source
              try{
                const wav=await post('voice/tts',{turnId:crypto.randomUUID(),text:answer})
                const form=new FormData();form.append('audio',wav,'fixture.wav')
                start=performance.now()
                const ms=()=>Math.round(performance.now()-start)
                r.end=0
                const {text}=await post('voice/asr',form)
                r.asr=ms()
                r.submit=ms()
                window.testSession=await post('sessions/'+window.testSession.id+'/turn',{action:'answer',revision:window.testSession.revision,turnId:crypto.randomUUID(),text})
                r.rule=ms()
                if(!window.testSession.nextQuestion) throw Error('NO_NEXT')
                const audio=await post('voice/tts',{turnId:crypto.randomUUID(),text:window.testSession.nextQuestion})
                r.wav=ms()
                url=URL.createObjectURL(audio)
                el=new Audio(url)
                el.onplaying=()=>r.playing=ms()
                const analyser=ctx.createAnalyser()
                analyser.fftSize=1024
                await new Promise((ok,fail)=>{el.onloadeddata=ok;el.onerror=()=>fail(Error('DECODE'))})
                source=ctx.createMediaStreamSource(el.captureStream())
                source.connect(analyser)
                await el.play()
                const data=new Float32Array(1024)
                while(ms()-r.wav<4000){
                  analyser.getFloatTimeDomainData(data)
                  if(data.some(x=>Math.abs(x)>.001)){r.signal=ms();break}
                  await new Promise(resolve=>setTimeout(resolve,10))
                }
                if(!r.signal)throw Error('NO_SIGNAL')
              }catch(e){r.error=e.message.slice(0,64)}
              finally{source?.disconnect();el?.pause();if(url)URL.revokeObjectURL(url)}
              return r
            }""",answer)
            doc['rows'].append(row)
            print(len(doc['rows']),row,flush=True)
    values=sorted(r.get('signal',float('inf')) for r in doc['rows'])
    doc.update(failed=sum('error' in r for r in doc['rows']),over4sOrFailed=sum(x>4000 for x in values),
               p95=values[18] if values[18]!=float('inf') else None)
    out.write_text(json.dumps(doc,ensure_ascii=False,indent=2),encoding='utf8')
    b.close()
finally:
    node.terminate()
    node.wait(timeout=10)