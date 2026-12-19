import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'

const css = readFileSync(new URL('./print.css', import.meta.url), 'utf8')
const script = fileURLToPath(new URL('./print.py', import.meta.url))
const escape = value => String(value ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const fmt = n => Number(n).toLocaleString('zh-CN')
const range = pair => pair.map(fmt).join('–')
const labels = { business:'主营业务', size:'组织规模', pain:'主要痛点', process:'现有流程', data:'数据来源', limits:'接入限制', goal:'试点目标', approver:'审批人', budget:'预算', deadline:'上线节点' }

function print(html) {
  return new Promise((resolve, reject) => {
    const worker = spawn('python', ['-I',script], { windowsHide:true, timeout:32000, stdio:['pipe','pipe','ignore'] })
    const chunks = []
    worker.stdout.on('data', part => chunks.push(part))
    worker.on('error',reject)
    worker.stdin.on('error',reject)
    worker.on('close', code => {
      const bytes = Buffer.concat(chunks)
      if (code || bytes.subarray(0,5).toString() !== '%PDF-') reject(new Error('请检查 Python、Playwright 和 Chrome 或 Edge'))
      else resolve(bytes)
    })
    worker.stdin.end(html)
  })
}

let probe, validUntil = 0
export async function pdfAvailable() {
  if (Date.now() >= validUntil) {
    validUntil = Date.now() + 60000
    probe = print('<meta charset="utf-8">知序').then(() => true, () => false)
  }
  return probe
}

function cost(q) {
  const { tasks, days, rate, fee, waitDays, duration, exclusions } = q
  const calc = i => `${days[i]} × ${fmt(rate[i])} = ${fmt(fee[i])} 元`
  return `<div class="cost"><h3>实施估算</h3>
    <table><thead><tr>${tasks.map(t=>`<th>${escape(t.name)}</th>`).join('')}</tr></thead>
    <tbody><tr>${tasks.map(t=>`<td>${escape(t.scope)}<b>${range(t.days)} 人天</b></td>`).join('')}</tr></tbody></table>
    <div class="sum"><strong>${range(fee)} 元</strong><strong>${range(duration)} 个工作日</strong></div>
    <p>报价上下限　${calc(0)}　／　${calc(1)}<br>工期按一人串行估算，${range(days)} 人天加客户确认 ${waitDays} 个工作日。</p>
    <small>${escape(exclusions.join('。'))}。</small></div>`
}

function renderHtml(r) {
  const refs = [...new Set([...Object.values(r.profile || {}).flatMap(f => f.sourceTurnIds), ...r.recommendations.flatMap(rec=>rec.sourceTurnIds)])]
  const ref = ids => ids.length ? ids.map(id=>refs.indexOf(id)+1).sort((a,b)=>a-b).map(n=>'A'+n).join('、') : '待确认'
  const heading = title => `<header><b>知序　/　${title}</b><span>${r.fictional ? '虚构企业样例　·　' : ''}画像版本 ${escape(r.revision)}</span></header>`
  function detail(rec,i) {
    const rows = [
      ...(rec.practice?[
        ['试用方式',rec.practice.tool+'，粘贴指令和'+(rec.practice.sample?'虚构材料':'脱敏样本')+'，仅供复核。'],
        ['给 AI 的指令',rec.practice.prompt],
        ...(rec.practice.sample?[['虚构材料',rec.practice.sample]]:[]),
        ['参考输出',rec.outputExample]
      ]:[['输出示例', rec.outputExample]]),
      ['输入材料', rec.inputs], ...(rec.division?[['人机分工',rec.division]]:[]), ['执行步骤', rec.steps.map((s,j)=>`${j+1}. ${s}`).join('\n')],
      ['负责人',rec.owner], ['人工复核',rec.review],
      ['异常处理',rec.exceptions], ['接入条件',rec.dependencies], ['验收用例',rec.acceptance]
    ]
    return `<section class="useGuide">${heading('智能体方案 0'+(i+1))}
      <h2>${escape(rec.title)}</h2>
      <aside>${escape(rec.rankReason)}<div class="ref">回答依据　${ref(rec.sourceTurnIds)}</div></aside>
      ${rows.map(([title,value])=>`<div class="row"><b>${title}</b><div>${escape(value)}</div></div>`).join('')}
      ${cost(rec.quote)}</section>`
  }
  const d=r.diagnosis
  const memo=d?`<section>${heading('试点决策与验证计划')}
    <h2>先验证什么，再决定投入</h2>
    <aside><b>首项验收</b><br>${escape(r.recommendations[0].acceptance)}</aside>
    ${[['根因假设',d.cause],['非 AI 对照',d.alternative],['试验安排',d.experiment],['测量方法',d.measure],['停止条件',d.stop],['延后事项',d.later]].map(([k,v])=>`<div class="row"><b>${k}</b><div>${escape(v)}</div></div>`).join('')}
    <h3 style="margin-top:18px">试点复盘记录</h3>
    <table><tr><th>案例编号</th><th>原流程用时</th><th>辅助用时</th><th>错误与人工改动</th><th>复核结论</th></tr>
    ${'<tr><td>　　　　　</td><td></td><td></td><td></td><td></td></tr>'.repeat(3)}</table>
    <small>同一批案例分别运行两种流程，计入人工复核和返工。未实测的结果留空。</small></section>`:''
  const facts = Object.entries(r.profile || {}).filter(([,f])=>f.state === 'known')
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
  <title>${escape(r.company)} · 企业 AI 转型快速诊断</title><style>${css}</style>
  <body>${heading('企业 AI 转型快速诊断报告')}
  <h1>${escape(r.company)}</h1>
  <aside><b>优先试点　${escape(r.recommendations[0].title)}</b><br>${escape(r.firstUse||d?.decision||r.recommendations[0].acceptance)}</aside>
  <h3>企业现状　<small>${escape(r.source||"")}</small></h3><p>${escape(r.summary)}</p>
  ${r.constraints.length?'<p><b>实施条件　</b>'+escape(r.constraints.join('。'))+'</p>':''}
  <p><b>待确认项　</b>${escape(r.unknowns.join('、') || '当前无缺项')}</p>
  <h3>三项智能体建议与独立估算</h3>
  ${r.recommendations.map((rec,i)=>`<article><div class="line"><strong>0${i+1}　${escape(rec.title)}</strong>
    <span>${range(rec.quote.duration)} 个工作日　/　${range(rec.quote.fee)} 元</span></div>
    ${escape(rec.rankReason)}</article>`).join('')}
  <h3>估算依据</h3>
  <p>按资料齐备、单人串行实施估算。日费 ${range(r.recommendations[0].quote.rate)} 元/人天为比赛虚构团队的内部假设，可按实际合同替换。各项单独报价，多个试点共用的数据接入工作可复用，合并实施前需重新核算。</p>
  <small>报价版本　${escape(r.pricingVersion)}　　货币单位　人民币</small>
  ${memo}
  ${r.recommendations.map(detail).join('')}
  ${facts.length ? `<section>${heading('访谈依据')}<h2>已确认的业务信息</h2>
    <p>相同编号对应同一条回答。修改过的字段采用本次确认的内容。</p>
    ${facts.map(([key,f])=>`<div class="row"><b>${escape(labels[key] || key)}<div class="ref">${ref(f.sourceTurnIds)}</div></b><div>${escape(f.value)}</div></div>`).join('')}
    </section>` : ''}
  </body></html>`
}
export async function renderPdf(report) {
  return print(renderHtml(report))
}
