import {relay,relayState} from './relay.js'
import http from 'node:http'
import {randomBytes} from 'node:crypto'
import {spawn,execFileSync} from 'node:child_process'
import {existsSync} from 'node:fs'
import {join} from 'node:path'
const localDirs=[process.env.LOCALAPPDATA,process.env.USERPROFILE&&join(process.env.USERPROFILE,'AppData','Local')].filter(Boolean)
function program(name,sub){
  return localDirs.map(d=>join(d,sub,name+'.exe')).find(x=>existsSync(x))||name
}
function usb(port,remove=false){
  const adb=program('adb','Android/Sdk/platform-tools')
  const target='tcp:'+port
  try{
    execFileSync(adb,['-d','reverse',...(remove?['--remove',target]:['--no-rebind',target,target])],
      {windowsHide:true,timeout:remove?1800:8000,stdio:['ignore','pipe','pipe']})
  }catch(e){
    if(remove)return
    if(e.code==='ENOENT')throw Error('未找到 adb，请安装 Android SDK Platform-Tools。')
    if(/unauthorized/i.test(String(e.stderr)))throw Error('请解锁手机，确认这台电脑的 USB 调试授权后重试。')
    throw Error('请用数据线连接一台安卓手机，开启 USB 调试并授权本机，再点 USB 连接。')
  }
}
export function tunnelError(log){
  if(/no such host|lookup |ENOTFOUND|dns resolution/i.test(log))return '无法解析 Cloudflare 域名。请检查 DNS 或代理，或改用 USB 连接。'
  if(/x509|certificate/i.test(log))return '临时网址证书验证失败，请检查系统时间和代理设置，或改用 USB。'
  if(/429|rate limit/i.test(log))return '临时网址请求过于频繁，请稍后重试或使用 USB。'
  if(/proxyconnect|proxy authentication/i.test(log))return '代理连接失败，请检查代理设置，或使用 USB。'
  if(/timeout|timed out|deadline exceeded/i.test(log))return '连接 Cloudflare 超时，请检查网络或使用 USB。'
  return 'Cloudflare 临时通道未能建立。可用安卓数据线连接，或在本机试用。'
}
import {readFile} from 'node:fs/promises'
import QR from './qr/index.js'
import {fail} from '../contracts/index.js'

