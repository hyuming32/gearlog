import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const TEMPLATES_DIR = resolve(__dirname, '../src/domains/templates');
const TEMPLATE_FILES = ['camping.json', 'photo.json', 'music.json', 'market3d.json', 'wishlist.json'];
const VALID_FIELD_TYPES = new Set(['text', 'number', 'select', 'boolean', 'level', 'date']);

const errors = [];

for (const file of TEMPLATE_FILES) {
  const filePath = resolve(TEMPLATES_DIR, file);
  let data;
  try {
    data = JSON.parse(readFileSync(filePath, 'utf8'));
  } catch (err) {
    errors.push(`${file}: 無法解析 JSON（${err.message}）`);
    continue;
  }

  if (data.format !== 1) {
    errors.push(`${file}: format 必須為 1（目前為 ${data.format}）`);
  }
  for (const k of ['id', 'name', 'icon', 'color']) {
    if (typeof data[k] !== 'string' || data[k].trim() === '') {
      errors.push(`${file}: 缺少必要字串欄位 ${k}`);
    }
  }

  const categories = Array.isArray(data.categories) ? data.categories : [];
  if (categories.length === 0) {
    errors.push(`${file}: categories 不可為空`);
  }
  const categorySet = new Set(categories);

  const fields = Array.isArray(data.fields) ? data.fields : [];
  const fieldKeySet = new Set();
  for (const f of fields) {
    if (!f || typeof f.key !== 'string' || f.key.trim() === '') {
      errors.push(`${file}: fields 存在無效的 key`);
      continue;
    }
    if (fieldKeySet.has(f.key)) {
      errors.push(`${file}: fields key 重複（${f.key}）`);
    }
    fieldKeySet.add(f.key);
    if (!VALID_FIELD_TYPES.has(f.type)) {
      errors.push(`${file}: 欄位 ${f.key} 的 type 無效（${f.type}）`);
    }
    if (Array.isArray(f.categories)) {
      for (const c of f.categories) {
        if (!categorySet.has(c)) {
          errors.push(`${file}: 欄位 ${f.key} 的適用分類「${c}」不在 categories 內`);
        }
      }
    }
  }

  const allowEmpty = data.kind === 'wishlist';
  const items = Array.isArray(data.suggestedItems) ? data.suggestedItems : [];
  if (!allowEmpty && (items.length < 12 || items.length > 25)) {
    errors.push(`${file}: suggestedItems 數量必須在 12～25 之間（目前為 ${items.length}）`);
  }

  const itemKeySet = new Set();
  for (const item of items) {
    if (!item || typeof item.key !== 'string' || item.key.trim() === '') {
      errors.push(`${file}: suggestedItems 存在無效的 key`);
      continue;
    }
    if (itemKeySet.has(item.key)) {
      errors.push(`${file}: suggestedItems key 重複（${item.key}）`);
    }
    itemKeySet.add(item.key);

    if (!categorySet.has(item.category)) {
      errors.push(`${file}: 建議物品「${item.name}」的分類「${item.category}」不在 categories 內`);
    }
    if (item.fields && typeof item.fields === 'object') {
      for (const fk of Object.keys(item.fields)) {
        if (!fieldKeySet.has(fk)) {
          errors.push(`${file}: 建議物品「${item.name}」引用了不存在的欄位 key「${fk}」`);
        }
      }
    }
  }

  const loadouts = Array.isArray(data.loadouts) ? data.loadouts : [];
  if (!allowEmpty && (loadouts.length < 1 || loadouts.length > 3)) {
    errors.push(`${file}: loadouts 數量必須在 1～3 之間（目前為 ${loadouts.length}）`);
  }

  for (const loadout of loadouts) {
    if (!loadout || typeof loadout.name !== 'string' || loadout.name.trim() === '') {
      errors.push(`${file}: loadouts 存在無名稱的項目`);
      continue;
    }
    const entries = Array.isArray(loadout.items) ? loadout.items : [];
    if (entries.length === 0) {
      errors.push(`${file}: 組合包「${loadout.name}」不可為空`);
    }
    for (const entry of entries) {
      if (!itemKeySet.has(entry.key)) {
        errors.push(`${file}: 組合包「${loadout.name}」引用了不存在的建議物品 key「${entry.key}」`);
      }
    }
  }
}

if (errors.length > 0) {
  for (const err of errors) {
    console.error(err);
  }
  process.exit(1);
}

console.log('OK');
