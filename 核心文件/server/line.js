import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {existsSync} from 'node:fs'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {fail} from '../contracts/index.js'
const run=promisify(execFile)
const adb=[process.env.LOCALAPPDATA,process.env.USERPROFILE&&join(process.env.USERPROFILE,'AppData','Local')].filter(Boolean).map(x=>join(x,'Android/Sdk/platform-tools/adb.exe')).find(x=>existsSync(x))||'adb'
async function shell(command){
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^(LLM_|OPENAI_|DEEPSEEK_)/i.test(k)))
  try{return (await run(adb,['-d','shell',command],{env,windowsHide:true,timeout:6500,maxBuffer:1500000})).stdout}
  catch(e){fail(503,'DEVICE',e.code==='ENOENT'?'找不到 adb，请安装 Android SDK Platform-Tools。':/unauthorized/.test(e.stderr||'')?'请解锁手机并授权这台电脑。':'请用 USB 连接一台安卓手机，开启 USB 调试并授权电脑。')}
}
export function state(raw){
  const values=[...raw.matchAll(/^\s*mCallState\s*=\s*([012])\s*$/gm)].map(m=>Number(m[1])).filter(Boolean)
  if(!/^\s*mCallState\s*=\s*[012]\s*$/m.test(raw)||values.length>1)return 'unknown'
  return ['idle','ringing','active'][values[0]||0]
}
// Match only explicit speaker controls in the foreground phone app. Never persist UI data.
export function speaker(xml){
  const hits=[]
  for(const [tag] of xml.matchAll(/<node\b[^>]+>/g)){
    const a=Object.fromEntries([...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map(m=>[m[1],m[2]]))
    if(!/^com\.(android|honor|huawei|google\.android)\.(incallui|dialer|contacts|phone)$/.test(a.package))continue
    const text=(a['content-desc']||a.text||'').trim()
    if(!/^(免提|扬声器|打开免提|开启免提|Speaker|Speakerphone)([，, ]+(关闭|未开启|off|已开启|开启|on))?$/i.test(text))continue
    if(a.enabled!=='true'||a.clickable!=='true')continue
    if(a.checked==='true'||a.selected==='true'||/(已开启|，开启| on)$/i.test(text))return 'on'
    if(a.checkable!=='true'&&!/打开|开启|关闭| off$/i.test(text))continue
    const b=/^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$/.exec(a.bounds)
    if(b)hits.push([(+b[1]+ +b[3])>>1,(+b[2]+ +b[4])>>1])
  }
  return hits.length===1?hits[0]:null
}
export function controller(exec=shell){
  let active,busy=false
  const read=async()=>state(await exec("dumpsys telephony.registry | grep -E '^[[:space:]]*mCallState[[:space:]]*='"))
  return async b=>{
    if(b.action==='cancel'){if(active?.id===b.id)active=null;return {}}
    if(busy)fail(409,'BUSY','正在检查来电。')
    busy=true
    try{
      if(b.action==='check')return {state:await read()}
      if(b.action==='arm'){
        if(active&&active.until>Date.now()&&Date.now()-active.last<15000)fail(409,'BUSY','已有接听窗口。')
        if(b.confirm!==true||await read()!=='idle')fail(409,'LINE','请确认仅供测试，且手机当前空闲。')
        active={id:randomUUID(),until:Date.now()+120000,last:Date.now(),phase:'waiting'}
        return {id:active.id}
      }
      const a=active
      const valid=()=>a&&active===a&&a.id===b.id&&a.until>Date.now()&&Date.now()-a.last<15000
      if(!valid()||b.action!=='poll')fail(410,'END','接听已停止，请重新开启。')
      const line=await read()
      if(!valid())return {state:'ended'}
      a.last=Date.now()
      if(a.phase==='waiting'&&line==='idle')return {state:'waiting'}
      if(a.phase==='waiting'&&line==='ringing'){
        if(await read()!=='ringing'||!valid())return {state:'waiting'}
        a.phase='answering'
        a.started=Date.now()
        a.until=a.started+1200000
        await exec('input keyevent KEYCODE_HEADSETHOOK')
        return {state:'answering'}
      }
      if(a.phase==='answering'&&line==='ringing'&&Date.now()-a.started<8000)return {state:'answering'}
      if(line!=='active'||a.phase==='waiting'){active=null;return {state:'ended'}}
      if(a.phase==='answering'){
        a.phase='talk'
        let button=null
        try{button=speaker(await exec('uiautomator dump /dev/tty'))}catch{}
        if(await read()!=='active'||!valid()){active=null;return {state:'ended'}}
        if(Array.isArray(button))await exec('input tap '+button.join(' '))
        a.route=button==='on'?'on':button?'requested':'unknown'
      }
      return {state:'talk',route:a.route}
    }finally{busy=false}
  }
}
export const line=controller()