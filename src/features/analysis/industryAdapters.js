const BUSINESS_MODELS = {
  volumePrice: { label: "销量 × 单价", formula: "收入 = 销量 × 平均售价；利润取决于单位毛利、产能利用率和费用率。" },
  spread: { label: "产能 × 利用率 × 价差", formula: "利润 = 有效产量 ×（产品价格 - 原料与能源成本）- 固定成本。" },
  equipmentService: { label: "设备＋服务", formula: "收入 = 设备出货 × 单价 + 存量装机服务/备件收入。" },
  installedConsumables: { label: "装机＋耗材复购", formula: "收入 = 新增装机收入 + 存量装机 × 单机耗材用量 × 耗材价格。" },
  subscription: { label: "订阅制", formula: "收入 = 付费客户数 × 客单价；增长取决于新增客户、续费、提价和交叉销售。" },
  platformTakeRate: { label: "平台抽佣", formula: "收入 = 平台交易额 × 货币化率；利润取决于履约、获客和补贴成本。" },
  advertising: { label: "流量广告", formula: "收入 = 流量/展示量 × 广告加载率 × 单位广告价格。" },
  project: { label: "项目制", formula: "收入 = 在手项目 × 确认进度；利润取决于中标质量、执行周期、回款和成本控制。" },
  licenseUtility: { label: "牌照/特许经营", formula: "收入 = 获准服务规模 × 监管或合同定价；回报受资本投入和监管约束。" },
  netInterest: { label: "利差＋手续费", formula: "收入 = 生息资产 × 净息差 + 手续费；利润还受信用成本和资本约束。" },
  insurance: { label: "承保＋投资", formula: "利润 = 保费 - 赔付与费用 + 投资收益；价值取决于新业务价值和偿付能力。" },
  drugSalesLicensing: { label: "药品销售＋授权", formula: "收入 = 患者数 × 渗透率 × 疗程价格 + 首付款/里程碑/销售分成。" },
  rentAsset: { label: "租金与资产运营", formula: "收入 = 可出租面积/资产规模 × 出租率 × 租金；价值取决于资本成本和资产周转。" },
  resourceReserve: { label: "资源储量变现", formula: "利润 = 产销量 ×（商品价格 - 现金成本）- 资本开支与税费。" },
  serviceCapacity: { label: "服务能力变现", formula: "收入 = 可服务能力 × 利用率 × 客单价；扩张受人才、牌照、场地和复制效率约束。" }
};

function adapter(key, label, patterns, config) {
  return {
    key,
    label,
    patterns,
    subIndustries: config.subIndustries || [],
    businessModelKeys: config.businessModelKeys || ["volumePrice"],
    productFocus: config.productFocus,
    catalystFocus: config.catalystFocus,
    ceilingMethod: config.ceilingMethod,
    bottleneckMethod: config.bottleneckMethod,
    expansionCycle: config.expansionCycle,
    keyMetrics: config.keyMetrics || [],
    evidencePriorities: config.evidencePriorities || [],
    redFlags: config.redFlags || []
  };
}

