// One-time audit of the ranking top 200 against Eastmoney F10 main-business
// descriptions on 2026-07-15. These overrides avoid adding per-company F10
// requests to the normal ranking refresh path. Keep only classifications whose
// dominant business is clear from the disclosed business description.
const AUDITED_TEMPLATE_OVERRIDES = {
  // Electronic component distributors
  "300975": "distributor", // 商络电子
  "300184": "distributor", // 力源信息
  "300475": "distributor", // 香农芯创

  // Semiconductor design / fabless
  "300613": "semiconductorDesign", // 富瀚微
  "301536": "semiconductorDesign", // 星宸科技
  "688536": "semiconductorDesign", // 思瑞浦
  "688256": "semiconductorDesign", // 寒武纪
  "688045": "semiconductorDesign", // 必易微
  "688498": "semiconductorDesign", // 源杰科技
  "688795": "semiconductorDesign", // 摩尔线程
  "002049": "semiconductorDesign", // 紫光国微
  "688368": "semiconductorDesign", // 晶丰明源
  "688653": "semiconductorDesign", // 康希通信

  // Memory cycle: products/modules are exposed to memory price and inventory cycles
  "688766": "memoryCycle", // 普冉股份
  "688416": "memoryCycle", // 恒烁股份
  "688110": "memoryCycle", // 东芯股份
  "301308": "memoryCycle", // 江波龙
  "001309": "memoryCycle", // 德明利
  "688525": "memoryCycle", // 佰维存储
  "603316": "memoryCycle", // 诚邦股份

  // Semiconductor materials
  "688530": "semiconductorMaterials", // 欧莱新材
  "300706": "semiconductorMaterials", // 阿石创
  "605358": "semiconductorMaterials", // 立昂微
  "688535": "semiconductorMaterials", // 华海诚科
  "300236": "semiconductorMaterials", // 上海新阳

  // Semiconductor packaging / testing services
  "688372": "semiconductorPackaging", // 伟测科技
  "002156": "semiconductorPackaging", // 通富微电
  "688699": "semiconductorPackaging", // 明微电子
  "688216": "semiconductorPackaging", // 气派科技

  // Semiconductor production and test equipment hidden in broad equipment sectors
  "688809": "semiconductorEquipment", // 强一股份
  "688072": "semiconductorEquipment", // 拓荆科技
  "688630": "semiconductorEquipment", // 芯碁微装
  "688808": "semiconductorEquipment", // 联讯仪器

  // Battery materials
  "301358": "batteryMaterials", // 湖南裕能
  "300769": "batteryMaterials", // 德方纳米
  "920809": "batteryMaterials", // 安达科技
  "688778": "batteryMaterials", // 厦钨新能
  "300890": "batteryMaterials", // 翔丰华
  "688275": "batteryMaterials", // 万润新能
  "300073": "batteryMaterials", // 当升科技
  "688779": "batteryMaterials", // 五矿新能
  "688353": "batteryMaterials", // 华盛锂电
  "688148": "batteryMaterials", // 芳源股份
  "301487": "batteryMaterials", // 盟固利
  "688733": "batteryMaterials", // 壹石通
  "301511": "batteryMaterials", // 德福科技

  // Battery manufacturing equipment
  "300457": "batteryEquipment", // 赢合科技
  "688155": "batteryEquipment", // 先惠技术
  "301662": "batteryEquipment", // 宏工科技

  // Battery cells, packs and energy-storage systems
  "688063": "batterySystems", // 派能科技
  "002074": "batterySystems", // 国轩高科
  "000049": "batterySystems", // 德赛电池

  // Battery structural components and mixed powertrain components
  "300953": "batteryComponents", // 震裕科技
  "301210": "batteryComponents", // 金杨精密
  "300432": "batteryComponents", // 富临精工

  // Optical modules have a different growth/capex profile from generic communication equipment
  "300308": "opticalCommunication", // 中际旭创
  "300502": "opticalCommunication", // 新易盛
  "600487": "assetHeavy" // 亨通光电
};

Object.assign(AUDITED_TEMPLATE_OVERRIDES, {
  // Clinical-stage innovative drugs need pipeline rNPV/SOTP rather than snapshot PE/PS
  "688266": "special", // 泽璟制药
  "688221": "special", // 前沿生物
  "688321": "special", // 微芯生物
  "688197": "special", // 首药控股

  // Energy-storage systems hidden in a broad power-equipment sector
  "688411": "batterySystems", // 海博思创

  // Medical-services audit: split CRO, CDMO and platform/pipeline economics
  "603127": "croServices", // 昭衍新药：临床前 CRO
  "300404": "croServices", // 博济医药：全流程 CRO，含部分 CDMO
  "301201": "cdmoServices", // 诚达药业：CDMO + 原料药
  "688796": "biotechPlatform" // 百奥赛图：模式动物 + 药物发现平台 + 管线授权
});

function auditedTemplateOverride(symbol = "") {
  return AUDITED_TEMPLATE_OVERRIDES[String(symbol || "").slice(0, 6)] || "";
}

module.exports = {
  AUDITED_TEMPLATE_OVERRIDES,
  auditedTemplateOverride
};
