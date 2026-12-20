# 财报雷达启动说明

这是一个本地运行的财报筛选网页，包含美股亮眼度排名、美股财报日历、A股亮眼度排名和 A股财报日历四个页面。

## 启动

项目建议使用 Node.js 20 或更高版本。ECharts 已作为前端图表库加入并随 `public/vendor/echarts.min.js` 本地提供；如需重新安装依赖，可执行 `pnpm install`。

### 本机常驻（macOS）

安装为 macOS 用户级后台服务，登录后自动启动，进程异常退出时自动重启：

```bash
bash scripts/install-launchd.sh
```

安装后访问 `http://localhost:4173/`。服务日志位于 `~/Library/Logs/Earning-Radar/`。

### 临时启动

```bash
cd /Users/bytedance/Documents/Codex/2026-06-17/Earning-Radar
SEC_USER_AGENT="earnings-radar your@email.com" pnpm start
```

开发时推荐使用 Vite + 后端热更新，前端改动会由 Vite 刷新，后端改动会自动重启 Node 服务：

```bash
pnpm dev
```

`pnpm dev` 的后端热更新会避开正在运行的 AI 分析：平时保存后端文件会自动重启；如果财务分析页正在等待大模型或补证后重分析，重启会延后到分析成功/失败并把进度写回后再执行，避免长请求被热更新切断。确实需要关闭后端监听时，可用 `DEV_SERVER_WATCH=0 pnpm dev`。

默认会启动两个地址：

- 前端开发页：http://localhost:5173/
- 后端 API / 静态兜底：http://localhost:4173/

如果只想启动后端自动重启服务，可以运行：

```bash
pnpm dev:server
```

财务报表页的“AI 分析”默认点击后唤起本机 `codex exec` 做只读分析，不会在页面加载或刷新图表时自动调用。默认超时为 1 小时，Codex 调用会用 `model_reasoning_effort="xhigh"`；如本机 Codex 登录方式支持 fast mode，会同时传入 `service_tier="fast"` 和 `features.fast_mode=true`。推荐复制本地配置文件；`config/ai.local.json` 已被 `.gitignore` 排除，不会上传到 GitHub。

AI 分析会先从 33 类上市公司行业适配器中识别行业和商业模式，再结构化输出主营产品、赚钱方式、未来 2—3 年最重要的新产品/新市场/新技术、核心产品对应的赛道天花板，以及从准备审批到形成有效供给的瓶颈解除周期。未命中专业适配器或缺少公司级证据时会明确降级，不会把行业参考框架当成公司事实。

分析运行期间，页面会每 0.8 秒轮询一次当前进度，展示财务数据、公司资料、联网行业补充、财报证据、首轮模型、逐轮补证和缓存写入的单步耗时与总耗时；成功和失败都会保留本次进度现场。补证步骤会继续拆出搜索公开网页、去重筛选、抓取网页/PDF正文、最慢查询/URL 等细节耗时。财报排雷不再包含在 AI 分析里，页面提供独立“财报排雷”按钮，按 `/minesweeper` 方法论对当前结构化财务数据做快速预检。补证只有抓到新的可靠网页/PDF正文时才会再次调用模型；仅命中搜索摘要时会跳过重复模型分析。

为控制等待时间，默认只执行 1 轮缺口补证，即一次首轮分析加最多一次补证后重分析。需要更深但更慢的分析时，可通过 `FINANCIAL_ANALYSIS_GAP_ROUNDS=2`（最高 5）提高轮数。

```bash
cp config/ai.example.json config/ai.local.json
cp config/analysis-context.example.json config/analysis-context.local.json
```

然后编辑 `config/ai.local.json`：

```json
{
  "analysisProvider": "codex",
  "codex": {
    "command": "codex",
    "model": "",
    "timeoutMs": 3600000,
    "sandbox": "read-only",
    "reasoningEffort": "xhigh",
    "serviceTier": "fast",
    "fastMode": true,
    "configOverrides": {}
  },
  "openai": {
    "apiKey": "",
    "model": "gpt-4.1-mini",
    "baseUrl": "https://api.openai.com/v1",
    "timeoutMs": 60000
  }
}
```

