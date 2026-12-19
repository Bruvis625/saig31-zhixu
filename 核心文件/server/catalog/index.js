// 目录只定义候选方案。输入和输出均为试点示例，实际资料须逐项确认。
const dining = [
  {
    code: 'inspect', title: '巡店整改清单', match: /巡店|整改|门店检查|巡检|派单/,
    why: '从一张巡店表就能核对漏项，派单权留给经理',
    inputs: '巡店表一行，如 A 店冷柜温度异常、无照片',
    steps: ['按门店、日期与检查项去重', '标记异常和缺失附件', '生成待核清单，附原始行号'],
    outputExample: 'A 店 · 冷柜异常，待补图，来源第 8 行',
    owner: '区域经理', review: '经理确认后由人工派单，店长回填处理结果',
    exceptions: '缺图标记待核，重复记录合并并保留行号',
    dependencies: '巡店表列名、异常标准及门店责任表',
    acceptance: '导入两行相同的缺图记录，只出现一条待核项，未经确认不派单'
  },
  {
    code: 'review', title: '差评回复草拟', match: /差评|点评|客诉|投诉|评价回复/,
    why: '可以先验证单条回复，需另备脱敏评价与处理口径',
    inputs: '脱敏评价，如“等餐太久，催了两次”',
    steps: ['识别等餐、菜品等问题', '匹配已审核的处理口径', '拟写回复并列出需核查事实'],
    outputExample: '等餐类 · 很抱歉让您久等了，烦请提供用餐时段以便核查。',
    owner: '门店店长', review: '店长核对事实后手工发布',
    exceptions: '涉及食安或赔付时停止拟稿并升级经理',
    dependencies: '匿名评价样本、回复规范和升级名单',
    acceptance: '输入疑似食安投诉，仅生成升级提示，无公开回复'
  },
  {
    code: 'sop', title: '门店 SOP 问答', match: /SOP|操作手册|培训|操作规程/i,
    why: '先整理有效版本，再让店员核验答案出处',
    inputs: '已批准的门店手册及提问，如“闭店如何断电？”',
    steps: ['按章节索引有效手册', '检索对应条款', '摘录原文，附版本和页码'],
    outputExample: '闭店断电 · 请核对《闭店规范》V2 第 4 页',
    owner: '培训主管', review: '主管核准可用文档及答案引用',
    exceptions: '条款缺失或版本冲突时转主管，不猜操作步骤',
    dependencies: '已审批的现行手册与版本台账',
    acceptance: '同时放入新旧版本，核对引用只来自有效版本且页码可查'
  }
]

const manufacturing = [
  {
    code: 'rfq', title: '脱敏规格询价预审', match: /询价|规格|报价|来图|审图/,
    why: '只核查必要规格，原图无需接入，工程师保留定价权',
    inputs: '人工脱敏的规格表，如铝件 20 件，公差空白',
    steps: ['在内网读取白名单字段', '按零件类别检查必填规格', '列出缺项与澄清稿'],
    outputExample: '询价 R01 · 缺公差，待工程师确认',
    owner: '工艺工程师', review: '工程师核准后人工回复，不自动定价',
    exceptions: '发现图纸附件或客户标识时拒绝导入',
    dependencies: '脱敏规格模板、必填字段表和内网环境',
    acceptance: '缺公差的样单只输出补充清单，不含价格，附图样单被拦截'
  },
  {
    code: 'repair', title: '维修记录检索', match: /维修|检修|故障|停机|保养/,
    why: '可先按设备编号检索，需核对维修单完整性',
    inputs: '脱敏维修台账，如机台 M2 主轴异响',
    steps: ['按机型与故障码建索引', '筛选同型设备已结案记录', '列出原单号及处理摘要'],
    outputExample: 'M2 · 相似记录 WX-07，轴承检查，待复核',
    owner: '设备主管', review: '维修工程师核对原单并决定处置',
    exceptions: '无同型记录时标记无匹配，不下发操作指令',
    dependencies: '已结案维修单、设备编号表',
    acceptance: '放入不同机型的同名故障，仅返回同型已结案原单'
  },
  {
    code: 'process', title: '工艺版本核对', match: /版本|工艺卡|错版|变更单/,
    why: '版本核对涉及放行风险，先补齐有效版清单',
    inputs: '脱敏工单与版本台账，如工单指定工艺卡 V2',
    steps: ['按物料代号匹配台账', '核对版本与生效日期', '输出差异清单和核准栏'],
    outputExample: '工单 G08 · 指定 V2，现行 V3，待核',
    owner: '工艺主管', review: '工程师核准差异，系统不放行生产',
    exceptions: '多个生效版本并存时交文控核对',
    dependencies: '工单字段映射、受控版本台账',
    acceptance: '输入过期版本工单，必须标出新旧版号且保留待核状态'
  }
]

