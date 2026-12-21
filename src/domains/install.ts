import { db } from '@/db/db';
import type { DomainConfig, FieldDef, FieldType, FieldValue, Item, Loadout, LoadoutEntry, PackOption, PackOptionJSON, Suggestion } from '@/db/types';
import { defaultPackOf, packsOf } from '@/features/recipes/pack';
import { newId, nowIso } from '@/lib/id';
import type { DomainTemplate, InstallSelection, TemplateItem, TemplateLoadout } from './templateTypes';

function toPackOptions(item: Pick<TemplateItem, 'pack' | 'packs'>): { packs: PackOption[]; defaultPackId?: string } {
  const inputs: PackOptionJSON[] =
    item.packs && item.packs.length > 0
      ? item.packs
      : item.pack
        ? [{ size: item.pack.size, unit: item.pack.unit }]
        : [];
  if (inputs.length === 0) return { packs: [] };
  let defaultPackId: string | undefined;
  const packs: PackOption[] = inputs.map((p) => {
    const id = newId();
    if (p.default && !defaultPackId) defaultPackId = id;
    return {
      id,
      size: p.size,
      unit: p.unit.trim(),
      ...(p.brand?.trim() ? { brand: p.brand.trim() } : {}),
      ...(p.label?.trim() ? { label: p.label.trim() } : {}),
      ...(p.store?.trim() ? { store: p.store.trim() } : {}),
      ...(p.price !== undefined && Number.isFinite(p.price) && p.price > 0 ? { price: p.price } : {}),
    };
  });
  return { packs, defaultPackId: defaultPackId ?? packs[0].id };
}

const VALID_FIELD_TYPES = new Set<FieldType>(['text', 'number', 'select', 'boolean', 'level', 'date']);

/** 取得範本的預設全選設定 */
export function defaultSelection(t: DomainTemplate): InstallSelection {
  return {
    name: t.name,
    icon: t.icon,
    categories: [...t.categories],
    fieldKeys: t.fields.map((f) => f.key),
    itemKeys: t.suggestedItems.map((i) => i.key),
    loadoutNames: t.loadouts.map((l) => l.name),
  };
}