如果要改回 OpenAI API，可把 `analysisProvider` 改成 `openai` 并填写 `openai.apiKey`。环境变量仍可临时覆盖配置文件：

```bash
AI_ANALYSIS_PROVIDER="openai" OPENAI_API_KEY="你的 key" OPENAI_MODEL="gpt-4.1-mini" node server.js
```

如果页面提示 `spawn codex ENOENT`，说明服务进程没有在 `PATH` 中找到 Codex CLI。后端会自动尝试解析常见安装路径；仍失败时，可以把 `config/ai.local.json` 的 `codex.command` 改成绝对路径，例如 macOS 桌面版通常是：

```json
{
  "codex": {
    "command": "/Applications/ChatGPT.app/Contents/Resources/codex"
  }
}
```

`config/analysis-context.local.json` 用来给 AI 分析补充当前经济/货币政策、行业景气天花板、供需约束和单家公司定性判断。该文件也被 `.gitignore` 排除，不会上传 GitHub。没有填写时，系统会提供一个“默认分析框架”，AI 会把宏观和行业结论标成待验证变量；只有你填写了实时政策、行业价格/订单/库存等上下文后，才会升级为更明确的外部结论。

使用 `pnpm start` 或 `pnpm dev:server` 启动后打开：

- 首页排名：http://localhost:4173/
- 财报日历：http://localhost:4173/calendar.html
- A股排名：http://localhost:4173/ashare.html
- A股日历：http://localhost:4173/ashare-calendar.html
- 指数看板：http://localhost:4173/indices.html
- 我的自选：http://localhost:4173/watchlist.html
- 财务分析页会从排名/日历里的“财务分析”按钮进入，例如：http://localhost:4173/financials.html?market=cn&symbol=002384

“我的自选”以项目目录下的 `.data/watchlist.json` 作为持久化主存储，浏览器 `localStorage` 仅作为兼容备份。首次加载新版页面时，如果服务端文件为空，会自动迁移当前浏览器中已有的自选。该文件不会提交到 Git。

指数看板默认选择中证500，并按季度展示 2018 年至今的 TTM 总营收柱状图和总市值折线；可切换年度或点击表格切换指数。上证指数历史按当期上交所 A 股全市场汇总；其他指数在免费历史成分表不可用时，会在页面明确标记为“当前成分篮子回溯”。

如果不设置 `SEC_USER_AGENT`，程序会使用默认值，但正式长期使用时建议换成自己的邮箱，方便符合 SEC EDGAR 的访问规范。

## 数据刷新