const commerce = [
  {
    code: 'support', title: '售后工单分流', match: /售后|分流|客服|工单|物流/,
    why: '先对照历史工单验证分流，查询物流无需写权限',
    inputs: '脱敏工单与物流快照，如“Wo ist mein Paket?”',
    steps: ['判断语种与诉求', '按匿名订单号核对物流快照', '生成队列建议与中文摘要'],
    outputExample: '德语 · 查件 · 建议转物流组，待核对运单',
    owner: '客服组长', review: '组长确认分派，退款必须由主管审批',
    exceptions: '单号缺失则要求补充，不推断物流状态',
    dependencies: '语种样本、队列规则与只读物流快照',
    acceptance: '分别输入英德查件单与退款单，核对查件分组、退款待批且无写入'
  },
  {
    code: 'copy', title: '商品文案审校', match: /文案|商品说明|商品描述|翻译|上架|审校/,
    why: '可以对照单个商品的规格核查译文，发布由运营把关',
    inputs: '商品参数表与待审文案，如标称 250 ml，译文 500 ml',
    steps: ['对齐商品编号和语种', '核查容量、材质及限制词', '圈出差异并草拟替换文本'],
    outputExample: 'SKU A1 · 容量冲突，建议改为 250 ml',
    owner: '内容运营', review: '运营复核原始规格后人工上架',
    exceptions: '缺少权威参数时只标待核，不擅自改写',
    dependencies: '商品主数据、术语表和平台用语规范',
    acceptance: '输入容量不一致的译文，逐字标出原值与建议值，无发布动作'
  },
  {
    code: 'returns', title: '退货归因', match: /退货原因|退货归类|归因|退货统计|退单分析/,
    why: '先统一原因标签，再回看历史退货记录，避免误作退款决定',
    inputs: '脱敏退货说明，如“too small”',
    steps: ['按退货单号去重', '匹配标准原因并保留原句', '按商品汇总并列出争议项'],
    outputExample: '单号 T6 · 尺码偏小 · 证据“too small”',
    owner: '售后主管', review: '主管抽查标签并单独审批退款',
    exceptions: '理由含糊或矛盾时进入人工待核队列',
    dependencies: '脱敏退货记录、原因字典及商品编号',
    acceptance: '明确原因与空白原因各一单，后者保持待核，不触发退款'
  }
]

const general = [
  {
    code: 'search', title: '授权资料检索', match: /搜|查询|查找|检索|问答|知识|查阅|查资料|找资料|培训|手册|文档/,
    why: '可先限定一组授权文件，按出处检验答案',
    inputs: '授权文件与查询，如“材料提交截止时间？”',
    steps: ['按权限筛选有效文件', '检索对应段落', '返回原文与页码'],
    outputExample: '提交时间 · 参见《办理说明》第 2 页，日期待核',
    owner: '资料管理员', review: '管理员逐条比对引用和访问权限',
    exceptions: '无依据则转人工，越权资料不显示',
    dependencies: '已授权的现行文件与访问清单',
    acceptance: '用无权账号检索受限资料，不返回其正文或标题'
  },
  {
    code: 'triage', title: '请求分流与补件', match: /分[派流]|咨询|受理|申请|派单|审批|请求|工单|客服|排队|预约|报修|投诉/,
    why: '先让经办人核对去向与缺项，避免自动执行错误分派',
    inputs: '脱敏请求，如“申请改期”但未填编号',
    steps: ['识别请求类别', '对照必填项核查缺口', '草拟分派与补件说明'],
    outputExample: '改期申请 · 缺原编号，待补件',
    owner: '受理负责人', review: '负责人核准后人工转交',
    exceptions: '类别冲突转人工，不直接受理或拒绝',
    dependencies: '受理规则、必填字段与分工表',
    acceptance: '提交缺编号样单，核实补件提示且没有自动转交'
  },
  {
    code: 'records', title: '记录整理与核对', match: /整理|录入|重复|核对|台账|登记|报表|汇总|记录|统计|对账|发票|盘点|漏填|抄写|表格|清单/,
    why: '可先用少量样本逐行比对，原件保持不变',
    inputs: '脱敏业务记录，如“事项 A 已受理，负责人未填”',
    steps: ['抽取事项、状态及负责人', '按编号标记重复与缺项', '输出带原始行号的核对表'],
    outputExample: '第 6 行 · 事项 A 已受理，负责人待确认',
    owner: '业务经办人', review: '经办人核对原文后手工归档',
    exceptions: '同编号状态冲突时并列原文，禁止覆盖',
    dependencies: '记录样本、字段定义和去重规则',
    acceptance: '输入同号不同状态的两条记录，保留两条来源并提示冲突'
  }
]

