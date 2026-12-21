import type { Item } from '@/db/types';

export type IconMatchKind = 'exact' | 'keyword' | 'category' | 'fallback';

export interface IconMatchResult {
  icon: string;
  match: IconMatchKind;
}

interface IconRule {
  match: string[];
  icon: string;
}

/** 通用預設圖示（分類與名稱皆無對應時使用） */
export const FALLBACK_ICON = 'package';

/**
 * 中文關鍵字 → Fluent Emoji Flat SVG 檔名（位於 public/icons/fluent/<icon>.svg）
 * 比對時會依關鍵字長度由長到短排序，避免短字誤吃到長詞（例如「雞」吃到「雞蛋」）。
 */
export const ITEM_ICON_RULES: IconRule[] = [
  // ── 食材：蔬菜 ──
  { match: ['高麗菜', '包心菜', '甘藍'], icon: 'leafy-green' },
  { match: ['大白菜', '白菜', '青江菜', '空心菜', '菠菜', '地瓜葉', '小松菜', '油菜', '紅莧菜', '芥藍', '龍鬚菜', '水蓮', '豆芽菜', '梅干菜', '蔬菜', '青菜', '生菜', '美生菜', '大陸妹', 'A菜'], icon: 'leafy-green' },
  { match: ['洋蔥', '紅蔥頭', '油蔥酥'], icon: 'onion' },
  { match: ['青蔥', '蔥', '韭菜花', '韭黃', '九層塔', '香菜', '羅勒', '巴西里', '迷迭香', '薄荷', '蒔蘿', '義大利香料', '海帶芽', '海帶', '昆布', '紫菜', '海苔'], icon: 'herb' },
  { match: ['玉米筍', '玉米'], icon: 'ear-of-corn' },
  { match: ['菇類綜合包', '香菇', '杏鮑菇', '金針菇', '鴻喜菇', '雪白菇', '木耳', '秀珍菇', '菇'], icon: 'mushroom' },
  { match: ['馬鈴薯', '洋芋', '山藥', '蓮藕'], icon: 'potato' },
  { match: ['薯餅'], icon: 'french-fries' },
  { match: ['地瓜', '番薯', '蕃薯', '芋頭'], icon: 'sweet-potato' },
  { match: ['紅蘿蔔', '胡蘿蔔', '白蘿蔔', '甜菜根', '蘿蔔', '牛蒡'], icon: 'carrot' },
  { match: ['番茄', '蕃茄', '小番茄', '聖女番茄'], icon: 'tomato' },
  { match: ['小黃瓜', '大黃瓜', '黃瓜', '絲瓜', '櫛瓜', '冬瓜', '苦瓜', '青木瓜'], icon: 'cucumber' },
  { match: ['茄子'], icon: 'eggplant' },
  { match: ['甜椒', '青椒', '彩椒', '紅椒', '黃椒'], icon: 'bell-pepper' },
  { match: ['剝皮辣椒', '辣椒', '朝天椒'], icon: 'hot-pepper' },
  { match: ['蒜頭', '大蒜', '蒜末', '蒜'], icon: 'garlic' },
  { match: ['老薑', '嫩薑', '薑片', '薑'], icon: 'ginger-root' },
  { match: ['四季豆', '豌豆', '毛豆', '甜豆', '長豆', '秋葵', '蘆筍'], icon: 'pea-pod' },
  { match: ['花椰菜', '青花菜'], icon: 'broccoli' },
  { match: ['芹菜', '西洋芹', '酪梨', '沙拉'], icon: 'green-salad' },
  { match: ['南瓜', '栗子南瓜'], icon: 'pot-of-food' },

  // ── 食材：水果 ──
  { match: ['香蕉'], icon: 'banana' },
  { match: ['檸檬', '萊姆'], icon: 'lemon' },
  { match: ['柳橙汁', '柳橙', '橘子', '金桔'], icon: 'tangerine' },
  { match: ['蘋果', '青蘋果', '草莓', '鳳梨'], icon: 'green-apple' },

  // ── 食材：肉類 ──
  { match: ['火鍋肉片', '烤肉醃肉片', '五花肉', '牛五花肉片', '牛五花', '牛肉塊', '牛肉片', '牛肉', '羊肉片', '豬絞肉', '豬里肌', '豬肉片', '豬肉', '豬大腸', '肉片', '牛排', '里肌'], icon: 'cut-of-meat' },
  { match: ['豬排骨', '排骨', '豬腳', '肋排'], icon: 'meat-on-bone' },
  { match: ['培根', '火腿片', '火腿', '午餐肉', '臘肉'], icon: 'bacon' },
  { match: ['香腸', '德式香腸', '熱狗'], icon: 'hot-dog' },
  { match: ['去骨雞腿排', '雞腿排', '雞腿塊', '雞腿', '雞翅', '雞胸肉', '雞胸', '雞絞肉', '全雞', '雞肉'], icon: 'poultry-leg' },
  { match: ['貢丸', '肉丸', '魚丸', '甜不辣', '火鍋料綜合包', '火鍋料'], icon: 'fish-cake-with-swirl' },
  { match: ['黑輪', '蒟蒻', '關東煮'], icon: 'oden' },
  { match: ['肉鬆', '魚鬆', '豬血糕'], icon: 'takeout-box' },

  // ── 食材：海鮮 ──
  { match: ['白蝦', '草蝦', '蝦仁', '蝦子', '蝦'], icon: 'shrimp' },
  { match: ['鮭魚片', '鮭魚', '鯖魚片', '鯖魚', '鯛魚片', '鯛魚', '鱈魚', '魚片', '魚'], icon: 'fish' },
  { match: ['透抽', '花枝', '小卷', '魷魚', '軟絲', '中卷'], icon: 'squid' },
  { match: ['蛤蜊', '蜆', '牡蠣', '鮮蚵', '蚵仔', '干貝'], icon: 'oyster' },
  { match: ['鮪魚罐頭', '玉米罐頭', '焗豆', '罐頭'], icon: 'canned-food' },

  // ── 食材：蛋奶豆製品 ──
  { match: ['雞蛋', '鴨蛋', '皮蛋', '鹹蛋', '蛋'], icon: 'egg' },
  { match: ['鮮奶', '牛奶', '保久乳', '鮮奶油', '酸奶', '希臘優格', '優格'], icon: 'glass-of-milk' },
  { match: ['奶油', '無鹽奶油', '有鹽奶油'], icon: 'butter' },
  { match: ['起司片', '菲達起司', '帕尼爾起司', '起司', '乳酪', '帕瑪森'], icon: 'cheese-wedge' },
  { match: ['板豆腐', '嫩豆腐', '臭豆腐', '豆腐', '豆干', '豆乾', '豆皮', '豆包', '豆漿', '鷹嘴豆', '扁豆', '黑豆', '紅豆', '綠豆', '黃豆', '紅豆泥'], icon: 'beans' },

  // ── 食材：主食 ──
  { match: ['吐司', '厚片吐司', '麵包', '貝果', '饅頭', '包子', '麵粉', '酵母粉'], icon: 'bread' },
  { match: ['可頌'], icon: 'croissant' },
  { match: ['白米', '糙米', '紫米', '糯米', '白飯', '米'], icon: 'cooked-rice' },
  { match: ['蘿蔔糕', '年糕', '湯圓', '粉圓'], icon: 'cooked-rice' },
  { match: ['烏龍麵', '泡麵', '油麵', '拉麵', '冬粉', '米粉', '河粉', '蕎麥麵', '麵線', '麵條', '關廟麵'], icon: 'steaming-bowl' },
  { match: ['義大利麵番茄醬'], icon: 'tomato' },
  { match: ['義大利麵', '通心粉', '筆管麵'], icon: 'spaghetti' },
  { match: ['蔥抓餅', '蛋餅皮', '抓餅', '皮塔餅', '墨西哥餅皮', '印度烤餅', '餅皮', '春捲皮', '蔥油餅'], icon: 'flatbread' },
  { match: ['燕麥片', '燕麥', '麥片', '穀片', '庫斯庫斯'], icon: 'bowl-with-spoon' },
  { match: ['鍋貼', '水餃', '煎餃', '餃子', '餛飩', '小籠包'], icon: 'dumpling' },

  // ── 食材：調味料 ──
  { match: ['鹽與胡椒', '白胡椒粉', '黑胡椒', '五香粉', '肉桂粉', '孜然粉', '薑黃粉', '紅椒粉', '印度綜合香料', '花椒', '太白粉', '地瓜粉', '玉米粉', '樹薯粉', '泡打粉', '杏仁粉', '白芝麻', '芝麻', '黑糖', '冬瓜糖磚', '砂糖', '二砂', '冰糖', '糖', '鹽', '胡椒'], icon: 'salt' },
  { match: ['咖哩塊', '咖哩粉', '咖哩'], icon: 'curry-rice' },
  { match: ['火鍋湯底', '湯底', '高湯', '泡菜', '韓式泡菜', '味噌', '壽喜燒醬'], icon: 'pot-of-food' },
  { match: ['番茄醬'], icon: 'tomato' },
  { match: ['玉米濃湯粉', '濃湯粉'], icon: 'canned-food' },
  { match: ['蜂蜜', '楓糖'], icon: 'honey-pot' },
  { match: ['橄欖油', '橄欖'], icon: 'olive' },
  { match: ['柴魚片', '柴魚'], icon: 'fish-cake-with-swirl' },
  { match: ['豆瓣醬', '辣豆瓣醬', '豆豉'], icon: 'beans' },
  { match: ['烤肉醬', '沙茶醬', '甜麵醬', '韓式辣醬', '花生醬', '花生', '中東芝麻醬', '醬油膏', '醬油', '蠔油', '味醂', '烏醋', '白醋', '米酒', '美乃滋', '香油', '沙拉油', '胡麻醬', '醋'], icon: 'jar' },

  // ── 食材：飲品 ──
  { match: ['椰奶'], icon: 'coconut' },
  { match: ['濾掛咖啡', '咖啡豆', '咖啡粉', '咖啡', '可可粉', '熱可可'], icon: 'hot-beverage' },
  { match: ['紅茶包', '綠茶包', '茶包', '烏龍茶', '茶葉'], icon: 'teacup-without-handle' },
  { match: ['礦泉水', '氣泡水', '葡萄汁', '愛玉', '飲用水', '開水'], icon: 'tumbler-glass' },

  // ── 食材：零食點心、冷凍、日用 ──
  { match: ['棉花糖', '軟糖', '糖果'], icon: 'candy' },
  { match: ['巧克力塊', '巧克力'], icon: 'chocolate-bar' },
  { match: ['蘇打餅乾', '餅乾'], icon: 'cookie' },
  { match: ['冰塊'], icon: 'ice' },
  { match: ['鋁箔紙', '烘焙紙', '保鮮膜', '廚房紙巾', '衛生紙', '濕紙巾'], icon: 'roll-of-paper' },
  { match: ['垃圾袋'], icon: 'wastebasket' },

  // ── 露營 ──
  { match: ['雙人帳篷', '四人帳篷', '單人帳篷', '帳篷', '天幕與營柱組', '天幕', '營柱', '地布'], icon: 'tent' },
  { match: ['羽絨睡袋', '化纖睡袋', '睡袋', '充氣睡墊', '睡墊', '枕頭', '毛毯'], icon: 'bed' },
  { match: ['折疊露營椅', '露營椅', '月亮椅', '折疊鋁捲桌', '露營桌', '蛋捲桌'], icon: 'chair' },
  { match: ['蜘蛛爐', '卡式爐', '爐頭', '焚火台', '烤肉架'], icon: 'fire' },
  { match: ['露營套鍋組', '套鍋', '煮鍋', '平底鍋', '煎鍋', '水壺', '湯鍋', '鍋'], icon: 'cooking' },
  { match: ['充電營燈', '營燈', '頭燈', '手電筒', '燈條'], icon: 'flashlight' },
  { match: ['行動電源', 'PD 快充行動電源', '相機備用電池', '備用電池', '電池', '充電器'], icon: 'battery' },
  { match: ['防風防水外套', '雨衣', '羽絨衣', '外套', '保暖衣', '衝鋒衣'], icon: 'coat' },
  { match: ['營槌與營釘袋', '營槌', '營釘', '鐵鎚', '槌子'], icon: 'hammer' },
  { match: ['高山瓦斯罐', '卡式瓦斯罐', '瓦斯罐', '瓦斯', '燃料'], icon: 'fuel-pump' },
  { match: ['簡易急救包', '急救包', '醫藥包', 'OK繃', '繃帶'], icon: 'adhesive-bandage' },

  // ── 攝影 / 錄影 ──
  { match: ['全片幅無反相機', '無反相機', '單眼相機', '相機機身', '相機'], icon: 'camera' },
  { match: ['閃光燈', '機頂閃'], icon: 'camera-with-flash' },
  { match: ['標準變焦鏡頭', '大光圈定焦鏡', '變焦鏡頭', '定焦鏡', '望遠鏡頭', '廣角鏡頭', '鏡頭'], icon: 'magnifying-glass' },
  { match: ['無線領夾式麥克風組', '無線麥克風', '領夾式麥克風'], icon: 'microphone' },
  { match: ['機頂指向性麥克風', '指向性麥克風', '麥克風'], icon: 'studio-microphone' },
  { match: ['攜帶型雙色溫補光燈', '補光燈', '攝影燈', '柔光箱'], icon: 'light-bulb' },
  { match: ['碳纖維旅行腳架', '旅行腳架', '三腳架', '腳架', '三軸手持穩定器', '穩定器', '雲台'], icon: 'video-camera' },
  { match: ['高速 SDXC 記憶卡', 'SDXC', 'SD卡', '記憶卡', 'CFexpress', '讀卡機'], icon: 'floppy-disk' },
  { match: ['可調式減光鏡 VND', '可調式減光鏡', '減光鏡', '偏光鏡', '保護鏡', '濾鏡'], icon: 'sunglasses' },
  { match: ['吹球與拭鏡布組', '快拆相機背帶', '拭鏡布', '吹球', '相機背帶', '背帶', '相機包'], icon: 'briefcase' },
];

