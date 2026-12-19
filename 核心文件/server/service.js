import { randomUUID } from 'node:crypto'
import { fields, fail, validate, prohibited } from '../contracts/index.js'
import { openStorage } from './storage.js'
import { createSession, turn, labels, nativeReview, interviewState, resumeInterview } from './interview/index.js'
import { liveReply, design } from './llm/live.js'
import { cases } from '../cases/index.js'
import { recommend } from './catalog/index.js'
import { pricingVersion, scopePlan } from './pricing/index.js'

const sessions=new Map(), reports=new Map()
const ttl=4*60*60*1000
// The standalone, offline HTML bundle omits Node imports. The server always opens SQLite.
const storage=typeof openStorage==='function'?openStorage():null
function restoreRow({session,meta,last,report}){
  resumeInterview(session,meta)
  sessions.set(session.id,{session,last,busy:false})
  if(report)reports.set(report.id,report)
}
if(storage)for(const row of storage.restore(Date.now()-ttl))restoreRow(row)

function save(s){
  const e=sessions.get(s.id)
  e.last=Date.now()
  if(!storage)return
  try{
    storage.write(s,interviewState(s),e.last,reports.get(s.reportId))
  }catch(error){
    sessions.delete(s.id)
    reports.delete(s.reportId)
    const row=storage.previous(s.id)
    if(row)restoreRow(row)
    throw error
  }
}
function drop(id,e){
  storage?.remove(id)
  reports.delete(e.session.reportId)
  sessions.delete(id)
}
function expire() {
  for(const [id,e] of sessions) if(Date.now()-e.last>ttl && !e.busy) drop(id,e)
}
export function deleteSession(id){
  const e=lookup(id)
  if(e.busy)fail(409,'BUSY','正在处理，请稍后重试')
  drop(id,e)
  return {deleted:true}
}
setInterval(expire,60000).unref()