- 首页点击“应用设置”会优先读取已有缓存，适合调整分析数量、自定义关键词和现金流选项。
- 首页点击“刷新数据”会重新拉取 SEC 数据并重算最近披露窗口的亮眼度排名；默认窗口是最近 `90` 天，可用 `RANKING_DISCLOSURE_LOOKBACK_DAYS` 调整。如果正式 10-Q/10-K 结构化事实还没进入 SEC frames，会尝试读取窗口内 8-K/6-K 的业绩发布稿 Exhibit 补漏。
- 日历页点击“刷新日历”会重新拉取 Nasdaq 财报日历。
- 美股排名和日历里的股票行情入口默认使用国内页面：东方财富为主链接，并同时提供雪球、新浪备用入口；不再使用 Yahoo Finance 作为股票页，避免大陆网络打不开。
- 日历页公司卡片会显示 Nasdaq 日历返回的市值，并在选中日期后按需加载公司主营业务简介；简介优先来自 Nasdaq company profile，失败时回退到 SEC submissions 的行业分类。公司名会尝试翻译成中文，翻译成功时显示在英文名下方；简介默认折叠，可点击展开/收起，旁边有“翻译”按钮，点击后按单家公司翻译成中文并缓存结果。市值超过 1000 亿美元的公司会在日历格子和当天公司卡片中高亮。
- A股页面使用东方财富公开数据：排名取 `RPT_LICO_FN_CPD` 最近披露窗口内的业绩表现结构化数据，不再限制单一报告期；经营现金流按每家公司实际报告期从 `RPT_DMSK_FN_CASHFLOW` 分组补充，市值/行业取 `RPT_VALUEANALYSIS_DET`，日历按公告日聚合，个股简介取东方财富 F10 公司资料。A股列表会排除 ST / *ST 公司；A股日历中的市值以人民币计，超过 1000 亿元人民币的公司会高亮。A股股票页入口同时提供东方财富和雪球。
- 财务分析页会展示营收、归母净利润、经营现金流、自由现金流、现金余额、预收/合同负债、应收、存货和资产负债率等图表；A股来自东方财富三大财务报表，美股来自 SEC companyfacts XBRL。自由现金流按 `经营现金流 - abs(资本开支)` 计算，现金余额使用期末货币资金/现金及等价物，不把季度现金流机械累加。
- 财务分析页默认按季度展示横坐标。A股利润表/现金流量表原始季报多为年初至报告期末累计口径，页面按同一年相邻报告期差额拆成单季值；资产负债表项目使用报告期末余额。美股季度图表只使用 SEC companyfacts 中带明确季度 frame 的 XBRL 事实，缺失项不强行估算。
- 财务分析页把“大模型分析”和“AI 七项验证”拆成两个按需按钮：大模型分析只运行首轮财务与商业质量分析，不再等待七项验证的缺口补证和模型复核；AI 七项验证会独立执行完整的七项验证、联网补证和复核链。两类结果分别缓存 7 天，刷新图表不会自动调用大模型。财报排雷也由单独按钮运行。也可以在配置中切换为 OpenAI Responses API。
- 如果本地宏观或行业上下文缺失，AI 分析会在调用模型前自动联网补充公开数据：美股宏观优先读取 FRED CSV 指标（联邦基金利率、10年期美债、期限利差、CPI、失业率），行业上下文通过 DuckDuckGo Lite 检索公开网页摘要；A股宏观和行业上下文也会通过公开网页摘要补充。联网补充数据缓存 12 小时，搜索摘要只作为线索，最终结论仍需结合财报和公告原文验证。
- AI 分析会额外展示“资料覆盖”：美股自动尝试读取 SEC 最新 10-Q/10-K/20-F/40-F、招股书/发行文件和 8-K/6-K 主文档，并抽取需求、价格、竞争、客户、产能、现金流等关键词上下文；A股自动尝试匹配东方财富公告中的财报、招股说明书和投资者关系/业绩说明会记录链接。A股 PDF 正文解析暂未接入，若只拿到链接会标为“部分”。
- 首次强制刷新可能需要几十秒到一两分钟，后续会命中本地 `.cache/` 缓存，通常是秒级。
- 研报雷达的 Agent 调研任务会把最新一次任务和最终结果持久化到 `.cache/`；刷新页面或重启服务后，会自动恢复上次计划、进度或结果，不会因为打开页面而重新调用大模型。
- 排名中的单公司分析结果和 8-K/6-K 业绩发布稿解析结果会按披露季度、公司、accession 和当前分析参数长期缓存在 `.cache/` 中；同一批公司已经分析过后，即使第二天再次打开或刷新，也会优先复用缓存，不会每天重新拉取并解析同一份财报。如果同一家公司后来提交了新的 8-K/6-K、10-Q 或 10-K，SEC accession 会变化，缓存 key 也会变化，系统会重新拉取并解析新财报。
- 美股排名会单独显示“今日日历/盘前/已识别当日 SEC 财报/待发布或待 SEC 提交”覆盖数。当天盘前公司尚未被识别时，排名缓存最多复用 15 分钟，并强制刷新这些公司的 SEC submissions；“盘前”按纽约时间计算，公司只在 IR 发布但尚未提交 8-K/6-K 时不会提前用二手数据评分。
- 排名列表会显示每家公司下一次财报日期。美股使用 Nasdaq earnings calendar 按未来日期批量扫描，默认最多查未来 `90` 天，也就是最多 `91` 次日历接口；找到本页所有公司后会按 10 天批次提前停止，每个日期缓存 6 小时。A股使用东方财富 `RPT_PUBLIC_BS_APPOIN` 预约披露表按下一报告期批量查询，一页 500 条；如果下一报告期预约表已经公布，通常约 1-12 次接口，未公布时 1 次返回空并显示“未公布”。这两者都不是每家公司单独请求。