const INDUSTRY_ADAPTERS = [
  adapter("banking", "银行", [/银行|\bbanks?\b|banking|commercial bank|regional bank/i], {
    subIndustries: ["国有行", "股份行", "城商行", "农商行"], businessModelKeys: ["netInterest"],
    productFocus: "识别贷款、债券投资、同业、财富管理和银行卡等收入来源，拆分净利息与非息收入。",
    catalystFocus: "重点寻找资产投放、存款成本、财富管理、区域扩张和数字化带来的可验证利润增量。",
    ceilingMethod: "用可投放生息资产、净息差、非息收入率、信用成本和资本充足率测算盈利空间。",
    bottleneckMethod: "把供给瓶颈解释为资本充足率、稳定负债、信贷额度、监管和风险承受能力，而非工厂产能。",
    expansionCycle: "资本补充/负债准备 → 监管及内部额度 → 资产投放 → 收益形成 → 资产质量观察；必须给出各阶段和总周期。",
    keyMetrics: ["净息差", "不良率", "拨备覆盖率", "核心一级资本充足率", "存款成本"],
    evidencePriorities: ["年度报告业务分部", "资本充足率报告", "业绩说明会", "监管披露"], redFlags: ["规模增长但净息差和资产质量同步恶化", "资本约束被忽略"]
  }),
  adapter("insurance", "保险", [/保险|insurance|life insurer|property.*casualty|reinsurance/i], {
    subIndustries: ["寿险", "财险", "再保险", "保险经纪"], businessModelKeys: ["insurance"],
    productFocus: "识别寿险/财险产品、渠道、保费结构、承保利润和投资收益来源。",
    catalystFocus: "重点寻找新业务价值、产品结构、代理人产能、银保渠道和投资收益改善。",
    ceilingMethod: "用可覆盖人口/资产、保费深度、件均保费、新业务价值率和市场份额测算空间。",
    bottleneckMethod: "关注偿付能力、代理人和渠道产能、产品审批、久期匹配和再保险能力。",
    expansionCycle: "产品设计审批 → 渠道/代理人培训 → 获客承保 → 新业务价值形成 → 续期和赔付观察。",
    keyMetrics: ["新业务价值", "综合成本率", "内含价值", "偿付能力", "续期率"], evidencePriorities: ["偿付能力报告", "年度报告", "精算假设", "业绩说明会"], redFlags: ["依赖一次性投资收益", "保费增长但新业务价值下降"]
  }),
  adapter("capitalMarkets", "券商/资管/多元金融", [/证券|券商|brokerage|asset management|investment bank|资管|期货/i], {
    subIndustries: ["证券", "资产管理", "期货", "交易所", "多元金融"], businessModelKeys: ["licenseUtility", "serviceCapacity"],
    productFocus: "拆分经纪、投行、资管、自营、利息和交易基础设施收入。", catalystFocus: "寻找市场份额、产品创新、国际化、并购和资本效率提升。",
    ceilingMethod: "用交易额、融资规模、可管理资产、费率、资本金和市场份额测算。", bottleneckMethod: "关注净资本、牌照、项目储备、投研销售能力和市场活跃度。",
    expansionCycle: "资本/牌照准备 → 团队和项目储备 → 审核发行或产品募资 → 收入确认；区分周期行情与结构性份额。", keyMetrics: ["AUM", "经纪份额", "投行储备", "ROE", "净资本"], evidencePriorities: ["年度报告分部", "监管排名", "产品/项目公告"], redFlags: ["自营收益掩盖主业", "高杠杆和期限错配"]
  }),
  adapter("realEstate", "房地产/物业", [/房地产|地产|real estate|property developer|property management|REIT/i], {
    subIndustries: ["住宅开发", "商业地产", "产业园", "物业管理", "REITs"], businessModelKeys: ["project", "rentAsset", "serviceCapacity"],
    productFocus: "拆分开发销售、持有物业租金、物业服务和资产管理。", catalystFocus: "关注可售货值、去化、租金、城市更新、轻资产输出和融资修复。",
    ceilingMethod: "开发业务用可售货值×去化率×毛利率；运营业务用面积×出租率×租金和资本化率。", bottleneckMethod: "关注土地、融资、预售/规划许可、施工、去化、交付和运营爬坡。",
    expansionCycle: "拿地/获取资产 → 规划审批 → 建设 → 预售/招商 → 交付或稳定运营；给出项目级周期。", keyMetrics: ["销售额", "去化率", "净负债率", "出租率", "经营现金流"], evidencePriorities: ["项目公告", "销售月报", "债务披露", "租赁运营数据"], redFlags: ["预收下降且存货上升", "表外负债和回款恶化"]
  }),
  adapter("construction", "建筑/基建/工程服务", [/建筑|基建|工程|construction|engineering|infrastructure|EPC/i], {
    subIndustries: ["房建", "基建", "专业工程", "设计咨询"], businessModelKeys: ["project"],
    productFocus: "识别工程类型、区域、客户、合同模式和运营类资产。", catalystFocus: "关注新签订单、重大项目、海外市场、技术资质和回款改善。",
    ceilingMethod: "用目标区域资本开支×可承接份额×订单转化率和项目毛利率测算。", bottleneckMethod: "关注资质、资金、施工资源、审批、项目融资、工期和回款。",
    expansionCycle: "中标 → 融资/开工条件 → 施工 → 验收 → 收入及现金回收；不能把订单额直接当当期收入。", keyMetrics: ["新签订单", "在手订单", "合同资产", "应收", "经营现金流"], evidencePriorities: ["中标公告", "年度报告订单表", "政府项目批复"], redFlags: ["订单增长但现金流恶化", "低毛利垫资扩张"]
  }),
  adapter("fossilEnergy", "石油/天然气/煤炭", [/石油|天然气|煤炭|oil|gas producer|coal|lng|upstream energy/i], {
    subIndustries: ["油气开采", "油服", "炼化", "煤炭", "LNG"], businessModelKeys: ["resourceReserve", "spread", "equipmentService"],
    productFocus: "识别储量、产量、资源品种、成本曲线和油服/炼化收入。", catalystFocus: "关注新储量、新矿井/油田、产量爬坡、成本下降和价格机制。",
    ceilingMethod: "用可采储量、年产量、实现价格、现金成本、税费和资源寿命测算。", bottleneckMethod: "关注勘探成功率、许可、基础设施、矿井/油田建设、运输和安全环保。",
    expansionCycle: "勘探/资源确认 → 许可 → 建设 → 试生产 → 稳产；油服和炼化需另按设备/装置周期。", keyMetrics: ["储量", "产量", "实现价格", "单位现金成本", "储量寿命"], evidencePriorities: ["储量报告", "产量公告", "项目环评/核准", "资本开支计划"], redFlags: ["高价格被外推为永续", "扩产忽略资源品位和成本"]
  }),
  adapter("utilities", "电力/公用事业/新能源运营", [/电力|公用事业|utility|power generation|renewable operator|燃气运营|水电|核电/i], {
    subIndustries: ["火电", "水电", "核电", "风光运营", "燃气运营"], businessModelKeys: ["licenseUtility", "rentAsset"],
    productFocus: "识别装机结构、利用小时、电价机制、售电/供气范围和特许经营权。", catalystFocus: "关注新增装机、利用小时、电价、燃料成本和市场化交易。",
    ceilingMethod: "收入 = 装机容量×利用小时×上网电价；利润再扣燃料、折旧、财务成本。", bottleneckMethod: "关注项目核准、并网、消纳、设备交付、燃料供应和资本金。",
    expansionCycle: "核准 → 融资 → 建设 → 并网/试运 → 利用率爬坡；按电源类型分别给周期。", keyMetrics: ["装机容量", "利用小时", "电价", "燃料成本", "资本开支"], evidencePriorities: ["装机及发电量公告", "项目核准", "电价政策"], redFlags: ["只看装机不看消纳", "高负债扩张侵蚀回报"]
  }),
  adapter("metalsMining", "有色/钢铁/矿业", [/有色|钢铁|矿业|采矿|mining|metal|steel|copper|gold|lithium|铝|铜|黄金|锂/i], {
    subIndustries: ["贵金属", "工业金属", "能源金属", "钢铁", "加工材"], businessModelKeys: ["resourceReserve", "spread", "volumePrice"],
    productFocus: "拆分矿山资源、冶炼和加工产品，识别品位、权益产量与成本曲线。", catalystFocus: "关注新矿投产、扩产、品位变化、回收率、加工费和产品结构升级。",
    ceilingMethod: "资源端用权益储量×可采率和产量；冶炼加工用有效产能×价差/加工费。", bottleneckMethod: "关注矿权、许可、基础设施、采选冶建设、品位、回收率和能源。",
    expansionCycle: "勘探/矿权 → 可研许可 → 建设 → 试产 → 达产；冶炼扩产与矿山开发必须分开。", keyMetrics: ["权益储量", "品位", "产量", "现金成本", "加工费"], evidencePriorities: ["储量/可研报告", "环评批复", "产量公告", "资本开支"], redFlags: ["把资源量当可采储量", "忽略周期价格和新供给"]
  }),
  adapter("basicChemicals", "基础化工", [/基础化工|化学原料|chemical|petrochemical|fertilizer|农药|化肥|氯碱|炼化/i], {
    subIndustries: ["石化", "化肥", "农药", "氯碱", "大宗化学品"], businessModelKeys: ["spread", "volumePrice"],
    productFocus: "识别主要化学品、产能、工艺路线、原料和下游，拆分产品价差贡献。", catalystFocus: "关注新装置、技改、原料一体化、出口和供给出清。",
    ceilingMethod: "用下游需求×单耗×产品价格测市场，用公司有效产能×开工率×单吨价差测利润。", bottleneckMethod: "关注环评能评安评、园区指标、长周期设备、试生产、良率/收率和客户认证。",
    expansionCycle: "审批 → 土建与设备 → 联动试车 → 试生产 → 稳定达产；同时统计同行同期扩产。", keyMetrics: ["有效产能", "开工率", "单吨价差", "库存", "在建工程"], evidencePriorities: ["环评/能评", "项目公告", "行业开工率和价格", "年报产品产销"], redFlags: ["只看公司扩产不看行业供给", "价格上涨来自原料而非产品议价"]
  }),
  adapter("advancedMaterials", "新材料/精细化工", [/新材料|精细化工|特种化学|electronic material|specialty chemical|高分子|光刻胶|膜材料|碳纤维/i], {
    subIndustries: ["电子材料", "高性能材料", "膜材料", "特种化学品"], businessModelKeys: ["volumePrice", "spread"],
    productFocus: "识别具体牌号、纯度、客户认证、进口替代位置和收入贡献，不能只写材料大类。", catalystFocus: "关注送样、验证、小批量、批量供货、扩品类和头部客户导入。",
    ceilingMethod: "用终端产量×单位用量×材料价格测市场，再按可认证客户和份额测SAM。", bottleneckMethod: "关注配方工艺、量产稳定性、客户认证、专用设备、环保许可和原料纯度。",
    expansionCycle: "研发/送样 → 客户验证 → 产线建设 → 试生产 → 稳定批量；产能建成不等于认证完成。", keyMetrics: ["高端产品收入占比", "客户认证阶段", "有效产能", "良率", "毛利率"], evidencePriorities: ["公司公告/问答", "环评", "客户认证披露", "专利与产品手册"], redFlags: ["概念映射但无批量收入", "普通产能冒充高端产能"]
  }),
  adapter("machinery", "机械设备/工业自动化", [/机械|工业自动化|机器人|专用设备|通用设备|robot|machinery|industrial equipment|automation|machine tool|仪器仪表/i], {
    subIndustries: ["通用设备", "专用设备", "工业自动化", "机器人", "仪器仪表"], businessModelKeys: ["equipmentService", "project"],
    productFocus: "识别具体设备、下游工序、单机价值量、装机量、服务/备件和客户结构。", catalystFocus: "关注新品验证、头部客户订单、国产替代、出海和服务收入。",
    ceilingMethod: "用下游资本开支或新增产线×单线设备价值量×公司份额测算。", bottleneckMethod: "关注核心零部件、研发、客户验证、生产交付、安装调试和售后能力。",
    expansionCycle: "设计/验证 → 备料制造 → 客户验收 → 产能和服务网络爬坡；区分订单与收入确认。", keyMetrics: ["在手订单", "合同负债", "交付周期", "服务收入", "客户验证"], evidencePriorities: ["订单公告", "调研纪要", "产品手册", "下游资本开支"], redFlags: ["订单不可取消性不明", "低价竞争和应收扩张"]
  }),
  adapter("powerEquipment", "电力设备/光伏/风电/储能", [/电力设备|光伏|风电|储能|电池|solar|wind power|energy storage|inverter|变压器/i], {
    subIndustries: ["光伏", "风电", "储能", "电网设备", "电池"], businessModelKeys: ["volumePrice", "equipmentService", "spread"],
    productFocus: "识别组件/逆变器/风机/电池/电网设备及各环节产能、价格和海外收入。", catalystFocus: "关注技术迭代、海外认证、订单、产能出清和电网资本开支。",
    ceilingMethod: "用新增装机×单位价值量×环节份额测市场，必须扣除降价和技术路线切换。", bottleneckMethod: "关注电网接入、许可、核心材料、设备交付、海外认证和全行业扩产。",
    expansionCycle: "产品认证/项目许可 → 产线或项目建设 → 调试并网 → 良率/利用率爬坡；制造与运营分开。", keyMetrics: ["出货量", "单位盈利", "产能利用率", "在手订单", "海外占比"], evidencePriorities: ["招标/订单", "项目核准", "行业装机", "产能公告"], redFlags: ["供给增速快于需求", "技术迭代造成旧产能减值"]
  }),
  adapter("automotive", "汽车/零部件/动力电池", [/汽车|整车|零部件|automotive|vehicle|auto parts|动力电池|乘用车|商用车/i], {
    subIndustries: ["整车", "汽车零部件", "动力电池", "智能驾驶"], businessModelKeys: ["volumePrice", "equipmentService"],
    productFocus: "识别车型或零部件、单车价值量、定点客户、平台生命周期和售后收入。", catalystFocus: "关注新车型、新定点、量产节点、单车价值提升、出海和智能化渗透。",
    ceilingMethod: "整车用销量×ASP；零部件用终端销量×单车价值量×配套率×份额。", bottleneckMethod: "关注车型认证、客户定点、模具/产线、供应链、良率和整车放量。",
    expansionCycle: "定点 → 开发验证 → PPAP/量产批准 → 产线建设 → 车型爬坡；名义定点不等于收入。", keyMetrics: ["销量", "ASP", "单车价值量", "定点生命周期", "产能利用率"], evidencePriorities: ["定点/量产公告", "车型销量", "客户认证", "产能项目"], redFlags: ["定点金额按全生命周期一次计入", "客户集中和降价年降"]
  }),
  adapter("semiconductor", "半导体", [/半导体|芯片|晶圆|存储|dram|nand|hbm|semiconductor|foundry|chip|wafer|封测/i], {
    subIndustries: ["晶圆制造", "存储芯片", "芯片设计", "设备", "材料", "封测", "模组"], businessModelKeys: ["volumePrice", "spread", "equipmentService"],
    productFocus: "先识别公司处于设计、制造、设备、材料、封测或模组哪一环，再列核心芯片/晶圆/设备及收入来源。", catalystFocus: "关注制程/产品代际、客户验证、量产、价格周期、国产替代和AI等新需求。",
    ceilingMethod: "按终端出货×芯片含量/容量×ASP测市场；制造端用晶圆量×单价，设备材料用资本开支×环节价值量。", bottleneckMethod: "关注洁净室、设备交期、工艺调试、良率、客户认证和先进封装；区分绿地新厂、填设备和技术迁移。",
    expansionCycle: "厂房/洁净室 → 设备交付安装 → 工艺调试 → 良率爬坡 → 客户认证；必须分别给名义投产和有效供给周期。对存储晶圆绿地新厂可把24—36个月作为待联网核验的研究起始假设，填设备、技术迁移和先进封装扩产必须另算，不得把该区间冒充公司确认节点。", keyMetrics: ["晶圆投片/出货", "ASP", "良率", "产能利用率", "库存天数", "资本开支"], evidencePriorities: ["财报/电话会", "环评与项目公告", "设备交付", "行业价格/库存"], redFlags: ["把位元增长等同晶圆产能增长", "在建厂房直接当有效产能"]
  }),
  adapter("electronics", "电子元器件/消费电子/面板", [/电子元件|消费电子|面板|显示|pcb|printed circuit|connector|display|oled|lcd|optical/i], {
    subIndustries: ["PCB", "被动元件", "连接器", "光学", "面板", "消费电子零部件"], businessModelKeys: ["volumePrice", "spread"],
    productFocus: "识别具体器件、规格代际、单机价值量、核心客户和产线世代。", catalystFocus: "关注新品周期、客户份额、高端产品渗透、汽车/AI新应用和产线认证。",
    ceilingMethod: "用终端出货×单机用量×单位价值量×公司份额测算，区分存量替换和新增应用。", bottleneckMethod: "关注客户认证、精密制造、材料、良率、设备和产线代际。",
    expansionCycle: "客户项目导入 → 产线/设备 → 试产 → 良率 → 批量供货；面板等重资产环节另算厂房周期。", keyMetrics: ["单机价值量", "客户份额", "高端收入占比", "良率", "利用率"], evidencePriorities: ["产品/客户公告", "调研纪要", "终端出货", "产线项目"], redFlags: ["新应用概念没有收入", "客户集中和价格年降"]
  }),
  adapter("telecom", "通信设备/运营商", [/通信|电信|运营商|telecom|network equipment|wireless|fiber optic|光模块/i], {
    subIndustries: ["运营商", "通信设备", "光通信", "专网"], businessModelKeys: ["licenseUtility", "equipmentService", "volumePrice"],
    productFocus: "识别连接服务、网络设备、光模块/光纤、政企云和增值业务。", catalystFocus: "关注代际升级、流量增长、AI网络、海外订单和ARPU变化。",
    ceilingMethod: "运营商用用户×ARPU；设备用网络资本开支×环节价值量×份额。", bottleneckMethod: "关注频谱/牌照、资本开支、芯片与光器件、客户认证、网络建设和交付。",
    expansionCycle: "标准/牌照 → 招标 → 设备制造 → 部署验收 → 流量/用户爬坡。", keyMetrics: ["ARPU", "用户数", "资本开支", "订单", "端口/速率结构"], evidencePriorities: ["运营数据", "招标结果", "资本开支指引", "产品认证"], redFlags: ["运营商压价", "单一代际投资高峰被外推"]
  }),
  adapter("computingHardware", "计算机硬件/服务器/数据中心", [/服务器|数据中心|计算机硬件|server|data center|datacenter|computer hardware|storage system|算力/i], {
    subIndustries: ["服务器", "存储系统", "数据中心", "边缘计算"], businessModelKeys: ["equipmentService", "rentAsset", "volumePrice"],
    productFocus: "识别服务器/存储/机柜/算力租赁产品、配置、单机价值和服务收入。", catalystFocus: "关注AI算力新品、客户订单、上架率、液冷/高速互连和海外市场。",
    ceilingMethod: "硬件用出货×ASP；数据中心用可用MW/机柜×上架率×单价，避免把总规划容量当收入。", bottleneckMethod: "关注芯片、供电、土地、并网、冷却、建设、客户交付和上架率。",
    expansionCycle: "资源/电力指标 → 建设 → 设备到位 → 验收 → 客户上架/利用率爬坡；算力与机房口径分开。", keyMetrics: ["出货/机柜/MW", "ASP", "在手订单", "上架率", "资本开支"], evidencePriorities: ["订单/交付", "能评/项目备案", "客户资本开支", "运营数据"], redFlags: ["把规划算力当已投产", "高资本开支但利用率不足"]
  }),
  adapter("software", "软件/云计算/网络安全", [/软件|云计算|网络安全|software|saas|cloud|cybersecurity|database|enterprise application/i], {
    subIndustries: ["企业软件", "SaaS", "云服务", "网络安全", "数据库"], businessModelKeys: ["subscription", "project"],
    productFocus: "识别订阅、许可证、实施、云资源和服务收入，区分ARR与一次性项目。", catalystFocus: "关注AI产品商业化、新模块、提价、客户扩张、续费和渠道。",
    ceilingMethod: "用目标客户数×渗透率×ARPU测SAM，并用续费、净收入留存和毛利验证质量。", bottleneckMethod: "关注产品研发、销售周期、实施交付、算力成本、渠道和客户预算。",
    expansionCycle: "产品开发 → 试点 → 采购/部署 → 验收 → 续费扩容；区分签约、ARR和收入确认。", keyMetrics: ["ARR", "续费率", "净收入留存", "ARPU", "销售费用率"], evidencePriorities: ["年度报告收入类型", "客户案例", "产品发布", "合同负债"], redFlags: ["项目制收入冒充SaaS", "高增长依赖资本化研发或应收"]
  }),
  adapter("internetMedia", "互联网平台/游戏/广告/媒体", [/互联网|平台|游戏|广告|媒体|internet|platform|gaming|advertising|social media|marketplace/i], {
    subIndustries: ["电商平台", "本地生活", "游戏", "广告", "内容媒体"], businessModelKeys: ["platformTakeRate", "advertising", "subscription"],
    productFocus: "识别交易抽佣、广告、游戏流水、会员和云/增值业务。", catalystFocus: "关注新产品、用户增长、货币化率、出海、内容供给和成本效率。",
    ceilingMethod: "平台用GMV×货币化率；广告用流量×加载率×eCPM；游戏用用户×付费率×ARPPU。", bottleneckMethod: "关注流量、内容/商家供给、监管、获客成本、算力和履约能力。",
    expansionCycle: "产品上线 → 获客/供给冷启动 → 留存 → 货币化 → 利润爬坡；不能只看下载或GMV。", keyMetrics: ["MAU", "留存率", "GMV", "货币化率", "ARPU"], evidencePriorities: ["运营指标", "产品公告", "监管文件", "分部收入"], redFlags: ["补贴驱动虚假增长", "用户增长但变现和留存恶化"]
  }),
  adapter("aerospaceDefense", "航空航天/国防军工", [/航空|航天|军工|defense|aerospace|satellite|导弹|卫星|军品/i], {
    subIndustries: ["航空装备", "航天装备", "卫星", "军工电子", "船舶"], businessModelKeys: ["project", "equipmentService"],
    productFocus: "识别型号、分系统、配套层级、军民品和维修保障收入。", catalystFocus: "关注定型、批产、订单、交付节奏、国产替代和民用拓展。",
    ceilingMethod: "用型号列装数量×单套价值量×配套份额和保障周期测算，严格区分规划与订单。", bottleneckMethod: "关注定型审批、军工资质、产线、关键材料、测试验收和预算节奏。",
    expansionCycle: "研制 → 定型 → 采购订单 → 扩产 → 验收交付；型号周期通常长且披露有限，必须标证据边界。", keyMetrics: ["合同负债", "在手订单", "交付", "研发阶段", "配套价值量"], evidencePriorities: ["公告/年报", "采购与定型公开信息", "项目环评", "分部数据"], redFlags: ["概念配套无订单", "保密被当作高增长证据"]
  }),
  adapter("transportLogistics", "交通运输/港口/航运/物流", [/交通运输|物流|港口|航运|航空公司|快递|transport|logistics|shipping|airline|railway|port/i], {
    subIndustries: ["航空", "航运", "港口", "铁路公路", "快递物流"], businessModelKeys: ["serviceCapacity", "licenseUtility", "rentAsset"],
    productFocus: "识别运力类型、航线/网络、吞吐量、客货结构和增值服务。", catalystFocus: "关注运价、客座/装载率、网络扩张、并购和自动化效率。",
    ceilingMethod: "收入 = 有效运力×利用率×单位运价；同时测网络密度和区域份额。", bottleneckMethod: "关注船舶/飞机/车辆交付、牌照航权、港口泊位、人员和网络建设。",
    expansionCycle: "资产订购/许可 → 交付 → 网络部署 → 利用率爬坡；区分即期运价和长期合同。", keyMetrics: ["有效运力", "利用率", "单位运价", "吞吐量", "单位成本"], evidencePriorities: ["月度运营数据", "订单/交付", "运价指数", "资本开支"], redFlags: ["高运价刺激集中扩产", "资产负债率和租赁负债被忽略"]
  }),
  adapter("environmental", "环保/水务/固废", [/环保|水务|固废|污水|environmental|water utility|waste management|recycling/i], {
    subIndustries: ["水务", "固废", "大气治理", "资源回收"], businessModelKeys: ["licenseUtility", "project", "serviceCapacity"],
    productFocus: "识别特许经营运营、工程、设备和资源回收收入。", catalystFocus: "关注新项目投运、处理费调整、资源价格、区域复制和回款。",
    ceilingMethod: "运营业务用处理能力×利用率×处理费；工程业务用订单×转化率。", bottleneckMethod: "关注特许权、环评、融资、建设、试运营、垃圾/水量供给和地方财政回款。",
    expansionCycle: "中标/特许 → 审批融资 → 建设 → 试运营 → 稳定处理量和回款。", keyMetrics: ["处理能力", "利用率", "处理费", "应收", "自由现金流"], evidencePriorities: ["特许协议", "项目投运公告", "价格政策", "回款披露"], redFlags: ["会计利润增长但现金流长期不足", "低利用率项目扩张"]
  }),
  adapter("agriculture", "农林牧渔", [/农业|养殖|种业|饲料|林业|渔业|agriculture|farming|livestock|seed|feed/i], {
    subIndustries: ["种业", "养殖", "饲料", "水产", "林业"], businessModelKeys: ["volumePrice", "spread"],
    productFocus: "识别品种、出栏/销量、产能、土地/种源和上下游一体化。", catalystFocus: "关注新品种、产能出清、成本下降、疫病改善和渠道扩张。",
    ceilingMethod: "用终端消费×渗透/替代×价格和公司可复制产能测算，加入生物周期。", bottleneckMethod: "关注育种、土地、繁育周期、疫病、饲料、环保和渠道。",
    expansionCycle: "种源/繁育 → 养殖/种植 → 出栏/收获 → 渠道；按生物生长周期给有效供给时间。", keyMetrics: ["出栏/销量", "单位成本", "存栏", "成活率", "产品价格"], evidencePriorities: ["月度经营数据", "种业审定", "产能/存栏", "行业价格"], redFlags: ["高价格期扩产导致反转", "生物资产和疫病风险"]
  }),
  adapter("foodBeverage", "食品饮料", [/食品|饮料|白酒|啤酒|乳制品|food|beverage|liquor|dairy|snack/i], {
    subIndustries: ["白酒", "啤酒", "乳品", "调味品", "休闲食品"], businessModelKeys: ["volumePrice"],
    productFocus: "识别核心品牌、品类、渠道、价格带和区域，拆分销量与提价。", catalystFocus: "关注新品、渠道扩张、价格带升级、全国化和库存去化。",
    ceilingMethod: "用目标消费人群×频次×客单价×渠道渗透测市场，并校验品牌份额上限。", bottleneckMethod: "关注品牌、渠道、经销商库存、产能/陈化周期、原料和食品安全。",
    expansionCycle: "产品开发/品牌培育 → 渠道铺货 → 消费者复购；酒类等需另计陈化和基酒周期。", keyMetrics: ["销量", "吨价/ASP", "渠道库存", "经销商数量", "毛利率"], evidencePriorities: ["产销披露", "渠道调研", "新品公告", "库存数据"], redFlags: ["压货形成收入", "提价但终端动销恶化"]
  }),
  adapter("homeDurables", "家电/家居/耐用消费品", [/家电|家居|家具|消费耐用品|appliance|home furnishing|furniture|consumer durable/i], {
    subIndustries: ["白电", "厨电", "小家电", "家居", "照明"], businessModelKeys: ["volumePrice", "equipmentService"],
    productFocus: "识别品类、品牌、渠道、ASP、安装和售后服务。", catalystFocus: "关注新品类、智能化、出海、渠道变化、换新和份额提升。",
    ceilingMethod: "用家庭/住房存量×保有率×更新周期×ASP测市场，区分新增与替换。", bottleneckMethod: "关注品牌渠道、产能、核心零件、安装服务、地产交付和库存。",
    expansionCycle: "新品研发 → 渠道导入 → 产能备货 → 动销和复购；不以渠道出货代替终端需求。", keyMetrics: ["销量", "ASP", "渠道库存", "海外占比", "市场份额"], evidencePriorities: ["零售/出货数据", "新品发布", "渠道库存", "产能"], redFlags: ["渠道压货", "地产周期和价格战"]
  }),
  adapter("personalGoods", "纺织服装/化妆品/个人护理", [/纺织|服装|化妆品|个人护理|apparel|textile|cosmetic|personal care|beauty/i], {
    subIndustries: ["服装品牌", "纺织制造", "化妆品", "个护"], businessModelKeys: ["volumePrice"],
    productFocus: "识别品牌/代工、品类、渠道、SKU、客群和复购。", catalystFocus: "关注新品爆款、品牌升级、渠道结构、出海和代工客户份额。",
    ceilingMethod: "用目标人群×购买频次×客单价×品牌份额测算，代工则用客户销量×供应份额。", bottleneckMethod: "关注品牌心智、营销效率、渠道、配方/产能、客户认证和库存。",
    expansionCycle: "研发设计 → 备案/客户确认 → 生产铺货 → 动销复购；区分营销拉动和可持续复购。", keyMetrics: ["同店/GMV", "复购率", "ASP", "库存周转", "销售费用率"], evidencePriorities: ["品牌/渠道数据", "新品备案", "客户订单", "库存"], redFlags: ["营销费用换增长", "存货和退货率上升"]
  }),
  adapter("retail", "零售/电商/本地生活", [/零售|电商|商超|百货|便利店|retail|e-commerce|commerce|local service/i], {
    subIndustries: ["商超", "百货", "专业零售", "电商", "本地生活"], businessModelKeys: ["volumePrice", "platformTakeRate", "rentAsset"],
    productFocus: "识别自营商品、平台佣金、门店、即时零售和会员收入。", catalystFocus: "关注同店、新店模型、品类、供应链、即时零售和货币化率。",
    ceilingMethod: "自营用门店/用户×频次×客单价；平台用GMV×货币化率。", bottleneckMethod: "关注选址、供应链、仓配、流量、履约、牌照和单店盈亏平衡。",
    expansionCycle: "选址/供给 → 开店/平台冷启动 → 获客 → 成熟店/复购；必须给单店或区域爬坡周期。", keyMetrics: ["同店增长", "门店数", "坪效", "GMV", "履约成本"], evidencePriorities: ["运营月报", "门店数据", "用户/GMV", "供应链披露"], redFlags: ["开店增长但同店和现金流下降", "GMV不等于收入"]
  }),
  adapter("leisureEducation", "酒店/旅游/餐饮/教育", [/酒店|旅游|餐饮|教育|hotel|travel|restaurant|education|school|leisure/i], {
    subIndustries: ["酒店", "景区", "旅行服务", "餐饮", "教育服务"], businessModelKeys: ["serviceCapacity", "licenseUtility", "subscription"],
    productFocus: "识别门店/客房/景区/课程、直营与加盟、客单和服务容量。", catalystFocus: "关注新店、新课程、加盟扩张、入住/翻台、提价和异地复制。",
    ceilingMethod: "用可服务容量×利用率×客单价和可复制网点测算，教育需考虑监管和续费。", bottleneckMethod: "关注牌照、选址、教师/员工、品牌、加盟管理、建设和成熟爬坡。",
    expansionCycle: "许可选址 → 建设招聘 → 开业招生/获客 → 成熟利用率；输出单店/单校成熟周期。", keyMetrics: ["门店/客房/学员", "利用率", "客单价", "同店", "成熟周期"], evidencePriorities: ["运营数据", "门店/校区公告", "监管政策", "单店模型"], redFlags: ["预付资金风险", "扩张导致同店和服务质量下降"]
  }),
  adapter("innovativePharma", "创新药/生物科技", [/创新药|生物科技|biotech|biotechnology|clinical stage|创新生物药|抗体|细胞治疗|基因治疗/i], {
    subIndustries: ["小分子创新药", "抗体", "细胞/基因治疗", "疫苗", "核药"], businessModelKeys: ["drugSalesLicensing"],
    productFocus: "逐个识别已上市药物和核心管线、适应症、权益区域、自营销售与BD授权收入。", catalystFocus: "按临床读出、申报、获批、医保、放量和海外授权排序未来2—3年最重要催化剂。",
    ceilingMethod: "患者数×诊断率×可治疗率×渗透率×疗程价格，并扣除竞品、专利期和权益分成。", bottleneckMethod: "关注入组、临床成功率、监管审批、产能、医保/商保、医院准入和医生教育。",
    expansionCycle: "临床 → 数据读出 → 申报审批 → 支付/医院准入 → 商业化爬坡；生产扩产不能替代审批周期。", keyMetrics: ["临床阶段", "入组/数据读出", "患者数", "疗程价格", "现金跑道"], evidencePriorities: ["临床注册与论文", "监管审批", "公司公告", "医保/指南"], redFlags: ["BD首付款当持续收入", "海外授权与海外获批混淆", "管线成功率未折现"]
  }),
  adapter("pharma", "仿制药/中药/原料药", [/制药|医药制造|仿制药|中药|原料药|pharmaceutical|generic drug|traditional chinese medicine|api manufacturer/i], {
    subIndustries: ["仿制药", "中药", "原料药", "制剂", "医药商业"], businessModelKeys: ["drugSalesLicensing", "volumePrice", "spread"],
    productFocus: "识别核心品种、剂型、集采/院外渠道、原料药与制剂收入。", catalystFocus: "关注新品获批、一致性评价、集采份额、原料药价格、院外渠道和出海。",
    ceilingMethod: "用患者/用量×价格×份额，原料药用全球需求×供应份额和价差。", bottleneckMethod: "关注注册审批、GMP、原料、产能、集采、医院渠道和客户认证。",
    expansionCycle: "注册/评价 → 生产线验证 → 获批/集采 → 渠道准入 → 放量；原料药另计客户审计认证。", keyMetrics: ["核心品种收入", "中标份额", "价格", "产能利用率", "销售费用率"], evidencePriorities: ["药监审批", "集采结果", "年报品种", "GMP/客户认证"], redFlags: ["集采降价未纳入", "单品和渠道依赖"]
  }),
  adapter("medicalDevices", "医疗器械", [/医疗器械|medical device|diagnostic|IVD|implant|影像设备|体外诊断|耗材/i], {
    subIndustries: ["医疗设备", "高值耗材", "IVD", "家用器械"], businessModelKeys: ["installedConsumables", "equipmentService", "volumePrice"],
    productFocus: "识别设备、耗材、试剂、装机量、注册证、医院覆盖和售后收入。", catalystFocus: "关注注册获批、医院准入、装机、耗材复购、集采替代和出海认证。",
    ceilingMethod: "设备用医院/科室×装机率×单价；耗材用存量装机×使用频次×单价。", bottleneckMethod: "关注注册审批、临床验证、医院准入、医生学习、生产质量和售后网络。",
    expansionCycle: "研发临床 → 注册 → 产线验证 → 医院准入/装机 → 使用和耗材复购爬坡。", keyMetrics: ["注册证", "装机量", "耗材复购", "医院覆盖", "集采价格"], evidencePriorities: ["药监注册", "招采/集采", "装机披露", "产品手册"], redFlags: ["注册证当作商业化成功", "设备铺货无耗材复购"]
  }),
  adapter("healthcareServices", "医疗服务", [/医疗服务|医院|诊所|眼科|口腔|medical service|hospital|clinic|healthcare provider/i], {
    subIndustries: ["综合/专科医院", "诊所", "体检", "药店", "互联网医疗"], businessModelKeys: ["serviceCapacity", "licenseUtility"],
    productFocus: "识别科室、院区/门店、医生、床位、医保与自费、客单和服务项目。", catalystFocus: "关注新院区、新科室、医生团队、同店增长、异地复制和医保准入。",
    ceilingMethod: "收入 = 医生/床位/门店服务能力×利用率×客单价；测单院成熟利润和复制数量。", bottleneckMethod: "关注牌照、医生培养、选址、床位、医保、品牌和新院区成熟期。",
    expansionCycle: "牌照/选址 → 建设招聘 → 开业获客 → 利用率提升 → 成熟院区；必须输出成熟周期。", keyMetrics: ["院区/床位/医生", "利用率", "客单价", "同店", "新院亏损"], evidencePriorities: ["运营数据", "牌照/院区公告", "医保政策", "单院模型"], redFlags: ["并购扩张掩盖同店下滑", "医疗质量和商誉风险"]
  }),
  adapter("lifeScienceServices", "CXO/生命科学工具", [/CXO|CRO|CDMO|CMO|生命科学工具|life science tool|contract research|contract development|clinical research/i], {
    subIndustries: ["CRO", "CDMO", "临床服务", "科研试剂/仪器"], businessModelKeys: ["serviceCapacity", "equipmentService", "volumePrice"],
    productFocus: "识别发现、临床、生产服务或科研工具，拆分项目、产能、客户和区域。", catalystFocus: "关注在手订单、项目阶段迁移、新产能利用、海外客户和新品工具。",
    ceilingMethod: "服务用全球研发支出×外包率×环节份额；工具用实验室数量×使用频次×单价。", bottleneckMethod: "关注科学人才、质量体系、监管检查、产能、客户管线进展和地缘限制。",
    expansionCycle: "客户项目获取 → 技术转移/验证 → 执行 → 里程碑/商业化生产；产能投产需客户项目爬坡。", keyMetrics: ["在手订单", "订单转化", "产能利用率", "客户集中", "项目阶段"], evidencePriorities: ["订单和项目披露", "监管检查", "客户管线", "资本开支"], redFlags: ["订单取消和生物科技融资下滑", "产能扩张早于客户需求"]
  })
];

