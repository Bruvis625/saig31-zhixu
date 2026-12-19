import {nativeReview} from '../server/interview/index.js'
import {transcript,decision} from '../web/omni-dialogue.js'
import assert from 'node:assert/strict'
const rows=['我们开了八家餐厅，最头疼的就是每天排班，经常要临时换人，你建议怎么做？','现在你们是用纸笔还是Excel排班？','我们现在用电子表格排班，店长每天要花两个小时。能举个具体例子吗？'].map((text,i)=>({text,role:i%2?'assistant':'user'}))
const p=nativeReview(rows,false,'demo').profile
assert.match(p.process.value,/两个小时/)
assert.match(p.pain.value,/换人/)
assert.equal(p.size.value,'八家餐厅')
assert.equal(transcript('我们开了八家餐。餐厅最头疼的是排班。'),'我们开了八家餐厅最头疼的是排班。')
assert.match(p.data.value,/电子表格/)
assert.equal(transcript('客户跟近经常漏掉，仓库漏丹，用艾克塞尔'), '客户跟进经常漏掉，仓库漏单，用Excel')
assert.equal(transcript('我们白班总是缺人，夜班不用换班'),'我们白班总是缺人，夜班不用换班')
assert.equal(transcript('文，我们是做餐饮的。'),'我们是做餐饮的。')
assert.equal(decision('我同意。'),'yes')
assert.equal(decision('不同意'),'no')
assert.equal(decision('嗯'),'wait')
assert.equal(decision('可以吗？'),'wait')
console.log('PASS voice profile, context, consent')

