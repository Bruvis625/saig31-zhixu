import {readFileSync,writeFileSync} from "node:fs"
import {asr, startAsr, closeVoice, voiceHealth} from "../../server/voice/index.js"
import assert from "node:assert/strict"

const wav=readFileSync("C:/Aurabot/gpt-sovits/dataset/voice2.wav")
const doc={method:"同一既有本地短音频，20 次 ASR 重复测试（毫秒）。不含人工停顿、浏览器、问答、语音合成和播放，不代表端到端结果。", timestamp:new Date().toISOString(), rows:[]}
const now=()=>Math.round(performance.now())
try {
  const t=now()
  await startAsr()
  doc.coldMs=now()-t
  assert.equal((await voiceHealth()).asr,true)
  await assert.rejects(asr(Buffer.from('invalid')), {code:'ASR_AUDIO'})
  for(let i=0;i<20;i++){
    const begin=now()
    try {
      const text=await asr(wav)
      doc.rows.push({i:i+1,ms:now()-begin,hasText:!!text,exact:text.replace(/[。！!\s，,]/g,'')==='欢迎收看小助理记录老师报改课宝的一天'})
    } catch(e) { doc.rows.push({i:i+1,ms:now()-begin,error:e.code}) }
  }
  doc.p95=doc.rows.map(r=>r.hasText?r.ms:Infinity).sort((a,b)=>a-b)[18]
  console.log(doc)
  writeFileSync(new URL('./asr.json',import.meta.url),JSON.stringify(doc,null,2))
} finally {closeVoice()}