const token=()=>randomBytes(24).toString('base64url')
const assets=new Map([['/','mobile.html'],['/mobile.css','mobile.css'],['/theme.js','theme.js'],['/mobile.js','mobile.js'],['/phone.js','phone.js'],['/rtc.js','rtc.js']])
let active
function end(p){
  if(!p||active!==p)return
  active=null
  clearTimeout(p.timer)
  p.tunnel?.kill()
  if(p.usbPort)usb(p.usbPort,true)
  p.http.close()
  p.http.closeAllConnections()
  p.reject?.(new Error())
}
process.on('exit',()=>end(active))
function qrCode(link){
  const code=new QR(-1,0)
  code.addData(link)
  code.make()
  const n=code.getModuleCount()
  let d=''
  for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(code.isDark(y,x))d+='M'+x+' '+y+'h1v1h-1z'
  const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -4 '+(n+8)+' '+(n+8)+'" shape-rendering="crispEdges"><rect x="-4" y="-4" width="100%" height="100%" fill="white"/><path d="'+d+'"/></svg>'
  return 'data:image/svg+xml;base64,'+Buffer.from(svg).toString('base64')
}
function quick(p,origin){
  return new Promise((resolve,reject)=>{
    p.reject=reject
    const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(systemroot|windir|path|pathext|temp|tmp|userprofile|localappdata|appdata|https?_proxy|no_proxy)$/i.test(k)))
    const child=p.tunnel=spawn(program('cloudflared','Microsoft/WinGet/Packages/Cloudflare.cloudflared_Microsoft.Winget.Source_8wekyb3d8bbwe'),['tunnel','--no-autoupdate','--protocol','http2','--url',origin],{env,windowsHide:true,stdio:['ignore','pipe','pipe']})
    let text='',address,registered=false
    const timeout=setTimeout(()=>reject(Error(tunnelError(text+' timeout'))),30000)
    function log(data){
      text=(text+data.toString()).slice(-3000)
      const match=text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com\b/i)
      if(match)address=match[0]
      if(/Registered tunnel connection/i.test(text))registered=true
      if(address&&registered){clearTimeout(timeout);resolve(address)}
    }
    child.stdout.on('data',log)
    child.stderr.on('data',log)
    child.once('error',()=>{clearTimeout(timeout);reject(Error('无法启动 cloudflared，请检查安装或使用 USB 连接。'))})
    child.once('exit',()=>{clearTimeout(timeout);reject(Error(tunnelError(text)));end(p)})
  })
}
async function remote(p,req,res){
  res.setHeader('Cache-Control','no-store')
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; media-src blob: 'self'; img-src data: 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'")
  const reject=(status=404)=>{res.statusCode=status;res.end()}
  if(p!==active||!p.origin||req.headers.host!==new URL(p.origin).host)return reject()
  const asset=assets.get(req.url)
  if(req.method==='GET'&&asset){
    const bytes=await readFile(new URL('../web/'+asset,import.meta.url))
    res.setHeader('Content-Type',({'js':'text/javascript','css':'text/css','html':'text/html'})[asset.split('.')[1]]+'; charset=utf-8')
    return res.end(bytes)
  }
  if(req.method==='POST'&&req.url==='/relay'&&req.headers.origin===p.origin)return relay(p,req,res)
  if(req.method!=='POST'||req.url!=='/signal'||req.headers.origin!==p.origin)return reject()
  if(req.headers.authorization!=='Bearer '+p.secret||Date.now()>p.expires||p.answer)return reject(410)
  let size=0,buf=[]
  for await(const part of req){
    size+=part.length
    if(size>24000)return reject(413)
    buf.push(part)
  }
  const body=JSON.parse(Buffer.concat(buf).toString())
  if(p.answer||p!==active)return reject(410)
  res.setHeader('Content-Type','application/json')
  if(p.usbPort&&body.type==='offer'){
    p.answer={type:'usb'}
    p.ticket=token()
    return res.end(JSON.stringify({type:'usb',ticket:p.ticket}))
  }
  if(body.type==='offer')return res.end(JSON.stringify(p.offer))
  if(body.type!=='answer'||typeof body.sdp!=='string'||!body.sdp.includes('m=application'))return reject(400)
  p.answer={type:'answer',sdp:body.sdp}
  p.ticket=token()
  res.end(JSON.stringify({ticket:p.ticket}))
}
export async function pairing(body,backend){
  const p=active
  if(body.action==='open'){
    if(p)fail(409,'IN_USE','已有配对页，请在原页面关闭或等待五分钟后再试。')
    if(body.offer?.type!=='offer'||typeof body.offer.sdp!=='string'||!body.offer.sdp.includes('m=application'))fail(400,'OFFER','无法创建浏览器连接。')
    const pair=active={...relayState(),backend,id:token(),secret:token(),offer:{type:'offer',sdp:body.offer.sdp}}
    pair.http=http.createServer({requestTimeout:12000},(req,res)=>remote(pair,req,res).catch(()=>{res.statusCode=400;res.end()}))
    pair.timer=setTimeout(()=>end(pair),330000).unref()
    try{
      await new Promise((ok,no)=>pair.http.once('error',no).listen(0,'127.0.0.1',ok))
      const local='http://127.0.0.1:'+pair.http.address().port
      if(body.mode==='usb'){
        const port=pair.http.address().port
        usb(port)
        pair.usbPort=port
        pair.origin=local
      }else if(body.mode==='preview')pair.origin=local
      else {
        try{pair.origin=await quick(pair,local)}
        catch(e){pair.reason=e.message;throw e}
      }
      pair.expires=Date.now()+300000
      const link=pair.origin+'/#'+pair.secret+'.'+pair.encoded
      return {id:pair.id,link,expires:pair.expires,qr:qrCode(link)}
    }catch(e){
      end(pair)
      if(body.mode==='usb')fail(503,'USB',e.message)
      if(pair.reason)fail(503,'TUNNEL',pair.reason)
      fail(503,'TUNNEL','临时网址启动失败。请检查 cloudflared 安装及网络，或选择本机试用。')
    }
  }
  if(!p||p.id!==body.id)fail(410,'EXPIRED','配对已结束，请重新生成二维码。')
  if(body.action==='close'){end(p);return {}}
  if(body.action==='poll'){
    if(p.last&&!p.extended){
      p.extended=true
      clearTimeout(p.timer)
      p.timer=setTimeout(()=>end(p),3600000).unref()
    }
    return {answer:p.answer||null,relayed:!!p.last,last:p.last}
  }
  fail(400,'INVALID','无效操作。')
}
export const closePair=()=>end(active)