## 首页筛选口径

首页按最近披露窗口排序，默认展示最近 `90` 天内披露且触发亮眼条件的公司。美股先从 SEC EDGAR `frames` 接口读取当前 SEC frame 与去年同期的营收、归母净利润、毛利、经营利润等 XBRL 聚合数据做快速评分；如果最近窗口内的公司不在该 frame 中，会继续用 SEC companyfacts 最新季度数据补齐。最近日历公司通过 8-K/6-K 发布新业绩但正式 10-Q/10-K 尚未进入 frames/companyfacts 时，会读取 Exhibit 99.1 等业绩附件，并用新报告期营收、净利润等指标覆盖旧季度结构化数据后重新评分；该窗口可用 `EARNINGS_RELEASE_LOOKBACK_DAYS` 调整。美股净利口径优先使用归属于母公司/普通股股东的净利润；若缺失才回退到合并口径。

当前实现不调用大模型逐份阅读财报。数值部分优先来自 SEC XBRL 结构化数据，必要时来自 8-K/6-K 业绩发布稿表格解析；文本部分是对 SEC 主文档和业绩附件做关键词/正则匹配。

首页扫描池现在不是纯静态池，而是：

- `config/universe.json` 里的静态股票池。
- 最近披露窗口内已经出现在 Nasdaq 财报日历里的所有公司。

两者会自动合并、去重后再进入 SEC 匹配和财报评分流程。日历接口如果某一天拉取失败，会在首页“覆盖与异常”中列出该日期。

入榜需要同时满足：

- 股票在合并扫描池内，并能匹配到 SEC CIK。
- 在 SEC frames、companyfacts 最新季度数据中至少有营收或归母净利润事实；或者在静态池公司、指定公司、最近日历公司对应的 8-K/6-K 业绩发布稿中解析出营收或归母净利润。
- 触发营收增长、归母净利润增长/扭亏、毛利率改善或经营利润率改善等打分条件，并达到默认亮眼阈值 `30` 分；该阈值可用 `RANKING_MIN_SCORE` 调整。归母净利润扭亏需要同时具备实质性：当前归母净利润不少于 100 万美元，或归母净利率不低于 3%；否则只显示数值，不计入“扭亏”加分。指定公司会强制展示，即使低于阈值也给出评分。
- 最新报告期归母净利润必须大于 0；亏损公司即使因营收增长或文本信号得到较高分，也不进入自动榜单。盈利公司仍必须达到上述亮眼阈值，不会仅因盈利而自动上榜。
- 能在 SEC submissions 中找到最近披露窗口内的 `10-Q`、`10-K`、`20-F`、`40-F`，或带业绩发布稿附件的 `8-K`/`6-K`。

高景气标注来自入围公司财报正文的文本扫描：美股扫描 SEC 主文档，A股扫描东方财富财报 PDF。规则会匹配中英文里的供不应求、行业高景气、需求旺盛、供给偏紧、涨价、新品放量/超预期、客户/市场拓展等表达，并过滤 `unfavorable pricing`、无法转嫁成本上涨、市场风险等负向语境，避免把风险披露误判为景气信号。

## 分析设置

首页可以手动控制：