import {oralChoice,summaryFor} from '../web/omni-dialogue.js'
import {runInNewContext} from 'node:vm'
import {readFileSync} from 'node:fs'
assert.equal(oralChoice('同意使用报告模型。'),'model')
assert.equal(oralChoice('确认生成报告。'),'local')
for(const t of ['不要生成报告','不同意使用报告模型','我想想','是吗？','先别确认','同意'])assert.equal(oralChoice(t),'')
assert.equal(summaryFor({profile:p}).field,'')
assert.equal(summaryFor({profile:{business:p.business}}).field,'pain')
let gate
runInNewContext(readFileSync(new URL('../web/omni-gate.js',import.meta.url),'utf8'),{
  sampleRate:48000,AudioWorkletProcessor:class{port={}},
  registerProcessor:(_,Processor)=>{gate=new Processor()}
})
function signal(value,frames=200){
  let peak=0
  for(let i=0;i<frames;i++){
    const out=new Float32Array(128)
    gate.process([[new Float32Array(128).fill(value)]],[[out]])
    peak=Math.max(peak,...out)
  }
  return peak
}
assert.equal(signal(.008),0)
assert.equal(signal(.08,3),0)
assert.equal(signal(.008),0)
assert(signal(.06)>.05)
signal(0)
assert.equal(signal(.008),0)
gate.port.onmessage({data:{mode:'strict'}})
assert.equal(signal(.03),0)
gate.port.onmessage({data:{mode:'manual',pressed:false}})
assert.equal(signal(.3),0)
gate.port.onmessage({data:{mode:'manual',pressed:true}})
assert(signal(.3)>.29)
gate.port.onmessage({data:{mode:'manual',pressed:false}})
assert.equal(signal(.3),0)
console.log('PASS near/strict/manual, transient suppression, oral confirmation and missing fields')
import {importOmni,generate} from '../server/service.js'
for(const text of ['我们做鲜花配送，节日经常漏送','我们经营三家餐厅，周末排班总是缺人','我们是机械加工厂，维修记录很难查找','我们开了三家奶茶店，差评处理太慢','我们做电商，仓库经常漏发货','我们经营零售店，发货记录容易漏填','我们做物流配送，派单经常出错','我们做服装批发，库存对账太慢','我们做酒店管理，客户投诉总是漏处理','我们做家政服务，临时换班没人顶班']){
  const s=importOmni({analysisConsent:true,rows:[{role:'user',text}]})
  assert.equal(summaryFor(s).field,'',text)
  const plans=generate(s.id,{revision:s.revision,confirmed:true}).recommendations
  assert.equal(plans.length,3)
  const titles=['漏送','排班','维修','差评','发货','发货','派单','库存','客诉','替班']
  const index=['鲜花','餐厅','机械','奶茶','电商','零售','物流','服装','酒店','家政'].findIndex(k=>text.includes(k))
  assert(plans[0].title.includes(titles[index]),text+plans[0].title)
  console.log(text,plans[0].title)
}
console.log('PASS ten business profiles with a spoken introduction and pain point')
import {aside,returnsQuestion,questionCount} from '../web/omni-policy.js'
import {withdrawn} from '../web/omni-dialogue.js'
for(const text of ['给我讲个笑话。','今天天气怎么样？给我讲个笑话。','你好啊','不想说','请唱首歌','我不想回答','预算暂时不方便说','让我想想','我不方便透露','不知道']){
  const profile=nativeReview([{role:'user',text}],false,'test').profile
  assert(!Object.values(profile).some(x=>x.state==='known'),text)
}
const mixed=nativeReview([{role:'user',text:'给我讲个笑话。'},{role:'assistant',text:'您主营什么业务？'},{role:'user',text:'我们做电商，发货老出错。'},{role:'assistant',text:'预算大约多少？'},{role:'user',text:'预算暂时不方便说。'}],false,'test')
assert.match(mixed.profile.business.value,/电商/)
assert.match(mixed.profile.pain.value,/出错/)
assert.notEqual(mixed.profile.budget.state,'known')
assert.equal(aside('我们做天气预报服务，客户经常投诉。'),false)
assert(returnsQuestion('你能保证一个月回本吗？'))
assert.equal(questionCount('谁负责？有几家店？'),2)
assert.equal(questionCount('请介绍一下主营业务。'),1)
assert.equal(decision('嗯，好的，我同意分析。'),'yes')
assert.equal(decision('不同意录音，同意分析。'),'yes')
assert.equal(decision('同意录音，不同意分析。'),'no')
assert.notEqual(decision('同意录音。'),'yes')
assert(withdrawn('请撤销授权。'))
console.log('PASS small talk, refusal, consent boundaries, risk request, compound questions')
gate.port.onmessage({data:{mode:'near'}})
assert.equal(signal(.008),0)
assert(signal(.04,40)>0||signal(.012,100)>0)
signal(.012,100)
assert(signal(.012,160)>.011)
signal(0,600)
assert.equal(signal(.008),0)
console.log('PASS preserves quiet speech following a loud onset, returns to rejecting weak background')
import {guide,reportHint,tone,wantsMore} from '../web/omni-dialogue.js'
const longRows=[{role:'user',text:'我们是机械加工厂，维修记录很难查找。'}]
for(let i=0;i<10;i++)longRows.push({role:'assistant',text:'是哪个环节？'},{role:'user',text:'目前是店长手动登记。'})
longRows.push({role:'assistant',text:'预算上限是多少？'},{role:'user',text:'试点预算三万元。'})
assert.match(nativeReview(longRows,false,'demo').profile.budget.value,/三万/)
assert.doesNotMatch(guide(true,12,longRows),/最多十个业务/)
assert.match(guide(true,2,[],true),/最多十个业务/)
assert(guide(true,10,[],false,true).includes(reportHint))
assert(!guide(true,11,[]).includes(reportHint))
assert(guide(true,1,[]).startsWith(tone))
for(const t of ['继续聊','我们继续吧','先不生成报告。','继续问吧','再聊一会儿','接着聊'])assert(wantsMore(t),t)
for(const t of ['生成报告','继续聊一下库存对账','预算不够','我是店长'])assert(!wantsMore(t),t)
console.log('PASS late facts retained beyond turn ten in normal calls, contest instructions separate')
import {promisesResult} from '../web/omni-policy.js'
for(const reply of ['能把临时调人的时间从半小时压到几分钟。','一天能省两小时','准确率提高三成'])assert(promisesResult(reply))
for(const reply of ['店长原来每天要花两个小时。','先用同一批记录比较用时。'])assert(!promisesResult(reply))
import {needsExample} from '../web/omni-policy.js'
assert(needsExample('颜色尺码混在一起，怎么弄才靠谱？','先让客服把语音转成文字，再按固定格式整理颜色尺码。'))
assert(!needsExample('怎么处理？','让AI提取尺码，听不清就标记待确认。'))
assert(!needsExample('有什么建议？','你们目前用什么工具排班？'))

import {hesitation,offTopicMaterials,businessContext} from '../web/omni-dialogue.js'
const said=text=>({role:'user',text})
const youth=[said('我们给青少年提供成长咨询'),{role:'assistant',text:'您已有简历吗？'},...Array(18).fill(said('经历梳理。'))]
assert(guide(true,10,youth).includes('我们给青少年提供成长咨询'))
assert(offTopicMaterials(youth,'是简历还是其他材料？'))
assert(!offTopicMaterials(youth,'平时怎么了解孩子的经历？'))
assert(!offTopicMaterials([...youth,said('我们也辅导求职')],'简历'))
assert(offTopicMaterials([...youth,said('不是求职，没有简历')],'简历'))
assert(!businessContext([...youth,said('实际服务成年人')]).youth)
assert.equal(transcript('精力梳理。',[said('我们帮孩子梳理个人经历')]),'经历梳理。')
assert.equal(transcript('精力梳理。',[said('精力管理')]),'精力梳理。')
assert(hesitation('呃。')&&!hesitation('呃，我们是做咨询的。'))
console.log('PASS youth context, corrections and hesitation')
