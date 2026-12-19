import test from 'node:test'
import assert from 'node:assert/strict'
import {create,update,generateWithModel,getReport} from '../server/service.js'
process.env.LLM_BASE_URL='http://127.0.0.1:1'
process.env.LLM_MODEL='test-model'
process.env.LLM_API_KEY='test'
test('同画像五种来源、请求中撤回、迟到结果不得覆盖',async t=>{
 let mode='ok',calls=0,release
 t.mock.method(global,'fetch',async(url,opt)=>{
  calls++
  const d=JSON.parse(JSON.parse(opt.body).messages[1].content)
  if(mode==='slow')await new Promise(ok=>release=ok)
  if(mode==='timeout')throw new DOMException('','TimeoutError')
  const data=d.opening?{facts:{},reply:'您好。',next:'business',question:'主营业务是什么？'}:
    d.tasks?{plans:d.tasks.map(x=>({code:x.code,title:x.title,inputs:'匿名班次和可用人员表',steps:['导入样例','核对异常','请店长确认'],outputExample:x.title+'异常',exceptions:'资格不明转人工',acceptance:x.title+'无依据时拒答',basis:['pain']}))}:
    {facts:{business:'餐厅',pain:'排班冲突'},reply:'可以核查重叠班次。',next:'data',question:'有记录吗？'}
  return Response.json({choices:[{message:{content:JSON.stringify(mode==='invalid'?{}:data)}}]})
 })
 const start=()=>create({cloudConsent:true,realtime:true})
 const step=(s,action)=>update(s.id,{action,text:action==='answer'?'餐厅排班冲突':'',revision:s.revision,turnId:crypto.randomUUID()})
 const s=await start()
 assert.equal(s.nextQuestion,'您好，我是知序，企业 AI 诊断顾问。您公司主要做什么业务？')
 assert.equal(s.messages[0].content,s.nextQuestion)
 await step(s,'answer');await step(s,'finish')
 const report=ai=>generateWithModel(s.id,{confirmed:true,revision:s.revision,ai})
 assert.match((await report(false)).source,/本机规则/)
 assert.equal(calls,2)
 assert.match((await report(true)).source,/实时模型/)
 await report(false)
 mode='timeout'
 assert.match((await report(true)).source,/超时/)
 mode='invalid'
 assert.match((await report(true)).source,/未返回合格/)
 mode='slow'
 const pending=report(true)
 await step(s,'revoke')
 const before=calls
 release()
 await assert.rejects(pending,{code:'REVOKED'})
 assert.match((await report(true)).source,/本机规则/)
 assert.equal(calls,before)
 mode='ok'
 const other=await start()
 mode='slow'
 const late=step(other,'answer')
 await step(other,'revoke')
 release();await late
 assert(other.revoked&&!other.cloudConsent)
 assert.equal(other.profile.business.state,'unknown')
 assert.equal(other.askedCount,1)
})

test('深度诊断按模型排序，重试只发画像，报价仍由本机复算',async t=>{
 const {importOmni}=await import('../server/service.js')
 const s=importOmni({analysisConsent:true,rows:[{role:'user',text:'我们开了八家餐厅，临时请假经常缺人，排班经常冲突。'}]})
 process.env.LLM_BASE_URL='https://api.deepseek.com'
 const sent=[]
 let order=[]
 t.mock.method(global,'fetch',async(_,opt)=>{
  const body=JSON.parse(opt.body),data=JSON.parse(body.messages[1].content)
  sent.push(body)
  const diagnosis=Object.fromEntries(['decision','cause','alternative','experiment','measure','stop','later'].map(k=>[k,'先由店长核对历史班表和替班资格，再决定是否继续。']))
  const plans=data.tasks.reverse().map(x=>({code:x.code,title:x.title,reason:'先核对岗位资格',sample:'匿名班次甲临时缺人',prompt:'请提取'+x.title+'相关信息，缺项待核',division:'AI 提取文字，核对资格，不能代替管理员授权',review:'由店长核对缺岗和替班',inputs:'匿名排班表和替班资料',steps:['导入样例','核对异常','店长确认'],outputExample:x.title+'异常',exceptions:'资格不明转人工',acceptance:x.title+'缺字段时拒答',basis:['pain'],quote:{fee:[1,2]}}))
  order=plans.map(p=>p.code)
  return Response.json({choices:[{message:{content:JSON.stringify(sent.length===1?{}:{diagnosis,plans})}}]})
 })
 const r=await generateWithModel(s.id,{confirmed:true,revision:s.revision,ai:true})
 assert.deepEqual(sent.map(b=>b.thinking.type),['enabled','disabled'])
 assert(sent.every(b=>b.model==='deepseek-v4-pro'&&!JSON.parse(b.messages[1].content).history))
 assert.match(r.source,/DeepSeek V4 Pro/)
 assert.deepEqual(r.recommendations.map(p=>p.code),order)
 assert(r.diagnosis.measure&&r.recommendations.every(p=>p.division.includes('不能代替管理员授权')&&p.practice.prompt&&p.practice.sample&&p.quote.fee[0]>2))
})
