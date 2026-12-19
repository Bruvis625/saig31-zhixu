import {omniStatus,negotiate} from './llm/omni.js'
import {importOmni,deleteSession} from './service.js'
import {line} from './line.js'
import {pairing,closePair} from './pair.js'
import http from 'node:http'
import { pipeline } from 'node:stream/promises'
import {readFileSync,writeFileSync} from 'node:fs'
import { readFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { create,read,update,generateWithModel,getReport } from './service.js'
import { configured,checkModel } from './llm/index.js'
import { renderPdf,pdfAvailable } from './pdf/index.js'
import { asr, tts, detect, voiceHealth, warmVoice } from './voice/index.js'
import { prohibited,fail } from '../contracts/index.js'

const launch=process.argv.includes('--open')
const link=new URL('../../诊断主页.url',import.meta.url)
let port=Number(process.env.SAIG_PORT||3131)
if(launch){
  try{
    const saved=Number(readFileSync(link,'utf8').match(/^URL=http:\/\/127\.0\.0\.1:(\d{1,5})\/\r?$/m)?.[1])
    if(saved>=1024 && saved<=65535)port=saved
  }catch{}
}
let host='127.0.0.1:'+port
let url='http://'+host
const mime={html:'text/html',css:'text/css',js:'text/javascript',svg:'image/svg+xml',png:'image/png',woff2:'font/woff2'}
let printing=false
async function parse(req,audio) {
  const data=[]
  let bytes=0
  for await(const chunk of req){
    bytes+=chunk.length
    if(bytes>(audio?8454144:32768)) fail(413,'SIZE','输入过长，请缩短后重试')
    data.push(chunk)
  }
  const raw=Buffer.concat(data)
  try {
    if(audio) {
      const file=(await new Response(raw,{headers:{'content-type':req.headers['content-type']}}).formData()).get('audio')
      if(file?.size>0 && file.size<=8388608) return Buffer.from(await file.arrayBuffer())
    } else {
      const b=JSON.parse(raw.toString()||'{}')
      if(b && typeof b==='object' && !Array.isArray(b)) return b
    }
  } catch {}
  fail(400,'BODY','请求格式无效')
}
export const server=http.createServer(async(req,res)=>{
  if(process.env.SAIG_LOG==='1'){
    const route=req.url.split('?')[0].replace(/\b[0-9a-f-]{32,36}\b/ig,'[id]')
    if(route.startsWith('/api/'))res.once('finish',()=>console.log(new Date().toISOString(),req.method,route.replace(/[^a-z0-9_./[\]-]/ig,'_').slice(0,90),res.statusCode))
  }
  res.setHeader('Cache-Control','no-store')
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; media-src 'self' blob:; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'")
  function send(data,type){
    res.setHeader('Content-Type',type||'application/json; charset=utf-8')
    res.end(type?data:JSON.stringify(data))
  }
  try {
    if(req.headers.host!==host || (req.headers.origin && req.headers.origin!==url) || req.headers['sec-fetch-site']==='cross-site')
      fail(403,'ORIGIN','请使用本机启动地址访问')
    const path=new URL(req.url,url).pathname
    const get=req.method==='GET'
    const demo=process.env.SAIG_PUBLIC_DEMO==='1'
    const hosted=!demo&&process.env.SAIG_HOSTED==='1'
    if(hosted&&/^\/api\/(line|pair|voice|model)(?:\/|$)/.test(path))fail(403,'HOSTED','此功能仅供本地版使用。')
    if(demo&&path.startsWith('/api/')&&!/^\/api\/(?:sessions(?:\/[\w-]+(?:\/(?:turn|report))?)?|reports\/[\w-]+(?:\.pdf)?|health|launcher)$/.test(path))
      fail(403,'DEMO','请使用本地完整版。')
    if(get && !path.startsWith('/api/')) {
      const file=path==='/'?'index.html':path.slice(1)
      const type=mime[file.split('.').pop()]
      if(type && /^[a-z\d_-]+(?:\/[a-z\d_-]+)*\.[a-z\d]+$/i.test(file)){
        const bytes=await readFile(new URL(file==='guard.js'?'./llm/guard.js':'../web/'+file,import.meta.url)).catch(()=>null)
        if(bytes&&hosted&&file==='index.html')return send(Buffer.from(bytes.toString().replace('<html lang="zh-CN">','<html lang="zh-CN" data-hosted="true">')),type)
        if(bytes&&demo&&file==='index.html')return send(Buffer.from(bytes.toString().replace('<html lang="zh-CN">','<html lang="zh-CN" data-demo="true">')),type)
        if(bytes) return send(file==='guard.js'?Buffer.from(bytes.toString().replace('export {SAIGGuard};','')):bytes,type)
      }
    }
    if(get && path==='/api/launcher')return send({app:'saig31-v10'})
    if(get && path==='/api/omni')return send(omniStatus())
    if(get && path==='/api/health') {
      const pdfCheck=Promise.resolve().then(pdfAvailable).catch(()=>false)
      const voice=await Promise.resolve().then(voiceHealth).catch(()=>({asr:false,tts:false}))
      return send({database:'sqlite',model:configured(),asr:!!voice.asr,asrStatus:voice.asrStatus,tts:!!voice.tts,ttsStatus:voice.ttsStatus,pdf:!!await pdfCheck})
    }
    const session=path.match(/^\/api\/sessions\/([\w-]+)(?:\/(turn|report))?$/)
    const report=path.match(/^\/api\/reports\/([\w-]+)(\.pdf)?$/)
    if(req.method==='DELETE' && session && !session[2]){
      if(req.headers.origin!==url)fail(403,'ORIGIN','请从本机诊断台操作')
      return send(deleteSession(session[1]))
    }
    if(get && session && !session[2]) return send(read(session[1]))
    if(get && report) {
      const r=getReport(report[1])
      if(!report[2]) return send(r)
      if(printing) fail(503,'BUSY','正在排版另一份报告，请稍后重试')
      printing=true
      try {
        const bytes=await renderPdf(r)
        getReport(r.id)
        res.setHeader('Content-Disposition',"attachment; filename=SAIG-31.pdf; filename*=UTF-8''"+encodeURIComponent(r.company+'-AI诊断-v'+r.revision+'.pdf'))
        return send(bytes,'application/pdf')
      } finally {printing=false}
    }
    if(req.method==='POST') {
      const b=await parse(req,path==='/api/voice/asr')
      if(path.startsWith('/api/omni/')||path==='/api/voice/warm'){
        if(req.headers.origin!==url||req.headers['content-type']!=='application/json')fail(403,'ORIGIN','请从本机诊断台操作')
        if(path==='/api/voice/warm'){warmVoice().catch(()=>{});return send({ok:true})}
        if(path==='/api/omni/refresh')return send(omniStatus(true))
        if(path==='/api/omni/review')return send(importOmni(b))
        if(path==='/api/omni/connect'){
          const stop=new AbortController()
          res.once('close',()=>stop.abort())
          return send(await negotiate(b,stop.signal))
        }
      }
      if(path==='/api/line'){
        if(req.headers.origin!==url||req.headers['content-type']!=='application/json')fail(403,'ORIGIN','只能在电脑诊断台操作')
        return send(await line(b))
      }
      if(path==='/api/pair'){
        if(req.headers.origin!==url) fail(403,'ORIGIN','只能在电脑诊断台发起配对')
        return send(await pairing(b,url))
      }
      if(path==='/api/model/check') return send(await checkModel())
      if(path==='/api/sessions') return send(await create(b))
      if(session?.[2]==='turn') return send(await update(session[1],b))
      if(session?.[2]==='report') return send(await generateWithModel(session[1],b))
      if(path==='/api/voice/asr') return send({text:await asr(b)})
      if(path==='/api/voice/vad'){
        if(req.headers.origin!==url||req.headers['content-type']!=='application/json')fail(403,'ORIGIN','只能在电脑诊断台检测语音')
        return send(await detect(b))
      }
      if(path==='/api/voice/tts'){
        if(typeof b.text!=='string'||!b.text.trim()||b.text.length>180||prohibited.test(b.text.normalize('NFKC').replace(/\s/g,''))) fail(400,'VOICE','请使用简短的业务流程描述')
        const controller=new AbortController()
        res.once('close',()=>controller.abort())
        const audio=await tts(b.text,{warm:b.line===true,live:b.live===true,
          streamSignal:b.stream===true?controller.signal:null,fresh:process.env.SAIG_MEASURE==='1'})
        if(Buffer.isBuffer(audio))return send(audio,'audio/wav')
        res.setHeader('Content-Type','audio/wav')
        await pipeline(audio,res,{signal:controller.signal})
        return
      }
    }
    fail(404,'NOT_FOUND','未找到请求的内容')
  } catch(err) {
    if(res.headersSent||res.destroyed){res.destroy();return}
    const status=Number(err.statusCode||err.status)
    const known=status>=400&&status<600&&Number.isInteger(status)
    res.statusCode=known?status:500
    const voice=req.url.startsWith('/api/voice/') && !known
    if(!known) console.error('Error:',err.name,err.code||'INTERNAL')
    send({code:known?err.code:'INTERNAL',message:voice?'语音暂不可用，可继续文字访谈。':known?err.message:'操作失败，请检查本地服务后重试。',retryable:res.statusCode>=500||status===409})
  }
})
function openHome(){
  if(!launch)return
  try{writeFileSync(link,'[InternetShortcut]\r\nURL='+url+'/\r\n','ascii')}
  catch{console.warn('无法更新诊断主页快捷方式，请访问 '+url)}
  if(process.env.SAIG_CHECK_ONLY!=='1'&&process.env.SAIG_NO_OPEN!=='1')
    spawn('explorer.exe',[url],{windowsHide:true,stdio:'ignore'}).on('error',()=>console.log('请打开诊断主页 '+url)).unref()
}
let retried=false
server.on('error',async err=>{
  if(launch && !retried && ['EADDRINUSE','EACCES'].includes(err.code)){
    retried=true
    try{
      const page=await fetch(url+'/api/launcher',{redirect:'error',signal:AbortSignal.timeout(1200)})
      if(page.ok && (await page.json()).app==='saig31-v10'){
        console.log('诊断服务已在运行 '+url)
        openHome()
        return
      }
    }catch{}
    console.log('原端口不可用，正在选择空闲端口。')
    server.listen(0,'127.0.0.1')
    return
  }
  console.error('启动失败',err.code)
  process.exitCode=1
})
server.once('listening',()=>{
  port=server.address().port
  host='127.0.0.1:'+port
  url='http://'+host
  console.log('企业 AI 快速诊断  '+url)
  if(process.env.SAIG_LOG==='1') console.log('SQLite 已连接  '+(process.env.SAIG_DB_PATH?'指定数据库':process.env.SAIG_CHECK_ONLY==='1'?'测试内存库':'database/runtime/diagnosis.sqlite'))
  if(process.env.SAIG_CHECK_ONLY==='1') process.stdin.once('end',()=>{closePair();server.close()}).resume()
  if(!process.env.SAIG_NO_WARM&&(!launch||process.env.SAIG_PREWARM==='1')) Promise.resolve().then(warmVoice).catch(()=>console.warn('语音未预热，文字访谈可用'))
  openHome()
})
server.listen(port,'127.0.0.1')
