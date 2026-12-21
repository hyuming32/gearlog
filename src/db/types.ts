/**
 * GearLog 核心資料型別。
 * 原則：物品只存一份；領域是標籤（domains 陣列）；Loadout / Trip 只存物品 ID。
 * 完整說明見 docs/02-data-model.md。
 */

export type ID = string;
export type DomainId = string; // 'camping' | 'photo' | 之後可加 'music' | 'market' ...
export type SpaceId = 'personal' | 'shared';

/** 每筆可同步實體都有的欄位 */
export interface SyncMeta {
  id: ID;
  space: SpaceId;
  createdAt: string; // ISO
  updatedAt: string; // ISO，衝突處理以此為主
  rev: number; // 本機每次修改 +1
  deleted?: boolean; // 軟刪除（tombstone），同步後才真正清除
  dirty?: 0 | 1; // 1 = 尚未同步到雲端（Dexie 索引不支援 boolean，所以用數字）
}

export type ItemStatus = 'ok' | 'needs_repair' | 'lent' | 'retired';

/** 擁有狀態：已擁有 / 考慮購入。沒有值視為 'owned' */
export type Ownership = 'owned' | 'wishlist';

/** 考慮購入時的評估資料；轉成正式裝備後保留，當作「當初為什麼買」的紀錄 */
export interface WishInfo {
  /** 想買的原因，例如「露營看到朋友用」 */
  reason?: string;
  /** 參考連結（商品頁、開箱文） */
  url?: string;
  /** 預計價格 */
  expectedPrice?: number;
  /** 開始考慮的日期 */
  addedAt?: string;
}

/** 重要性：必帶 / 一般 / 備選。依領域各自設定，未設定視為 'normal' */
export type Priority = 'must' | 'normal' | 'optional';

/** 購買包裝規格：1 unit = size 個計量單位（例：1 包 = 1500 公克） */
export interface PackSpec {
  size: number;
  unit: string;
}

/** 購買包裝選項：1 unit = size 個計量單位，可記錄品牌、規格、常買地點與參考價格 */
export interface PackOption {
  id: ID;            // newId()
  size: number;      // 1 包裝 = size 個計量單位
  unit: string;      // 包裝單位：包、盒、袋…
  brand?: string;    // 品牌，例如 黑橋牌
  label?: string;    // 規格說明，例如 原味、家庭號
  store?: string;    // 常買地點，例如 全聯
  price?: number;    // 參考價格（元）
}

/** JSON 匯入／匯出用的購買包裝選項（不需 id，可用 default: true 指定預設包裝） */
export interface PackOptionJSON extends Omit<PackOption, 'id'> {
  default?: boolean;
}

export interface StockLot {
  id: ID;
  qty: number; // 剩餘量（計量單位）
  initialQty: number;
  source: 'bought' | 'existing'; // 新買 / 盤點時既有
  boughtAt: string; // YYYY-MM-DD（既有庫存用盤點日）
  expiresAt?: string; // 到期日
  packId?: ID;
  brand?: string; // 來自哪個包裝
  tripId?: ID; // 哪張採買清單買的
  note?: string;
}

export type StockReason = 'buy' | 'existing' | 'cook' | 'use' | 'discard' | 'adjust';

export interface StockMove {
  id: ID;
  date: string;
  lotId: ID;
  delta: number; // 正=入、負=出（計量單位）
  reason: StockReason;
  refId?: ID; // 食譜 id 或採買清單 id
  note?: string;
}

export interface Item extends SyncMeta {
  name: string;
  brand?: string;
  model?: string;
  /** 這件裝備屬於哪些領域，例如 ['photo', 'camping'] */
  domains: DomainId[];
  /** 每個領域各自的分類，例如 { photo: '機身', camping: '電子' } */
  category: Record<DomainId, string>;
  /** 每個領域各自的重要性，例如 { photo: 'must', camping: 'optional' }；沒有 key 視為 'normal' */
  priority?: Record<DomainId, Priority>;
  /** 跨領域共用的數值 */
  weightG?: number;
  price?: number;
  purchasedAt?: string;
  quantity: number;
  status: ItemStatus;
  /** @deprecated 舊版單一購買包裝規格，請改用 packs / defaultPackId，並透過 packsOf / defaultPackOf 讀取 */
  pack?: PackSpec;
  /** 購買包裝選項（食材用）：沒有則直接以計量單位購買 */
  packs?: PackOption[];
  /** 預設購買包裝 ID（對應 packs[].id） */
  defaultPackId?: ID;
  /** 領域專屬欄位，key 對應 DomainConfig.fields[].key */
  fields: Record<string, FieldValue>;
  /** 冰箱庫存批次（食材用） */
  stockLots?: StockLot[];
  /** 冰箱庫存進出紀錄（食材用） */
  stockMoves?: StockMove[];
  /** 食材加星號＝我的食材 */
  starred?: boolean;
  notes?: string;
  /** 照片 ID，順序即顯示順序，第一張為封面 */
  photoIds: ID[];
  /** 'wishlist' = 考慮購入：不算總資產、負重，不出現在組合包與出勤 */
  ownership?: Ownership;
  wish?: WishInfo;
}

