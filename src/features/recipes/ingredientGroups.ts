/** 主食材群組鍵值與顯示名稱 */
export type IngredientGroup =
  | '雞肉'
  | '豬肉'
  | '牛肉'
  | '魚'
  | '蝦／海鮮'
  | '蛋'
  | '豆腐豆製品'
  | '菇類';

export interface IngredientGroupMeta {
  /** 群組名稱（與 ingredientGroupOf 回傳值一致） */
  name: IngredientGroup;
  /** 顯示圖示 */
  emoji: string;
}

/** 主食材群組顯示順序與圖示 */
export const INGREDIENT_GROUPS: readonly IngredientGroupMeta[] = [
  { name: '雞肉', emoji: '🐔' },
  { name: '豬肉', emoji: '🐷' },
  { name: '牛肉', emoji: '🐮' },
  { name: '魚', emoji: '🐟' },
  { name: '蝦／海鮮', emoji: '🦐' },
  { name: '蛋', emoji: '🥚' },
  { name: '豆腐豆製品', emoji: '🧈' },
  { name: '菇類', emoji: '🍄' },
] as const;

const PORK_KEYWORDS = [
  '五花肉',
  '豬排骨',
  '豬絞肉',
  '豬里肌',
  '培根',
  '火腿',
  '香腸',
  '臘肉',
  '肉鬆',
  '貢丸',
  '火鍋肉片',
  '烤肉醃肉片',
  '豬',
  '排骨',
  '絞肉',
] as const;

const SEAFOOD_KEYWORDS = ['蝦', '透抽', '蛤蜊', '蚵', '花枝', '小卷'] as const;

const TOFU_KEYWORDS = ['豆腐', '豆干', '雞蛋豆腐', '豆漿'] as const;

const EGG_KEYWORDS = ['雞蛋', '皮蛋', '鹹蛋'] as const;

const EXCLUDED_FISH_KEYWORDS = ['魚丸', '魚露', '魚精'] as const;

/**
 * 將食材名稱歸類到主食材群組（純函式）。
 * - 調味料分類與未符合的蔬菜分類皆回傳 null。
 * - 呼叫端若已知食材為 pantry（常備調味料），應先跳過不送入統計。
 */
export function ingredientGroupOf(name: string, category?: string): IngredientGroup | null {
  const n = name.trim();
  if (!n) return null;

  // 常備調味料（如豆腐乳、魚露）不算主食材
  if (category === '調味料') return null;

  // 先比對「雞蛋豆腐」與豆腐豆製品，避免誤歸到雞肉或蛋
  if (n.includes('豆腐乳')) return null;
  if (TOFU_KEYWORDS.some((kw) => n.includes(kw))) return '豆腐豆製品';

  // 蛋類要在雞肉之前比對，避免「雞蛋」誤歸到雞肉
  if (EGG_KEYWORDS.some((kw) => n.includes(kw))) return '蛋';

  // 雞肉（已排除雞蛋、雞蛋豆腐）
  if (n.includes('雞')) return '雞肉';

  // 牛肉要在豬肉之前比對，避免「牛五花肉片」因含「五花肉」誤歸到豬肉
  if (n.includes('牛') && !n.includes('牛奶') && !n.includes('牛蒡')) return '牛肉';

  // 豬肉與常見豬肉加工品
  if (PORK_KEYWORDS.some((kw) => n.includes(kw))) return '豬肉';

  // 魚類（排除魚丸與魚露等調味品）
  if (n.includes('魚') && !EXCLUDED_FISH_KEYWORDS.some((kw) => n.includes(kw))) return '魚';

  // 蝦／海鮮
  if (SEAFOOD_KEYWORDS.some((kw) => n.includes(kw))) return '蝦／海鮮';

  // 菇類與木耳（即使分類為蔬菜也歸到此群組）
  if (n.includes('菇') || n.includes('木耳')) return '菇類';

  // 其餘蔬菜與未命中食材不算群組
  return null;
}

/** 依名稱取得群組圖示（找不到時回傳空字串） */
export function ingredientGroupEmoji(group: string): string {
  return INGREDIENT_GROUPS.find((g) => g.name === group)?.emoji ?? '';
}
