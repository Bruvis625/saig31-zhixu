import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { setTimeout as sleep } from 'node:timers/promises'
import { questions } from '../interview/index.js'

const enabled = process.env.SAIG_VOICE !== 'off'
const base = process.env.SAIG_TTS_HOME||['C:/Aurabot/gpt-sovits','D:/Aurabot/gpt-sovits'].find(dir=>existsSync(dir+'/dataset/voice2.wav'))||'C:/Aurabot/gpt-sovits'
const py312=process.env.USERPROFILE+'/AppData/Local/Programs/Python/Python312'
const asrPython=process.env.ASR_PYTHON||(existsSync(py312+'/Lib/site-packages/faster_whisper')&&existsSync(py312+'/python.exe')?py312+'/python.exe':'python')
let asrStatus=enabled?'等待预热':'语音已关闭'
const primary='http://127.0.0.1:9880', standby='http://127.0.0.1:39881'
const mode=process.env.SAIG_START_TTS
let endpoint=mode==='1'?standby:primary
let playable=false, ttsStatus=enabled?'等待预热':'语音已关闭'
const settings = {
  text_lang:'zh', ref_audio_path:base+'/dataset/voice2.wav',
  prompt_text:'欢迎收看小助理记录老师报改课宝的一天', prompt_lang:'zh',
  text_split_method:'cut1', batch_size:1, media_type:'wav', speed_factor:1.04, streaming_mode:false
}
const fixedLines=[...Object.values(questions),'访谈结束，请核对信息后生成报告。','您好，我是知序，您的人工智能诊断助手。请不要透露保密信息。','访谈已结束，感谢您的时间。请工作人员核对信息后生成报告。']
const cache = new Map(), active = new Map()
const error = (code, message, statusCode=503) =>
  Object.assign(new Error(message), {code, statusCode, retryable:statusCode===503})
const offline = () => error('ASR_OFFLINE','语音识别尚未就绪，请使用文字输入。')
const unavailable = () => error('TTS_OFFLINE','本地播报暂不可用，请阅读文字。')
let worker, synth, starting, ready=false, request, warming

function launch(bin, file, output) {
  const env = {...process.env, SAIG_TTS_HOME:base, PYTHONUTF8:'1', HF_HUB_OFFLINE:'1'}
  for (const k of Object.keys(env)) if (/^(LLM_|OPENAI_|DASHSCOPE_)/i.test(k)) delete env[k]
  const child = spawn(bin,['-B','-u',file],{
    cwd:import.meta.dirname, windowsHide:true, stdio:['pipe',output,'pipe'], env
  })
  // Some Windows Python audio libraries expect writable progress streams.
  // Drain locally without retaining transcriptions or diagnostic output.
  child.stderr.resume()
  child.stdin.on('error',()=>{})
  return child
}

let detector, packetId=0
const packets=new Map()
function startDetector(){
  if(detector)return detector
  const child=detector=launch(asrPython,'detector.py','pipe')
  const offline=()=>{
    if(detector!==child)return
    detector=null
    for(const packet of packets.values())packet.finish(null)
  }
  child.once('exit',offline)
  child.once('error',offline)
  createInterface({input:child.stdout}).on('line',line=>{
    try{
      const {id,scores}=JSON.parse(line)
      packets.get(id)?.finish(scores)
    }catch{}
  })
  return child
}
export async function detect({stream,seq,pcm}){
  if(!enabled)throw offline()
  if(typeof stream!=='string'||!/^[-a-f0-9]{36}$/i.test(stream)||!Number.isSafeInteger(seq)||seq<0||
    typeof pcm!=='string'||pcm.length!==4096||!/^[A-Za-z0-9+/]+$/.test(pcm))
    throw error('VAD_PACKET','音频帧无效。',400)
  if(packets.size>=32)throw error('VAD_BUSY','语音检测繁忙。')
  const child=startDetector()
  const id=++packetId
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>finish(null),6000)
    function finish(scores){
      clearTimeout(timer)
      packets.delete(id)
      if(Array.isArray(scores)&&scores.length===3&&scores.every(Number.isFinite))resolve({scores})
      else reject(error('VAD_OFFLINE','人声检测未就绪，请检查语音环境。'))
    }
    packets.set(id,{finish})
    child.stdin.write(JSON.stringify({id,stream,seq,pcm})+'\n')
  })
}