// 每个小试点都只生成待确认结果，匹配的工作包决定估算范围。
function pilot(code,title,match,inputs,steps,outputExample,exceptions,acceptance,why){
  return {code,title,match,inputs,steps,outputExample,exceptions,acceptance,why,
    owner:'店长',review:'店长逐项核对后人工通知，不自动改动原单',dependencies:inputs+'、复核人和交接规则'}
}
const shifts=[
  pilot('roster','排班冲突检查',/排班|调班|撞班/,'匿名班表和请假记录',
    ['按工号对齐班次与请假时段','标出时间重叠与空岗','生成带班次编号的核对表'],'周六晚班 A03 请假，收银岗缺一人','时段不全时要求补录，不擅自换班','放入两条重叠班次与一条正常班次，只标出冲突且原班表不变','先用上周的班表复查一次冲突'),
  pilot('cover','临时替班候选清单',/请假|顶班|替班|代班/,'岗位要求和可替班时段',
    ['提取空岗时段','按岗位资格、空闲时间和休息要求筛选','列出候选工号和待确认项'],'周六晚班可联系 B02，意愿待确认','资格或工时未知时不推荐，交人工协调','输入一名在休假和一名符合条件的员工，只显示后者且不自动通知','先验证临时缺人时能否找对候选人'),
  pilot('coverage','高峰时段缺岗提醒',/高峰|人手|缺岗/,'分时段订单量和最低在岗要求',
    ['按半小时汇总订单','比对各岗位在岗数与最低要求','标出用餐或营业高峰缺口'],'周日午间收银岗需两人，现有一人','未设最低要求时只列人数，交店长判断','设置两人下限，分别输入一人和两人，只对前者提醒','先核对一个周末的高峰缺岗记录')
]
const delivery=[
  pilot('dispatch','配送时段与派单核对',/配送|骑手|派送|送花|送晚/,'脱敏订单时窗和配送员可用时段',
    ['提取订单号和约定时窗','核对可用时段与配送区域','按截止时间列出待派订单'],'订单 D1 在 16 点前送达，尚未派单','缺少时窗或区域时转人工补齐','导入同一时段两单和一个可用名额，标出待协调订单，不自动派单','先检查当天即将超时的未派单'),
  pilot('missing','漏送和重复配送核对',/漏送|漏单|重复配送|漏发/,'订单清单和签收记录',
    ['按匿名单号匹配签收记录','排除已取消单','标出到期未签收与重复签收'],'D2 已到期，缺签收凭据，待查','缺签收不能直接判为漏送，先向配送员核实','放入已取消、已签收、到期未签收各一单，仅第三单待查','用昨天的订单检查漏送线索'),
  pilot('delay','配送异常沟通草稿',/催单|迟到|延误|投诉/,'已核实的配送异常和沟通口径',
    ['分拣异常原因','核实可公开的进度','拟写待审说明'],'D3 延误，正在核实进度，暂未确认到达时间','涉及赔付交负责人，不自动联系顾客','输入无到达时间的异常单，草稿不编造时间且不发送','先检查催单时能否准确说明进度')
]
function sector(text) {
  if (/餐饮|餐厅|饭店|餐馆|茶饮|奶茶|咖啡店|星禾|巡店整改/.test(text)) return dining
  if (/精密|机加工|机械加工|零件加工|制造|五金|数控|恒拓|工艺卡/.test(text)) return manufacturing
  if (/跨境|电商|网店|云帆|海外零售|独立站/.test(text)) return commerce
}

