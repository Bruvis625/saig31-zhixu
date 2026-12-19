export const fields = ['business','size','pain','process','data','limits','goal','approver','budget','deadline']
export const prohibited = /回本|盈利|节省.{0,8}(?:元|万|成本)|多赚|少花|多挣|赚取|纯赚|稳赚|创利|每月省|每年省|净赚|省下|翻番|翻倍|增收|收益|利润|(?:提升|增加|减少|降低|增长|提高|下降|节约|缩减|省|赚|节支|缩短).{0,12}[一二三四五六七八九十百千万两零点\d.]+\s*(?:[%％]|成|倍|元|万|块)|\d\s*[%％]|百分之|投资回报|\bROI\b/i
export function fail(statusCode, code, message) {
  throw Object.assign(new Error(message), { statusCode, code })
}
export function validate(report) {
  const evidence = new Set(Object.values(report.profile).flatMap(x=>x.sourceTurnIds))
  const items = report.recommendations
  if (items.length !== 3 || new Set(items.map(x=>x.title)).size !== 3) fail(500,'COUNT','建议数量校验失败')
  for(const x of items) {
    if (!['title','rankReason','inputs','outputExample','owner','review','exceptions','dependencies','acceptance'].every(k=>x[k]?.trim()) ||
        !x.steps?.length || x.sourceTurnIds.some(id=>!evidence.has(id))) fail(500,'EVIDENCE','建议依据校验失败')
    const q=x.quote
    for(const i of [0,1]) {
      if (q.tasks.reduce((n,t)=>n+t.days[i],0)!==q.days[i] ||
          q.days[i]*q.rate[i]!==q.fee[i] || q.days[i]+q.waitDays!==q.duration[i]) fail(500,'QUOTE','报价复算失败')
    }
  }
  if(prohibited.test(JSON.stringify(report))) fail(422,'REVIEW','请将经营预期改为可核验的流程要求，再生成报告。')
  return report
}