export type FieldValue = string | number | boolean | null;

/** 照片：原圖只存本機，同步只上傳縮圖 */
export interface Photo {
  id: ID;
  ownerType: 'item' | 'trip';
  ownerId: ID;
  /** 原圖，只存在本機 IndexedDB，永不上傳 */
  original?: Blob;
  /** 縮圖（webp，長邊 480px），會同步成 thumb_{id}.webp */
  thumb: Blob;
  width: number;
  height: number;
  createdAt: string;
  dirty?: 0 | 1;
  deleted?: boolean;
}

/**
 * 組合包項目：指向真正的物品（itemId），或尚未確認的建議物品（suggestionId），二擇一。
 * 建議物品被確認成物品後，引用它的 entry 會改成 itemId。
 * 負重、總資產只計算 itemId 的項目。
 */
export interface LoadoutEntry {
  itemId?: ID;
  suggestionId?: ID;
  qty: number;
  note?: string;
  /** true = 常備調味料／常備品，家裡通常有，不自動加入採買清單 */
  pantry?: boolean;
}

/** 煮後心得紀錄 */
export interface CookLog {
  id: ID;
  date: string;
  servings?: number;
  rating?: 1 | 2 | 3 | 4 | 5;
  note: string;
  /** 出餐時實際從哪些批次扣了多少量 */
  consumed?: { itemId: ID; lotId: ID; qty: number }[];
}

export type MealTag = '蛋白質增肌' | '膳食纖維' | '碳水補體力' | '好下飯料理' | '清爽無負擔';
export type Course = '主菜' | '配菜' | '湯品' | '主食' | '一鍋到底' | '早餐' | '點心' | '飲品';
export type Cuisine = '台式' | '中式' | '日式' | '韓式' | '西式' | '地中海' | '東南亞' | '印度' | '墨西哥' | '南美' | '其他';
export type ChineseStyle = '川菜' | '粵港' | '江浙' | '客家' | '北方麵食' | '魯菜' | '湘菜';
export type WesternStyle = '英式' | '美式' | '德式' | '義式' | '法式' | '西班牙' | '夏威夷' | '東歐' | '北歐';
export type MedStyle = '希臘' | '中東' | '北非' | '土耳其';
export type SeaStyle = '泰式' | '越式' | '星馬' | '印尼';
export type DietaryTag =
  | '全素'
  | '蛋奶素'
  | '五辛素'
  | '低醣'
  | '兒童友善'
  | '便當菜'
  | '一人料理'
  | '宴客菜'
  | '夜市小吃'
  | '宵夜'
  | '下酒菜';

/** 每 1 人份含幾「份」（台灣每日飲食指南的份數，可為 0、0.5、1、1.5、2…） */
export interface NutritionServings {
  grains: number;
  veg: number;
  fruit: number;
  protein: number;
  dairy: number;
  fat: number;
}

/** 食譜資訊（採買類領域的 Loadout 使用） */
export interface RecipeInfo {
  servings: number; // 這份食譜的基準人數，預設 2
  timeMin?: number; // 大約時間（分鐘）
  scenes?: string[]; // 適合場景，例如 ['露營','日常']
  tags?: MealTag[]; // 類型標籤（今天想吃篩選用）
  course?: Course; // 菜色類別（一週菜單搭配用）
  cuisine?: Cuisine; // 料理風格
  chineseStyle?: ChineseStyle; // 中式子風格（僅在 cuisine='中式' 時有意義）
  westernStyle?: WesternStyle; // 西式子風格（僅在 cuisine='西式' 時有意義）
  medStyle?: MedStyle; // 地中海子風格（僅在 cuisine='地中海' 時有意義）
  seaStyle?: SeaStyle; // 東南亞子風格（僅在 cuisine='東南亞' 時有意義）
  mediterranean?: boolean; // 其他風格但屬地中海飲食的料理（例如西班牙、義式、南法）
  dietary?: DietaryTag[]; // 飲食需求標籤（可複選）
  favorite?: boolean; // 使用者收藏為我的最愛
  hotpot?: boolean; // true = 鍋物（一週菜單早餐開關「早餐可以排鍋物」用）
  nutrition?: NutritionServings; // 每 1 人份的六大類營養份數
  steps: string[]; // 做法，一步一行
  gearItemIds: ID[]; // 需要的器具，指向非 shopping 領域的 Item
  gearNames?: string[]; // 找不到對應裝備的器具名稱（純文字，例如匯入時沒對上的）
  cookLogs: CookLog[]; // 煮後心得
}