export function startAsr() {
  if (!enabled) return Promise.reject(offline())
  if (ready) return Promise.resolve()
  if (starting) return starting
  starting = new Promise((resolve,reject)=>{
    asrStatus='模型加载中'
    const proc = worker = launch(asrPython,'worker.py','pipe')
    const timer = setTimeout(()=>proc.kill(),90000)
    function failed(err) {
      asrStatus=err?.code==='ENOENT'?'未找到 Python，请检查 ASR_PYTHON':'加载失败，请检查 faster-whisper 和 medium 模型'
      clearTimeout(timer)
      if (worker!==proc) return
      worker=undefined
      ready=false
      request?.reject(offline())
      reject(offline())
    }
    proc.once('error',failed)
    proc.once('exit',failed)
    createInterface({input:proc.stdout}).on('line',line=>{
      if (proc!==worker) return
      let msg
      try { msg=JSON.parse(line) } catch { return }
      if (msg.ready) {
        asrStatus='就绪'
        ready=true
        clearTimeout(timer)
        resolve()
      } else if (msg.text?.trim()) request?.resolve(msg.text.trim())
      else request?.reject(error('ASR_AUDIO','未识别到清晰语音，请重录或输入文字。',422))
    })
  }).finally(()=>{starting=undefined})
  return starting
}

export async function asr(buffer) {
  if (!Buffer.isBuffer(buffer) || !buffer.length || buffer.length>8*1024*1024)
    throw error('ASR_SIZE','请选择 8 MB 以内的录音。',400)
  await startAsr()
  if (request) throw error('ASR_BUSY','识别服务繁忙，请稍后再试。')
  try {
    return await new Promise((resolve,reject)=>{
      const proc=worker
      const timer=setTimeout(()=>{proc.kill();reject(offline())},30000)
      request={resolve,reject,timer}
      proc.stdin.write(buffer.toString('base64')+'\n')
    })
  } finally {
    clearTimeout(request?.timer)
    request=undefined
  }
}

async function probe() {
  if (!enabled || !existsSync(settings.ref_audio_path)) return false
  try {
    const r=await fetch(endpoint+'/openapi.json',{redirect:'error',signal:AbortSignal.timeout(1100)})
    return !!(r.ok && (await r.json()).paths?.['/tts']?.post)
  } catch { return false }
}

export async function voiceHealth() {
  const tts=playable && await probe()
  return {asr:ready,asrStatus,tts,ttsStatus:tts?'已就绪':playable?'语音服务已中断':ttsStatus}
}

async function synthesize(text,timeout) {
  const until=performance.now()+timeout
  // GPT-SoVITS may end a short utterance before any speech is audible.
  for(let attempt=0;attempt<3;attempt++){
    const remaining=Math.floor(until-performance.now())
    if(remaining<100) break
    const wav=await render(text,remaining,42+attempt)
    const seconds=(wav.length-44)/wav.readUInt32LE(28)
    const min=Math.min(2.2, Math.max(.45, text.replace(/[^\p{L}\p{N}]/gu,'').length*.10))
    if(seconds<min) continue
    let voiced=0
    for(let i=44;i+1<wav.length;i+=2) if(Math.abs(wav.readInt16LE(i))>250) voiced++
    if(voiced<.025*wav.readUInt32LE(24)) continue
    playable=true
    return wav
  }
  throw unavailable()
}

async function render(text,timeout,seed) {
  try {
    const r=await fetch(endpoint+'/tts',{method:'POST', redirect:'error',
      headers:{'content-type':'application/json'}, signal:AbortSignal.timeout(timeout),
      body:JSON.stringify({...settings,text:'。'+text,seed})})
    if (!r.ok) throw unavailable()
    const wav=Buffer.from(await r.arrayBuffer())
    if (wav.length<1000 || wav.toString('ascii',0,4)!=='RIFF' ||
        wav.toString('ascii',8,12)!=='WAVE' || wav.toString('ascii',36,40)!=='data' ||
        wav.readUInt16LE(20)!==1 || wav.readUInt32LE(40)!==wav.length-44)
      throw unavailable()
    return wav
  } catch (e) {
    if(e.name==='TimeoutError') throw error('TTS_TIMEOUT','等待语音超时，可手动重播。')
    throw unavailable()
  }
}

