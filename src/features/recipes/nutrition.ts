import type {
  ChineseStyle,
  Course,
  Cuisine,
  DietaryTag,
  MealTag,
  MedStyle,
  NutritionServings,
  SeaStyle,
  WesternStyle,
} from '@/db/types';

export const MEAL_TAGS: readonly MealTag[] = [
  '蛋白質增肌',
  '膳食纖維',
  '碳水補體力',
  '好下飯料理',
  '清爽無負擔',
] as const;

export const COURSES: readonly Course[] = [
  '主菜',
  '配菜',
  '湯品',
  '主食',
  '一鍋到底',
  '早餐',
  '點心',
  '飲品',
] as const;

export const CUISINES: readonly Cuisine[] = [
  '台式',
  '中式',
  '日式',
  '韓式',
  '西式',
  '地中海',
  '東南亞',
  '印度',
  '墨西哥',
  '南美',
  '其他',
] as const;

export const CHINESE_STYLES: readonly ChineseStyle[] = [
  '川菜',
  '粵港',
  '江浙',
  '客家',
  '北方麵食',
  '魯菜',
  '湘菜',
] as const;

export const WESTERN_STYLES: readonly WesternStyle[] = [
  '英式',
  '美式',
  '德式',
  '義式',
  '法式',
  '西班牙',
  '夏威夷',
  '東歐',
  '北歐',
] as const;

export const MED_STYLES: readonly MedStyle[] = [
  '希臘',
  '中東',
  '北非',
  '土耳其',
] as const;

export const SEA_STYLES: readonly SeaStyle[] = [
  '泰式',
  '越式',
  '星馬',
  '印尼',
] as const;

export const DIETARY_TAGS: readonly DietaryTag[] = [
  '全素',
  '蛋奶素',
  '五辛素',
  '低醣',
  '兒童友善',
  '便當菜',
  '一人料理',
  '宴客菜',
  '夜市小吃',
  '宵夜',
  '下酒菜',
] as const;

/** 標籤顯示設定（圖示與配色） */
export const MEAL_TAG_META: Record<MealTag, { emoji: string; bg: string; border: string; color: string; hint: string }> = {
  蛋白質增肌: { emoji: '💪', bg: '#fdeeed', border: '#eab9b5', color: '#8b2d26', hint: '高蛋白補充' },
  膳食纖維: { emoji: '🥦', bg: '#edf7f0', border: '#a8d5b8', color: '#1f5e3b', hint: '蔬菜量充足' },
  碳水補體力: { emoji: '🍚', bg: '#fdf6e7', border: '#e5cf9c', color: '#7a5411', hint: '主食補能量' },
  好下飯料理: { emoji: '🔥', bg: '#fff1e6', border: '#ecc09f', color: '#8c3f14', hint: '鹹香夠味' },
  清爽無負擔: { emoji: '🌿', bg: '#ecf6f7', border: '#a8d4d8', color: '#1b5a61', hint: '清淡爽口' },
};

/** 三大類對應（每餐目標） */
export const BIG3: readonly { key: keyof NutritionServings; label: string; color: string; mealTarget: number }[] = [
  { key: 'protein', label: '蛋白質', color: '#c4524a', mealTarget: 1 },
  { key: 'veg', label: '蔬菜', color: '#3a8f5c', mealTarget: 1 },
  { key: 'grains', label: '澱粉', color: '#c49228', mealTarget: 1 },
] as const;

/** 六大類中文名稱與份數說明 */
export const SIX_GROUPS: readonly {
  key: keyof NutritionServings;
  label: string;
  unit: string;
  desc: string;
  dailyTarget?: number;
  mealTarget?: number;
}[] = [
  { key: 'grains', label: '全穀雜糧（澱粉）', unit: '份', desc: '1 份 ≈ 1/4 碗飯', mealTarget: 1 },
  { key: 'veg', label: '蔬菜', unit: '份', desc: '1 份 ≈ 煮熟半碗／生菜 100 公克', mealTarget: 1 },
  { key: 'protein', label: '豆魚蛋肉（蛋白質）', unit: '份', desc: '1 份 ≈ 1 顆蛋／1/3 掌心／豆腐 80g／肉 35g', mealTarget: 1 },
  { key: 'fruit', label: '水果', unit: '份', desc: '1 份 ≈ 1 個拳頭大', dailyTarget: 2 },
  { key: 'dairy', label: '乳品', unit: '杯', desc: '1 杯 ≈ 240 毫升鮮奶', dailyTarget: 1.5 },
  { key: 'fat', label: '油脂與堅果', unit: '份', desc: '1 份 ≈ 1 茶匙油', mealTarget: 1 },
] as const;

/** 每日進階六大類目標（不計算卡路里） */
export const DAILY_TARGETS = {
  fruit: 2,
  dairy: 1.5,
} as const;

/** 每餐三大類與油脂目標 */
export const MEAL_TARGETS = {
  grains: 1,
  veg: 1,
  protein: 1,
  fat: 1,
} as const;

