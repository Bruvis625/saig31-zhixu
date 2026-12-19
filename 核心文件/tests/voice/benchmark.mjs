/** Run from the project root: node tests/voice/benchmark.mjs
 * Synthetic audio is generated and held only in RAM. No microphone access.
 */
import { writeFileSync } from 'node:fs'
import { startAsr, asr, tts, voiceHealth, closeVoice, warmVoice } from '../../server/voice/index.js'
import { createSession, turn, questions } from '../../server/interview/index.js'
const stamp=()=>Math.round(performance.now())
const samples = [
  ['我们主要做连锁餐饮。','一共有八家门店。','巡店整改总是漏项。','店长在群里发照片。','只有电子表格。'],
  ['我们生产精密零件。','车间有六十个人。','询价单来不及核对。','工程师逐份查看。','主要是脱敏后的规格表。'],
  ['我们做跨境电商。','团队有十二个人。','售后工单容易漏掉。','主管先看邮件再分派。','有双语工单。'],
  ['我们提供物业服务。','目前管理三个小区。','报修记录不好找。','客服接电话手工登记。','有历史维修单。']
]
const doc={
  method:'本机合成虚构回答，内存 WAV → faster-whisper → 本地规则访谈 → 强制绕过缓存整句合成。单位毫秒，相对每轮开始。未测真人录音、网络传输、云端或实际开播。',
  timestamp:new Date().toISOString(),port:process.env.SAIG_START_TTS==='1'?39881:9880,rows:[]
}
async function measure() {
  const cold=stamp()
  const recognition=startAsr().then(()=>{doc.asrStartupMs=stamp()-cold})
  if (process.argv.includes('--start')) {
    await warmVoice()
    doc.fullWarmupMs=stamp()-cold
  }
  await recognition
  if (!(await voiceHealth()).tts) throw Error('TTS_OFFLINE')
  let t=stamp()
  await tts(questions.business,{warm:true})
  doc.firstCallMs=stamp()-t
  t=stamp()
  await tts(questions.business)
  doc.cacheHitMs=stamp()-t
  for (const group of samples) {
    const session=createSession({mode:'live'})
    for (const answer of group) {
      const row={i:doc.rows.length+1}
      doc.rows.push(row)
      try {
        const wav=await tts(answer,{fresh:true,warm:true})
        const begin=stamp()
        row.audioEnd=0
        const text=await asr(wav)
        row.asrReady=stamp()-begin
        row.submit=stamp()-begin
        await turn(session,{revision:session.revision,turnId:'sample-'+row.i,action:'answer',text})
        row.ruleReady=stamp()-begin
        if (!session.nextQuestion) throw Error('NO_NEXT_QUESTION')
        await tts(session.nextQuestion,{fresh:true})
        row.wavReady=stamp()-begin
        row.playing=null
      } catch(e) {
        row.error=e.code||'FAILED'
      }
      console.log(row)
    }
  }
  const times=doc.rows.map(r=>r.wavReady??Infinity).sort((a,b)=>a-b)
  doc.failures=doc.rows.filter(r=>r.error).length
  doc.timeouts=doc.rows.filter(r=>r.error==='TTS_TIMEOUT').length
  doc.over4sOrFailed=times.filter(d=>d>4000).length
  doc.serviceP95=times[18]===Infinity?null:times[18]
}
try {
  await measure()
  writeFileSync(new URL('./timings.json',import.meta.url),JSON.stringify(doc,null,2))
  console.log('P95',doc.serviceP95,'failures',doc.failures)
} finally {
  closeVoice()
}
