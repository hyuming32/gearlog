import type { Item, Loadout, Trip } from '@/db/types';

type FoodItemBase = Pick<Item, 'id' | 'name' | 'starred' | 'stockLots' | 'stockMoves'>;

export interface ClassifyFoodsInput<T extends FoodItemBase> {
  items: T[];
  loadouts: Pick<Loadout, 'entries' | 'deleted'>[];
  trips: Pick<Trip, 'checks' | 'deleted'>[];
  /** 內建範本建議食材名稱清單（舊資料沒有 starred 欄位時，名稱相符也視為我的食材） */
  templateNames?: Iterable<string>;
}

export interface ClassifyFoodsResult<T> {
  myFoods: T[];
  recipeOnlyFoods: T[];
  myFoodIds: Set<string>;
}

const normName = (s: string) => s.trim().toLowerCase();

/**
 * 判斷食材屬於「我的食材」或「只在食譜出現的食材」（純函式）。
 * 優先序：
 * 1. starred === true → 我的食材
 * 2. starred === false → 使用者明確取消星號，不列為我的食材
 * 3. 未指定 starred 時，滿足任一條件即為「我的食材」：
 *    - 有 stockLots 或 stockMoves 紀錄
 *    - 出現在任何未刪除採買清單（trips.checks）裡
 *    - 沒有被任何未刪除食譜（loadouts.entries）引用（例如使用者自己加的、範本建議物品）
 *    - 名稱與注入的 templateNames（範本 suggestedItems）相同
 */
export function classifyFoods<T extends FoodItemBase>({
  items,
  loadouts,
  trips,
  templateNames,
}: ClassifyFoodsInput<T>): ClassifyFoodsResult<T> {
  const referencedItemIds = new Set<string>();
  for (const l of loadouts) {
    if (l.deleted) continue;
    for (const e of l.entries) {
      if (e.itemId) referencedItemIds.add(e.itemId);
    }
  }

  const tripItemIds = new Set<string>();
  for (const t of trips) {
    if (t.deleted) continue;
    for (const c of t.checks) {
      if (c.itemId) tripItemIds.add(c.itemId);
    }
  }

  const templateNameSet = new Set<string>();
  if (templateNames) {
    for (const n of templateNames) {
      const k = normName(n);
      if (k) templateNameSet.add(k);
    }
  }

  const myFoods: T[] = [];
  const recipeOnlyFoods: T[] = [];
  const myFoodIds = new Set<string>();

  for (const item of items) {
    let isMyFood: boolean;
    if (item.starred === true) {
      isMyFood = true;
    } else if (item.starred === false) {
      isMyFood = false;
    } else {
      const hasStockRecord =
        (item.stockLots?.length ?? 0) > 0 || (item.stockMoves?.length ?? 0) > 0;
      isMyFood =
        hasStockRecord ||
        tripItemIds.has(item.id) ||
        !referencedItemIds.has(item.id) ||
        templateNameSet.has(normName(item.name));
    }

    if (isMyFood) {
      myFoods.push(item);
      myFoodIds.add(item.id);
    } else {
      recipeOnlyFoods.push(item);
    }
  }

  return { myFoods, recipeOnlyFoods, myFoodIds };
}
