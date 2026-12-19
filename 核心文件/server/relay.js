// An authenticated, short lived fallback when ICE cannot establish a direct path.
// Only the paired device can call this endpoint. No arbitrary proxy targets.
import {randomBytes,webcrypto} from 'node:crypto'
import {Buffer} from 'node:buffer'
const {subtle}=webcrypto
export function relayState(){
  const key=randomBytes(32)
  return {
    encoded:key.toString('base64url'),key:subtle.importKey('raw',key,'AES-GCM',false,['encrypt','decrypt']),
    sessions:new Set(),reports:new Set(),used:new Set(),busy:0
  }
}
export async function relay(p,req,res){
  const deny=(code=403)=>{res.statusCode=code;res.end()}
  if(!p.answer||!p.ticket||req.headers.authorization!=='Bearer '+p.ticket||p.busy>=5||p.used.size>=600)return deny()
  p.busy++
  try{
    let n=0,buf=[]
    for await (const chunk of req){
      n+=chunk.length
      if(n>8460000)return deny(413)
      buf.push(chunk)
    }
    const bytes=Buffer.concat(buf)
    const iv=bytes.subarray(0,12),id=iv.toString('hex')
    const key=await p.key
    const decoded=Buffer.from(await subtle.decrypt({name:'AES-GCM',iv,additionalData:Buffer.from('request')},key,bytes.subarray(12)))
    if(p.used.has(id))return deny()
    p.used.add(id)
    const start=decoded.indexOf(10)
    if(start<0||start>512)return deny()
    const {path,post}=JSON.parse(decoded.subarray(0,start).toString())
    if(typeof path!=='string'||typeof post!=='boolean')return deny()
    const data=decoded.subarray(start+1)
    const session=path.match(/^sessions\/([\w-]+)(?:\/(turn|report))?$/)
    const report=path.match(/^reports\/([\w-]+)(\.pdf)?$/)
    const audio=path==='voice/asr'
    const allowed=(!post&&path==='health')||
        (post&&path==='sessions'&&p.sessions.size<4&&JSON.parse(data).mode==='live')||
        (session&&p.sessions.has(session[1])&&Boolean(session[2])===post)||
        (report&&!post&&p.reports.has(report[1]))||
        (post&&p.sessions.size&&(audio||path==='voice/tts'))
    if(!allowed)return deny()
    p.last=Date.now()
    let body=post?data:undefined
    if(audio){
      body=new FormData()
      body.append('audio',new Blob([data]),'call.webm')
    }
    const upstream=await fetch(p.backend+'/api/'+path,
      {method:post?'POST':'GET',body,redirect:'error',signal:AbortSignal.timeout(56000)})
    const raw=Buffer.from(await upstream.arrayBuffer())
    const mime=upstream.headers.get('content-type').split(';')[0]
    if(upstream.ok){
      if(path==='sessions')p.sessions.add(JSON.parse(raw).id)
      if(session?.[2]==='report')p.reports.add(JSON.parse(raw).id)
    }
    const nonce=randomBytes(12)
    const head=Buffer.from(JSON.stringify({mime,status:upstream.status})+'\n')
    const packet=await subtle.encrypt({name:'AES-GCM',iv:nonce,additionalData:iv},key,Buffer.concat([head,raw]))
    res.setHeader('Content-Type','application/octet-stream')
    res.end(Buffer.concat([nonce,Buffer.from(packet)]))
  }catch{deny()}finally{p.busy--}
}