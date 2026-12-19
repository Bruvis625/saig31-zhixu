import {loadOmni,validWorkspace} from './vault.js'
import {fail} from '../../contracts/index.js'
const models=['qwen3.8-omni-flash-realtime','qwen3.5-omni-flash-realtime','qwen3.5-omni-plus-realtime']
const model=models.includes(process.env.SAIG_OMNI_MODEL)?process.env.SAIG_OMNI_MODEL:models[0]
let credentials
export function omniStatus(refresh=false){
  if(refresh||!credentials)credentials=loadOmni()
  return {model,configured:!!credentials.key&&validWorkspace(credentials.workspace)}
}
export async function negotiate(b,signal){
  if(!b.audioConsent||b.audioConsent!==true)fail(400,'CONSENT','须单独同意将原始声音传给千问。')
  if(typeof b.offer!=='string'||!/^v=0\r?\n/.test(b.offer)||!/^m=audio /m.test(b.offer)||!/^m=application /m.test(b.offer)||/^m=video /m.test(b.offer))
    fail(400,'OFFER','连接信息无效，请使用支持 WebRTC 的浏览器。')
  if(!omniStatus().configured)fail(503,'CONFIG','请先双击配置千问语音.cmd，再刷新配置。')
  const {workspace,key}=credentials
  const endpoint='https://'+workspace+'.cn-beijing.maas.aliyuncs.com/api/v1/webrtc/realtime?model='+model
  try{
    const r=await fetch(endpoint,{method:'POST',redirect:'error',body:b.offer,
      headers:{Authorization:'Bearer '+key,'Content-Type':'application/sdp'},
      signal:AbortSignal.any([signal,AbortSignal.timeout(16000)])})
    if(!r.ok){
      await r.body?.cancel()
      fail(502,'OMNI_HTTP',({400:'请检查模型与空间配置。',401:'百炼密钥无效或地域不符。',402:'百炼账户额度不足。',403:'请检查工作空间和模型调用权限。',404:'请检查北京空间 ID 和模型可用性。',429:'触发限流或额度限制，请检查百炼控制台。'})[r.status]||'千问建连失败，状态码 '+r.status)
    }
    const answer=await r.text()
    if(!/^v=0\r?\n/.test(answer)||!/^m=audio /m.test(answer)||answer.length>65536)fail(502,'OMNI_SDP','千问返回的音频连接信息无效。')
    return {answer,model}
  }catch(e){
    if(e.statusCode)throw e
    fail(503,'OMNI_NETWORK',e.name==='TimeoutError'?'千问连接超时，请重试。':'连接千问失败，请检查网络及北京业务空间 ID。')
  }
}
