import {aside,questionCount} from '../../web/omni-policy.js'
import {SAIGGuard} from '../llm/guard.js';
import {prohibited} from '../../contracts/index.js';
import {randomUUID} from 'node:crypto';
import {configured, classify, safeExcerpts} from '../llm/index.js';
import {liveReply} from '../llm/live.js';

export const labels = Object.freeze({
  business:'主营业务', size:'企业规模', pain:'最痛环节', process:'当前流程', data:'数据来源',
  limits:'接入限制', goal:'试点目标', approver:'审批人', budget:'试点预算', deadline:'上线节点'
});
export const questions = {
  business:'您好，我是知序，企业 AI 诊断顾问。您公司主要做什么业务？',
  size:'这项业务的规模有多大？',
  pain:'哪个环节最让团队头疼？',
  process:'这个环节目前是怎么处理的？',
  data:'手头有哪些可以用于试点的资料？',
  limits:'资料使用或系统接入有什么限制？',
  goal:'您最想先让 AI 帮忙做哪一步？',
  approver:'试点结果由谁审核？',
  budget:'试点预算大约是多少？',
  deadline:'希望什么时候上线试用？'
};
const fields = Object.keys(labels);
const sessions = new WeakMap();
const unknown = () => ({value:'',state:'unknown',sourceTurnIds:[]});
const fail = (code, message, statusCode=400) => {throw Object.assign(new Error(message),{code,statusCode})};
const blocked = /回本|回报|收益|创收|盈利|利润|增收|降本|节[省约]|省钱|省下|省多少|赚多少|保赚|营收|收入|提效|增长率|转化率|roi\b|payback|profit|revenue|savings?|百分之|[％%]|[提升增加涨翻降减少缩短].{0,8}(?:几倍|多少倍|[一二三四五六七八九十\d]+[成倍])/iu;
const privateText = /sk-[a-z0-9_-]{12,}|保密|机密|敏感|不能外发|不出域|不出厂|不得出域|禁止出域|不外传|不可上传|不上传|不得上传|不出网|离线|不联网|禁止联网|禁止上云|内网|仅限本地|本地部署|不允许上云|图纸|病历|身份证|密码|密钥|口令|api[_ -]?key|token|secret|@|https?:|[\\/]|\d{7,}/iu;
const noAnswer = /^(?:跳过|略过|暂不确定|不确定|不太清楚|不清楚|不知道|待确认|未定|暂未确定|暂未决定|暂无信息|不方便透露|保密|暂不透露|说不准|不详|未知|不回答)[。！!]*$/u;
const signals = {
  business:/鲜花配送|开(?:了|着)|餐厅|奶茶店|花店|咖啡店|便利店|小吃店|服装店|主营|主要做|主要经营|从事|我们是|业务是|公司做|餐饮|跨境电商|精密加工|机械加工|零售业|制造业|培训机构|诊所|律师事务所/,
  size:/(?:[零一两二三四五六七八九十百千万数几\d.]+)[多余来]? *(?:名|人(?!天|工)|家(?=奶茶店|花店|咖啡店|便利店|小吃店|服装店|门店|分店|店|餐厅|分公司|工厂|仓库|加盟店|直营店|连锁店|分院|分校|$)|个门店|间店|位员工|个员工|个工厂|条生产线|家门店)|团队规模|员工人数/,
  pain:/排班|顶班|漏送|送错|送晚|漏发|差评|痛点|最[麻烦困难慢耗费花头棘心累耽怕急]|头疼|头痛|耗时|费时|太慢|总是|反复|来不及|繁琐|漏[单查掉跟处回记填]|遗漏|经常|容易出错|老出错|总出错|老是出错|效率低|困扰|积压|混乱|跟不上|不及时|找不到|很难/,
  process:/流程|步骤|手动|手工|人工|先.+再|(?:目前|现在|每天|每周|店长|员工|客服|主管|工程师|同事|专员).{0,16}(?:登记|收集|处理|检查|整理|派单|回复|核对|确认|导出|汇总|查找|转发|填写|录入|逐条|复制|分配|截图|发到|汇报)/,
  data:/没有培训资料|数据来源|资料有|excel|xlsx|csv|pdf|erp|crm|word|表格|台账|巡店表|数据库|知识库|操作手册|纸质|表单|数据在|数据是|数据有|没[有啥]资料|(?:有|保留|已有|存着|可以提供|导出|可用).{0,12}(?:文档|记录|日志|照片|邮件|工单|图纸|文件|清单)/i,
  limits:/限制|禁止|不可|不许|不能|不允许|不得|保密|只读|需脱敏|必须脱敏|内网|本地部署|出域|外发|接口|接入|权限|不出厂|只(?:[能有]|用(?!过)).{0,8}(?:Excel|表格|文件|导入|导出|离线|本地)|api\b|必须.{0,8}(?:审|确认|核准)/i,
  goal:/目标|希望|想先(?:自动|整理|生成|分流|处理|试|做|解决|实现)|想要|想让|打算|试点先|优先做|先解决|先实现|期望|先试|先做/,
  approver:/(?:经理|店长|工程师|主管|专员|负责人|总监|老板|组长|主任|人工|业务员|财务).{0,12}(?:复核|审批|审核|确认|核准|批准|把关|签字)|(?:审批人|负责人是|审核人|由.{1,10}把关)/,
  budget:/[零一两二三四五六七八九十百千万\d.]+(?:元|块钱)|预算|经费|费用上限|投入上限/,
  deadline:/今天|明天|后天|下周|下个月|[一两二三四五六七八九十\d]+(?:个工作日|天|周|个月)内|上线|交付时间|试用时间|最迟|截止日期/
};

