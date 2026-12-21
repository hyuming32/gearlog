import type { DomainConfig, DomainId, Priority } from '@/db/types';

/** 重要性顯示資訊與排序權重 */
export const PRIORITY_META: Record<Priority, { label: string; icon: string; weight: number }> = {
  must: { label: '必帶', icon: '🔴', weight: 0 },
  normal: { label: '一般', icon: '⚪', weight: 1 },
  optional: { label: '備選', icon: '🔵', weight: 2 },
};

export const PRIORITY_ORDER: Priority[] = ['must', 'normal', 'optional'];

/** 取得循環切換的下一個重要性：must → normal → optional → must */
/** 點擊切換順序：一般 → 必帶 → 備選 → 一般（預設是一般，第一下就變必帶） */
const CYCLE: Priority[] = ['normal', 'must', 'optional'];
export function nextPriority(current: Priority): Priority {
  return CYCLE[(CYCLE.indexOf(current) + 1) % CYCLE.length];
}

/** 取得物品在指定領域的重要性，未設定時視為 normal */
export function priorityOf(item: { priority?: Record<DomainId, Priority> } | undefined, domainId: DomainId): Priority {
  return item?.priority?.[domainId] ?? 'normal';
}

/** 依領域分類順序排列分類名稱；不在領域清單內的分類排在最後（依名稱排序） */
export function sortCategories(categories: string[], domainCategories: string[] = []): string[] {
  const order = new Map(domainCategories.map((c, idx) => [c, idx]));
  return [...categories].sort((a, b) => {
    const ia = order.get(a);
    const ib = order.get(b);
    if (ia !== undefined && ib !== undefined) return ia - ib;
    if (ia !== undefined) return -1;
    if (ib !== undefined) return 1;
    return a.localeCompare(b, 'zh-Hant');
  });
}

/**
 * 依領域分類分組並排序：
 * - 分類順序依 domain.categories，不在清單內的排最後（依名稱）
 * - 空分類不回傳
 * - 每組內依 重要性 → 名稱（zh-Hant）排序
 */
export function groupByCategory<T>(
  rows: T[],
  domain: Pick<DomainConfig, 'categories'> | undefined,
  getCategory: (row: T) => string,
  getPriority: (row: T) => Priority,
  getName: (row: T) => string,
): { category: string; rows: T[] }[] {
  const buckets = new Map<string, T[]>();
  for (const row of rows) {
    const cat = getCategory(row) || '其他';
    const list = buckets.get(cat);
    if (list) list.push(row);
    else buckets.set(cat, [row]);
  }

  const sortedCats = sortCategories([...buckets.keys()], domain?.categories);
  return sortedCats.map((category) => {
    const groupRows = buckets.get(category)!;
    groupRows.sort((a, b) => {
      const pa = PRIORITY_META[getPriority(a)].weight;
      const pb = PRIORITY_META[getPriority(b)].weight;
      if (pa !== pb) return pa - pb;
      return getName(a).localeCompare(getName(b), 'zh-Hant');
    });
    return { category, rows: groupRows };
  });
}
