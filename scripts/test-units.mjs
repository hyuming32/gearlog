import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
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

const {
  ALLOWED_UNITS,
  compareWithBuiltin,
  computeUsageStats,
  detectUnitMismatch,
  extractBuiltinSuggestions,
  fmtBuiltinSuggestion,
  fmtShoppingConversion,
  formatUsageRange,
} = await import('../src/features/locker/units.ts');

// 1. 允許單位清單基本檢查
assert.ok(ALLOWED_UNITS.includes('公克'));
assert.ok(ALLOWED_UNITS.includes('顆'));
assert.ok(ALLOWED_UNITS.includes('盒'));

// 2. 用量範圍統計
{
  const loadouts = [
    {
      entries: [
        { itemId: 'pork', qty: 300 },
        { itemId: 'egg', qty: 2 },
        { itemId: 'salt', qty: 1, pantry: true },
      ],
    },
    {
      entries: [
        { itemId: 'pork', qty: 600 },
        { itemId: 'pork', qty: 450 }, // 同一道重複出現，recipeCount 不應重複計算
        { itemId: 'salt', qty: 2, pantry: true },
      ],
    },
    {
      deleted: true,
      entries: [{ itemId: 'pork', qty: 9999 }],
    },
  ];
  const stats = computeUsageStats(loadouts);
  const pork = stats.get('pork');
  assert.deepEqual(pork, {
    min: 300,
    max: 600,
    recipeCount: 2,
    pantryCount: 0,
    nonPantryCount: 3,
  });
  assert.equal(formatUsageRange(pork, '公克'), '300–600 公克，用在 2 道');

  const egg = stats.get('egg');
  assert.equal(formatUsageRange(egg, '顆'), '2 顆，用在 1 道');

  const salt = stats.get('salt');
  assert.equal(salt.pantryCount, 2);
  assert.equal(salt.nonPantryCount, 0);
  assert.equal(formatUsageRange(salt, '罐'), '1–2 罐，用在 2 道');

  assert.equal(formatUsageRange(undefined, '公克'), '未被食譜使用');
}

// 3. 單位不一致判斷
{
  // 單位為公克但用量只有 1–2 → 不一致
  const m1 = detectUnitMismatch('公克', {
    min: 1,
    max: 2,
    recipeCount: 3,
    pantryCount: 0,
    nonPantryCount: 3,
  });
  assert.equal(m1.mismatch, true);

  // 單位為公克且用量為 300–600 → 正常
  const m2 = detectUnitMismatch('公克', {
    min: 300,
    max: 600,
    recipeCount: 5,
    pantryCount: 0,
    nonPantryCount: 5,
  });
  assert.equal(m2.mismatch, false);

  // 單位為條但用量 100–300 → 不一致
  const m3 = detectUnitMismatch('條', {
    min: 100,
    max: 300,
    recipeCount: 2,
    pantryCount: 0,
    nonPantryCount: 2,
  });
  assert.equal(m3.mismatch, true);

  // 內建建議單位不同 → 不一致
  const m4 = detectUnitMismatch('包', undefined, '公克');
  assert.equal(m4.mismatch, true);

  // 只有 pantry 條目 → 不因用量小誤判
  const m5 = detectUnitMismatch('公克', {
    min: 1,
    max: 2,
    recipeCount: 2,
    pantryCount: 2,
    nonPantryCount: 0,
  });
  assert.equal(m5.mismatch, false);
}

// 4. 內建建議比對（只補空的 vs 全部套用）
{
  const suggestions = extractBuiltinSuggestions([
    {
      ingredients: [
        {
          name: '五花肉',
          category: '肉類',
          unit: '公克',
          packs: [{ size: 300, unit: '盒', default: true }],
        },
      ],
    },
  ]);
  const sug = suggestions.get('五花肉');
  assert.ok(sug);
  assert.equal(fmtBuiltinSuggestion(sug), '公克；1 盒 = 300 公克');

  // 完全未設定 → needsFill 與 hasDiff 都為 true，兩欄都補
  const emptyItem = { fields: {} };
  const c1 = compareWithBuiltin(emptyItem, 'grocery', sug);
  assert.equal(c1.needsFill, true);
  assert.equal(c1.hasDiff, true);
  assert.equal(c1.fillPatch.unit, '公克');
  assert.equal(c1.fillPatch.packs?.length, 1);

  // 已有自訂 unit 與 packs → needsFill 為 false（不覆蓋），但 hasDiff 為 true
  const customItem = {
    fields: { 'grocery.unit': '公斤' },
    packs: [{ id: 'p1', size: 1, unit: '盒' }],
    defaultPackId: 'p1',
  };
  const c2 = compareWithBuiltin(customItem, 'grocery', sug);
  assert.equal(c2.needsFill, false);
  assert.deepEqual(c2.fillPatch, {});
  assert.equal(c2.hasDiff, true);
  assert.equal(c2.applyPatch.unit, '公克');
  assert.equal(c2.applyPatch.packs?.[0].size, 300);

  // 只有 unit 缺 packs → fillPatch 只補 packs，不改 unit
  const partialItem = {
    fields: { 'grocery.unit': '公斤' },
  };
  const c3 = compareWithBuiltin(partialItem, 'grocery', sug);
  assert.equal(c3.needsFill, true);
  assert.equal(c3.fillPatch.unit, undefined);
  assert.equal(c3.fillPatch.packs?.length, 1);

  // 完全符合 → needsFill 與 hasDiff 都為 false
  const exactItem = {
    fields: { 'grocery.unit': '公克' },
    packs: [{ id: 'p1', size: 300, unit: '盒' }],
    defaultPackId: 'p1',
  };
  const c4 = compareWithBuiltin(exactItem, 'grocery', sug);
  assert.equal(c4.needsFill, false);
  assert.equal(c4.hasDiff, false);
}

// 5. 採買換算文字
{
  const withPack = fmtShoppingConversion(450, '公克', { size: 300, unit: '盒' });
  assert.equal(withPack.text, '需要 450 公克 → 買 2 盒（共 600 公克）');
  assert.equal(withPack.needsPack, false);
  assert.equal(withPack.packs, 2);
  assert.equal(withPack.totalQty, 600);

  const exactPack = fmtShoppingConversion(300, '公克', { size: 300, unit: '盒' });
  assert.equal(exactPack.text, '需要 300 公克 → 買 1 盒（共 300 公克）');
  assert.equal(exactPack.needsPack, false);

  const noPack = fmtShoppingConversion(450, '公克', undefined);
  assert.equal(noPack.text, '需要 450 公克');
  assert.equal(noPack.needsPack, true);
  assert.equal(noPack.packs, 0);
}

console.log('✅ test-units 全部通過');