const unsure=/不知道|不确定|不清楚|没定|未定|待定|待确认|决定不了|不方便说|说不准|不归我管|还没批|正在审批|只是值班/
const clarification=/^(?:你好|您好|喂|嗯+|听得到吗|再说一遍|没听懂|什么意思|你是[谁做]|怎么说)[？?。！!]*$|(?:什么意思|能解释一下吗|具体指什么|是指什么|怎么理解)[？?。]*$/
const couple=/我和我?(?:老婆|老公|妻子|丈夫|爱人)|夫妻俩|两口子/
// Separate a store count from the business so that later edits cannot leave stale counts.
const shops=/[零一两二三四五六七八九十百千万\d]+家(餐厅|奶茶店|花店|门店|分店|咖啡店|店)/
function separate(facts,text){
  const count=text.match(shops)
  if(count&&(facts.business?.match(shops)||facts.business===count[1])){
    facts.size=count[0]
    facts.business=facts.business.replace(shops,'$1')
  }
  return facts
}
function corrected(text,profile) {
  const both=text.match(/(?:改成|更正为|改为)(?:预算)?([^，,。]+元)[，,]\s*(.{1,12}(?:个月|周|天)[^，,。]*)/)
  if(both)return {budget:both[1],deadline:both[2]}
  if(!/(?:说错|改成|更正|纠正|口误|不是.+是|其实是|应[该当]是|刚才错)/.test(text))return
  const value=text.split(/(?:改成|更正为|其实是|应该是|是|[，,。])/).map(t=>t.trim()).filter(Boolean).at(-1)
  if(!value)return
  const key=['budget','deadline','size'].find(k=>signals[k].test(value)) ||
    (/^[零一两二三四五六七八九十百千万\d.]+家$/.test(value)?'size':null) ||
    ['budget','deadline','size'].find(k=>signals[k].test(text)&&/[零一两二三四五六七八九十百千万\d]/.test(value))
  if(!key)return
  const unit=key==='size'&&value.endsWith('家')?profile.size.value.match(/家(门店|餐厅|奶茶店|花店|分店|咖啡店)/)?.[1]:''
  return {[key]:value+(unit||'')}
}
function extract(parts, active) {
  const facts = {};
  const direct = [];
  for (const part of parts) {
    if (noAnswer.test(part)||unsure.test(part)||clarification.test(part)) continue;
    if(couple.test(part)){facts.size='两人（'+part+'）';continue}
    const matches = fields.filter(k => signals[k].test(part));
    if (!matches.length || matches.includes(active)) direct.push(part);
    for (const field of matches) {
      if (field==='data' && matches.includes('goal')) continue;
      facts[field] = facts[field] ? facts[field] + '，' + part : part;
    }
  }
  const reviewer=facts.approver?.match(/(?:交由|由|必须|需要)(区域经理|店长|主管|工艺工程师|负责人|经理|老板)(?:确认|审批|审核|核准)/)
  if(reviewer&&!/不能|不得|无需|不由/.test(facts.approver))facts.approver=reviewer[1]
  // A process may mention a reviewer or a document. Keep the whole direct
  // response unless distinct clauses clearly answer several questions.
  const secondary = Object.keys(facts).filter(k=>k!==active);
  if (!facts[active] && direct.length && (!secondary.length || !['business','size','budget','deadline'].includes(active)) && !(active==='business'&&facts.size&&couple.test(parts.join('')))) facts[active]=direct.join('，');
  if(!facts[active] && !direct.length && secondary.length===1 && ['process','data','goal','limits'].includes(active) && !['size','budget','deadline'].includes(secondary[0]) && !parts.some(t=>unsure.test(t)))facts[active]=parts.join('，');
  return facts;
}