// 即使授权接口，也不自动写入。保密限制优先于一般接口许可。
function access(text) {
  if (/不出|不得出|不外传|禁止出|出域|出网|内网|保密|离线|本地部署|仅限本地|不上云|涉密|(?:不能|禁止|不得|不允许|不可|不准|不)(?:外发|联网|上传|上云|外传|外泄|接入云)/.test(text))
    return '限内网离线处理，仅导入经批准的脱敏样本，原件留在域内'
  if (/只读|只查|仅查/.test(text))
    return '只读查询或导入授权快照，禁止写回业务系统'
  if (/不能接|禁止接|不接|(?:不允许|不可|不得|不准|不可以|未开放|没有|无).{0,8}(?:接口|接入|API)|不开|不支持|暂不|只.*导入|仅.*表|只有.*表|仅.*excel|只有.*excel/i.test(text))
    return /excel/i.test(text) ? '本地导入 Excel，人工导出核对清单，不连接业务系统'
      : '以本地文件导入，人工导出核对清单，不连接业务系统'
  if (/允许接|可.*接[入口]|开放接口|支持.*接口|可.*api/i.test(text))
    return '核准字段后通过只读接口取样，结果另存供复核'
  return '先手工导入授权样本，接口权限待确认'
}

export function recommend(profile = {}) {
  const value = key => profile[key]?.state === 'known' ? String(profile[key].value ?? '').trim() : ''
  const ids = keys => [...new Set(keys.flatMap(key => value(key) ? profile[key].sourceTurnIds ?? [] : []))]
  const context = ['business', 'pain', 'process', 'data', 'goal']
  const issue=value('pain')+' '+value('goal')
  const special=/排班|替班|顶班|调班|代班|请假/.test(issue)?shifts:/配送|漏送|骑手|派送|送花|送晚/.test(issue)?delivery:null
  const shipping=/漏发货|漏发包裹|发货.*(?:漏填|漏记|漏单)|仓库.*漏发/.test(issue)
  const stock=/库存.*(?:对账|不符|盘点)/.test(issue)
  const logistics=/物流|配送/.test(value('business'))&&/派单/.test(issue)
  const hotel=/酒店|民宿/.test(value('business'))&&/投诉|客诉/.test(issue)
  const group = shipping||stock||logistics||hotel ? general : special ?? sector(value('business')) ?? sector(context.slice(1).map(value).join(' ')) ?? general
  const route = access([value('limits'), value('data'), value('process')].join(' '))
  const lacks=/没有|没[有啥]?资料|无资料|没留|找不到|暂无|缺少|还没/.test(value('data'))
  const approval = /退款/.test(value('limits') + value('approver')) ? '退款须经主管审批' : '执行前核对审批权限'
  const dispatch = group === general && /报修/.test(value('pain'))
  const approver = value('approver').match(/区域经理|工艺工程师|售后主管|店长|老板|值班员|值班主管|负责人|主管|经理|主任|校长|组长/)?.[0]
  // 行业候选未覆盖明确痛点时，引入能直接回应痛点的通用任务。
  const extra = special || group === general || group.some(x=>x.match.test(value('pain'))) ? []
    : general.filter(x=>x.match.test(value('pain')))
  return [...group,...extra].map((entry, index) => {
    let { match, why, ...plan } = entry
    if(entry.code==='records'&&(shipping||stock)){
      match=shipping?/漏发|发货/:/库存|盘点|对账/
      why=shipping?'先区分确实未发货和已经出库但漏填单号，避免盲目补发':'先核对同款不同规格，避免把不同尺码的差异抵销'
      Object.assign(plan,shipping?{
        title:'发货漏单与漏填核对', inputs:'脱敏应发清单、出库凭证和运单记录',
        steps:['提取单号、应发日期和取消状态','剔除取消单，按单号匹配出库与运单','分列待查出库、待补运单和重复记录，附来源行号'],
        outputExample:'订单 A17 · 有出库凭证，未登记运单，先查交接记录',
        owner:'发货经办人',review:'经办人查验交接凭证后手动更新，禁止自动补发',
        exceptions:'拆包、多运单或退单状态冲突时暂停判断，交经办人查原单',
        dependencies:'订单与出库的对应关系、取消规则及发货截止时间',
        acceptance:'放入已取消、未出库和已出库缺运单各一单，分别排除、列待查和列待补，不生成补发单'
      }:{
        title:'库存账实差异核对',inputs:'同一截止时点的库存台账和实盘表，附款号、色码、尺码和数量',
        steps:['提取款号与规格，统一计量单位','按款号、颜色、尺码匹配两表','列出差异和双方行号，生成复盘清单'],
        outputExample:'款 A 红色 M 码 · 账面 8 件，实盘 7 件，待复盘',
        owner:'库存经办人',review:'经办人复盘并查截止前后出入库单，不自动调账',
        exceptions:'尺码或单位缺失时单列，禁止用近似款号合并',
        dependencies:'盘点截止时间、款号和规格对照表',
        acceptance:'同款两种尺码分别多一件、少一件，输出两条差异，不能抵销'
      })
    }
    if(entry.code==='triage'&&(logistics||hotel)){
      why=hotel?'先核对未接手的投诉，交班时可逐条追溯':'先在历史派单中核对区域和时窗是否匹配'
      Object.assign(plan,{
        title:hotel?'客诉交班漏办核查':'物流派单去向核对',
        inputs:hotel?'脱敏投诉单与交班记录，含单号、受理时间、状态和接手岗位':'脱敏派单记录、线路区域与接单时窗',
        steps:hotel?['提取投诉编号与诉求','对照交班清单识别未接手项','按紧急程度列出待核单号和原文']:['提取订单区域和约定时段','比对线路覆盖区与可接单时窗','列出错派原因和待核线路'],
        outputExample:hotel?'客诉 H07 · 噪声，夜班未签收，待值班经理核对':'订单 D12 · 东区误派西线，待调度核对',
        owner:hotel?'值班经理':'调度员',review:hotel?'经理查交接记录并指派跟进，不自动结案':'调度员核准后人工改派',
        exceptions:hotel?'人身安全事项直接升级人工，不进入普通队列':'跨区或时窗不明时交人工，不自动改派',
        dependencies:hotel?'交班截止时间、升级规则和接手记录':'线路分工和时窗规则',
        acceptance:hotel?'输入已签收和无人接手的两单，只将后者列入漏办待核，不发送回复':'导入区域错误与正常订单各一条，仅标记错派单，原派单不变'
      })
    }
    if (dispatch && entry.code === 'triage') {
      plan.title = '报修分流与补件'
      plan.inputs = '脱敏报修记录，如“办公区需要处理，楼层未填”'
      plan.steps = ['提取报修地点和问题', '核对现场位置与交接状态', '生成待办队列并标记缺项']
      plan.outputExample = '报修单 A · 待补楼层，暂缓派工'
      plan.acceptance = '导入缺少位置的报修单，生成待补项且不自动派工'
      if (approver) {
        plan.owner = approver
        plan.review = approver + '核对现场位置后人工派工'
      }
    }
    const pain = match.test(value('pain')) || (entry.code === 'returns' && /退货/.test(value('pain')) && !/工单|分流|售后/.test(value('pain')))
    const goal = match.test(value('goal'))
    const data = !lacks && (match.test(value('data')) || (entry.code === 'inspect' && /excel|巡店表/i.test(value('data'))))
    const workflow = match.test(value('process'))
    // 明确痛点优先。行业基线考虑资料准备和审批风险，通用方案更依赖流程与资料。
    const score = (entry.code==='missing'&&/漏送/.test(issue)?6:0) + (pain ? 12 : 0) + (goal ? 5 : 0) + (data ? 2 : 0) + (workflow ? 1 : 0)
      - (index % 3) * (group === general ? 0.25 : 2)
    const reason = pain ? '对应当前痛点' : goal ? '符合试点目标' : data ? '可从已提及的资料入手'
      : workflow ? '可嵌入现有流程' : '建议先核实适用性'
    if(approver && !plan.owner.includes(approver)){
      plan.owner=approver
      plan.review=approver+'确认结果后再交经办人处理，不自动执行'
    }
    if(/两人|夫妻|两口子|只有我|就我/.test(value('size'))&&!approver){
      plan.owner='当班经营者'
      plan.review='当班人对照原单，分歧交两人共同核定，不对外发送'
      if(lacks&&entry.code==='search'){
        plan.title='收银发货交接问答'
        plan.inputs='先随手记录三条匿名交接便签，双方核准后使用'
        plan.steps=['标明收款和发货状态','按订单别名查询便签','带出处回答并显示缺项']
        plan.outputExample='样单甲已收款，发货待核，见便签二'
        plan.acceptance='查询没有便签的订单，提示无依据并交当班人核实'
        plan.dependencies='双方认可的便签与使用范围'
      }
    }
    const sources=ids(['business',pain||!goal?'pain':'goal',goal&&'goal',data&&'data',workflow&&'process','limits','approver','budget','deadline','size'].filter(Boolean))
    return { score, plan: {
      ...plan, rankReason: reason + '，' + why + '。',
      sourceTurnIds: sources.slice(),
      dependencies: (lacks?'先手工记录三条脱敏样例，资料补齐前不接系统。':'') + plan.dependencies + '待核实。' + route + '。',
      review: plan.review + (approval && !plan.review.includes('退款') ? '。' + approval : '')
    } }
  }).sort((a,b) => b.score - a.score).slice(0,3).map(row => row.plan)
}
