// 比赛虚构团队的内部估算。调整日费、工作量或确认时间时同步更新版本。
export const pricingVersion = 'SAIG-31 v1.1'
const rate = [1200, 1600]
const waitDays = 2
const stages = ['需求梳理', '数据接入', '规则配置', '审核界面', '测试培训']
const small=(scope)=>scope.map((text,i)=>[1,i===2?3:2,text])
const plans = {
  roster:small(['确认休假规则','导入匿名班表','检查时段冲突','核对缺岗','复演请假冲突']),
  cover:small(['确认岗位资格','导入可用时间','筛选可替班人','逐人复核','测试无人可替']),
  coverage:small(['明确岗位下限','导入分时订单','比对班次人数','查看缺岗时段','复核高峰样例']),
  dispatch:small(['约定时窗','导入配送单','匹配时段与区域','核对待派清单','复测未派订单']),
  missing:small(['明确签收口径','导入订单与签收','核对重复和遗漏','回查凭据','复测取消单']),
  delay:small(['确认沟通口径','导入异常样单','生成沟通草稿','逐单审核','复测未知时窗']),
  inspect: [[1,2,'约定整改字段'],[1,2,'导入巡店表'],[2,3,'缺项校验与责任分配'],[1,2,'经理确认清单'],[1,2,'复演缺图与派单']],
  review: [[1,2,'划分投诉类型'],[1,2,'导入脱敏评论'],[2,4,'分级与回复模板'],[1,2,'逐条审稿'],[2,3,'复演敏感投诉']],
  sop: [[1,2,'界定问答范围'],[2,4,'整理制度与版本'],[2,4,'检索、引用与拒答'],[1,2,'原文对照'],[2,3,'检查过期条款']],
  rfq: [[2,3,'确认规格与保密边界'],[2,4,'导入脱敏规格'],[3,5,'单位换算与必填项核对'],[2,3,'工程师核准'],[2,4,'验证缺件与权限']],
  repair: [[1,2,'统一设备编号'],[2,4,'清洗故障记录'],[2,4,'按机型与故障检索'],[1,2,'原工单回查'],[2,3,'复核跨型号误配']],
  process: [[2,3,'界定生效版本'],[2,4,'整理工艺索引'],[3,5,'版本与生效日期比对'],[2,4,'差异逐条确认'],[2,3,'复测旧版与冲突']],
  support: [[2,3,'定义双语工单类别'],[2,4,'导入工单和物流状态'],[3,5,'双语分流与升级规则'],[2,3,'主管审批队列'],[2,4,'双语核验和越权测试']],
  copy: [[1,2,'梳理品类规范'],[1,3,'导入属性与文案'],[3,5,'多语言属性核对'],[1,2,'标注疑点'],[2,4,'抽测单位和歧义']],
  returns: [[1,2,'约定退货原因'],[2,3,'关联订单与工单'],[2,4,'多原因分类与去重'],[1,2,'复核归类'],[2,3,'核对汇总与原单']],
  search: [[1,2,'梳理检索范围'],[2,3,'整理文档索引'],[2,4,'检索与出处标记'],[1,2,'原文核对'],[2,3,'验证无结果处理']],
  triage: [[1,2,'确认请求类别'],[1,2,'导入历史请求'],[2,4,'分类和转交规则'],[1,2,'确认去向'],[2,3,'复演模糊请求']],
  records: [[1,2,'确定记录字段'],[1,2,'整理文件样本'],[2,3,'提取、校验与去重'],[1,2,'原文对照'],[1,2,'抽测缺失字段']]
}

export function quote(code) {
  if (!Object.hasOwn(plans, code)) throw new RangeError('该工作包尚未定价')
  const tasks = plans[code].map(([lo,hi,scope], i) => ({ name: stages[i], scope, days: [lo,hi] }))
  const days = [0,1].map(i => tasks.reduce((total,t) => total + t.days[i], 0))
  return {
    tasks, days, rate: [...rate], fee: days.map((n,i) => n * rate[i]), waitDays,
    duration: days.map(n => n + waitDays),
    exclusions: ['模型调用、算力、商业许可和第三方接口费用待询价', '历史资料大规模清洗及持续运维另估']
  }
}

function number(raw) {
  if(!raw)return null
  if(/^[\d.]+$/.test(raw))return Number(raw)
  let total=0,n=0
  for(const c of raw.replace(/两/g,'二')){
    const unit={十:10,百:100,千:1000,万:10000}[c]
    if(unit){total=unit===10000?(total+n||1)*unit:total+(n||1)*unit;n=0}
    else n=n*10+'零一二三四五六七八九'.indexOf(c)
  }
  return total+n
}
function constraints(profile){
  const budget=profile.budget.value.replace(/[\s,，]/g,'')
  const amount=budget.match(/(\d+(?:\.\d+)?|[零一两二三四五六七八九十百千万]+)(万|千|百)?(?:元|块|人民币|以内|左右|以下|$)/)
  const cap=/没[有]?预算|零预算|不花钱/.test(budget)?0:amount?number(amount[1])*({万:10000,千:1000,百:100}[amount[2]]||1):null
  const time=profile.deadline.value.replace(/\s/g,'')
  const m=time.match(/(\d+|[零一两二三四五六七八九十百]+)(?:个)?(工作日|天|周|星期|月)/)
  const days=/今天|当天/.test(time)?0:/明天/.test(time)?1:/后天/.test(time)?2:m?number(m[1])*({周:5,星期:5,月:20}[m[2]]||1):null
  return {cap,days}
}
export function scopePlan(plan,profile){
  const {cap,days}=constraints(profile)
  let q=quote(plan.code)
  const notes=[]
  const smallTeam=/两人|夫妻|两口子|只有我|就我|^[12一二]人/.test(profile.size.value)
  if(cap!==null&&cap<q.fee[0]||days!==null&&days<q.duration[0]){
    notes.push('完整试点超出'+[cap!==null&&cap<q.fee[0]?'预算':'',days!==null&&days<q.duration[0]?'期限':''].filter(Boolean).join('和')+'，仅估单项样例验证，不含上线。')
    q.tasks=[{name:'样本核验',scope:'人工整理三条脱敏样例，核对一个异常',days:[1,1]},{name:'结果复盘',scope:'逐条对照预期，确认是否继续',days:[0,1]}]
    q.days=[1,2];q.fee=q.days.map((d,i)=>d*rate[i]);q.duration=q.days.map(d=>d+waitDays)
    q.pilotOnly=true
  }
  if(cap!==null&&q.fee[1]>cap)notes.push(cap<q.fee[0]?'仍超预算，先自行核对样单。':'报价上限超预算，先确认费用上限。')
  if(days!==null&&q.duration[1]>days)notes.push(days<q.duration[0]?'期限内只能先核对样单。':'工期上限可能超期。')
  if(q.pilotOnly)plan={...plan,
    inputs:'手工准备三条样例，材料为'+plan.inputs,
    steps:['标记一条异常样例',...plan.steps.map(step=>'人工模拟：'+step)],
    dependencies:'仅用脱敏样单离线演练，不接系统。'+plan.dependencies.split('待核实。')[0]+'待核实。'}
  if(smallTeam)notes.push('两人以内先由当班人每日复核一批。')
  return {...plan,rankReason:notes.join('')+plan.rankReason,quote:q}
}
