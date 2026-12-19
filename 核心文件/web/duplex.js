// Schedule 16-bit mono WAV chunks as they arrive, including across odd HTTP boundaries.
async function playWave(ctx,response,signal,started){
  let header=new Uint8Array(), rate=0, tail=null, at=0, total=0
  let last
  const playing=new Set()
  const cancel=()=>{for(const node of playing)node.stop()}
  signal.addEventListener('abort',cancel,{once:true})
  try{
    for await(let data of response.body){
      signal.throwIfAborted()
      if(!rate){
        const combined=new Uint8Array(header.length+data.length)
        combined.set(header)
        combined.set(data,header.length)
        header=combined
        if(header.length<44)continue
        const view=new DataView(header.buffer)
        rate=view.getUint32(24,true)
        if(view.getUint32(0)!==0x52494646||view.getUint32(36)!==0x64617461||
           view.getUint16(20,true)!==1||view.getUint16(22,true)!==1||view.getUint16(34,true)!==16||
           rate<8000||rate>96000)throw Error('播报音频格式不受支持')
        data=header.subarray(44)
      }
      if(tail!==null){
        const joined=new Uint8Array(data.length+1)
        joined[0]=tail
        joined.set(data,1)
        data=joined
      }
      tail=data.length%2?data[data.length-1]:null
      const n=data.length>>1
      if(!n)continue
      const pcm=new DataView(data.buffer,data.byteOffset,data.length)
      const buffer=ctx.createBuffer(1,n,rate), samples=buffer.getChannelData(0)
      for(let i=0;i<n;i++)samples[i]=pcm.getInt16(i*2,true)/32768
      const node=ctx.createBufferSource()
      node.buffer=buffer
      node.connect(ctx.destination)
      playing.add(node)
      last=new Promise(resolve=>{node.onended=()=>{playing.delete(node);resolve()}})
      if(!total)started()
      at=Math.max(at,ctx.currentTime+(total?0.008:0.105))
      node.start(at)
      at+=n/rate
      total+=n
    }
    if(!total)throw Error('未收到播报音频')
    await last
  }catch(e){
    cancel()
    throw e
  }finally{signal.removeEventListener('abort',cancel)}
}
// The input remains active while ASR, model generation and playback run.
// Raw PCM goes only to the loopback detector and recognizer.
const FRAME=512, LEAD=20, END=16 // 32 ms per frame, 640 ms pre-roll, 512 ms quiet
function wave(frames){
  const size=frames.length*FRAME*2, header=new ArrayBuffer(44)
  const data=new DataView(header)
  const ascii=(i,s)=>[...s].forEach((c,n)=>data.setUint8(i+n,c.charCodeAt(0)))
  ascii(0,'RIFF');ascii(8,'WAVEfmt ');ascii(36,'data')
  for(const [i,n] of [[4,36+size],[16,16],[24,16000],[28,32000],[40,size]])data.setUint32(i,n,true)
  for(const [i,n] of [[20,1],[22,1],[32,2],[34,16]])data.setUint16(i,n,true)
  return new Blob([header,...frames],{type:'audio/wav'})
}