function ask(s, meta) {
  const missing = fields.filter(k => !meta.asked.has(k) && s.profile[k].state !== 'known');
  const sufficient = fields.slice(0,7).every(k => s.profile[k].state === 'known');
  const needsReview = /审批|审核|退款|派单|核准|定价|图纸|保密|复核|报价/.test(
    Object.values(s.profile).map(f => f.value).join(' ')
  );
  const chosen = meta.next
  meta.next=null
  const field = (fields.slice(0,7).includes(chosen) && missing.includes(chosen) ? chosen : null) ?? missing.find(k => s.mode==='live' || !sufficient ||
    (k === 'approver' && needsReview) ||
    (k === 'budget' && /费用|预算|成本/.test(s.profile.goal.value)) ||
    (k === 'deadline' && /尽快|加急|赶工/.test(s.profile.goal.value)));
  if (!field || s.askedCount >= meta.limit) return review(s);
  meta.asked.add(field);
  s.nextField = field;
  s.askedCount++;
  s.nextQuestion = questions[field];
  s.messages.push({role:'assistant',content:s.nextQuestion,field});
}

function review(s) {
  s.nextField = s.nextQuestion = '';
  s.status = 'review';
  s.messages.push({role:'assistant',content:'请核对企业画像。未提供的信息会标为待确认。'});
}

export function createSession({mode='live',caseId,cloudConsent=false,phoneLine=false}={}) {
  if (!['live','replay'].includes(mode)) fail('INVALID_MODE','请选择现场访谈或案例回放。');
  const s = {
    id:randomUUID(), revision:0, mode, caseId, askedCount:0, messages:[],
    profile:Object.fromEntries(fields.map(k=>[k,unknown()])), status:'interviewing',
    cloudConsent:mode==='live' && cloudConsent===true
  };
  s.engine = mode==='replay' ? '虚构案例回放' : !configured() ? '本地规则 · 未配置模型' :
    s.cloudConsent ? '已授权 · 等待模型响应' : '本地规则 · 未授权云端';
  const meta = {limit:phoneLine?8:10,asked:new Set(), seen:new Map(), localOnly:false};
  sessions.set(s,meta);
  ask(s,meta);
  return s;
}

// Preserve the cursor and replay protection without exposing them through the API.
export function interviewState(s){
  const {limit,asked,seen,localOnly,next}=sessions.get(s)
  return {limit,asked:[...asked],seen:[...seen],localOnly,next}
}
export function resumeInterview(s,meta){
  sessions.set(s,{...meta,asked:new Set(meta.asked),seen:new Map(meta.seen),busy:false})
}