/** 分類名稱 → Fluent Emoji Flat SVG 檔名 */
export const CATEGORY_ICON_MAP: Record<string, string> = {
  // 食材採購
  蔬菜: 'leafy-green',
  水果: 'green-apple',
  肉類: 'cut-of-meat',
  海鮮: 'fish',
  蛋奶豆製品: 'egg',
  主食: 'bread',
  調味料: 'salt',
  飲品: 'hot-beverage',
  零食點心: 'cookie',
  冷凍食品: 'snowflake',
  日用消耗品: 'roll-of-paper',
  // 露營
  帳篷天幕: 'tent',
  寢具: 'bed',
  桌椅: 'chair',
  炊具: 'cooking',
  燈具: 'flashlight',
  電子: 'battery',
  衣物: 'coat',
  工具: 'hammer-and-wrench',
  消耗品: 'adhesive-bandage',
  // 攝影
  機身: 'camera',
  鏡頭: 'magnifying-glass',
  收音: 'microphone',
  燈光: 'light-bulb',
  腳架穩定器: 'video-camera',
  電池電源: 'battery',
  記憶卡: 'floppy-disk',
  濾鏡: 'sunglasses',
  配件: 'briefcase',
  // 音樂出勤
  樂器: 'guitar',
  效果器: 'musical-notes',
  線材: 'electric-plug',
  'PA 音響': 'speaker-high-volume',
  麥克風: 'microphone',
  電源: 'electric-plug',
  譜架配件: 'musical-score',
  備品: 'toolbox',
  // 3D 列印擺攤
  展示陳列: 'label',
  商品庫存: 'shopping-bags',
  收銀金流: 'money-bag',
  照明電源: 'light-bulb',
  搬運: 'pickup-truck',
  包材: 'package',
  文宣: 'label',
  // 想買還沒買
  '3C 電子': 'laptop',
  電動工具: 'toolbox',
  運動健身: 'basketball',
  戶外露營: 'camping',
  攝影影音: 'camera',
  家電: 'house',
  居家生活: 'house',
  交通單車: 'bicycle',
  // 通用
  其他: FALLBACK_ICON,
};