export async function conversation({job,ui,initial,post,onUpdate,skipAudio,pause}){
  const {ctx,stream,controller}=job
  const signal=controller.signal
  await ctx.audioWorklet.addModule('/pcm.js')
  signal.throwIfAborted()
  const source=ctx.createMediaStreamSource(stream)
  const capture=new AudioWorkletNode(ctx,'call-audio')
  const silent=ctx.createGain()
  silent.gain.value=0
  source.connect(capture).connect(silent).connect(ctx.destination)
  const id=crypto.randomUUID()
  let seq=0, stopped=false, s=initial, reply=null, generation=0, busy=false
  let frames=[], speaking=false, streak=0, quiet=0, voiced=0, lastSignal=performance.now(), warned=false
  let queue=[], packets=[], sending=false, lastVoice=0
  let preview=null, partial='', previewAt=80, carry=''
  // Keep short pauses inside unfinished sentences. Preview audio stays on loopback.
  const unfinished=t=>/(?:还有|然后|但是|比如|因为|所以|就是|我们想|主要是|那个|以及|我觉得|包括|呃|嗯)[，,。…\s]*$/.test(t)
  function previewSpeech(){
    if(preview||busy||frames.length<previewAt||frames.length>550||quiet)return
    const token=generation
    previewAt=frames.length+90
    preview=transcript(wave(frames)).then(t=>{
      if(t&&fresh(token)&&speaking){partial=t;ui.transcript(carry+t+'…')}
    }).catch(()=>{}).finally(()=>{preview=null})
  }
  let finish,fail
  const completion=new Promise((ok,bad)=>{finish=ok;fail=bad})
  function cancelOutput(){
    generation++
    if(reply){
      reply.abort()
      reply=null
    }
  }
  function disconnect(){
    capture.port.onmessage=null
    source.disconnect()
    capture.disconnect()
    silent.disconnect()
    stream.getTracks().forEach(track=>track.stop())
    packets=[]
  }
  function close(error){
    if(stopped)return
    stopped=true
    cancelOutput()
    disconnect()
    if(error)fail(error)
    else finish()
  }
  signal.addEventListener('abort',()=>close(),{once:true})
  const listening=(note='直接说话，停顿约半秒后自动发送。')=>{
    if(!stopped&&!speaking&&!busy&&!reply)ui.status('正在聆听',note,'listening')
  }
  const fresh=token=>!stopped&&!signal.aborted&&generation===token
  async function play(text,final=false){
    cancelOutput()
    const token=generation
    const audio=reply=new AbortController()
    ui.status('准备播报',final?'正在生成结束语。':'可以随时开口补充。','thinking')
    try{
      const body={turnId:s.id+'-'+s.revision,text,line:true,live:true,stream:true}
      const slow=setTimeout(()=>{
        if(fresh(token))ui.detail('正在等待定制音色，首次预热可能需要一分钟。可以直接说话。')
      },3500)
      const response=await post('voice/tts',body,75000,audio.signal).finally(()=>clearTimeout(slow))
      if(!fresh(token))return
      await playWave(ctx,response,audio.signal,()=>{
        ui.status('正在播报',final?'正在结束访谈。':'随时开口就能打断我。','speaking')
        ui.voiceLabel('GPT-SoVITS · 定制音色')
      })
    }catch(e){
      if(fresh(token))ui.voiceLabel('语音暂不可用，仍在听你说话')
    }finally{
      if(fresh(token)){
        reply=null
        if(!final)listening()
      }
    }
  }
  function startVoice(){
    partial="";previewAt=80
    speaking=true
    warned=false
    cancelOutput()
    ui.status('正在听你说','说完稍停一下，我会自动接话。','listening')
  }
  function endVoice(){
    if(!speaking)return
    speaking=false
    if(voiced>=4){
      queue.push({blob:wave(frames),token:generation,lastVoice})
      drain().catch(close)
    }else listening()
    frames=[]
    streak=quiet=voiced=0
  }
  job.submit=endVoice
  job.interrupt=()=>{cancelOutput();listening()}
  function frame(pcm,p,index,received){
    frames.push(pcm)
    if(!speaking){
      if(frames.length>LEAD)frames.shift()
      streak=p>=(reply?0.64:0.45)?streak+1:Math.max(0,streak-1)
      if(streak<(reply?6:4))return
      voiced=streak
      startVoice()
    }
    if(p>=.32){quiet=0;voiced++;lastVoice=Math.max(0,received-(2-index)*32)}
    else quiet++
    previewSpeech()
    const threshold=unfinished(partial)?30:END
    if(quiet>=threshold||frames.length>=1250)endVoice()
  }
  async function pump(){
    if(sending)return
    sending=true
    try{
      while(packets.length&&!stopped){
        const {pcm,received}=packets.shift()
        const b64=btoa(String.fromCharCode(...new Uint8Array(pcm.buffer)))
        const {scores}=await post('voice/vad',{stream:id,seq:seq++,pcm:b64},8500)
        if(stopped||s.status!=='interviewing')return
        for(let i=0;i<3;i++)frame(pcm.subarray(i*FRAME,(i+1)*FRAME),scores[i],i,received)
      }
    }finally{sending=false}
  }
  capture.port.onmessage=({data})=>{
    if(stopped||s.status!=='interviewing')return
    let power=0
    for(const v of data)power+=v*v
    const rms=Math.sqrt(power/data.length)/32768
    ui.level(Math.min(1,Math.sqrt(rms*14)))
    if(rms>.0005)lastSignal=performance.now()
    if(!busy&&!reply&&!speaking&&!warned&&performance.now()-lastSignal>5500){
      warned=true
      ui.detail('暂时没有输入信号，请检查静音或切换麦克风。')
    }
    if(packets.length>=75)return close(Error('语音检测跟不上录音，请恢复通话重试。'))
    packets.push({pcm:data,received:performance.now()})
    pump().catch(close)
  }

  async function transcript(blob){
    const audio=new FormData()
    audio.append('audio',blob,'turn.wav')
    try{return (await post('voice/asr',audio,45000)).text.trim()}
    catch(e){if(e.code==='ASR_AUDIO')return '';throw e}
  }
  async function drain(){
    if(busy)return
    busy=true
    let note
    try{
      while(queue.length&&!stopped){
        const item=queue.shift()
        if(!speaking)ui.status('正在转写','还可以接着说。','thinking')
        if(preview)await preview
        if(stopped)return
        const segment=await transcript(item.blob)
        if(stopped)return
        performance.mark('voice:last',{startTime:item.lastVoice})
        performance.mark('voice:asr')
        const text=carry+segment
        carry=''
        if(stopped)return
        const phrase=text.replace(/[\p{P}\s]/gu,'')
        const previous=s.nextQuestion.replace(/[\p{P}\s]/gu,'')
        if(!phrase||phrase.length>=7&&previous.includes(phrase)){
          note='刚才没听清，直接再说一遍就好。'
          continue
        }
        ui.transcript(text)
        if(/^(请)?(停止录音|暂停访谈|暂停一下)$/.test(phrase)){pause();return}
        if(/^(重复一下|请重复|再说一遍|没听清)$/.test(phrase)){
          if(fresh(item.token))play(s.nextQuestion)
          continue
        }
        const action=/^(结束访谈|结束诊断|结束通话|挂断电话|不聊了)$/.test(phrase)?'finish':
          /^(跳过|跳过这题|下一题|下一问)$/.test(phrase)?'skip':'answer'
        if(action==='answer'&&unfinished(text)&&!speaking&&!queue.length)
          await new Promise(resolve=>setTimeout(resolve,780))
        if(stopped)return
        if(action==='answer'&&(speaking||queue.length)&&text.length<1200&&!/(?:授权|上传|云端|外发|联网|内网|本地|离线|发到网)/.test(text)){
          carry=text+'，'
          continue
        }
        const body={turnId:crypto.randomUUID(),revision:s.revision,action,text:action==='answer'?text:''}
        if(!speaking)ui.status('模型正在回答','麦克风仍在听，可以继续说。','submitting')
        const route='sessions/'+s.id+'/turn'
        try{
          s=await post(route,body,34000)
        }catch(e){
          if(stopped)return
          if(e){
            if(e.code==='LIVE_PRIVACY'||e.code==='LIVE_FORMAT'||e.code==='SECRET'){
              ui.transcript('');note=e.message+' 可以继续说。'
              continue
            }
            throw e
          }
        }
        if(stopped)return
        performance.mark('voice:reply')
        if(s.revoked){queue=[];close();ui.update(s);return}
        const done=s.status!=='interviewing'
        onUpdate(s,done)
        if(done){
          disconnect()
          ui.closing(s)
          await play(s.messages.at(-1).content,true)
          if(!stopped){close();ui.update(s)}
          return
        }
        if(fresh(item.token)&&!speaking&&!queue.length)play(s.nextQuestion)
        else if(speaking)ui.status('正在听你说','说完稍停一下，我会自动接话。','listening')
      }
    }finally{
      busy=false
      listening(note)
    }
  }
  if(skipAudio)listening()
  else play(s.nextQuestion)
  return completion
}