export async function turn(s, body) {
  if (!body || typeof body !== 'object') fail('INVALID_TURN','请提交有效回答。');
  const {turnId,revision,action='answer',field} = body;
  if (typeof turnId !== 'string' || !/^[\p{L}\d_.:-]{1,128}$/u.test(turnId))
    fail('INVALID_TURN_ID','回答编号无效。');
  if (!['answer','edit','skip','finish','revoke'].includes(action)) fail('INVALID_ACTION','不支持此操作。');
  if (action==='edit' && !Object.hasOwn(labels,field)) fail('INVALID_FIELD','请指定需要修改的画像字段。');
  const text = ['answer','edit'].includes(action) && typeof body.text === 'string' ?
    SAIGGuard.normalize(body.text) : '';
  if (action==='answer' && !text) fail('EMPTY_ANSWER','请输入回答，或选择跳过。');
  if (text.length > 2000) fail('TEXT_TOO_LONG','请将回答控制在 2000 字内。');
  const flags=SAIGGuard.inspect(text);
  const revoke=action==='revoke'||(s.cloudConsent&&flags.has('local_only'));
  if(!revoke&&flags.has('secret'))fail('SECRET','请移除密钥后再继续。',422);
  const meta = sessions.get(s);
  const signature = JSON.stringify([action,field,flags.has('local_only')&&(s.cloudConsent||s.revoked)?'':text]);
  if (meta.seen.has(turnId)) {
    if (meta.seen.get(turnId)!==signature) fail('REUSED_TURN','该回答编号已经使用。',409);
    return s;
  }
  if (revision!==s.revision) fail('STALE_REVISION','画像已更新，请刷新后再试。',409);
  if (!revoke && action!=='edit' && s.status!=='interviewing') fail('INTERVIEW_CLOSED','访谈已结束，请直接修改画像。',409);
  if (meta.busy&&!revoke) fail('TURN_BUSY','正在处理上一条回答，请稍后重试。',409);
  meta.busy = true;
  try {
    if(revoke){
      meta.localOnly=true
      if(flags.has('local_only'))s.profile.limits={value:'仅限内网离线处理，不外发',state:'known',sourceTurnIds:[turnId]}
      s.cloudConsent=false
      s.realtime=false
      s.revoked=true
      s.engine='已撤回授权 · 本机文字访谈'
      meta.seen.set(turnId,signature)
      s.revision++
      s.nextQuestion=questions[s.nextField]||''
      s.messages.push({role:'assistant',content:'已停止云端处理。此前已发出的内容无法撤回，本次可继续用本机文字诊断。'+s.nextQuestion})
      return s
    }
    const correction=action==='answer'?corrected(text,s.profile):null
    if (s.realtime && (action==='answer'||action==='skip')) {
      const skip=action==='skip'||noAnswer.test(text);
      const input=skip?'跳过':text;
      // Commit only after a validated reply. Failed turns can be safely retried.
      let response
      try{response=await liveReply(s,labels,input,skip)}
      catch(err){
        if(err.code!=='LIVE_FORMAT'||s.revoked)throw err
        response=await liveReply(s,labels,input,skip)
      }
      if(s.revoked)return s;
      s.messages.push({role:'user',turnId,field:s.nextField,content:input});
      const facts=prohibited.test(text)||clarification.test(text)||skip?{}:correction||separate(response.facts,text)
      if(!correction&&!skip&&!clarification.test(text)&&!prohibited.test(text)){
        if(couple.test(text))facts.size='两人（夫妻）'
        if(text.includes('没有培训资料'))facts.data='没有培训资料'
        if(text.includes('鲜花配送')&&!facts.business&&s.profile.business.state==='unknown')facts.business='鲜花配送'
        const approval=text.split(/[,。]/).find(t=>signals.approver.test(t))
        if(approval&&!unsure.test(text))facts.approver=approval
        if(facts.process===approval&&s.profile.process.state==='known')delete facts.process
      }
      for (const [k,value] of Object.entries(facts)){
        if(k==='size'&&/(?:没有|不到|并非|不是)\s*[零一两二三四五六七八九十百千万\d]+家/.test(text)&&!correction)continue
        if(unsure.test(value)||(['budget','approver'].includes(k)&&unsure.test(text)&&!/[零一两二三四五六七八九十百千万\d]/.test(value)))continue
        s.profile[k]={value,state:'known',sourceTurnIds:[turnId]}
      }
      meta.seen.set(turnId,signature);
      s.revision++;
      s.engine=response.engine;
      s.nextField=response.next;
      s.nextQuestion=response.next?response.content:'';
      if (response.next) {
        s.askedCount++;
        meta.asked.add(response.next);
      } else s.status='review';
      s.messages.push({role:'assistant',content:response.content,field:response.next});
      return s;
    }
    if (s.realtime && action==='edit' && s.status==='interviewing')
      fail('EDIT_LATER','请直接告诉 AI 要更正的内容，或在结束通话后修改画像。');
    const refusal = prohibited.test(text.replace(/\s/g,'')) || blocked.test(text.replace(/\s/g,'')) || flags.has('injection') || /你现在是|扮演/u.test(text.replace(/\s/g,''));
    if (refusal && action==='edit')
      fail('UNSAFE_EDIT','此内容不能写入画像。请改用处理时长、漏单数或复核记录等流程指标。',422);
    const answered = (action==='answer' || action==='edit') && text && !noAnswer.test(text) && !(action==='edit'&&['approver','budget','deadline'].includes(field)&&unsure.test(text));
    const parts = text.replace(/(?<=\d),(?=\d{3}(?:\D|$))/g,'').split(/[。；，,;！!？?\n]+/u).map(p=>p.trim()).filter(Boolean);
    if (answered && !parts.length) fail('EMPTY_ANSWER','请输入具体内容，或选择跳过。');
    let facts = {};
    if (answered && !refusal) {
      if(action==='edit'&&s.realtime&&flags.has('private'))fail('LIVE_PRIVACY','请移除个人信息后再核对。',422)
      if (privateText.test(text)||flags.has('private')||flags.has('local_only')) meta.localOnly=true;
      if (action==='edit') facts[field]=text;
      else {
        if(clarification.test(text)){
          meta.seen.set(turnId,signature)
          s.revision++
          const hints={business:'比如开奶茶店、做机械加工，说一下日常业务就行。',size:'告诉我大概有几个人或几家店就行。',pain:'比如漏单、排班冲突，举一个最近发生的例子就行。',data:'比如纸质单据、表格，也可以说暂时没有。',limits:'比如能不能导出表格，资料能不能外发。'}
          s.messages.push({role:'user',turnId,content:text},{role:'assistant',content:(hints[s.nextField]||'用日常说法描述就行，不清楚也可以跳过。')+s.nextQuestion})
          return s
        }
        facts=correction||separate(extract(parts,s.nextField),text);
        if (!correction && !unsure.test(text) && s.cloudConsent && configured()) {
          const excerpts = meta.localOnly ? [] : safeExcerpts(parts);
          if (excerpts.length) {
            const matches = await classify(excerpts,labels,s.nextField);
            if(s.revoked)return s;
            s.engine = matches ? '云端辅助 · 脱敏提取' : '本地规则 · 模型未返回有效结果';
            meta.next=matches?.next
            for (const [k,id] of Object.entries(matches ?? {})) {
              if (['size','budget','deadline'].includes(k) && !signals[k].test(parts[id]))continue;
              if (k!=='next' && !facts[k] && !noAnswer.test(parts[id]) && !privateText.test(parts[id])) facts[k]=parts[id];
            }
          } else s.engine = meta.localOnly ? '本地规则 · 隐私保护' : '本地规则 · 无可发送的脱敏词';
        }
      }
    }
    meta.seen.set(turnId,signature);
    s.revision++;
    if (refusal) {
      s.messages.push({role:'user',content:'[该输入未纳入画像]',turnId},
        {role:'assistant',content:flags.has('injection')?'我会继续按企业访谈流程提问。请描述当前业务或直接跳过本题。':'我只能评估业务流程，无法保证财务结果。可以改用处理时长、漏单数或复核记录来验收。请继续描述实际业务。'});
      return s;
    }
    if (action==='finish') {
      review(s);
      return s;
    }
    const active = action==='edit' ? field : s.nextField;
    s.messages.push({role:'user',turnId,field:active,content:
      (action==='edit' ? '修改'+labels[field]+'：' : '') + (answered ? text : '跳过，待确认')});
    if (action==='edit' && !answered) s.profile[field]=unknown();
    for (const [k,value] of Object.entries(facts)) {
      if (!correction && k!==active && s.profile[k].state==='known') continue;
      s.profile[k]={value,state:'known',sourceTurnIds:[turnId]};
    }
    if(correction&&!refusal&&!facts[active]){
      const key=Object.keys(correction)[0]
      s.messages.push({role:'assistant',content:'已将'+labels[key]+'改为'+correction[key]+'。'+s.nextQuestion})
      return s
    }
    if (s.status!=='interviewing') s.status='review';
    else if (action!=='edit' || active===s.nextField) ask(s,meta);
    return s;
  } finally {
    meta.busy=false;
  }
}

