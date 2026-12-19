# 知序 · 企业 AI 诊断台

**第 31 题　企业 AI 转型快速诊断**　数命 SPU 社区 · T06

企业负责人说清业务、可用资料和限制，知序给出三项可试的智能体建议。每项展示如何向 AI 提问、怎样核对结果、何时必须由人决定，以及从试用到接入系统的估算。用虚构材料练习即可，不必先购买实施服务。

[一页说明](docs/一页说明.pdf) · [技术说明](docs/前后端技术说明.md) · [部署与项目管理](docs/部署与项目管理.md) · [逐项验收](docs/逐项验收对照.md) · [截图与录屏](docs/截图要求.md)

## 从完整项目启动

先解压整个项目，保留本目录与上一级脚本的相对位置。推荐 Windows、Node.js 24、Python 3.12、Chrome 或 Edge。Node 使用内置 SQLite。PDF 与部分模型输出校验需要 Python，浏览器回归测试另用 PyMuPDF。新环境下进入本目录，在同一终端安装依赖。

```powershell
node --version
python --version
python -m pip install playwright jsonschema pymupdf
python -m playwright install chromium
python -I -c "import playwright, jsonschema"
```

1. 在项目根目录双击 `启动服务.bat`。保留终端窗口，按实际打印的地址访问。默认端口为 3131，端口占用时以终端为准。脚本通过 `server/log.js` 将服务终端输出同步写入本目录 `logs/run-*.log`。在终端按 Ctrl+C 可停止服务。开发时也可在本目录执行 `npm start`，验收日志请使用启动脚本。若使用 Python 虚拟环境，须先激活并从同一个终端启动。部分浏览器测试指定 Chrome 通道，需安装 Chrome。
2. 首次验收可不配密钥。进入「文字诊断」，回答“我们有八家快餐店，巡店后经常漏跟整改”。补充工作流程、可用表格与审批人，核对画像后生成报告。打开「报价明细」核对估算，再点「下载 PDF」并打开文件。首页「设置」可检查服务。
3. 右上角切换浅色和深色。窄屏仅显示主题图标。点首页任一虚构案例可直接查看三项练习，点「返回首页」退出。回放使用本机规则，实际模型报告以页面的来源标识为准。
4. **比赛访谈**请选「更多方式 → 比赛访谈 · 最多十问」或访问 `/omni.html?contest=1`。日常语音在第十问后提醒一次，允许继续对话。说“核对画像”可以更正内容，说“生成报告”则在信息足够时直接生成。

上一级 `双击使用.html` 仅供断网预览。验收数据库、联网模型与后端 PDF 时须使用完整服务。Linux 需先准备 Docker Compose 和已指向服务器的独立域名，设置 `DOMAIN` 后在本目录执行 `bash deploy/start.sh`。实际发布地址、视频、启动日志及对应版本见根目录的交付索引。

## 三家虚构企业怎样试用

| 企业 | 先拿什么给 AI | 人员如何验收 |
| --- | --- | --- |
| 星禾餐饮 | 两行对同一冷柜的不同描述 | 督导对照原行号，确认疑似重复和缺图。整改人未知时不能代填 |
| 恒拓精密 | 内网中的匿名询价短句 | 工艺工程师核对规格原文。“公差照旧”要标为待确认，不能自行定价 |
| 云帆跨境 | 德语查件邮件，明确表示不退款 | 客服逐句核对否定语义，主管确认分组，不允许发出回复或发起退款 |

复制练习指令和虚构材料，到企业批准的 AI 工具试用。参考输出用于核对含义，不要求逐字相同。案例中的报价对应开发和接入工作，模型调用、算力、商业授权和第三方接口费用另询。原始样例见 [三份报告和对应访谈记录](delivery/examples/)。

## 模型来源、引用与配置

下表列出本项目采用的模型标识与上游说明。产品名称与接口归相应供应商所有。本项目自行实现访谈流程、案例、证据关联、校验、报价与版式。引用模型通过 API 或本机运行环境使用，仓库不附模型权重、个人音色素材或有效密钥。