/** 依範本與使用者勾選項目安裝領域（單一交易內寫入領域、建議物品、組合包） */
export async function installTemplate(t: DomainTemplate, sel: InstallSelection): Promise<DomainConfig> {
  // 採買類與想買清單範本：建議物品直接建立成物品（wishlist 類標記 ownership='wishlist'）
  const directItems = t.kind === 'shopping' || t.kind === 'wishlist';
  const asWishlist = t.kind === 'wishlist';
  return db.transaction('rw', [db.domains, db.suggestions, db.loadouts, db.items], async () => {
    const existing = await db.domains.toArray();
    const existingIds = new Set(existing.map((d) => d.id));

    let domainId = t.id;
    if (existingIds.has(domainId)) {
      let suffix = 2;
      while (existingIds.has(`${t.id}-${suffix}`)) {
        suffix += 1;
      }
      domainId = `${t.id}-${suffix}`;
    }

    const now = nowIso();
    const maxOrder = existing.reduce((max, d) => Math.max(max, d.order), 0);

    const selectedFieldKeys = new Set(sel.fieldKeys);
    const fields: FieldDef[] = t.fields
      .filter((f) => selectedFieldKeys.has(f.key))
      .map((f) => ({ ...f, key: `${domainId}.${f.key}` }));

    const categories = [...sel.categories];
    const selectedCategorySet = new Set(categories);

    const selectedItemKeys = new Set(sel.itemKeys);
    const keyToSuggestionId = new Map<string, string>();
    const keyToItemId = new Map<string, string>();
    const suggestions: Suggestion[] = [];
    const items: Item[] = [];

    for (const item of t.suggestedItems) {
      if (!selectedItemKeys.has(item.key)) continue;

      let category = item.category;
      if (!selectedCategorySet.has(category)) {
        category = '其他';
        if (!selectedCategorySet.has('其他')) {
          categories.push('其他');
          selectedCategorySet.add('其他');
        }
      }

      const prefixedFields: Record<string, FieldValue> = {};
      if (item.fields) {
        for (const [k, v] of Object.entries(item.fields)) {
          if (selectedFieldKeys.has(k)) {
            prefixedFields[`${domainId}.${k}`] = v;
          }
        }
      }

      if (directItems) {
        const itemId = newId();
        keyToItemId.set(item.key, itemId);
        const { packs, defaultPackId } = toPackOptions(item);
        items.push({
          id: itemId,
          space: 'personal',
          createdAt: now,
          updatedAt: now,
          rev: 1,
          dirty: 1,
          name: item.name,
          domains: [domainId],
          category: { [domainId]: category },
          priority: { [domainId]: 'normal' },
          ...(item.weightG !== undefined ? { weightG: item.weightG } : {}),
          ...(packs.length > 0 ? { packs, defaultPackId } : {}),
          quantity: item.qty ?? 1,
          status: 'ok',
          ...(t.kind === 'shopping' ? { starred: true } : {}),
          ...(asWishlist ? { ownership: 'wishlist' as const, wish: { addedAt: now.slice(0, 10) } } : {}),
          fields: prefixedFields,
          photoIds: [],
        });
        continue;
      }

      const suggestionId = newId();
      keyToSuggestionId.set(item.key, suggestionId);
      suggestions.push({
        id: suggestionId,
        space: 'personal',
        createdAt: now,
        updatedAt: now,
        rev: 1,
        dirty: 1,
        domain: domainId,
        name: item.name,
        category,
        qty: item.qty ?? 1,
        ...(item.weightG !== undefined ? { weightG: item.weightG } : {}),
        ...(Object.keys(prefixedFields).length > 0 ? { fields: prefixedFields } : {}),
        status: 'pending',
      });
    }

    const selectedLoadouts = new Set(sel.loadoutNames);
    const loadouts: Loadout[] = [];

    for (const tplLoadout of t.loadouts) {
      if (!selectedLoadouts.has(tplLoadout.name)) continue;

      const entries = tplLoadout.items
        .map((entry): LoadoutEntry | null => {
          const itemId = keyToItemId.get(entry.key);
          if (itemId) return { itemId, qty: entry.qty ?? 1 };
          const suggestionId = keyToSuggestionId.get(entry.key);
          if (!suggestionId) return null;
          return { suggestionId, qty: entry.qty ?? 1 };
        })
        .filter((e): e is LoadoutEntry => e !== null);

      // 移除未選到的建議物品後若變成空的組合包，就不建立
      if (entries.length === 0) continue;

      loadouts.push({
        id: newId(),
        space: 'personal',
        createdAt: now,
        updatedAt: now,
        rev: 1,
        dirty: 1,
        name: tplLoadout.name,
        domain: domainId,
        isTemplate: true,
        entries,
      });
    }

    const domain: DomainConfig = {
      id: domainId,
      space: 'personal',
      createdAt: now,
      updatedAt: now,
      rev: 1,
      dirty: 1,
      name: sel.name?.trim() || t.name,
      icon: sel.icon || t.icon,
      color: t.color,
      description: t.description,
      templateId: t.id,
      ...(t.kind ? { kind: t.kind } : {}),
      categories,
      fields,
      order: maxOrder + 1,
      enabled: true,
    };

    await db.domains.add(domain);
    if (suggestions.length > 0) {
      await db.suggestions.bulkAdd(suggestions);
    }
    if (items.length > 0) {
      await db.items.bulkAdd(items);
    }
    if (loadouts.length > 0) {
      await db.loadouts.bulkAdd(loadouts);
    }

    return domain;
  });
}

