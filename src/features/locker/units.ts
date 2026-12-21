import type { Item, Loadout, PackOption, PackOptionJSON, PackSpec } from '@/db/types';
import { defaultPackOf, isValidPack, packsNeeded, packsOf, unitOf } from '@/features/recipes/pack';
import { fmtQty } from '@/features/recipes/recipe';

/** 專案允許的預設單位清單 */
export const ALLOWED_UNITS = [
  '個',
  '顆',
  '包',
  '盒',
  '袋',
  '瓶',
  '罐',
  '條',
  '把',
  '片',
  '斤',
  '公斤',
  '公克',
  '公升',
  '打',
  '箱',
] as const;

const COUNT_UNITS = new Set([
  '個',
  '顆',
  '條',
  '片',
  '把',
  '包',
  '盒',
  '袋',
  '瓶',
  '罐',
  '打',
  '箱',
]);

export const normIngredientName = (s: string) => s.trim().toLowerCase();

export interface IngredientUsageStat {
  min: number;
  max: number;
  recipeCount: number;
  pantryCount: number;
  nonPantryCount: number;
}

/** 統計每個食材 ID 在食譜庫中的用量範圍與使用道數（忽略已刪除食譜） */
export function computeUsageStats(
  loadouts: Pick<Loadout, 'entries' | 'deleted'>[],
): Map<string, IngredientUsageStat> {
  const result = new Map<string, IngredientUsageStat>();

  for (const loadout of loadouts) {
    if (loadout.deleted) continue;
    const seenInRecipe = new Set<string>();

    for (const entry of loadout.entries) {
      if (!entry.itemId) continue;
      const qty = entry.qty;
      if (!Number.isFinite(qty) || qty <= 0) continue;

      let stat = result.get(entry.itemId);
      if (!stat) {
        stat = {
          min: Infinity,
          max: -Infinity,
          recipeCount: 0,
          pantryCount: 0,
          nonPantryCount: 0,
        };
        result.set(entry.itemId, stat);
      }

      if (!seenInRecipe.has(entry.itemId)) {
        seenInRecipe.add(entry.itemId);
        stat.recipeCount += 1;
      }

      if (entry.pantry) {
        stat.pantryCount += 1;
      } else {
        stat.nonPantryCount += 1;
        if (qty < stat.min) stat.min = qty;
        if (qty > stat.max) stat.max = qty;
      }
    }
  }

  // 若全部都是 pantry 條目，min/max 會仍是 Infinity/-Infinity，改從所有條目算一次
  for (const loadout of loadouts) {
    if (loadout.deleted) continue;
    for (const entry of loadout.entries) {
      if (!entry.itemId || !entry.pantry) continue;
      const stat = result.get(entry.itemId);
      if (!stat || stat.nonPantryCount > 0) continue;
      const qty = entry.qty;
      if (!Number.isFinite(qty) || qty <= 0) continue;
      if (qty < stat.min) stat.min = qty;
      if (qty > stat.max) stat.max = qty;
    }
  }

  return result;
}

/** 格式化食譜用量範圍，例如「300–600 公克，用在 5 道」 */
export function formatUsageRange(
  stat: IngredientUsageStat | undefined,
  unit: string,
): string {
  if (!stat || stat.recipeCount === 0) return '未被食譜使用';
  const hasRange = Number.isFinite(stat.min) && Number.isFinite(stat.max);
  if (!hasRange) return `用在 ${stat.recipeCount} 道`;
  const rangeText =
    Math.abs(stat.min - stat.max) < 1e-9
      ? fmtQty(stat.min)
      : `${fmtQty(stat.min)}–${fmtQty(stat.max)}`;
  const unitPart = unit.trim() ? ` ${unit.trim()}` : '';
  return `${rangeText}${unitPart}，用在 ${stat.recipeCount} 道`;
}

export interface UnitMismatchResult {
  mismatch: boolean;
  reason?: string;
}

/**
 * 判斷食材計量單位是否與食譜用量或內建建議明顯不一致：
 * 1. 若有內建建議單位且兩者都非空但不同 → 不一致
 * 2. 若有非 pantry 食譜條目：
 *    - 單位是「公克」但最大用量 <= 5 → 疑似單位不一致
 *    - 單位是「公斤」或「公升」但最小用量 >= 50 → 疑似單位不一致
 *    - 單位是計數單位（個/顆/條/片…）但最小用量 >= 50 → 疑似單位不一致
 */
