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
  addLot,
  adjustLot,
  applyConsume,
  buyInQty,
  expiredLots,
  expiringSoon,
  planConsume,
  recipeCoverage,
  stockOf,
} = await import('../src/features/stock/stock.ts');

// 1. FIFO 依到期日優先（有到期日者排在無到期日前面，同無到期日再依 boughtAt 早的先）
{
  const item = {
    stockLots: [
      { id: 'no-exp-early', qty: 100, initialQty: 100, source: 'existing', boughtAt: '2026-12-01' },
      { id: 'exp-late', qty: 200, initialQty: 200, source: 'bought', boughtAt: '2026-12-10', expiresAt: '2026-12-30' },
      { id: 'exp-early', qty: 150, initialQty: 150, source: 'bought', boughtAt: '2026-12-15', expiresAt: '2026-12-22' },
      { id: 'no-exp-late', qty: 50, initialQty: 50, source: 'bought', boughtAt: '2026-12-18' },
      { id: 'zero-lot', qty: 0, initialQty: 100, source: 'bought', boughtAt: '2026-11-01', expiresAt: '2026-11-10' },
    ],
    stockMoves: [],
  };
  assert.equal(stockOf(item), 500);

  const res = planConsume(item, 400);
  assert.equal(res.shortage, 0);
  assert.deepEqual(res.plan, [
    { lotId: 'exp-early', qty: 150 },
    { lotId: 'exp-late', qty: 200 },
    { lotId: 'no-exp-early', qty: 50 },
  ]);
}

// 2. 不足量計算
{
  const item = {
    stockLots: [
      { id: 'l1', qty: 120, initialQty: 200, source: 'bought', boughtAt: '2026-12-10' },
    ],
    stockMoves: [],
  };
  const res = planConsume(item, 300);
  assert.deepEqual(res.plan, [{ lotId: 'l1', qty: 120 }]);
  assert.equal(res.shortage, 180);

  const after = applyConsume(item, res.plan, { date: '2026-12-21', reason: 'cook', refId: 'r1' });
  // 不可變：原本的物件沒有被改到
  assert.equal(item.stockLots[0].qty, 120);
  assert.equal(item.stockMoves.length, 0);
  // qty 為 0 的批次保留在陣列中
  assert.equal(after.stockLots.length, 1);
  assert.equal(after.stockLots[0].qty, 0);
  assert.equal(after.stockMoves.length, 1);
  assert.equal(after.stockMoves[0].delta, -120);
  assert.equal(after.stockMoves[0].reason, 'cook');
  assert.equal(after.stockMoves[0].refId, 'r1');
}

// 3. 新買與既有分批（不混在一起）+ adjustLot
{
  let state = { stockLots: [], stockMoves: [] };
  state = addLot(
    state,
    { id: 'lot-existing', qty: 300, initialQty: 300, source: 'existing', boughtAt: '2026-12-20' },
    { date: '2026-12-20', reason: 'existing' },
  );
  state = addLot(
    state,
    { id: 'lot-bought', qty: 500, initialQty: 500, source: 'bought', boughtAt: '2026-12-21', tripId: 't1', packId: 'p1', brand: '黑橋牌' },
    { date: '2026-12-21', reason: 'buy', refId: 't1' },
  );

  assert.equal(state.stockLots.length, 2);
  assert.equal(state.stockLots[0].source, 'existing');
  assert.equal(state.stockLots[1].source, 'bought');
  assert.equal(stockOf(state), 800);
  assert.equal(state.stockMoves.length, 2);

  const adjusted = adjustLot(state, 'lot-existing', 250, { date: '2026-12-21', reason: 'adjust' });
  assert.equal(state.stockLots[0].qty, 300); // 不可變
  assert.equal(adjusted.stockLots[0].qty, 250);
  assert.equal(adjusted.stockLots[1].qty, 500);
  assert.equal(adjusted.stockMoves[2].delta, -50);
  assert.equal(adjusted.stockMoves[2].reason, 'adjust');
}

// 4. 入庫量用包裝換算（700 公克需求、1500 公克包裝 → 入庫 1500）
{
  const rice = {
    fields: { 'grocery.unit': '公克' },
    packs: [{ id: 'p1500', size: 1500, unit: '包', brand: '池上' }],
    defaultPackId: 'p1500',
  };
  assert.equal(buyInQty({ qty: 700, packId: 'p1500' }, rice), 1500);
  assert.equal(buyInQty({ qty: 1600, packId: 'p1500' }, rice), 3000);
  // 無包裝時直接用 qty
  assert.equal(buyInQty({ qty: 3 }, { fields: { 'grocery.unit': '顆' } }), 3);
}

// 5. expiringSoon 與 expiredLots
{
  const item = {
    stockLots: [
      { id: 'past', qty: 10, initialQty: 10, source: 'bought', boughtAt: '2026-12-01', expiresAt: '2026-12-20' },
      { id: 'today', qty: 10, initialQty: 10, source: 'bought', boughtAt: '2026-12-10', expiresAt: '2026-12-21' },
      { id: 'day3', qty: 10, initialQty: 10, source: 'bought', boughtAt: '2026-12-15', expiresAt: '2026-12-24' },
      { id: 'day4', qty: 10, initialQty: 10, source: 'bought', boughtAt: '2026-12-15', expiresAt: '2026-12-25' },
      { id: 'used', qty: 0, initialQty: 10, source: 'bought', boughtAt: '2026-12-15', expiresAt: '2026-12-22' },
    ],
  };
  assert.deepEqual(expiringSoon(item, 3, '2026-12-21').map((l) => l.id), ['today', 'day3']);
  assert.deepEqual(expiredLots(item, '2026-12-21').map((l) => l.id), ['past']);
}

// 6. recipeCoverage（跳過 pantry、統計不足量與快到期食材）
{
  const itemMap = new Map([
    [
      'chicken',
      {
        id: 'chicken',
        name: '雞腿',
        stockLots: [{ id: 'c1', qty: 400, initialQty: 400, source: 'bought', boughtAt: '2026-12-18', expiresAt: '2026-12-22' }],
      },
    ],
    [
      'onion',
      {
        id: 'onion',
        name: '洋蔥',
        stockLots: [{ id: 'o1', qty: 0.5, initialQty: 2, source: 'existing', boughtAt: '2026-12-10' }],
      },
    ],
    [
      'soy',
      {
        id: 'soy',
        name: '醬油',
        stockLots: [],
      },
    ],
  ]);

  const loadout = {
    recipe: { servings: 2, steps: [], gearItemIds: [], cookLogs: [] },
    entries: [
      { itemId: 'chicken', qty: 300 },
      { itemId: 'onion', qty: 1 },
      { itemId: 'soy', qty: 2, pantry: true },
    ],
  };

  const cov = recipeCoverage(loadout, 2, itemMap, 3, '2026-12-21');
  assert.equal(cov.total, 2);
  assert.equal(cov.have, 1);
  assert.equal(cov.ratio, 0.5);
  assert.deepEqual(cov.missing, [{ itemId: 'onion', need: 1, have: 0.5, shortage: 0.5 }]);
  assert.equal(cov.expiringCount, 1);
  assert.deepEqual(cov.expiringItemIds, ['chicken']);
}

console.log('OK: all stock tests passed');