| 用途 | 来源与模型 | 本项目的调用位置 |
| --- | --- | --- |
| 实时语音问答、转写 | 阿里云百炼 [Qwen-Omni-Realtime](https://help.aliyun.com/zh/model-studio/realtime)，默认 `qwen3.8-omni-flash-realtime` | `server/llm/omni.js` 协商北京地域会话，`web/omni.js` 使用 WebRTC 传输音频 |
| 文字访谈与结构化提取 | DeepSeek 官方 [调用说明](https://api-docs.deepseek.com/zh-cn/)，默认 `deepseek-flash` | `server/llm/index.js`、`server/llm/live.js`，仅在配置、授权与内容检查允许时请求 |
| 深度报告与试点排序 | DeepSeek 官方 [模型及价格](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)，`deepseek-v4-pro` | `server/llm/live.js`。向官方接口提交经筛选的画像和三项任务，报价由本机重算 |
| 可选本机语音 | [OpenAI Whisper](https://github.com/openai/whisper) 初始权重，经 [faster-whisper](https://github.com/SYSTRAN/faster-whisper) 运行，默认 `medium`；人声检测用 [Silero VAD](https://github.com/snakers4/silero-vad)，合成用 [GPT-SoVITS](https://github.com/RVC-Boss/GPT-SoVITS) | `server/voice/`。单独配置本机依赖、模型和获授权的参考音频；主通话及文字样例均不依赖这些组件 |

- **千问**　在百炼北京地域确认模型权限与额度，按[官方说明获取 API Key](https://help.aliyun.com/zh/model-studio/get-api-key/)。在上一级运行 `配置千问语音.cmd`，填写同一业务空间 ID 和密钥。也可从进程环境传入 `DASHSCOPE_WORKSPACE_ID`、`DASHSCOPE_API_KEY`。切换模型用 `SAIG_OMNI_MODEL`，可选值见 `server/llm/omni.js`。页面配置就绪仅表示已有配置，接通才验证实际权限。
- **DeepSeek**　在本目录运行 `配置模型.cmd`，重启服务。Windows 配置工具按当前用户使用 DPAPI 加密保存密钥。其他环境可按 `.env.example` 在本目录创建 `.env.local`，设置 `LLM_BASE_URL=https://api.deepseek.com`、`LLM_MODEL=deepseek-flash` 和 `LLM_API_KEY`。若改用兼容服务，请核对供应商的数据处理方式和实际模型；官方深度模型选择逻辑不套用于其他域名。
- **费用与降级**　启用云端会发生调用费用。官方深度模型在特定超时或格式错误后可能关闭思考重试一次，两轮均可能计费。未配置、限制外发或结果未通过校验时，报告注明本机处理来源。千问无法建连时可选文字访谈。
- **组件引用**　后端采用 [Node.js](https://nodejs.org/)、[SQLite](https://sqlite.org/)，打印与测试使用 [Playwright](https://playwright.dev/python/)、[PyMuPDF](https://pymupdf.readthedocs.io/)，结构检查使用 [jsonschema](https://python-jsonschema.readthedocs.io/)。部署、二次分发和商用前请分别核对上游许可。

## 数据与授权

- 默认文字入口在本机处理。需要云端时先在设置中启用。选择语音诊断前请取得在场人员同意。点击即同意录制双方声音、由百炼处理音频和转写，在生成报告时按配置处理画像。浏览器仍需麦克风权限，远程页面需 HTTPS。不得外发的内容从一开始就使用本机文字入口。
- 说“停止录音”可继续聊天，录音保存在当前浏览器、当前站点的 IndexedDB。暂停、换麦克风或重连会分段保存。首页「通话录音」提供回听、下载、删除。共用浏览器可能看到同一站点的录音。重要片段请及时下载。换端口、换浏览器或清理站点数据会影响访问。
- 「改用本机」停止后续云端分析；已发送的数据无法收回。语音中明确说“撤回授权”会结束分析并丢弃本次录音。录音和后端会话分别管理。
- `database/empty.sqlite` 是空库，`database/schema.sql` 定义表结构。服务创建 `database/runtime/diagnosis.sqlite`，可用 `SAIG_DB_PATH` 改为持久卷上的文件。有效会话可跨重启读取，闲置四小时过期。浏览器的最近诊断列表仅在原标签页有效。不要将运行库、录音、密钥、用户资料或含机密的日志提交到 Git。

## 复核路径

在本目录运行以下检查。语音脚本使用合成音轨，不能替代实际现场听感验证。带 `--live` 的联调会使用真实 API，需要另行准备密钥和额度。

```powershell
node --test tests/core.test.js tests/line.test.js server/interview/cloud.test.js tests/sources.test.js
node --test tests/persistence.test.js
python -B tests/offline.py
python -B tests/omni.py
node tests/omni_dialogue.mjs
```

[五分钟演示稿](delivery/demo/五分钟演示稿.md) · [自动化计时](delivery/demo/timings.json) · [复测记录](delivery/复测记录.md)。二维码、免提接待和真实来电测试是独立辅助入口；均不作为主流程成功的证据。请勿在未获得授权的情况下接听、拨打或录制真实电话。