/** 組合包：可當範本重複使用（採買類領域為食譜卡） */
export interface Loadout extends SyncMeta {
  name: string;
  domain: DomainId;
  isTemplate: boolean;
  entries: LoadoutEntry[];
  notes?: string;
  recipe?: RecipeInfo;
}

/** 狀態燈：電池、瓦斯等「剩多少」的資訊 */
export type LevelLight = 'full' | 'mid' | 'low' | 'empty' | 'unknown';

export interface TripCheck {
  itemId: ID;
  qty: number;
  packed: boolean; // 出發打包
  returned: boolean; // 回程撤收
  level?: LevelLight;
  /** 這次採買選用的包裝 ID（採買清單用）；沒有就用預設包裝 */
  packId?: ID;
  /** 已買（新買）/ 家裡有（從庫存拿）；舊資料 packed=true 沒 source 視為 'buy' */
  source?: 'buy' | 'stock';
}

export type TripPhase = 'planning' | 'packing' | 'out' | 'unpacking' | 'done';

/** 一次出勤 = 出勤核對 + 紀錄與覆盤 */
export interface Trip extends SyncMeta {
  name: string;
  domain: DomainId;
  loadoutId?: ID;
  /** 採買清單記住用了哪些食譜、幾人份 */
  recipes?: { loadoutId: ID; servings: number }[];
  startDate?: string;
  endDate?: string;
  location?: string;
  phase: TripPhase;
  checks: TripCheck[];
  review: {
    /** 帶了沒用到的裝備 */
    redundantItemIds: ID[];
    /** 缺了什麼、下次要帶什麼 */
    missingNotes: string[];
    notes?: string;
  };
  photoIds: ID[];
}

/* ---------- 領域設定（對應 Drive 上的 domains.json） ---------- */

export type FieldType = 'text' | 'number' | 'select' | 'boolean' | 'level' | 'date';

export interface FieldDef {
  key: string; // 全域唯一，建議加領域前綴，如 photo.mount
  label: string;
  type: FieldType;
  unit?: string;
  options?: string[]; // select 用
  /** 只在這些分類顯示；不填 = 此領域所有分類都顯示 */
  categories?: string[];
  /** 顯示在出勤核對的狀態燈（如電池、瓦斯） */
  showInChecklist?: boolean;
}

/**
 * 領域：使用者資料，不是程式碼。可在設定頁新增、編輯、刪除。
 * 每個領域同步成 Drive 上的 domains/{id}.json。
 */
/**
 * 領域類型：
 * - gear：裝備（預設）。組合包 → 出勤打包 → 撤收 → 覆盤
 * - shopping：採買（如食材）。物品是「常買清單」，組合包是「菜單」，出勤是「採買清單」，買完勾掉
 * - wishlist：想買還沒買。物品預設為「考慮購入」（ownership='wishlist'），不算總資產，買了再轉成正式裝備並移到其他領域
 */
export type DomainKind = 'gear' | 'shopping' | 'wishlist';

export interface DomainConfig extends SyncMeta {
  id: DomainId; // 從範本建立時用範本 id（重複就加 -2），空白自訂用 newId()
  name: string;
  icon: string; // emoji
  color: string;
  description?: string;
  /** 從哪個範本建立；空白自訂為 undefined。只做紀錄，之後不會自動跟著範本更新 */
  templateId?: string;
  categories: string[];
  fields: FieldDef[];
  order: number;
  enabled: boolean;
  /** 沒有值視為 'gear' */
  kind?: DomainKind;
}

/**
 * 建議物品：範本帶進來的「待確認清單」，不算進裝備庫、總資產、負重。
 * 使用者按「我有這個」→ 建立真正的 Item，並把組合包裡指向它的 entry 換成 itemId。
 */
export type SuggestionStatus = 'pending' | 'confirmed' | 'dismissed';

export interface Suggestion extends SyncMeta {
  domain: DomainId;
  name: string;
  category: string;
  qty: number;
  weightG?: number;
  fields?: Record<string, FieldValue>;
  status: SuggestionStatus;
  /** 確認後對應的物品 id */
  itemId?: ID;
}
