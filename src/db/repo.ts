import { db } from './db';
import type { DomainConfig, FieldDef, Item, Loadout, SyncMeta, Trip } from './types';
import { newId, nowIso } from '@/lib/id';

type NewEntity<T extends SyncMeta> = Omit<T, keyof SyncMeta> & Partial<Pick<SyncMeta, 'space'>>;
type SyncTable = 'items' | 'loadouts' | 'trips' | 'domains' | 'suggestions';

function stamp<T extends SyncMeta>(data: NewEntity<T>): T {
  const now = nowIso();
  return { space: 'personal', ...data, id: newId(), createdAt: now, updatedAt: now, rev: 1, dirty: 1 } as T;
}

function withTouch<T extends SyncMeta>(cur: T, patch: Partial<T>, now = nowIso()): T {
  return { ...cur, ...patch, updatedAt: now, rev: cur.rev + 1, dirty: 1 };
}

/** 所有寫入都經過這裡，確保 updatedAt / rev / dirty 一致，同步引擎才知道要上傳什麼 */
async function touch<T extends SyncMeta>(table: SyncTable, id: string, patch: Partial<T>) {
  const t = db.table<T, string>(table);
  const cur = await t.get(id);
  if (!cur) throw new Error(`${table}/${id} not found`);
  await t.put(withTouch(cur, patch));
}

export const itemsRepo = {
  add: async (data: NewEntity<Item>) => {
    const item = stamp<Item>(data);
    await db.items.add(item);
    return item;
  },
  update: (id: string, patch: Partial<Item>) => touch<Item>('items', id, patch),
  remove: (id: string) => touch<Item>('items', id, { deleted: true }),

  /** 軟刪除物品，並從所有未刪除的組合包移除指向它的 entry（不動出勤紀錄） */
  removeEverywhere: async (id: string) => {
    await db.transaction('rw', db.items, db.loadouts, async () => {
      const now = nowIso();
      const item = await db.items.get(id);
      if (!item) throw new Error(`items/${id} not found`);
      if (!item.deleted) {
        await db.items.put(withTouch(item, { deleted: true }, now));
      }

      const loadouts = await db.loadouts.filter((l) => !l.deleted).toArray();
      for (const l of loadouts) {
        if (!l.entries.some((e) => e.itemId === id)) continue;
        const entries = l.entries.filter((e) => e.itemId !== id);
        await db.loadouts.put(withTouch(l, { entries }, now));
      }
    });
  },
};

export const loadoutsRepo = {
  add: async (data: NewEntity<Loadout>) => {
    const l = stamp<Loadout>(data);
    await db.loadouts.add(l);
    return l;
  },
  update: (id: string, patch: Partial<Loadout>) => touch<Loadout>('loadouts', id, patch),
  remove: (id: string) => touch<Loadout>('loadouts', id, { deleted: true }),
};

export const tripsRepo = {
  add: async (data: NewEntity<Trip>) => {
    const t = stamp<Trip>(data);
    await db.trips.add(t);
    return t;
  },
  update: (id: string, patch: Partial<Trip>) => touch<Trip>('trips', id, patch),
  remove: (id: string) => touch<Trip>('trips', id, { deleted: true }),
};

export const domainsRepo = {
  update: (id: string, patch: Partial<DomainConfig>) => touch<DomainConfig>('domains', id, patch),
  remove: (id: string) => touch<DomainConfig>('domains', id, { deleted: true }),

  /** 依傳入 ID 順序重新設定領域排序 */
  reorder: async (ids: string[]) => {
    await db.transaction('rw', db.domains, async () => {
      const now = nowIso();
      for (let i = 0; i < ids.length; i += 1) {
        const cur = await db.domains.get(ids[i]);
        if (!cur || cur.deleted) continue;
        await db.domains.put(withTouch(cur, { order: i + 1 }, now));
      }
    });
  },

  /** 分類改名：同步更新領域設定與該領域所有物品的 category[domainId] */
  renameCategory: async (domainId: string, from: string, to: string) => {
    const nextName = to.trim();
    if (!nextName || from === nextName) return;

    await db.transaction('rw', db.domains, db.items, async () => {
      const domain = await db.domains.get(domainId);
      if (!domain || domain.deleted) throw new Error(`domains/${domainId} not found`);

      const now = nowIso();
      const replaced = domain.categories.map((c) => (c === from ? nextName : c));
      const categories = [...new Set(replaced)];
      await db.domains.put(withTouch(domain, { categories }, now));

      const items = await db.items.where('domains').equals(domainId).toArray();
      for (const item of items) {
        if (item.deleted || item.category[domainId] !== from) continue;
        await db.items.put(
          withTouch(item, { category: { ...item.category, [domainId]: nextName } }, now),
        );
      }
    });
  },

  /** 刪除分類：該分類下的物品改為「其他」（若領域沒有「其他」則自動補上） */
  deleteCategory: async (domainId: string, name: string) => {
    await db.transaction('rw', db.domains, db.items, async () => {
      const domain = await db.domains.get(domainId);
      if (!domain || domain.deleted) throw new Error(`domains/${domainId} not found`);

      const now = nowIso();
      const items = await db.items.where('domains').equals(domainId).toArray();
      const affected = items.filter((item) => !item.deleted && item.category[domainId] === name);

      let categories = domain.categories.filter((c) => c !== name);
      if (affected.length > 0 && !categories.includes('其他')) {
        categories = [...categories, '其他'];
      }
      await db.domains.put(withTouch(domain, { categories }, now));

      for (const item of affected) {
        await db.items.put(
          withTouch(item, { category: { ...item.category, [domainId]: '其他' } }, now),
        );
      }
    });
  },

  /** 新增專屬欄位 */
  addField: async (domainId: string, field: FieldDef) => {
    const domain = await db.domains.get(domainId);
    if (!domain || domain.deleted) throw new Error(`domains/${domainId} not found`);
    if (domain.fields.some((f) => f.key === field.key)) {
      throw new Error(`欄位 key 已存在：${field.key}`);
    }
    await db.domains.put(withTouch(domain, { fields: [...domain.fields, field] }));
  },

  /** 更新專屬欄位 */
  updateField: async (domainId: string, key: string, patch: Partial<FieldDef>) => {
    const domain = await db.domains.get(domainId);
    if (!domain || domain.deleted) throw new Error(`domains/${domainId} not found`);
    const fields = domain.fields.map((f) => (f.key === key ? { ...f, ...patch } : f));
    await db.domains.put(withTouch(domain, { fields }));
  },

  /** 移除專屬欄位（保留物品既有 fields 資料不清除） */
  removeField: async (domainId: string, key: string) => {
    const domain = await db.domains.get(domainId);
    if (!domain || domain.deleted) throw new Error(`domains/${domainId} not found`);
    const fields = domain.fields.filter((f) => f.key !== key);
    await db.domains.put(withTouch(domain, { fields }));
  },
};