export function detectUnitMismatch(
  itemUnit: string,
  stat: IngredientUsageStat | undefined,
  builtinUnit?: string,
): UnitMismatchResult {
  const curUnit = itemUnit.trim();
  const sugUnit = builtinUnit?.trim() ?? '';

  if (curUnit && sugUnit && curUnit !== sugUnit) {
    return {
      mismatch: true,
      reason: `目前單位「${curUnit}」，內建建議「${sugUnit}」`,
    };
  }

  if (!curUnit || !stat || stat.nonPantryCount === 0) {
    return { mismatch: false };
  }

  if (!Number.isFinite(stat.min) || !Number.isFinite(stat.max)) {
    return { mismatch: false };
  }

  const rangeText =
    Math.abs(stat.min - stat.max) < 1e-9
      ? fmtQty(stat.min)
      : `${fmtQty(stat.min)}–${fmtQty(stat.max)}`;

  if (curUnit === '公克' && stat.max <= 5) {
    return {
      mismatch: true,
      reason: `單位是「公克」，但食譜用量僅 ${rangeText}`,
    };
  }
  if ((curUnit === '公斤' || curUnit === '公升') && stat.min >= 50) {
    return {
      mismatch: true,
      reason: `單位是「${curUnit}」，但食譜用量達 ${rangeText}`,
    };
  }
  if (COUNT_UNITS.has(curUnit) && stat.min >= 50) {
    return {
      mismatch: true,
      reason: `單位是「${curUnit}」，但食譜用量達 ${rangeText}`,
    };
  }

  return { mismatch: false };
}

export interface BuiltinIngredientSuggestion {
  name: string;
  category?: string;
  unit?: string;
  packs: PackOptionJSON[];
  pantryOnly: boolean;
}

type RecipeLikeForSuggestion = {
  ingredients: {
    name: string;
    unit?: string;
    category?: string;
    pantry?: boolean;
    pack?: PackSpec;
    packs?: PackOptionJSON[];
  }[];
};

/** 從內建食譜包整理出每個同名食材的建議單位與包裝（key 為小寫去空白名稱） */
export function extractBuiltinSuggestions(
  recipes: RecipeLikeForSuggestion[],
): Map<string, BuiltinIngredientSuggestion> {
  const map = new Map<string, BuiltinIngredientSuggestion>();

  for (const r of recipes) {
    for (const ing of r.ingredients) {
      const k = normIngredientName(ing.name);
      if (!k) continue;
      const incomingPacks: PackOptionJSON[] =
        ing.packs && ing.packs.length > 0
          ? ing.packs
          : ing.pack
            ? [{ size: ing.pack.size, unit: ing.pack.unit }]
            : [];
      const cur = map.get(k);
      if (!cur) {
        map.set(k, {
          name: ing.name.trim(),
          ...(ing.category?.trim() ? { category: ing.category.trim() } : {}),
          ...(ing.unit?.trim() ? { unit: ing.unit.trim() } : {}),
          packs: incomingPacks.map((p) => ({ ...p })),
          pantryOnly: Boolean(ing.pantry),
        });
      } else {
        if (!ing.pantry) cur.pantryOnly = false;
        if (!cur.category && ing.category?.trim()) cur.category = ing.category.trim();
        if (!cur.unit && ing.unit?.trim()) cur.unit = ing.unit.trim();
        if (cur.packs.length === 0 && incomingPacks.length > 0) {
          cur.packs = incomingPacks.map((p) => ({ ...p }));
        }
      }
    }
  }

  return map;
}

export interface BuiltinCompareResult {
  hasSuggestion: boolean;
  missingUnit: boolean;
  missingPacks: boolean;
  unitDiff: boolean;
  packsDiff: boolean;
  hasDiff: boolean;
  /** 是否在「只補未設定」模式下需要更新 */
  needsFill: boolean;
  /** 只補空的欄位 */
  fillPatch: { unit?: string; packs?: PackOptionJSON[] };
  /** 全部套用內建建議的欄位 */
  applyPatch: { unit?: string; packs?: PackOptionJSON[] };
}

function defaultSuggestedPack(packs: PackOptionJSON[]): PackOptionJSON | undefined {
  if (packs.length === 0) return undefined;
  return packs.find((p) => p.default) ?? packs[0];
}

