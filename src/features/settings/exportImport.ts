import { db } from '@/db/db';
import type { DomainConfig } from '@/db/types';
import { nowIso } from '@/lib/id';
import { isShopping } from '@/lib/domainKind';
import { importRecipesToDomain, parseRecipeBundle } from '@/features/recipes/recipeIO';

export interface ExportBundle {
  app: 'gearlog';
  version: 1;
  exportedAt: string;
  domains: unknown[];
  items: unknown[];
  loadouts: unknown[];
  trips: unknown[];
  suggestions?: unknown[];
}

/**
 * 匯出 JSON 備份（不含照片）。
 * TODO: 匯出 zip，結構與 Drive 相同（items/{id}_名稱/item.json + 照片），可選擇是否包含原圖。
 */
export async function exportJson(): Promise<Blob> {
  const bundle: ExportBundle = {
    app: 'gearlog',
    version: 1,
    exportedAt: new Date().toISOString(),
    domains: await db.domains.filter((d) => !d.deleted).toArray(),
    items: await db.items.filter((i) => !i.deleted).toArray(),
    loadouts: await db.loadouts.filter((l) => !l.deleted).toArray(),
    trips: await db.trips.filter((t) => !t.deleted).toArray(),
    suggestions: await db.suggestions.filter((s) => !s.deleted).toArray(),
  };
  return new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
}

/**
 * 領域合併：已存在的領域只補上缺少的分類與欄位，不覆蓋使用者改過的名稱、順序等設定；
 * 不存在（或已刪除）的領域才整筆新增。
 */
async function mergeDomain(incoming: DomainConfig): Promise<boolean> {
  const cur = await db.domains.get(incoming.id);
  if (!cur || cur.deleted) {
    const maxOrder = (await db.domains.toArray()).reduce((m, d) => Math.max(m, d.order), 0);
    await db.domains.put({ ...incoming, deleted: false, order: cur?.order ?? maxOrder + 1, rev: (cur?.rev ?? 0) + 1, updatedAt: nowIso(), dirty: 1 });
    return true;
  }
  const categories = [...cur.categories];
  for (const c of incoming.categories ?? []) if (!categories.includes(c)) categories.push(c);
  const fields = [...cur.fields];
  for (const f of incoming.fields ?? []) if (!fields.some((x) => x.key === f.key)) fields.push(f);
  if (categories.length === cur.categories.length && fields.length === cur.fields.length) return false;
  await db.domains.put({ ...cur, categories, fields, rev: cur.rev + 1, updatedAt: nowIso(), dirty: 1 });
  return true;
}

/** 匯入：領域用合併；物品、組合包、出勤、建議物品以 id 合併，同 id 時 updatedAt 較新者勝 */
export async function importJson(file: File): Promise<number> {
  const text = await file.text();
  const data = JSON.parse(text) as ExportBundle;
  // 食譜檔（gearlog-recipes）也能從這裡匯入：寫進第一個啟用中的採買類領域
  if ((data as unknown as { format?: string }).format === 'gearlog-recipes') {
    const shop = (await db.domains.orderBy('order').toArray()).find((d) => !d.deleted && d.enabled && isShopping(d));
    if (!shop) throw new Error('這是食譜檔，但還沒有啟用「食材採購」類領域，請先新增一個。');
    const res = await importRecipesToDomain(shop, parseRecipeBundle(text));
    return res.added + res.updated;
  }
  if (data.app !== 'gearlog') throw new Error('不是 GearLog 的備份檔，也不是食譜檔');
  let count = 0;
  await db.transaction('rw', [db.domains, db.items, db.loadouts, db.trips, db.suggestions], async () => {
    for (const d of (data.domains ?? []) as DomainConfig[]) await mergeDomain(d);
    for (const [table, rows] of [
      [db.items, data.items],
      [db.loadouts, data.loadouts],
      [db.trips, data.trips],
      [db.suggestions, data.suggestions],
    ] as const) {
      for (const row of (rows ?? []) as { id: string; updatedAt: string }[]) {
        const cur = (await table.get(row.id)) as { updatedAt: string } | undefined;
        if (!cur || cur.updatedAt < row.updatedAt) {
          await table.put({ ...(row as object), dirty: 1 } as never);
          count++;
        }
      }
    }
  });
  return count;
}