const FALLBACK_ADAPTER = adapter("general", "通用行业", [], {
  subIndustries: ["尚未命中专业适配器"], businessModelKeys: ["volumePrice", "serviceCapacity"],
  productFocus: "从年报业务分部和主营描述识别具体产品/服务、客户、收入结构和利润来源。",
  catalystFocus: "比较新品、新市场、新技术和重大客户，按未来2—3年潜在收入、确定性和时间排序。",
  ceilingMethod: "定义最窄可验证市场，用需求量×单位价值×可实现份额测公司收入和利润空间。",
  bottleneckMethod: "识别限制增长的产能、人才、牌照、技术、渠道或需求，并拆解瓶颈解除阶段。",
  expansionCycle: "按准备/审批、建设/开发、验证/准入、爬坡四段输出有效供给释放周期，不得套用固定年限。",
  keyMetrics: ["主营收入", "毛利率", "市场份额", "订单/客户", "有效供给能力"],
  evidencePriorities: ["年报业务分部", "公司公告", "投资者关系材料", "行业原始数据"], redFlags: ["行业分类不确定", "只有概念没有收入或客户证据"]
});

function normalizeText(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function adapterSearchText(financials = {}, profile = {}) {
  return [
    profile.sector,
    profile.industry,
    profile.businessDescription,
    financials.name,
    financials.symbol
  ].map(normalizeText).filter(Boolean).join(" | ");
}

function patternScore(pattern, text) {
  if (pattern instanceof RegExp) return pattern.test(text) ? 3 : 0;
  return text.toLowerCase().includes(String(pattern).toLowerCase()) ? 2 : 0;
}

function inferIndustryAdapter(financials = {}, profile = {}) {
  const text = adapterSearchText(financials, profile);
  const primaryIndustryText = [profile.sector, profile.industry].map(normalizeText).filter(Boolean).join(" | ");
  const ranked = INDUSTRY_ADAPTERS.map((item, index) => ({
    item,
    index,
    score:
      item.patterns.reduce((sum, pattern) => sum + patternScore(pattern, primaryIndustryText) * 10, 0) +
      item.patterns.reduce((sum, pattern) => sum + patternScore(pattern, text), 0)
  })).filter((entry) => entry.score > 0).sort((a, b) => b.score - a.score || a.index - b.index);
  const match = ranked[0];
  return {
    ...(match?.item || FALLBACK_ADAPTER),
    confidence: match ? (match.score >= 12 ? "high" : "medium") : "low",
    matchedText: text.slice(0, 520),
    fallback: !match
  };
}

function businessModelsForAdapter(industryAdapter = FALLBACK_ADAPTER) {
  return (industryAdapter.businessModelKeys || []).map((key) => ({
    key,
    ...(BUSINESS_MODELS[key] || { label: key, formula: "需要根据主营业务进一步识别。" })
  }));
}

function buildIndustryResearchPlan(financials = {}, profile = {}) {
  const industryAdapter = inferIndustryAdapter(financials, profile);
  return {
    version: 1,
    classification: {
      adapterKey: industryAdapter.key,
      primaryIndustry: industryAdapter.label,
      subIndustries: industryAdapter.subIndustries,
      confidence: industryAdapter.confidence,
      fallback: industryAdapter.fallback,
      sourceSector: normalizeText(profile.sector),
      sourceIndustry: normalizeText(profile.industry),
      matchedText: industryAdapter.matchedText
    },
    businessModels: businessModelsForAdapter(industryAdapter),
    productFocus: industryAdapter.productFocus,
    catalystFocus: industryAdapter.catalystFocus,
    ceilingMethod: industryAdapter.ceilingMethod,
    bottleneckMethod: industryAdapter.bottleneckMethod,
    expansionCycle: industryAdapter.expansionCycle,
    keyMetrics: industryAdapter.keyMetrics,
    evidencePriorities: industryAdapter.evidencePriorities,
    redFlags: industryAdapter.redFlags,
    researchInstructions: [
      "先识别公司真正的主营产品/服务、收入结构和赚钱方式，再做新品、天花板和供需判断。",
      "新产品/新市场/新技术只选未来2—3年最重要的一项，并说明商业化阶段、收入路径和失败条件。",
      "赛道天花板必须围绕公司核心产品定义最窄可验证市场，给出TAM/SAM、渗透率、份额和收入/利润公式。",
      "供需瓶颈必须输出准备/审批、建设/开发、验证/准入、爬坡到有效供给的周期；名义投产不等于有效供给。",
      "行业适配器提供的是研究问题和参考框架，不是公司事实；具体结论仍须引用公司或行业证据。"
    ]
  };
}

module.exports = {
  BUSINESS_MODELS,
  INDUSTRY_ADAPTERS,
  FALLBACK_ADAPTER,
  inferIndustryAdapter,
  businessModelsForAdapter,
  buildIndustryResearchPlan
};
