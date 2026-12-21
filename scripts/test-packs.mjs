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
  defaultPackOf,
  fmtNeed,
  fmtPackLabel,
  fmtUnitPrice,
  isValidPack,
  packIdentityKey,
  packsNeeded,
  packsOf,
  selectedPackOf,
} = await import('../src/features/recipes/pack.ts');

// 1. 舊版 pack 轉換為 id = 'legacy'
{
  const legacyItem = { pack: { size: 1500, unit: '包' } };
  const list = packsOf(legacyItem);
  assert.equal(list.length, 1);
  assert.deepEqual(list[0], { id: 'legacy', size: 1500, unit: '包' });
  assert.deepEqual(defaultPackOf(legacyItem), { id: 'legacy', size: 1500, unit: '包' });
}

// 2. 指定預設包裝
{
  const item = {
    packs: [
      { id: 'p1', size: 5, unit: '包', brand: '黑橋牌' },
      { id: 'p2', size: 3, unit: '包', brand: '台糖' },
    ],
    defaultPackId: 'p2',
  };
  assert.equal(packsOf(item).length, 2);
  assert.equal(defaultPackOf(item)?.id, 'p2');
  assert.equal(defaultPackOf(item)?.brand, '台糖');
  // 採買清單指定選用 p1 時覆蓋預設
  assert.equal(selectedPackOf(item, 'p1')?.id, 'p1');
  // 未指定或找不到時退回預設
  assert.equal(selectedPackOf(item, undefined)?.id, 'p2');
  assert.equal(selectedPackOf(item, 'nonexistent')?.id, 'p2');
}

// 3. 有 packs 但沒指定 defaultPackId（或對不到）時回傳第一個
{
  const item = {
    packs: [
      { id: 'a', size: 300, unit: '盒' },
      { id: 'b', size: 1000, unit: '袋' },
    ],
    defaultPackId: 'missing',
  };
  assert.equal(defaultPackOf(item)?.id, 'a');
}

// 4. 無包裝（以及明確空陣列不退回舊 pack）
{
  assert.deepEqual(packsOf(undefined), []);
  assert.deepEqual(packsOf({}), []);
  assert.equal(defaultPackOf({}), undefined);
  assert.equal(defaultPackOf(undefined), undefined);
  assert.deepEqual(packsOf({ packs: [], pack: { size: 6, unit: '包' } }), []);
  assert.equal(isValidPack({ size: 0, unit: '包' }), false);
  assert.equal(isValidPack({ size: 5, unit: '  ' }), false);
}

// 5. packsNeeded 計算
{
  assert.equal(packsNeeded(700, { size: 1500, unit: '包' }), 1);
  assert.equal(packsNeeded(10, { size: 6, unit: '包' }), 2);
  assert.equal(packsNeeded(12, { size: 6, unit: '包' }), 2);
  assert.equal(packsNeeded(0, { size: 6, unit: '包' }), 0);
  assert.equal(packsNeeded(1, { size: 0, unit: '包' }), 0);
}

// 6. 格式化與去重 key
{
  const p = { id: 'p1', size: 5, unit: '包', brand: '黑橋牌', price: 150 };
  assert.equal(fmtPackLabel(p, '條'), '黑橋牌 5 條/包');
  assert.equal(fmtUnitPrice(p, '條'), '每 條 $30');
  const shrimp = { id: 's1', size: 300, unit: '盒', price: 135 };
  assert.equal(fmtUnitPrice(shrimp, '公克'), '每 100 公克 $45');
  assert.equal(
    fmtNeed(
      { fields: { 'grocery.unit': '公克' }, packs: [{ id: 'r1', size: 1500, unit: '包' }] },
      700,
      'grocery',
    ),
    '700 公克 → 1 包',
  );
  assert.equal(
    packIdentityKey({ size: 5, unit: '包', brand: '黑橋牌' }),
    packIdentityKey({ size: 5, unit: ' 包 ', brand: '黑橋牌' }),
  );
  assert.notEqual(
    packIdentityKey({ size: 5, unit: '包', brand: '黑橋牌' }),
    packIdentityKey({ size: 5, unit: '包', brand: '台糖' }),
  );
}

console.log('OK: all pack tests passed');
