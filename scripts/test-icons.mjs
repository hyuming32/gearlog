import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');

// 讓 Node 直接載入 .ts 模組（補上相對匯入的 .ts 副檔名與 @/ 路徑別名）
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@/')) {
      const candidate = resolve(rootDir, 'src', `${specifier.slice(2)}.ts`);
      if (existsSync(candidate)) {
        return { url: pathToFileURL(candidate).href, shortCircuit: true };
      }
    }
    if (
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      !/\.(mjs|cjs|js|ts|json)$/.test(specifier) &&
      context.parentURL
    ) {
      const parentPath = fileURLToPath(context.parentURL);
      const candidate = resolve(dirname(parentPath), `${specifier}.ts`);
      if (existsSync(candidate)) {
        return { url: pathToFileURL(candidate).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
});

const { CATEGORY_ICON_MAP, FALLBACK_ICON, resolveItemIcon, iconForCategory } = await import(
  '../src/lib/itemIcon.ts'
);

const readJson = (rel) => JSON.parse(readFileSync(resolve(rootDir, rel), 'utf8'));
const iconFilePath = (slug) => resolve(rootDir, 'public/icons/fluent', `${slug}.svg`);

// 1. 檢查每個對應檔案都存在於 public/icons/fluent
function assertIconExists(slug, context) {
  const filePath = iconFilePath(slug);
  assert.ok(existsSync(filePath), `Missing icon SVG "${slug}.svg" for ${context}`);
}

assertIconExists(FALLBACK_ICON, 'FALLBACK_ICON');
for (const [cat, slug] of Object.entries(CATEGORY_ICON_MAP)) {
  assertIconExists(slug, `CATEGORY_ICON_MAP["${cat}"]`);
}

// 2. 檢查三個核心範本的 categories 與 suggestedItems
const templateFiles = [
  ['grocery', 'src/domains/templates/grocery.json'],
  ['camping', 'src/domains/templates/camping.json'],
  ['photo', 'src/domains/templates/photo.json'],
];

const reportGroup = (label, entries) => {
  let direct = 0;
  const byCategory = [];
  const byFallback = [];

  for (const { name, category } of entries) {
    const res = resolveItemIcon(name, category);
    assert.ok(res.icon, `No icon resolved for ${label}: ${name}`);
    assertIconExists(res.icon, `${label} "${name}"`);
    if (res.match === 'exact' || res.match === 'keyword') {
      direct++;
    } else if (res.match === 'category') {
      byCategory.push(`${name} (${category} -> ${res.icon})`);
    } else {
      byFallback.push(`${name} (${category ?? '無分類'} -> ${res.icon})`);
    }
  }

  const total = entries.length;
  const pct = total > 0 ? ((direct / total) * 100).toFixed(1) : '0.0';
  console.log(`\n[${label}] 總數 ${total} | 直接對到 ${direct} (${pct}%) | 分類代替 ${byCategory.length} | 通用 ${byFallback.length}`);
  if (byCategory.length > 0) console.log('  分類代替：', byCategory.join('、'));
  if (byFallback.length > 0) console.log('  通用代替：', byFallback.join('、'));

  return { total, direct, byCategory, byFallback };
};

let groceryStats;
for (const [id, rel] of templateFiles) {
  const tpl = readJson(rel);
  for (const cat of tpl.categories) {
    const url = iconForCategory(cat);
    assert.ok(url, `No category icon for ${id}: ${cat}`);
    assert.ok(CATEGORY_ICON_MAP[cat], `Category "${cat}" (${id}) not explicitly mapped in CATEGORY_ICON_MAP`);
  }
  const stats = reportGroup(
    `${id} suggestedItems`,
    tpl.suggestedItems.map((it) => ({ name: it.name, category: it.category })),
  );
  if (id === 'grocery') groceryStats = stats;
}

// 3. 檢查其他範本的 categories 也有圖示
for (const rel of [
  'src/domains/templates/music.json',
  'src/domains/templates/market3d.json',
  'src/domains/templates/wishlist.json',
]) {
  const tpl = readJson(rel);
  for (const cat of tpl.categories) {
    const url = iconForCategory(cat);
    assert.ok(url, `No category icon for ${tpl.id}: ${cat}`);
  }
}

// 4. 檢查 public/recipes/basic-100.json 的所有不重複食材
const recipesJson = readJson('public/recipes/basic-100.json');
const recipes = Array.isArray(recipesJson) ? recipesJson : recipesJson.recipes ?? [];
const ingMap = new Map();
for (const r of recipes) {
  for (const ing of r.ingredients ?? []) {
    const name = typeof ing === 'string' ? ing : ing.name;
    const category = typeof ing === 'object' ? ing.category : undefined;
    if (name && !ingMap.has(name)) ingMap.set(name, category);
  }
}
const recipeStats = reportGroup(
  'basic-100.json ingredients',
  [...ingMap.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([name, category]) => ({ name, category })),
);

// 5. 檢查關鍵字優先順序（避免「雞蛋」被「雞」吃掉）
assert.equal(resolveItemIcon('雞蛋', '蛋奶豆製品').icon, 'egg');
assert.equal(resolveItemIcon('雞腿排', '肉類').icon, 'poultry-leg');
assert.equal(resolveItemIcon('義大利麵番茄醬', '調味料').icon, 'tomato');
assert.equal(resolveItemIcon('義大利麵', '主食').icon, 'spaghetti');

// 6. 目標：食材範本直接對到 ≥ 85%
assert.ok(
  groceryStats && groceryStats.direct / groceryStats.total >= 0.85,
  `Grocery suggestedItems direct match rate below 85%: ${groceryStats?.direct}/${groceryStats?.total}`,
);
assert.ok(
  recipeStats.direct / recipeStats.total >= 0.85,
  `basic-100.json ingredients direct match rate below 85%: ${recipeStats.direct}/${recipeStats.total}`,
);

console.log('\nOK: all icon tests passed');