- `分析候选数`：候选公司会先按日历日期/披露日期排序，再分析指定数量。
- `指定公司`：输入股票代码或公司名称，多个用逗号、分号或换行分隔。匹配到的公司会被强制加入本次榜单，即使不满足亮眼筛选条件也会显示评分；未匹配或本期无财报数据的公司会出现在“覆盖与异常”中。
- `输入不变时复用已分析结果`：同一家公司、同一报告期、同一份财报、同一套自定义规则没有变化时，直接复用上一次单公司分析缓存。
- `纳入经营现金流同比`：启用后会从 SEC XBRL frames 读取 `NetCashProvidedByUsedInOperatingActivities` 等经营现金流概念，并按阈值纳入打分和自定义发现。
- `自定义文本关键词`：每行一条规则，格式可以是 `标签: keyword1, keyword2`，例如：

```text
现金流改善: operating cash flow increased, cash flow from operations increased
AI订单: AI orders, AI backlog, accelerated AI demand
```

首页的“覆盖与异常”面板会列出可能导致遗漏或未入榜的项目，包括：

- SEC frames 接口失败。
- 股票池 ticker 未匹配 CIK。
- SEC frames 无当前期事实。
- 候选超过补全上限。
- 财报链接补全失败。
- 最近披露窗口内财报缺失。
- 文本主文档缺失或文本解析失败。
- 有数据但未触发亮眼条件。

A股排名页复用同一套交互：可以控制展示候选数、指定公司、启用经营现金流同比、输入行业/主题关键词，并在“覆盖与异常”里查看未展示、未触发条件、指定公司未匹配或估值/市值缺失的公司。默认先按报告期倒序排列，不同报告期优先展示较新的报告期，同一报告期内再按综合分倒序排列。A股会在原基本面亮眼分之外，批量读取东方财富最新交易日 `PE_TTM`、`PB_MRQ` 和 `PS_TTM`，按银行、券商、强周期、重资产、芯片设计、存储周期、半导体封测/设备/材料、电子元器件分销、电池材料/设备/系统/零部件、CRO、CDMO、医院/体检等行业模板计算 `-15` 至 `+15` 的当前横向估值修正；入榜门槛仍使用基本面分，避免低估值弱公司仅靠便宜入榜。估值层不再重复奖励已经计入基本面分的收入或利润增速；周期股和宽行业标签的正向修正受限，缺少 NAV、rNPV 或 SOTP 数据的特殊行业和生物技术平台显示低置信度且暂不加减分。当前版本不计算五年历史估值分位。榜单日常刷新仍只批量读取行情估值字段，不新增逐公司 F10 请求；2026-07-15 对前 200 名进行的一次性主营回扫以静态审计映射复用。A股当前使用东方财富结构化数据和公司资料，不调用大模型，也不逐字解析 PDF 财报文本。

## 股票池

静态补充股票池在：

```text
config/universe.json
```

需要固定关注某些公司时，修改里面的 `symbols` 数组后刷新首页即可。即使不在这个文件里，只要公司出现在最近披露窗口的 Nasdaq 财报日历中，也会自动进入首页扫描池。

## 常用命令

```bash
# 启动服务
node server.js

# 检查接口状态
curl http://localhost:4173/api/status

# 读取首页排名数据
curl http://localhost:4173/api/rankings

# 强制刷新首页排名
curl "http://localhost:4173/api/rankings?force=1"

# 读取某个月的财报日历
curl "http://localhost:4173/api/calendar?month=2026-06"

# 读取 A股排名数据
curl "http://localhost:4173/api/ashare-rankings"

# 读取 A股某个月的财报日历
curl "http://localhost:4173/api/ashare-calendar?month=2026-04"
```

## 可选：服务端搜索优先使用 Google Programmable Search

设置 `GOOGLE_SEARCH_API_KEY` 和 `GOOGLE_SEARCH_CX` 后，服务端公开资料搜索会优先调用 Google Programmable Search API，再降级到 DuckDuckGo Lite 和 Bing。即使未配置 Google，Codex/OpenAI 模型分析仍会在关键证据不足时使用模型联网搜索补证。