const EXACT_MAP = new Map<string, string>();
const KEYWORD_LIST: { keyword: string; lower: string; icon: string }[] = [];

for (const rule of ITEM_ICON_RULES) {
  for (const kw of rule.match) {
    const trimmed = kw.trim();
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();
    if (!EXACT_MAP.has(lower)) EXACT_MAP.set(lower, rule.icon);
    KEYWORD_LIST.push({ keyword: trimmed, lower, icon: rule.icon });
  }
}

// 長關鍵字優先比對，避免「雞蛋」被「雞」誤吃到
KEYWORD_LIST.sort((a, b) => b.lower.length - a.lower.length);

function iconUrl(iconName: string): string {
  const base =
    typeof import.meta !== 'undefined' && (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL
      ? (import.meta as { env?: { BASE_URL?: string } }).env!.BASE_URL!
      : '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}icons/fluent/${iconName}.svg`;
}

/** 回傳比對結果（包含比對方式，供測試與統計使用） */
export function resolveItemIcon(name: string, category?: string): IconMatchResult {
  const trimmed = name.trim();
  if (trimmed) {
    const lower = trimmed.toLowerCase();
    const exact = EXACT_MAP.get(lower);
    if (exact) return { icon: exact, match: 'exact' };

    for (const entry of KEYWORD_LIST) {
      if (lower.includes(entry.lower)) {
        return { icon: entry.icon, match: 'keyword' };
      }
    }
  }

  if (category) {
    const catIcon = CATEGORY_ICON_MAP[category.trim()];
    if (catIcon && catIcon !== FALLBACK_ICON) {
      return { icon: catIcon, match: 'category' };
    }
  }

  return { icon: FALLBACK_ICON, match: 'fallback' };
}

/** 依名稱（可選分類）取得圖示 URL，適合沒有對應 Item 物件的場合 */
export function iconForName(name: string, category?: string): string | undefined {
  const res = resolveItemIcon(name, category);
  return iconUrl(res.icon);
}

/** 依物品與目前領域取得圖示 URL */
export function iconForItem(item: Item, domainId: string): string | undefined {
  const category = item.category[domainId] ?? Object.values(item.category)[0];
  return iconForName(item.name, category);
}

/** 依分類名稱取得圖示 URL */
export function iconForCategory(category: string): string | undefined {
  const icon = CATEGORY_ICON_MAP[category.trim()] ?? FALLBACK_ICON;
  return iconUrl(icon);
}
