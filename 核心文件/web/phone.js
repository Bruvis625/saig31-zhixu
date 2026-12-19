// Desktop live calls use continuous capture. Mobile and phone lines keep turn-based audio.
(() => {
  'use strict'
  let current, session, welcome=false, prepared
  const mobile=!!window.mobileLink
  let selectedInput=''
  async function microphone(live=false){
    const media=navigator.mediaDevices
    if(!media?.getUserMedia)throw Error('浏览器没有提供录音功能。')
    const open=id=>media.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true,
      ...(id?{deviceId:{exact:id}}:{})}})
    if(!live)return open()
    const choices=async()=>((await media.enumerateDevices?.().catch(()=>[]))||[]).filter(x=>x.kind==='audioinput'&&x.deviceId)
    const initial=await choices()
    let preferred=initial.find(d=>d.deviceId===selectedInput)
    let stream=await open(preferred?.deviceId)
    const devices=await choices()
    const track=stream.getAudioTracks()[0]
    // Avoid a phone hands-free endpoint or the stereo output mix on a laptop.
    const builtIn=devices.find(d=>!['default','communications'].includes(d.deviceId)&&/realtek/i.test(d.label)&&/麦克风|microphone/i.test(d.label))
    if(!preferred&&builtIn&&/vivo|hands.free|立体声混音|stereo mix/i.test(track.label)){
      try{
        const other=await open(builtIn.deviceId)
        track.stop()
        stream=other
      }catch{}
    }
    const active=stream.getAudioTracks()[0]
    ui().devices?.(devices,active.getSettings?.().deviceId,active.label)
    return stream
  }
  async function unlock(){
    stop()
    const entry=prepared={ctx:new AudioContext()}
    try{
      const resume=entry.ctx.resume()
      const stream=await microphone()
      if(prepared!==entry){stream.getTracks().forEach(t=>t.stop());throw Error('已取消')}
      entry.stream=stream
      await resume
    }catch(e){if(prepared===entry)stop();throw e}
  }
  const ui=()=>window.callUI
  function stop(){
    prepared?.stream?.getTracks().forEach(t=>t.stop())
    prepared?.ctx.close().catch(()=>{})
    prepared=null
    const job=current
    current=null
    job?.controller.abort()
    if(job?.rec?.state==='recording')job.rec.stop()
    if(job?.audio)job.audio.pause()
    job?.source?.stop()
    job?.stream?.getTracks().forEach(t=>t.stop())
    job?.ctx?.close().catch(()=>{})
    if(job?.url) URL.revokeObjectURL(job.url)
    ui().level(0)
  }
  function pause(text='已暂停',hint='点击恢复后会重新播放当前问题。'){
    stop()
    ui().status(text,hint,'paused')
  }
  function valid(job){
    if(current!==job)throw new DOMException('Cancelled','AbortError')
  }
  const delay=ms=>new Promise(r=>setTimeout(r,ms))
  async function post(job,path,body,timeout=12000,extraSignal) {
    valid(job)
    if(mobile)return window.mobileLink.api(path,body,AbortSignal.any([job.controller.signal,AbortSignal.timeout(timeout)]))
    const form=body instanceof FormData
    const resp=await fetch('/api/'+path,{
      method:'POST',signal:AbortSignal.any([job.controller.signal,AbortSignal.timeout(timeout),extraSignal].filter(Boolean)),
      headers:form?{}:{'Content-Type':'application/json'},body:form?body:JSON.stringify(body)
    })
    valid(job)
    if(!resp.ok){
      const e=await resp.json().catch(()=>({}))
      throw Object.assign(Error(e.message||'本机服务未响应'),{code:e.code})
    }
    return path==='voice/tts'?(body.stream?resp:resp.blob()):resp.json()
  }
  async function speak(job,text){
    ui().status('准备播报',mobile?'请保持页面打开，准备听取问题。':'请将手机免提靠近电脑，保持环境安静。','thinking')
    const extended=!!ui().autoLine
    const blob=await post(job,'voice/tts',{turnId:session.id+'-'+session.revision,text,line:extended},extended?35000:5500)
    valid(job)
    if(mobile||ui().autoLine){
      const decoded=await job.ctx.decodeAudioData(await blob.arrayBuffer())
      valid(job)
      const source=job.source=job.ctx.createBufferSource()
      source.buffer=decoded
      source.connect(job.ctx.destination)
      ui().status('正在播报',ui().autoLine?'请保持免提和电脑音量稳定。':'播报结束后回答，或点打断直接说话。','speaking')
      await new Promise(resolve=>{source.onended=resolve;source.start()})
      valid(job)
      job.source=null
      await delay(300)
      return
    }
    job.url=URL.createObjectURL(blob)
    const player=job.audio=new Audio(job.url)
    ui().status('正在播报','播报结束后开始听取回答，可点打断直接说话。','speaking')
    await new Promise((resolve,reject)=>{
      const cancel=()=>reject(new DOMException('Cancelled','AbortError'))
      job.controller.signal.addEventListener('abort',cancel,{once:true})
      player.onended=()=>{job.controller.signal.removeEventListener('abort',cancel);resolve()}
      player.onerror=()=>reject(Error('播放失败'))
      player.play().catch(reject)
    })
    valid(job)
    URL.revokeObjectURL(job.url)
    job.url=null
    await delay(320)
  }
  // Adapt to ambient sound. Only upload after sustained activity, with leading context.
  function listen(job,live=false){
    valid(job)
    const samples=new Float32Array(job.analyser.fftSize)
    const chunks=[]
    const media=job.rec=new MediaRecorder(job.stream)
    const begin=performance.now()
    let voiceAt=0, last=0, active=0, floor=live ? .00055 : .004, silence=false, peak=0, warned=false
    ui().status('正在聆听',live?'现在可以说话，停顿约一秒自动提交。':mobile?'请说话，停顿约 1.3 秒后自动提交。':'请来电人回答。停顿约 1.3 秒后自动提交。','listening')
    job.submit=()=>{if(media.state==='recording')media.stop()}
    return new Promise((resolve,reject)=>{
      const loop=setInterval(()=>{
        if(current!==job||media.state!=='recording'){clearInterval(loop);return}
        const now=performance.now()
        job.analyser.getFloatTimeDomainData(samples)
        let power=0
        for(const v of samples)power+=v*v
        const rms=Math.sqrt(power/samples.length)
        peak=Math.max(peak,rms)
        ui().level(live?Math.min(1,Math.sqrt(rms*14)):Math.min(1,rms*12))
        if(live&&!warned&&!voiceAt&&now-begin>3500){
          warned=true
          ui().detail?.(peak<.0004?'没有输入信号，请检查静音或切换麦克风。':'声音较轻，讲完可点“我说完了”。')
        }
        const threshold=live?Math.max(.0011,Math.min(.018,floor*2.35)):Math.max(.009,Math.min(.07,floor*2.8))
        if(rms>threshold){
          active+=1
          if(active>=3||voiceAt){
            if(!voiceAt&&live)ui().detail?.('已收到声音，停顿约一秒自动提交。')
            voiceAt||=now
            last=now
          }
        }else{
          active=Math.max(active-1,0)
          if(!voiceAt)floor=.93*floor+.07*rms
        }
        if((voiceAt&&now-last>(live?1100:1300))||(!voiceAt&&now-begin>15000)||now-begin>42000){
          silence=live?!voiceAt&&peak<.0008:!voiceAt||last-voiceAt<100
          media.stop()
        }
      },40)
      media.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)}
      media.onerror=()=>{clearInterval(loop);reject(Error('录音失败'))}
      media.onstop=()=>{
        clearInterval(loop)
        if(current===job)ui().level(0)
        resolve(silence?null:new Blob(chunks,{type:media.mimeType}))
      }
      media.start()
    })
  }
  async function begin(skipAudio=false){
    const initial=prepared
    prepared=null
    stop()
    if(!session||session.status!=='interviewing')return
    const job=current={controller:new AbortController()}
    let stage='mic'
    try{
      ui().status('准备通话','请允许浏览器使用麦克风。','thinking')
      job.ctx=initial?.ctx||new AudioContext()
      job.stream=initial?.stream
      await job.ctx.resume()
      valid(job)
      const stream=initial?.stream||await microphone(session.realtime)
      if(current!==job){stream.getTracks().forEach(t=>t.stop());return}
      job.stream=stream
      job.analyser=job.ctx.createAnalyser()
      job.analyser.fftSize=2048
      job.ctx.createMediaStreamSource(stream).connect(job.analyser)
      stream.getAudioTracks()[0].onended=()=>{if(current===job)pause('麦克风已断开')}
      if(session.realtime){
        stage='live'
        const {conversation}=await import('./duplex.js')
        valid(job)
        await conversation({job,ui:ui(),initial:session,skipAudio,
          post:(...args)=>post(job,...args),pause:()=>pause(),
          onUpdate(next,done){session=next;if(!done)ui().update(next)}
        })
        if(current===job)stop()
        return
      }
      let misses=0,consent=!!ui().autoLine,confirming=false
      while(current===job){
        stage='speak'
        if(!skipAudio){
          if(consent){
            await speak(job,'您好，我是知序人工智能助手。请勿透露机密。语音将转成文字用于诊断。'+(session.cloudConsent?'脱敏文字会交由云端模型处理。':'')+'同意请说我同意，否则请挂断。')
          }else if(confirming){
            await speak(job,'信息已整理。确认生成诊断报告并听取建议，请说确认。取消请说取消。')
          }else{
          if(welcome&&!session.nextQuestion.startsWith('您好')){
            await speak(job,'您好，我是知序，您的人工智能诊断助手。请不要透露保密信息。')
            valid(job)
          }
          welcome=false
          const last=session.messages.at(-1)
          if(last?.role==='assistant'&&last.content!==session.nextQuestion)
            await speak(job,'我无法保证财务结果。建议用处理时长和复核记录来验收。')
          await speak(job,session.nextQuestion)
          }
        }
        skipAudio=false
        valid(job)
        stage='mic'
        const blob=await listen(job)
        valid(job)
        let text=''
        if(blob?.size){
          stage='asr'
          ui().status(mobile?'电脑转写中':'本机转写中',mobile?'语音已发送至配对电脑。':'录音只送往本机识别。','thinking')
          const form=new FormData()
          form.append('audio',blob,'call.webm')
          try{text=(await post(job,'voice/asr',form,45000)).text.trim()}
          catch(e){if(e.code!=='ASR_AUDIO')throw e}
        }
        valid(job)
        if(!text){
          if(++misses>=2)return pause(blob?'未识别出语音':'没有麦克风信号',blob?'请切换麦克风或靠近后重试。':'请检查静音并选择正确的麦克风。')
          skipAudio=true
          ui().status(blob?'未识别出语音':'没有麦克风信号','未发送给模型，请再说一次。','thinking')
          await delay(450)
          continue
        }
        misses=0
        if(!consent)ui().transcript(text)
        const phrase=text.replace(/[，。！？,.!?\s]/g,'')
        if(ui().autoLine){
          if(/^(取消|拒绝|不同意|我不同意|不要|停止|结束通话|挂断电话|不聊了|停止录音)$/.test(phrase)){
            stop();ui().complete('已取消诊断');return
          }
          if(consent){
            if(!/^(我同意|同意|我同意了)$/.test(phrase)){stop();ui().complete('未取得同意');return}
            consent=false;welcome=false;ui().update(session);continue
          }
          if(confirming){
            if(!/^(确认|确认生成|我确认|确认生成报告)$/.test(phrase)){stop();ui().complete('未确认生成');return}
            job.stream.getTracks().forEach(t=>t.stop())
            const r=await post(job,'sessions/'+session.id+'/report',{confirmed:true,revision:session.revision})
            valid(job);ui().result(r)
            const [first,b,c]=r.recommendations,q=first.quote
            await speak(job,'建议优先尝试'+first.title+'。'+first.rankReason.slice(0,65))
            await speak(job,'先'+first.steps[0]+'。预计'+q.duration.join('到')+'个工作日，参考费用'+q.fee.join('到')+'元，以实际需求为准。')
            await speak(job,'另外两项建议是'+b.title+'和'+c.title+'。报告已生成，可联系接待方领取。感谢来电，请挂断。')
            valid(job);stop();ui().complete('诊断完成');return
          }
        }
        if(/^(重复一下|请重复|再说一遍|没听清)$/.test(phrase))continue
        if(/^(请)?(停止录音|暂停访谈|暂停一下)$/.test(phrase))return pause()
        const action=/^(结束访谈|结束诊断|挂断电话|不聊了)$/.test(phrase)?'finish':
          /^(跳过|跳过这题|下一题|下一问)$/.test(phrase)?'skip':'answer'
        stage='submit'
        ui().status('正在整理回答','可在核对页修正转写。','thinking')
        const next=await post(job,'sessions/'+session.id+'/turn',{
          turnId:crypto.randomUUID(),revision:session.revision,action,text:action==='answer'?text:''
        })
        valid(job)
        session=next
        if(next.revoked){stop();ui().update(next);return}
        if(ui().autoLine){
          if(session.status!=='interviewing'&&(!session.profile.business.value||!(session.profile.pain.value||session.profile.goal.value))){
            job.stream.getTracks().forEach(t=>t.stop())
            await speak(job,'业务或具体需求还不完整，本次暂不生成报告。感谢来电，请挂断。')
            stop();ui().complete('信息不足，未生成报告');return
          }
          if(session.status!=='interviewing'){confirming=true;continue}
        }
        if(next.status!=='interviewing'){
          // No microphone remains open while we say goodbye.
          job.stream.getTracks().forEach(t=>t.stop())
          try{await speak(job,mobile?'访谈结束，请核对信息后生成报告。':'访谈已结束，感谢您的时间。请工作人员核对信息后生成报告。')}catch{}
          valid(job)
          stop()
          ui().update(next)
          return
        }
        ui().update(next)
      }
    }catch(e){
      if(current!==job)return
      stop()
      if(stage==='live'){
        const detail=e.code==='NOT_FOUND'?'请重新打开启动服务，加载新版语音检测。':
          e.name==='TimeoutError'?'语音或模型服务响应超时，请恢复通话。':e.message
        ui().status('通话已暂停',detail,'error')
        return
      }
      const hint={mic:'检查浏览器麦克风权限，或改用文字。',speak:'请检查电脑语音合成服务，或使用文字补答。',asr:'请等语音识别就绪后重试，或输入文字。',submit:'请刷新核对本轮是否已经提交。'}
      ui().status(({mic:'麦克风不可用',speak:'未能播报',asr:'转写未完成',submit:'提交未确认'})[stage],hint[stage],'error')
    }
  }
  async function testMic(){
    stop()
    const job=current={controller:new AbortController()}
    try{
      job.ctx=new AudioContext()
      await job.ctx.resume()
      valid(job)
      const stream=await microphone(true)
      if(current!==job){stream.getTracks().forEach(t=>t.stop());return}
      job.stream=stream
      job.analyser=job.ctx.createAnalyser()
      job.ctx.createMediaStreamSource(stream).connect(job.analyser)
      const blob=await listen(job,true)
      valid(job)
      stream.getTracks().forEach(t=>t.stop())
      if(!blob?.size)throw Error('没有收到声音，请检查静音或换一个麦克风。')
      ui().status('试音转写中','只在电脑上识别，本次不发给模型。','thinking')
      const form=new FormData()
      form.append('audio',blob,'test.webm')
      const {text}=await post(job,'voice/asr',form,45000)
      valid(job)
      return text
    }finally{if(current===job)stop()}
  }
  window.phone={
    testMic,
    submit(){current?.submit?.()},
    selectInput(id){selectedInput=id},
    unlock,
    start(s,greeting=false){session=s;welcome=greeting;return begin()},
    stop,pause:()=>pause(),resume:()=>begin(),repeat:()=>{welcome=false;return begin()},
    interrupt:()=>{welcome=false;return begin(true)},
    skipPlayback:()=>current?.interrupt?.()
  }
  window.addEventListener('pagehide',stop)
})()