export async function tts(text,{fresh=false,warm=false,live=false,streamSignal}={}) {
  if (!enabled) throw unavailable()
  if (typeof text!=='string'||!text.trim()||text.length>180 ||
      /回本|收益|利润|营收|节省|赚|回报|收入|节约|[％%]|百分之|roi\b|profit|revenue|payback|savings?/iu.test(text))
    throw error('TTS_TEXT','这段内容不适合播报。',400)
  // Speak common counts as quantities, and separate the reply from the follow-up.
  if(live){
    text=text.replace(/\bAI\b/gi,'人工智能').replace(/(\d{1,2})(?=家|人|天|个|周|年|万|点|次|名)/g,(raw,_,i,s)=>{
      if(i&&/[\d.]/.test(s[i-1]))return raw
      const n=Number(raw),digits='零一二三四五六七八九'
      return n<10?digits[n]:(n>=20?digits[Math.floor(n/10)]:'')+'十'+(digits[n%10]||'').replace('零','')
    }).replace(/[。！]+(?=.)/g,'。')
  }
  if(live&&!playable&&warming){
    // Give a cold voice engine time to finish its first synthesis.
    await Promise.race([warming,sleep(60000,undefined,{ref:false,signal:streamSignal||undefined})])
    streamSignal?.throwIfAborted()
    if(!playable)throw unavailable()
  }
  if(live&&streamSignal&&playable&&text.length>=14){
    // v2 returns audio incrementally with fixed semantic blocks. Older servers
    // may only support ordinary WAV synthesis.
    try{
      const r=await fetch(endpoint+'/tts',{method:'POST',redirect:'error',
        headers:{'content-type':'application/json'},
        signal:AbortSignal.any([streamSignal,AbortSignal.timeout(30000)]),
        body:JSON.stringify({...settings,text:'。'+text,seed:42,streaming_mode:3,min_chunk_length:24})})
      if(r.ok&&r.body&&r.headers.get('content-type')?.startsWith('audio/'))return r.body
      await r.body?.cancel()
    }catch(e){
      if(streamSignal.aborted||e.name==='TimeoutError')throw unavailable()
    }
  }
  if (fresh) return synthesize(text,warm?30000:4000)
  const key=JSON.stringify(['gpt-sovits-v2-voice2',endpoint,settings,text])
  if (cache.has(key)) return cache.get(key)
  if (active.has(key)) return active.get(key)
  if (active.size>=2) throw error('TTS_BUSY','语音服务繁忙，可稍后重播。')
  const task=synthesize(text,warm?30000:4000).then(wav=>{
    if(fixedLines.includes(text)) cache.set(key,wav)
    return wav
  }).finally(()=>active.delete(key))
  active.set(key,task)
  return task
}

async function prepareTts() {
  if(!enabled)return
  if(!existsSync(settings.ref_audio_path)){ttsStatus='未找到参考音频';return}
  ttsStatus='正在加载音色'
  if(mode!=='1'){
    endpoint=primary
    if(await probe()){
      try {
        await tts(questions.business,{warm:true})
      } catch { playable=false }
    } else playable=false
    if(!playable && mode!=='0') endpoint=standby
  }
  if (!await probe()) {
    const bin=base+'/venv/Scripts/python.exe'
    if (endpoint===standby && !synth && existsSync(bin) && existsSync(base+'/GPT-SoVITS-main/api_v2.py')) {
      const proc=synth=launch(bin,'local_tts.py','pipe')
      proc.stdout.resume()
      const closed=()=>{if(synth===proc) {synth=undefined;playable=false;ttsStatus='语音进程已退出'}}
      proc.once('exit',closed)
      proc.once('error',closed)
    }
    if (!synth){ttsStatus='未找到可用的语音服务';return}
    const deadline=performance.now()+180000
    while (synth && performance.now()<deadline) {
      if(await probe()) break
      await sleep(1000)
    }
    if(!await probe()) { ttsStatus='音色加载超时';synth?.stdin.end(); return }
  }
  // Leave the GPU available for the first live reply and microphone check.
  ttsStatus='正在合成试音'
  for(let attempt=0;attempt<3&&!playable;attempt++){
    try{await tts(questions.business,{warm:true})}
    catch(e){
      ttsStatus=attempt===2?'试音失败，请重新检查语音服务':'正在重试合成试音'
      if(attempt<2)await sleep(1500)
    }
  }
}

export function warmVoice() {
  if(enabled)startDetector()
  if (!warming) warming=Promise.allSettled([startAsr(),prepareTts()]).finally(()=>{warming=undefined})
  return warming
}
export function closeVoice() {
  detector?.kill()
  worker?.kill()
  synth?.stdin.end()
  cache.clear()
}
process.once('exit',closeVoice)
