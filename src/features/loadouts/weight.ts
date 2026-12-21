import type { Item, LoadoutEntry } from '@/db/types';
import { sortCategories } from '@/lib/grouping';

/** 即時負重：總重與依領域分類順序加總（給圓餅圖用），跳過未確認的建議物品並回傳 pendingCount */
export function computeWeight(
  entries: LoadoutEntry[],
  items: Map<string, Item>,
  domain: string,
  domainCategories?: string[],
) {
  let total = 0;
  let pendingCount = 0;
  const byCategory = new Map<string, number>();
  for (const e of entries) {
    if (!e.itemId) {
      if (e.suggestionId) pendingCount += 1;
      continue;
    }
    const it = items.get(e.itemId);
    if (!it?.weightG) continue;
    const w = it.weightG * e.qty;
    total += w;
    const cat = it.category[domain] ?? '其他';
    byCategory.set(cat, (byCategory.get(cat) ?? 0) + w);
  }
  const orderedCats = sortCategories([...byCategory.keys()], domainCategories);
  return {
    total,
    pendingCount,
    byCategory: orderedCats.map((cat) => [cat, byCategory.get(cat)!] as [string, number]),
  };
}