function packsLookDifferent(existing: PackOption[], suggested: PackOptionJSON[]): boolean {
  if (suggested.length === 0) return false;
  if (existing.length === 0) return true;
  const defCur = existing[0];
  const defSug = defaultSuggestedPack(suggested);
  if (!defSug) return false;
  return (
    Math.abs(defCur.size - defSug.size) > 1e-9 ||
    defCur.unit.trim() !== defSug.unit.trim()
  );
}

/** 比對現有食材與內建建議，區分「只補空的」與「全部套用建議」 */
export function compareWithBuiltin(
  item: Pick<Item, 'fields' | 'pack' | 'packs' | 'defaultPackId'>,
  domainId: string,
  suggestion: BuiltinIngredientSuggestion | undefined,
): BuiltinCompareResult {
  const curUnit = unitOf(item, domainId);
  const curPacks = packsOf(item);
  const defCur = defaultPackOf(item);
  const orderedCurPacks = defCur
    ? [defCur, ...curPacks.filter((p) => p.id !== defCur.id)]
    : curPacks;

  const missingUnit = curUnit.length === 0;
  const missingPacks = curPacks.length === 0;

  if (!suggestion) {
    return {
      hasSuggestion: false,
      missingUnit,
      missingPacks,
      unitDiff: false,
      packsDiff: false,
      hasDiff: false,
      needsFill: false,
      fillPatch: {},
      applyPatch: {},
    };
  }

  const sugUnit = suggestion.unit?.trim() ?? '';
  const unitDiff = Boolean(sugUnit && curUnit !== sugUnit);
  const packsDiff = packsLookDifferent(orderedCurPacks, suggestion.packs);

  const fillPatch: { unit?: string; packs?: PackOptionJSON[] } = {};
  if (missingUnit && sugUnit) fillPatch.unit = sugUnit;
  if (missingPacks && suggestion.packs.length > 0) {
    fillPatch.packs = suggestion.packs.map((p) => ({ ...p }));
  }

  const applyPatch: { unit?: string; packs?: PackOptionJSON[] } = {};
  if (unitDiff) applyPatch.unit = sugUnit;
  if (packsDiff) applyPatch.packs = suggestion.packs.map((p) => ({ ...p }));

  return {
    hasSuggestion: true,
    missingUnit,
    missingPacks,
    unitDiff,
    packsDiff,
    hasDiff: unitDiff || packsDiff,
    needsFill: Object.keys(fillPatch).length > 0,
    fillPatch,
    applyPatch,
  };
}

/** 格式化內建建議的精簡提示文字，例：「公克；1 盒 = 300 公克」 */
export function fmtBuiltinSuggestion(suggestion: BuiltinIngredientSuggestion): string {
  const parts: string[] = [];
  if (suggestion.unit) parts.push(suggestion.unit);
  const def = defaultSuggestedPack(suggestion.packs);
  if (def) {
    const unitPart = suggestion.unit ? ` ${suggestion.unit}` : '';
    parts.push(`1 ${def.unit} = ${fmtQty(def.size)}${unitPart}`);
  }
  return parts.join('；') || '無建議';
}

export interface ShoppingConversion {
  text: string;
  needsPack: boolean;
  packs: number;
  totalQty: number;
}

/**
 * 格式化採買清單的換算小字：
 * - 有包裝 →「需要 450 公克 → 買 2 盒（共 600 公克）」
 * - 無包裝 →「需要 450 公克」且 needsPack=true
 */
export function fmtShoppingConversion(
  qty: number,
  unit: string,
  pack?: PackSpec | null,
): ShoppingConversion {
  const cleanUnit = unit.trim();
  const needPart = cleanUnit ? `${fmtQty(qty)} ${cleanUnit}` : fmtQty(qty);

  if (isValidPack(pack)) {
    const packs = packsNeeded(qty, pack);
    const totalQty = Math.round(packs * pack.size * 1000) / 1000;
    const totalPart = cleanUnit ? `${fmtQty(totalQty)} ${cleanUnit}` : fmtQty(totalQty);
    return {
      text: `需要 ${needPart} → 買 ${packs} ${pack.unit}（共 ${totalPart}）`,
      needsPack: false,
      packs,
      totalQty,
    };
  }

  return {
    text: `需要 ${needPart}`,
    needsPack: true,
    packs: 0,
    totalQty: 0,
  };
}
