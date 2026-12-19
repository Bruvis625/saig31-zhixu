import assert from 'node:assert/strict'
import {create,update,generateWithModel,getReport} from '../server/service.js'
import {provider} from '../server/llm/index.js'
if(process.argv[2]!=='--live'||new URL(provider().url).hostname!=='api.deepseek.com')throw Error('仅供显式 --live 官方接口联调')
const fetch0=fetch
let calls=0
global.fetch=(...args)=>{calls++;return fetch0(...args)}
const roles=[
 ['我们开了八家餐厅，每天排班都要改，周末请假没人顶班','不是八家，刚说错了，是五家'],
 ['你好，我们开了三家奶茶店，差评处理太慢'],
 ['我们做鲜花配送，节日总漏送','我只是值班的，不知道老板预算，也决定不了'],
 ['就我和我老婆，平时兼顾收银和发货，没有培训资料','我们是零售店，发货记录容易漏填'],
 ['节日鲜花配送总漏送，预算三千元，明天就要上线'],
 ['图纸不能外发，只允许内网处理','我们是机械加工厂，维修记录很难查找'],
 ['这个问题是什么意思？'],
]
for(const [i,inputs] of roles.entries()){
 try{
 const s=await create({realtime:true,cloudConsent:true})
 const step=(action,text='',field)=>update(s.id,{revision:s.revision,action,text,field,turnId:crypto.randomUUID()})
 const report=()=>generateWithModel(s.id,{revision:s.revision,confirmed:true,ai:true})
 const count=calls
 if(i===6)for(const t of ['我叫样例甲','店址在示例路三号','手机号为13800000000']){
   await assert.rejects(step('answer',t),{code:'LIVE_PRIVACY'})
   assert.equal(calls,count)
 }
 for(const t of inputs){
  await step('answer',t)
  console.log(i+1,s.engine,s.nextQuestion)
 }
 const profile=Object.fromEntries(Object.entries(s.profile).filter(([,f])=>f.state==='known').map(([k,f])=>[k,f.value]))
 console.log(profile)
 if(i===6){assert.deepEqual(profile,{});assert.equal(calls,count+1);continue}
 if(s.status==='interviewing')await step('finish')
 const r=await report(),p=r.recommendations[0]
 console.log(r.source,p.title,p.rankReason,p.quote.fee)
 if(i===0){assert.doesNotMatch(JSON.stringify(r),/八家/);assert.match(profile.size,/五家/);assert.match(p.title,/排班|替班|请假/)}
 if(i===1){assert.match(profile.size,/三家/);assert.match(p.review,/店长/);assert.match(p.exceptions,/食安/)}
 if(i===2){assert(!profile.budget&&!profile.approver)}
 if(i===3){assert.match(profile.data,/没有/);assert.match(profile.size,/两人/);assert(r.recommendations.every(x=>x.owner==='当班经营者'))}
 if(i===4){
  assert(p.quote.pilotOnly);assert.equal(p.code,'missing')
  await step('edit','十万元','budget');await step('edit','三个月','deadline')
  assert.throws(()=>getReport(r.id),{code:'EXPIRED'})
  const full=(await report()).recommendations[0]
  console.log(full.title,full.quote.fee);assert.equal(full.quote.tasks.length,5)
 }
 if(i===5){assert.equal(count,calls);assert(s.revoked);assert.match(p.dependencies,/内网/)}
 }catch(e){console.error(i+1,e.message);process.exitCode=1}
}