export async function create(body) {
  const {mode='live',caseId,cloudConsent=false}=body
  if(!['live','replay'].includes(mode) || (mode==='replay' && !Object.hasOwn(cases,caseId))) fail(400,'MODE','请选择有效的访谈模式')
  if(sessions.size>=500) fail(503,'LIMIT','会话已满，请稍后再试')
  const replay=mode==='replay'
  if(body.realtime===true && (replay || body.phoneLine || cloudConsent!==true))
    fail(400,'CONSENT','实时通话需要同意将本次对话文字发给模型。')
  const s=createSession({mode,phoneLine:!replay&&body.phoneLine===true,caseId:replay?caseId:undefined,cloudConsent:!replay && cloudConsent===true})
  if(body.realtime===true){
    const opening=await liveReply(null,labels)
    s.realtime=true
    s.engine=opening.engine
    // Keep the exact first question from createSession even if the provider paraphrases it.
  }
  if(replay) {
    const c=cases[caseId]
    for(let i=0;i<10 && s.status==='interviewing';i++){
      const text=c.answers[s.nextField]
      await turn(s,{revision:s.revision,action:text?'answer':'skip',text:text||'',turnId:'sample-'+(i+1)})
    }
    if(s.status==='interviewing') await turn(s,{revision:s.revision,action:'finish',turnId:'end',text:''})
  }
  sessions.set(s.id,{session:s,last:Date.now(),busy:false})
  save(s)
  return s
}
function lookup(id){
  const e=sessions.get(id)
  if(e&&!e.busy&&Date.now()-e.last>ttl)drop(id,e)
  if(!sessions.has(id)) fail(404,'SESSION','会话已过期，请重新开始')
  e.last=Date.now()
  storage?.touch(id,e.last)
  return e
}
export const read=id=>lookup(id).session
export async function update(id,b) {
  const e=lookup(id), s=e.session
  if(e.busy&&b.action!=='revoke') fail(409,'BUSY','上一轮正在处理，请稍后重试')
  if(typeof b.turnId!=='string'|| !/^[\w.-]{1,100}$/.test(b.turnId) || prohibited.test(b.turnId) ||
    !Number.isInteger(b.revision)|| typeof (b.text??'')!=='string'|| (b.text?.length||0)>3000 ||
    !['answer','skip','edit','finish','revoke'].includes(b.action) || (b.action==='edit'&&!fields.includes(b.field)))
    fail(400,'TURN','请检查本轮输入和字段')
  const prior=s.revision
  const interrupted=e.busy
  e.busy=true
  try {
    await turn(s,b)
    if(prior!==s.revision && s.reportId) {
      reports.delete(s.reportId)
      delete s.reportId; s.status='review'
    }
    save(s)
    return s
  } finally {if(!interrupted)e.busy=false}
}
function checkReport(id,b) {
  const e=lookup(id), s=e.session
  if(e.busy||b.revision!==s.revision) fail(409,'REVISION','画像已更新，请重新确认')
  if(b.confirmed!==true || s.status==='interviewing') fail(400,'CONFIRM','请先结束访谈并确认画像')
  if(s.reportId)return e
  const ready=k=>s.profile[k].state==='known'&&s.profile[k].value.trim().length>=2&&!/^(?:不清楚|不知道|没有|无|待定|没想好|随便|不知道做什么|都可以|你好|跳过)[。！!]*$/.test(s.profile[k].value)
  if(!ready('business')||!(ready('pain')||ready('goal')))fail(422,'INCOMPLETE','请先补充主营业务，并填写一个具体痛点或试点目标。')
  return e
}
const planned=s=>recommend(s.profile).map(r=>scopePlan(r,s.profile))
export function generate(id,b){
  const {session:s}=checkReport(id,b)
  return s.reportId?getReport(s.reportId):publish(s,planned(s),'本机规则匹配')
}
export async function generateWithModel(id,b){
  const e=checkReport(id,b),s=e.session
  const useModel=!!(s.mode!=='replay'&&s.cloudConsent&&!s.revoked&&b.ai===true)
  if(s.reportId){
    const old=getReport(s.reportId)
    if(useModel===!!old.modelRequested&&(!useModel||old.source.startsWith('实时模型')))return old
    reports.delete(s.reportId)
    delete s.reportId
    s.status='review'
    save(s)
  }
  if(!useModel)return generate(id,b)
  e.busy=true
  try{
    const base=planned(s)
    let suggestions
    try{suggestions=await design(s.profile,base,()=>!s.revoked&&s.cloudConsent)}
    catch(err){
      if(s.revoked)fail(409,'REVOKED','授权已撤回，请重新核对画像')
      return publish(s,base,err.code==='LIVE_FORMAT'?'模型未返回合格方案，已使用本机规则':'模型连接失败或超时，已使用本机规则')
    }
    if(s.revoked)fail(409,'REVOKED','授权已撤回，请重新核对画像')
    return suggestions?publish(s,suggestions.list,suggestions.diagnosis?'实时模型 · DeepSeek V4 Pro 深度诊断 · 本机核算报价':'实时模型细化 · 本机核算报价',suggestions.diagnosis):publish(s,base,'隐私保护或模型未配置 · 本机规则')
  }finally{e.busy=false}
}
function publish(s,recommendations,source,diagnosis){
  const profile=structuredClone(s.profile)
  const known=k=>profile[k]?.state==='known'
  const val=k=>known(k)?profile[k].value:'待确认'
  const fictional=s.mode==='replay' || /虚构/.test(val('business'))
  const name = val('business').match(/^(?:我们是|我司是|公司名为|公司叫)?([\p{L}\d·]{2,32}?(?:有限公司|集团|事务所|工作室|合作社))(?=[，,。\s(（]|主营|主要|$)/u)?.[1]
  const company=(fictional && Object.values(cases).find(c=>val('business').includes(c.company))?.company) || name || '受访企业'
  const rid=randomUUID()
  const clean=k=>val(k).trim().replace(/[。！]+$/,'').replace(/,(?=[一-龥])/g,'，')
  const lines=keys=>keys.filter(known).filter((k,i,all)=>!all.slice(0,i).some(a=>clean(a).includes(clean(k))))
  const background=lines(['business','size']).map(clean).join('，')
  const situation=lines(['pain','process','data','goal']).map(k=>{
    const v=clean(k)
    if(k==='data')return /^(有|能|可|无|没有|暂无|只有|现有)/.test(v)?v:'可用资料包括'+v
    if(k==='goal')return /^(希望|想|目标)/.test(v)?v:'试点目标是'+v
    return k==='process'?'目前，'+v.replace(/^(目前|现在)[，,]?/,''):v
  })
  const terms=lines(['limits','approver','budget','deadline']).filter(k=>k!=='approver'||!known('process')||!clean('process').includes(clean(k)))
  const lesson=fictional&&!diagnosis&&Object.values(cases).find(c=>c.company===company&&c.practice)
  const localOnly=/内网|出域|不外发|禁止外发|本地部署|不联网/.test(val('limits')+val('data'))
  const tool=localOnly?'仅在企业内网获准的 AI 工具中':'在企业获准的 AI 对话工具中'
  recommendations=recommendations.map(plan=>{
    const worked=lesson?.practice?.[plan.code]
    const [skill,sample,prompt,result]=worked||[]
    const practice=plan.practice|| (worked?{skill,sample,prompt}:{
      prompt:'请根据材料完成“'+plan.title+'”。'+plan.steps.join('；')+'。逐条附原文依据，缺失写待核。'
    })
    return {...plan,practice:{...practice,tool},outputExample:result||plan.outputExample}
  })
  const firstUse=diagnosis?.decision||lesson?.firstUse||tool+'，用一条脱敏样例试做“'+recommendations[0].title+'”。先隐藏原结论，请'+recommendations[0].owner+'对照原件检查漏项和误判。简单的字段校验交给表格，先验证 AI 对文字理解的帮助。'
  const report=validate({id:rid,firstUse,revision:s.revision,company,fictional,profile,
    summary:[background,...situation].filter(Boolean).join('。')+'。',
    constraints:terms.map(k=>k==='limits'?clean(k):labels[k]+'为'+clean(k)).concat(
      !known('approver')&&!known('budget')?['请经营者补充审批权限和预算上限，以下责任人为建议岗位']:[]),
    unknowns:fields.filter(k=>!known(k)).map(k=>labels[k]),
    diagnosis,recommendations,source,modelRequested:source!=='本机规则匹配',
    pricingVersion,pdfUrl:'/api/reports/'+rid+'.pdf'})
  reports.set(rid,report)
  s.status='reported'
  s.reportId=rid
  save(s)
  return report
}
export function getReport(id) {
  expire()
  const r=reports.get(id)
  if(r)for(const [sessionId,e] of sessions)if(e.session.reportId===id){lookup(sessionId);break}
  if(!r) fail(410,'EXPIRED','报告已过期，请重新确认画像')
  return r
}

export function importOmni({rows,revoked,analysisConsent}){
  if(analysisConsent!==true)fail(403,'CONSENT','未明确同意分析，无法生成企业画像。')
  expire()
  if(sessions.size>=500)fail(503,'LIMIT','会话已满')
  const s=nativeReview(rows,revoked===true,'千问原生语音')
  sessions.set(s.id,{session:s,last:Date.now(),busy:false})
  save(s)
  return s
}