const MEAL_TAG_SET = new Set<string>(MEAL_TAGS);
const COURSE_SET = new Set<string>(COURSES);
const CUISINE_SET = new Set<string>(CUISINES);
const CHINESE_STYLE_SET = new Set<string>(CHINESE_STYLES);
const WESTERN_STYLE_SET = new Set<string>(WESTERN_STYLES);
const MED_STYLE_SET = new Set<string>(MED_STYLES);
const SEA_STYLE_SET = new Set<string>(SEA_STYLES);
const DIETARY_TAG_SET = new Set<string>(DIETARY_TAGS);

export function isMealTag(value: unknown): value is MealTag {
  return typeof value === 'string' && MEAL_TAG_SET.has(value);
}

export function isCourse(value: unknown): value is Course {
  return typeof value === 'string' && COURSE_SET.has(value);
}

export function isCuisine(value: unknown): value is Cuisine {
  return typeof value === 'string' && CUISINE_SET.has(value);
}

export function isChineseStyle(value: unknown): value is ChineseStyle {
  return typeof value === 'string' && CHINESE_STYLE_SET.has(value);
}

export function isWesternStyle(value: unknown): value is WesternStyle {
  return typeof value === 'string' && WESTERN_STYLE_SET.has(value);
}

export function isMedStyle(value: unknown): value is MedStyle {
  return typeof value === 'string' && MED_STYLE_SET.has(value);
}

export function isSeaStyle(value: unknown): value is SeaStyle {
  return typeof value === 'string' && SEA_STYLE_SET.has(value);
}

export function isDietaryTag(value: unknown): value is DietaryTag {
  return typeof value === 'string' && DIETARY_TAG_SET.has(value);
}

/** 清理並驗證標籤陣列（丟掉未知標籤並去重複） */
export function sanitizeMealTags(raw: unknown): MealTag[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const seen = new Set<MealTag>();
  for (const item of raw) {
    if (isMealTag(item)) seen.add(item);
  }
  return seen.size > 0 ? [...seen] : undefined;
}

/** 清理並驗證菜色類別 */
export function sanitizeCourse(raw: unknown): Course | undefined {
  return isCourse(raw) ? raw : undefined;
}

/** 清理並驗證料理風格 */
export function sanitizeCuisine(raw: unknown): Cuisine | undefined {
  return isCuisine(raw) ? raw : undefined;
}

/** 清理並驗證中式子風格 */
export function sanitizeChineseStyle(raw: unknown): ChineseStyle | undefined {
  return isChineseStyle(raw) ? raw : undefined;
}

/** 清理並驗證西式子風格 */
export function sanitizeWesternStyle(raw: unknown): WesternStyle | undefined {
  return isWesternStyle(raw) ? raw : undefined;
}

/** 清理並驗證地中海子風格 */
export function sanitizeMedStyle(raw: unknown): MedStyle | undefined {
  return isMedStyle(raw) ? raw : undefined;
}

/** 清理並驗證東南亞子風格 */
export function sanitizeSeaStyle(raw: unknown): SeaStyle | undefined {
  return isSeaStyle(raw) ? raw : undefined;
}

/** 清理並驗證飲食需求標籤陣列（丟掉未知標籤並去重複） */
export function sanitizeDietaryTags(raw: unknown): DietaryTag[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const seen = new Set<DietaryTag>();
  for (const item of raw) {
    if (isDietaryTag(item)) seen.add(item);
  }
  return seen.size > 0 ? [...seen] : undefined;
}

/** 清理並驗證六大類營養份數（數字非負；若傳入非物件則回傳 undefined） */
export function sanitizeNutrition(raw: unknown): NutritionServings | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const o = raw as Record<string, unknown>;
  const pick = (k: keyof NutritionServings): number => {
    const n = Number(o[k]);
    if (!Number.isFinite(n) || n < 0) return 0;
    return Math.round(n * 10) / 10;
  };
  return {
    grains: pick('grains'),
    veg: pick('veg'),
    fruit: pick('fruit'),
    protein: pick('protein'),
    dairy: pick('dairy'),
    fat: pick('fat'),
  };
}

export function emptyNutrition(): NutritionServings {
  return { grains: 0, veg: 0, fruit: 0, protein: 0, dairy: 0, fat: 0 };
}

export function fmtServingsNum(n: number): string {
  const r = Math.round(n * 10) / 10;
  return Number.isInteger(r) ? String(r) : String(r);
}

/** 簡短摘要字串，例：「蛋白質 1.5・蔬菜 1・澱粉 0」 */
export function formatBig3Summary(n: NutritionServings): string {
  return `蛋白質 ${fmtServingsNum(n.protein)}・蔬菜 ${fmtServingsNum(n.veg)}・澱粉 ${fmtServingsNum(n.grains)}`;
}

/** 採買清單的分類動線順序（照台灣超市常見動線） */
export const SUPERMARKET_CATEGORY_ORDER: readonly string[] = [
  '蔬菜',
  '水果',
  '肉類',
  '海鮮',
  '蛋奶豆製品',
  '主食',
  '冷凍食品',
  '調味料',
  '飲品',
  '零食點心',
  '日用消耗品',
  '其他',
] as const;