/** 建立空白自訂領域 */
export async function createBlankDomain(name: string, icon: string): Promise<DomainConfig> {
  const existing = await db.domains.toArray();
  const maxOrder = existing.reduce((max, d) => Math.max(max, d.order), 0);
  const now = nowIso();

  const domain: DomainConfig = {
    id: newId(),
    space: 'personal',
    createdAt: now,
    updatedAt: now,
    rev: 1,
    dirty: 1,
    name: name.trim() || '自訂領域',
    icon: icon || '📦',
    color: '#4a5568',
    categories: ['其他'],
    fields: [],
    order: maxOrder + 1,
    enabled: true,
  };

  await db.domains.add(domain);
  return domain;
}

/** 將現有領域匯出成範本 JSON（不含價格與照片） */
export async function exportDomainAsTemplate(domainId: string): Promise<DomainTemplate> {
  const domain = await db.domains.get(domainId);
  if (!domain || domain.deleted) {
    throw new Error(`找不到領域：${domainId}`);
  }

  const prefix = `${domainId}.`;
  const stripPrefix = (k: string) => (k.startsWith(prefix) ? k.slice(prefix.length) : k);

  const categories = [...domain.categories];
  const categorySet = new Set(categories);

  const fields: FieldDef[] = domain.fields.map((f) => ({
    ...f,
    key: stripPrefix(f.key),
  }));
  const fieldKeySet = new Set(fields.map((f) => f.key));

  const items = await db.items
    .where('domains')
    .equals(domainId)
    .filter((i) => !i.deleted && i.ownership !== 'wishlist')
    .toArray();
  const itemIds = new Set(items.map((i) => i.id));

  const suggestedItems: TemplateItem[] = items.map((item) => {
    const cat = item.category[domainId] ?? '其他';
    if (!categorySet.has(cat)) {
      categories.push(cat);
      categorySet.add(cat);
    }

    const exportedFields: Record<string, FieldValue> = {};
    for (const [k, v] of Object.entries(item.fields)) {
      if (!k.startsWith(prefix)) continue;
      const stripped = k.slice(prefix.length);
      if (fieldKeySet.has(stripped)) {
        exportedFields[stripped] = v;
      }
    }

    const itemPacks = packsOf(item);
    const defPack = defaultPackOf(item);
    const exportedPacks: PackOptionJSON[] = itemPacks.map((p) => ({
      size: p.size,
      unit: p.unit,
      ...(p.brand ? { brand: p.brand } : {}),
      ...(p.label ? { label: p.label } : {}),
      ...(p.store ? { store: p.store } : {}),
      ...(p.price !== undefined ? { price: p.price } : {}),
      ...(defPack && p.id === defPack.id ? { default: true } : {}),
    }));

    return {
      key: item.id,
      name: item.name,
      category: cat,
      qty: item.quantity,
      ...(item.weightG !== undefined ? { weightG: item.weightG } : {}),
      ...(exportedPacks.length > 0 ? { packs: exportedPacks } : {}),
      ...(Object.keys(exportedFields).length > 0 ? { fields: exportedFields } : {}),
    };
  });

  const rawLoadouts = await db.loadouts
    .where('domain')
    .equals(domainId)
    .filter((l) => !l.deleted)
    .toArray();

  const loadouts: TemplateLoadout[] = rawLoadouts
    .map((l) => ({
      name: l.name,
      items: l.entries
        .filter((e): e is { itemId: string; qty: number } => Boolean(e.itemId && itemIds.has(e.itemId)))
        .map((e) => ({ key: e.itemId, qty: e.qty })),
    }))
    .filter((l) => l.items.length > 0);

  return {
    format: 1,
    id: domain.id,
    name: domain.name,
    icon: domain.icon,
    color: domain.color,
    description: domain.description ?? '',
    ...(domain.kind ? { kind: domain.kind } : {}),
    categories,
    fields,
    suggestedItems,
    loadouts,
  };
}

