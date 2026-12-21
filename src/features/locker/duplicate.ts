import type { Item } from '@/db/types';

const norm = (s = '') => s.toLowerCase().replace(/[\s\-_.()（）]/g, '');

/**
 * 新增裝備時找出可能重複的既有物品。
 * 規則：名稱或型號正規化後互相包含即視為相似。
 * 找到時 UI 會問：「新增一筆」或「把現有的加入目前領域」。
 */
export function findSimilar(items: Item[], name: string, model?: string): Item[] {
  const n = norm(name);
  const m = norm(model);
  if (n.length < 2 && m.length < 2) return [];
  return items.filter((it) => {
    if (it.deleted) return false;
    const iname = norm(it.name);
    const imodel = norm(it.model);
    const nameHit = n.length >= 2 && (iname.includes(n) || n.includes(iname));
    const modelHit = m.length >= 2 && imodel.length >= 2 && (imodel.includes(m) || m.includes(imodel));
    return nameHit || modelHit;
  });
}
