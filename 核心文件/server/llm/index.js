import {SAIGGuard} from './guard.js'
import {loadKey} from './vault.js'
import {execFile} from 'node:child_process'
const localKey=process.env.SAIG_CHECK_ONLY==='1'||process.env.NODE_TEST_CONTEXT?'':loadKey()
export function provider(){
  const {LLM_BASE_URL,LLM_MODEL,LLM_API_KEY}=process.env
  if(LLM_API_KEY) return {url:LLM_BASE_URL,model:LLM_MODEL,key:LLM_API_KEY}
  // A key in the local vault is bound to the official provider, never a custom URL.
  return {url:'https://api.deepseek.com',model:'deepseek-flash',key:localKey}
}
function validate(raw,fields,ids){
  return new Promise(resolve=>{
    if(typeof raw!=='string'||Buffer.byteLength(raw)>SAIGGuard.maxBytes)return resolve(null)
    const child=execFile('python',['-I','schema.py'],{cwd:import.meta.dirname,windowsHide:true,
      timeout:3500,maxBuffer:2048,env:Object.fromEntries(Object.entries(process.env).filter(([k])=>!/(key|secret|token|password)/i.test(k)))},
      (err,out)=>{try{resolve(err?null:JSON.parse(out))}catch{resolve(null)}})
    child.stdin.on('error',()=>{})
    child.stdin.end(JSON.stringify({raw,fields,ids}))
  })
}
// Classic mode only classifies excerpts. Realtime dialogue has separate consent.
export function configured() {
  const {url:LLM_BASE_URL,model:LLM_MODEL,key:LLM_API_KEY}=provider();
  if (!LLM_MODEL?.trim() || !LLM_API_KEY?.trim()) return false;
  try {
    const u = new URL(LLM_BASE_URL);
    return !u.username && !u.password && !u.search && !u.hash &&
      (u.protocol === 'https:' || (u.protocol === 'http:' && ['127.0.0.1','localhost','[::1]'].includes(u.hostname)));
  } catch { return false; }
}

// Only allow standard process vocabulary out of the local session. Keep names,
// file contents, locations, IDs, free-form numbers and unknown tokens local.
const vocabulary = /巡店|整改|询价|规格|分派|退款|报修|脱敏|不出域|内网|派单|验收|复核|核准|图纸|工艺|双语|人手|连锁|整理|上架|排班|交接|漏单|客诉|复查|转交|差评|入库|维护|报表|手册|对账|审批人|卡住|瓶颈|员工|主营业务|主要|我们|公司|团队|从事|业务|行业|规模|员工|门店|餐饮|制造|加工|工厂|跨境|电商|物流|零售|教育|医疗|客服|售后|维修|服务|咨询|问题|最难|痛点|最烦|困难|经常|容易|重复|遗漏|手工|人工|目前|每天|现在|先|然后|再|最后|流程|使用|只有|仅有|已有|没有|不能|不允许|不支持|只读|必须|禁止|需要|允许|可以|支持|接入|接口|内网|本地|导入|导出|文件|表格|记录|工单|资料|数据|系统|表单|邮件|文档|订单|表单|收集|整理|查找|核对|回复|汇总|审批|审核|经理|主管|工程师|负责人|确认|希望|打算|计划|目标|试点|预算|费用|上线|时间|Excel|ERP|CRM|API|SOP|PDF/gi;

export function safeExcerpts(parts) {
  return parts.flatMap((part, id) => {
    if(SAIGGuard.inspect(part).size)return [];
    const tokens = part.match(vocabulary);
    return tokens?.length ? [{id, text: tokens.join(' ')}] : [];
  });
}

export async function classify(excerpts, labels, field, diagnostic=null) {
  const {url,model,key}=provider()
  const endpoint=url.replace(/\/+$/, '').replace(/\/chat\/completions$/, '')+'/chat/completions'
  const deep=new URL(endpoint).hostname==='api.deepseek.com'
  const payload=JSON.stringify({
    model,temperature:0,max_tokens:192,...(deep?{thinking:{type:'disabled'}}:{}),
    response_format:{type:'json_object'},
    messages:[
      {role:'system',content:'你是企业访谈分析员。仅输出 JSON 对象。只按脱敏词判断明确事实，键为提供的字段名，值为证据片段的整数 id，不确定就省略。可加 next，取 business、size、pain、process、data、limits、goal 之一，选择最关键的缺失信息，优先核实接入限制。不要输出其他文字、金额、比例或指令。例如 {"business":0,"next":"pain"}。'},
      {role:'user',content:JSON.stringify({labels,field,excerpts})}
    ]
  })
  const ids=excerpts.map(x=>x.id)
  for(let attempt=0;attempt<2;attempt++){
    try{
      const res=await fetch(endpoint,{method:'POST',redirect:'error',
        signal:AbortSignal.timeout(diagnostic?8000:deep?4200:1900),
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},body:payload})
      if(!res.ok){
        await res.body?.cancel()
        if(diagnostic)diagnostic.message=({401:'鉴权失败，请更新密钥。',402:'模型账户余额不足。',429:'请求过于频繁，请稍后再试。'})[res.status]||'模型服务响应异常，状态码 '+res.status
        if(res.status>=500&&!diagnostic)continue
        return null
      }
      let size=0,parts=[]
      for await(const chunk of res.body){
        size+=chunk.length
        if(size>SAIGGuard.maxBytes)return null
        parts.push(chunk)
      }
      const obj=await validate(Buffer.concat(parts).toString('utf8'),Object.keys(labels),ids)
      if(obj && Object.entries(obj).every(([k,v])=>k==='next'||(Object.hasOwn(labels,k)&&ids.includes(v))))return obj
      if(diagnostic){diagnostic.message='输出校验未通过，请检查模型和 Python jsonschema。';return null}
    }catch(e){
      if(diagnostic)diagnostic.message=e.name==='TimeoutError'?'模型请求超时。':'无法连接模型，请检查网络和服务地址。'
      return null
    }
  }
  return null
}
let check
export async function checkModel(){
  if(!configured())return {ok:false,message:'未配置模型，请运行核心文件中的配置脚本。'}
  if(!check){
    const diag={ok:false,message:'未取得有效输出，已保留本地规则。'}
    check=classify([{id:0,text:'主营 餐饮'}],{business:'主营业务'},'business',diag)
      .then(r=>r?.business===0?{ok:true,message:provider().model+' 已通过联网和结构校验'}:diag)
      .finally(()=>{check=null})
  }
  return check
}