/** 驗證並解析匯入的範本 JSON，格式不符時丟出中文錯誤訊息 */
export function parseTemplate(json: unknown): DomainTemplate {
  if (!json || typeof json !== 'object' || Array.isArray(json)) {
    throw new Error('範本格式錯誤：必須是 JSON 物件');
  }

  const obj = json as Record<string, unknown>;
  if (obj.format !== 1) {
    throw new Error(`不支援的範本格式版本：${String(obj.format ?? '未指定')}（目前僅支援 format: 1）`);
  }

  for (const key of ['id', 'name', 'icon', 'color'] as const) {
    if (typeof obj[key] !== 'string' || obj[key].trim() === '') {
      throw new Error(`範本缺少必要欄位或格式錯誤：${key}`);
    }
  }

  if (obj.description !== undefined && typeof obj.description !== 'string') {
    throw new Error('範本欄位 description 必須為文字');
  }

  if (!Array.isArray(obj.categories) || obj.categories.length === 0 || !obj.categories.every((c) => typeof c === 'string' && c.trim() !== '')) {
    throw new Error('範本必須包含至少一個有效的分類（categories）');
  }
  const categorySet = new Set<string>(obj.categories);

  if (!Array.isArray(obj.fields)) {
    throw new Error('範本欄位 fields 必須為陣列');
  }
  const fieldKeySet = new Set<string>();
  for (const rawField of obj.fields) {
    if (!rawField || typeof rawField !== 'object' || Array.isArray(rawField)) {
      throw new Error('範本欄位定義（fields）項目必須為物件');
    }
    const f = rawField as Record<string, unknown>;
    if (typeof f.key !== 'string' || f.key.trim() === '') {
      throw new Error('範本欄位定義缺少有效的 key');
    }
    if (fieldKeySet.has(f.key)) {
      throw new Error(`範本欄位 key 重複：${f.key}`);
    }
    fieldKeySet.add(f.key);

    if (typeof f.label !== 'string' || f.label.trim() === '') {
      throw new Error(`範本欄位「${f.key}」缺少顯示名稱（label）`);
    }
    if (typeof f.type !== 'string' || !VALID_FIELD_TYPES.has(f.type as FieldType)) {
      throw new Error(`範本欄位「${f.key}」的類型無效：${String(f.type)}`);
    }
    if (f.categories !== undefined) {
      if (!Array.isArray(f.categories) || !f.categories.every((c) => typeof c === 'string')) {
        throw new Error(`範本欄位「${f.key}」的 categories 必須為字串陣列`);
      }
    }
  }

  if (!Array.isArray(obj.suggestedItems)) {
    throw new Error('範本欄位 suggestedItems 必須為陣列');
  }
  const itemKeySet = new Set<string>();
  for (const rawItem of obj.suggestedItems) {
    if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) {
      throw new Error('建議物品（suggestedItems）項目必須為物件');
    }
    const item = rawItem as Record<string, unknown>;
    if (typeof item.key !== 'string' || item.key.trim() === '') {
      throw new Error('建議物品缺少有效的 key');
    }
    if (itemKeySet.has(item.key)) {
      throw new Error(`建議物品 key 重複：${item.key}`);
    }
    itemKeySet.add(item.key);

    if (typeof item.name !== 'string' || item.name.trim() === '') {
      throw new Error(`建議物品「${item.key}」缺少名稱（name）`);
    }
    if (typeof item.category !== 'string' || !categorySet.has(item.category)) {
      throw new Error(`建議物品「${item.name}」的分類「${String(item.category)}」不在範本 categories 內`);
    }
    if (item.pack !== undefined) {
      if (!item.pack || typeof item.pack !== 'object' || Array.isArray(item.pack)) {
        throw new Error(`建議物品「${item.name}」的 pack 必須為物件`);
      }
      const p = item.pack as Record<string, unknown>;
      if (typeof p.size !== 'number' || !Number.isFinite(p.size) || p.size <= 0) {
        throw new Error(`建議物品「${item.name}」的 pack.size 必須是大於 0 的數字`);
      }
      if (typeof p.unit !== 'string' || p.unit.trim() === '') {
        throw new Error(`建議物品「${item.name}」的 pack.unit 必須為非空字串`);
      }
    }
    if (item.packs !== undefined) {
      if (!Array.isArray(item.packs)) {
        throw new Error(`建議物品「${item.name}」的 packs 必須為陣列`);
      }
      for (const rawPack of item.packs) {
        if (!rawPack || typeof rawPack !== 'object' || Array.isArray(rawPack)) {
          throw new Error(`建議物品「${item.name}」的 packs 項目必須為物件`);
        }
        const p = rawPack as Record<string, unknown>;
        if (typeof p.size !== 'number' || !Number.isFinite(p.size) || p.size <= 0) {
          throw new Error(`建議物品「${item.name}」的 packs.size 必須是大於 0 的數字`);
        }
        if (typeof p.unit !== 'string' || p.unit.trim() === '') {
          throw new Error(`建議物品「${item.name}」的 packs.unit 必須為非空字串`);
        }
      }
    }
    if (item.fields !== undefined) {
      if (!item.fields || typeof item.fields !== 'object' || Array.isArray(item.fields)) {
        throw new Error(`建議物品「${item.name}」的 fields 必須為物件`);
      }
      for (const fk of Object.keys(item.fields as Record<string, unknown>)) {
        if (!fieldKeySet.has(fk)) {
          throw new Error(`建議物品「${item.name}」引用了不存在的欄位 key：${fk}`);
        }
      }
    }
  }

  if (!Array.isArray(obj.loadouts)) {
    throw new Error('範本欄位 loadouts 必須為陣列');
  }
  for (const rawLoadout of obj.loadouts) {
    if (!rawLoadout || typeof rawLoadout !== 'object' || Array.isArray(rawLoadout)) {
      throw new Error('組合包範本（loadouts）項目必須為物件');
    }
    const l = rawLoadout as Record<string, unknown>;
    if (typeof l.name !== 'string' || l.name.trim() === '') {
      throw new Error('組合包範本缺少名稱（name）');
    }
    if (!Array.isArray(l.items)) {
      throw new Error(`組合包「${l.name}」缺少 items 陣列`);
    }
    for (const rawEntry of l.items) {
      if (!rawEntry || typeof rawEntry !== 'object' || Array.isArray(rawEntry)) {
        throw new Error(`組合包「${l.name}」的項目必須為物件`);
      }
      const e = rawEntry as Record<string, unknown>;
      if (typeof e.key !== 'string' || !itemKeySet.has(e.key)) {
        throw new Error(`組合包「${l.name}」引用了不存在的建議物品 key：${String(e.key)}`);
      }
    }
  }

  return {
    format: 1,
    id: (obj.id as string).trim(),
    name: (obj.name as string).trim(),
    icon: (obj.icon as string).trim(),
    color: (obj.color as string).trim(),
    description: typeof obj.description === 'string' ? obj.description : '',
    ...(obj.kind === 'shopping' || obj.kind === 'gear' || obj.kind === 'wishlist' ? { kind: obj.kind } : {}),
    categories: obj.categories as string[],
    fields: obj.fields as FieldDef[],
    suggestedItems: obj.suggestedItems as TemplateItem[],
    loadouts: obj.loadouts as TemplateLoadout[],
  };
}

/**
 * 一次性：已經在用的使用者自動加上內建領域（例如食材採購、想買還沒買）。
 * 每個範本各自記錄旗標，只做一次，之後使用者刪掉也不會再自動加回來。
 */
export async function ensureBuiltinDomain(t: DomainTemplate): Promise<void> {
  const flagKey = `autoInstalled.${t.id}`;
  if (await db.settings.get(flagKey)) return;
  const domains = await db.domains.filter((d) => !d.deleted).toArray();
  // 全新使用者交給歡迎頁挑範本
  if (domains.length > 0 && !domains.some((d) => d.templateId === t.id)) {
    await installTemplate(t, defaultSelection(t));
  }
  await db.settings.put({ key: flagKey, value: nowIso() });
}