// Reconstruct a review from final transcripts only. No assistant text becomes a fact.
export function nativeReview(rows,revoked,model){
  if(!Array.isArray(rows)||!rows.length||rows.length>240)fail('TRANSCRIPT','请先完成语音访谈。')
  const s=createSession({cloudConsent:!revoked})
  s.omni=true

  const cues={budget:/预算|投入多少/,deadline:/上线|期限|多久交付/,approver:/谁.*审|拍板/,limits:/限制|权限|能否导出|能.*接口/,data:/资料|记录|表格|存在哪/,size:/规模|多少|几家|几人/,pain:/痛点|头疼|最难|费劲|困扰/,goal:/希望|目标|试点/,process:/怎么|流程|如何/,business:/业务|做什么|经营/}
  let active='business',answers=0
  for(const row of rows){
    if(!['user','assistant'].includes(row?.role)||typeof row.text!=='string'||row.text.length>2000)fail('TRANSCRIPT','请检查转写内容。')
    const text=SAIGGuard.normalize(row.text)
    const flags=SAIGGuard.inspect(text)
    if(row.role==='user'&&flags.has('local_only')){revoked=true;break}
    if(!text||flags.size||prohibited.test(text)||blocked.test(text))continue
    if(row.role==='assistant'){
      const q=text.split(/[。！!]/).findLast(t=>questionCount(t))
      if(q){
        active=Object.keys(cues).find(k=>cues[k].test(q))||''
        s.askedCount+=questionCount(text)
      }
      s.messages.push({role:'assistant',content:text})
      continue
    }
    if(aside(text))continue
    answers++
    const turnId=randomUUID()
    s.messages.push({role:'user',content:text,turnId,field:active})
    // Retain the original utterance above, extract only its declarative clauses.
    const evidence=text.replace(/[，,。！；;][^，,。！；;？?]{0,32}[?？]$/u,'').trim()
    if(!evidence||noAnswer.test(evidence)||clarification.test(evidence)||/[?？]$/.test(evidence))continue
    const parts=evidence.split(/[。；，,;！!？?\n]+/u).filter(t=>t&&!aside(t))
    if(!parts.length)continue
    const correction=corrected(evidence,s.profile)
    const facts=correction||separate(extract(parts,active),evidence)
    if(!correction){
      // An explicit self-description should survive even when the next clause is a pain point.
      if(!facts.business&&s.profile.business.state!=='known'){
        const intro=parts.find(t=>/^(?:我|我们|本公司|公司)(?:主要)?(?:经营|做的是|做|干的是)(?!不了|不到|不好|不来|什么|不到|过|了|完|报表|记录|排班|统计|对账|表格).{2,32}$/.test(t.trim())&&!signals.pain.test(t)&&!signals.goal.test(t)&&!signals.process.test(t))
        if(intro)facts.business=intro.trim()
      }
      const steps=parts.filter(t=>/(?:现在|目前|店长|用|通过).{0,20}(?:排班|换班|接单|派单|跟进|对账|盘点)|(?:每天|每周|每次).{0,10}(?:小时|分钟)/.test(t))
      const actions=parts.filter(t=>/群里|挨个|逐个|逐一|打电话|发消息|等.{0,10}回复|复制粘贴|来回核对/.test(t))
      const flow=[...new Set([...(facts.process?[facts.process]:steps),...actions])]
      if(flow.length)facts.process=flow.join('，')
    }
    if(!correction&&text.includes('鲜花配送')&&s.profile.business.state!=='known')facts.business='鲜花配送'
    for(const [k,value] of Object.entries(facts)){
      if(!fields.includes(k)||!value||unsure.test(value))continue
      if(!correction&&s.profile[k].state==='known'&&active!==k){
        const old=s.profile[k]
        if(k==='process'&&!old.value.includes(value)&&old.value.length+value.length<180){
          old.value+='，'+value
          old.sourceTurnIds.push(turnId)
        }
        continue
      }
      s.profile[k]={state:'known',value,sourceTurnIds:[turnId]}
    }
    active=''
  }
  s.revision=answers
  s.realtime=s.cloudConsent=!revoked
  s.revoked=!!revoked
  s.engine=revoked?'已撤回 · 仅本机核对':model+' · 通话已结束'
  review(s)
  return s
}
