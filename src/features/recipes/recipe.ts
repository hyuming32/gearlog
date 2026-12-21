import type { Item, Loadout, LoadoutEntry, RecipeInfo } from '@/db/types';
import { defaultPackOf } from './pack';

/** 預設的場景選項 */
export const DEFAULT_SCENES = ['露營', '日常', '早餐', '午晚餐', '點心', '飲品'] as const;

/** 取得標準化的食譜資訊；舊資料沒有 recipe 欄位時補上預設值 */
export function recipeOf(l: Pick<Loadout, 'recipe'>): RecipeInfo {
  const r = l.recipe;
  if (!r) {
    return { servings: 2, steps: [], gearItemIds: [], cookLogs: [] };
  }
  const servings = Number.isFinite(r.servings) && r.servings > 0 ? r.servings : 2;
  return {
    servings,
    ...(r.timeMin !== undefined ? { timeMin: r.timeMin } : {}),
    ...(r.scenes && r.scenes.length > 0 ? { scenes: r.scenes } : {}),
    ...(r.tags && r.tags.length > 0 ? { tags: r.tags } : {}),
    ...(r.course ? { course: r.course } : {}),
    ...(r.cuisine ? { cuisine: r.cuisine } : {}),
    ...(r.cuisine === '中式' && r.chineseStyle ? { chineseStyle: r.chineseStyle } : {}),
    ...(r.cuisine === '西式' && r.westernStyle ? { westernStyle: r.westernStyle } : {}),
    ...(r.cuisine === '地中海' && r.medStyle ? { medStyle: r.medStyle } : {}),
    ...(r.cuisine === '東南亞' && r.seaStyle ? { seaStyle: r.seaStyle } : {}),
    ...(r.mediterranean === true ? { mediterranean: true } : {}),
    ...(r.dietary && r.dietary.length > 0 ? { dietary: r.dietary } : {}),
    ...(r.favorite === true ? { favorite: true } : {}),
    ...(r.hotpot === true ? { hotpot: true } : {}),
    ...(r.nutrition ? { nutrition: r.nutrition } : {}),
    steps: Array.isArray(r.steps) ? r.steps : [],
    gearItemIds: Array.isArray(r.gearItemIds) ? r.gearItemIds : [],
    ...(r.gearNames && r.gearNames.length > 0 ? { gearNames: r.gearNames } : {}),
    cookLogs: Array.isArray(r.cookLogs) ? r.cookLogs : [],
  };
}

/** 給採買清單用：無條件進位到 0.5 的倍數，最小 0.5 */
export function ceilToHalf(qty: number): number {
  if (!Number.isFinite(qty) || qty <= 0) return 0.5;
  // 扣掉極小誤差避免 2.0000000000000004 被進位成 2.5
  const rounded = Math.ceil(qty * 2 - 1e-9) / 2;
  return Math.max(0.5, rounded);
}

/** 給食譜畫面顯示用：四捨五入到小數點後 1 位 */
export function roundToOneDecimal(qty: number): number {
  if (!Number.isFinite(qty)) return 0;
  return Math.round(qty * 10) / 10;
}

/** 格式化數量顯示（例如 2 → "2"、1.5 → "1.5"、1.23 → "1.2"） */
export function fmtQty(qty: number): string {
  const r = roundToOneDecimal(qty);
  return Number.isInteger(r) ? String(r) : String(r);
}

/** 依指定人數換算食譜中有 itemId 的食材項目（未進位） */
export function scaleEntries(
  loadout: Pick<Loadout, 'entries' | 'recipe'>,
  servings: number,
): (LoadoutEntry & { itemId: string; qty: number })[] {
  const base = recipeOf(loadout).servings;
  const safeServings = Number.isFinite(servings) && servings > 0 ? servings : base;
  const ratio = safeServings / base;
  return loadout.entries
    .filter((e): e is LoadoutEntry & { itemId: string } => Boolean(e.itemId))
    .map((e) => ({
      ...e,
      itemId: e.itemId,
      qty: e.qty * ratio,
    }));
}

/**
 * 轉成採買清單可直接合併的項目陣列（跳過常備品）。
 * - 若傳入 itemMap 且該食材有有效 pack，保留原始換算量（四捨五入到 1 位小數），不提前 ceilToHalf。
 * - 否則維持進位到 0.5 倍數，最小 0.5。
 */
export function recipeAdds(
  loadout: Pick<Loadout, 'entries' | 'recipe'>,
  servings?: number,
  itemMap?: Map<string, Pick<Item, 'pack' | 'packs' | 'defaultPackId'>>,
): { itemId: string; qty: number }[] {
  const targetServings = servings ?? recipeOf(loadout).servings;
  return scaleEntries(loadout, targetServings)
    .filter((e) => !e.pantry)
    .map((e) => {
      const hasPack = itemMap ? Boolean(defaultPackOf(itemMap.get(e.itemId))) : false;
      return {
        itemId: e.itemId,
        qty: hasPack ? Math.max(0.1, roundToOneDecimal(e.qty)) : ceilToHalf(e.qty),
      };
    });
}