/** 刪除領域時處理物品：移除該領域標籤，只屬於此領域的物品依 mode 刪除或移轉到其他領域 */
export async function removeDomainFromItems(
  domainId: string,
  mode: { orphanAction: 'delete' } | { orphanAction: 'move'; toDomain: string },
) {
  await db.transaction('rw', db.items, db.domains, async () => {
    const now = nowIso();
    const items = await db.items.where('domains').equals(domainId).toArray();
    let movedAny = false;

    for (const item of items) {
      if (item.deleted) continue;
      const remainingDomains = item.domains.filter((d) => d !== domainId);
      const nextCategory = { ...item.category };
      delete nextCategory[domainId];

      if (remainingDomains.length === 0) {
        if (mode.orphanAction === 'delete') {
          await db.items.put(withTouch(item, { domains: [], category: nextCategory, deleted: true }, now));
        } else {
          movedAny = true;
          nextCategory[mode.toDomain] = nextCategory[mode.toDomain] ?? '其他';
          await db.items.put(
            withTouch(item, { domains: [mode.toDomain], category: nextCategory }, now),
          );
        }
      } else {
        await db.items.put(withTouch(item, { domains: remainingDomains, category: nextCategory }, now));
      }
    }

    if (movedAny && mode.orphanAction === 'move') {
      const target = await db.domains.get(mode.toDomain);
      if (target && !target.deleted && !target.categories.includes('其他')) {
        await db.domains.put(withTouch(target, { categories: [...target.categories, '其他'] }, now));
      }
    }
  });
}

export const suggestionsRepo = {
  /** 確認建議物品：標記 confirmed 並將所有組合包中的 suggestionId 換成 itemId */
  confirm: async (suggestionId: string, itemId: string) => {
    await db.transaction('rw', db.suggestions, db.loadouts, async () => {
      const now = nowIso();
      const s = await db.suggestions.get(suggestionId);
      if (!s) throw new Error(`suggestions/${suggestionId} not found`);
      await db.suggestions.put(withTouch(s, { status: 'confirmed', itemId }, now));

      const loadouts = await db.loadouts.where('domain').equals(s.domain).toArray();
      for (const l of loadouts) {
        if (l.deleted) continue;
        if (!l.entries.some((e) => e.suggestionId === suggestionId)) continue;
        const entries = l.entries.map((e) =>
          e.suggestionId === suggestionId
            ? { itemId, qty: e.qty, ...(e.note !== undefined ? { note: e.note } : {}) }
            : e,
        );
        await db.loadouts.put(withTouch(l, { entries }, now));
      }
    });
  },

  /** 略過建議物品：標記 dismissed 並從組合包 entries 移除 */
  dismiss: async (id: string) => {
    await db.transaction('rw', db.suggestions, db.loadouts, async () => {
      const now = nowIso();
      const s = await db.suggestions.get(id);
      if (!s) throw new Error(`suggestions/${id} not found`);
      await db.suggestions.put(withTouch(s, { status: 'dismissed' }, now));

      const loadouts = await db.loadouts.where('domain').equals(s.domain).toArray();
      for (const l of loadouts) {
        if (l.deleted) continue;
        if (!l.entries.some((e) => e.suggestionId === id)) continue;
        const entries = l.entries.filter((e) => e.suggestionId !== id);
        await db.loadouts.put(withTouch(l, { entries }, now));
      }
    });
  },

  /** 略過該領域所有待確認的建議物品 */
  dismissAll: async (domainId: string) => {
    await db.transaction('rw', db.suggestions, db.loadouts, async () => {
      const now = nowIso();
      const pending = await db.suggestions
        .where('domain')
        .equals(domainId)
        .filter((s) => !s.deleted && s.status === 'pending')
        .toArray();
      if (pending.length === 0) return;

      const dismissedIds = new Set(pending.map((s) => s.id));
      for (const s of pending) {
        await db.suggestions.put(withTouch(s, { status: 'dismissed' }, now));
      }

      const loadouts = await db.loadouts.where('domain').equals(domainId).toArray();
      for (const l of loadouts) {
        if (l.deleted) continue;
        if (!l.entries.some((e) => e.suggestionId && dismissedIds.has(e.suggestionId))) continue;
        const entries = l.entries.filter((e) => !e.suggestionId || !dismissedIds.has(e.suggestionId));
        await db.loadouts.put(withTouch(l, { entries }, now));
      }
    });
  },
};
