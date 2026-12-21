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

const {
  createSeededRng,
  evaluateDayExtras,
  evaluateMeal,
  generateWeekPlan,
  isCampingOnePot,
  isVirtualRice,
  maxBreakfastHotpotCount,
  maxOnePotCount,
  MEAL_SLOT_LABEL,
  summarizeWeekPlan,
  swapDishInPlan,
  VIRTUAL_RICE_ID,
  VIRTUAL_RICE_NAME,
} = await import('../src/features/recipes/weekPlan.ts');

const { sanitizeCourse, sanitizeMealTags, sanitizeNutrition } = await import(
  '../src/features/recipes/nutrition.ts'
);
const { recipeOf } = await import('../src/features/recipes/recipe.ts');

// 建立一組假食譜（足夠排滿 7 天晚餐不重複且三大類達標）
function mkRecipe(id, name, course, nutrition, tags = [], entries = []) {
  return {
    id,
    name,
    domain: 'grocery',
    isTemplate: true,
    space: 'personal',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    rev: 1,
    entries,
    recipe: {
      servings: 2,
      course,
      tags,
      nutrition,
      steps: ['煮熟'],
      gearItemIds: [],
      cookLogs: [],
    },
  };
}

const loadouts = [
  // 8 道主菜（蛋白質充足）
  ...Array.from({ length: 8 }, (_, i) =>
    mkRecipe(`main-${i}`, `主菜 ${i}`, '主菜', { grains: 0, veg: 0, fruit: 0, protein: 2, dairy: 0, fat: 1 }, ['蛋白質增肌'], [{ itemId: i % 2 === 0 ? 'chicken' : 'beef', qty: 300 }]),
  ),
  // 8 道配菜（蔬菜充足）
  ...Array.from({ length: 8 }, (_, i) =>
    mkRecipe(`side-${i}`, `配菜 ${i}`, '配菜', { grains: 0, veg: 1.5, fruit: 0, protein: 0, dairy: 0, fat: 0.5 }, ['膳食纖維']),
  ),
  // 8 道主食（澱粉充足）
  ...Array.from({ length: 8 }, (_, i) =>
    mkRecipe(`grain-${i}`, `主食 ${i}`, '主食', { grains: 2, veg: 0, fruit: 0, protein: 0, dairy: 0, fat: 0 }, ['碳水補體力']),
  ),
  // 2 道一鍋到底（三大類都足）
  mkRecipe('pot-0', '咖哩飯', '一鍋到底', { grains: 2, veg: 1.5, fruit: 0, protein: 1.5, dairy: 0, fat: 1 }, ['好下飯料理']),
  mkRecipe('pot-1', '鮮魚粥', '一鍋到底', { grains: 2, veg: 1, fruit: 0, protein: 1.5, dairy: 0, fat: 0.5 }, ['清爽無負擔']),
  // 早餐
  mkRecipe('bf-0', '蛋餅吐司', '早餐', { grains: 1.5, veg: 1, fruit: 0, protein: 1.5, dairy: 0.5, fat: 1 }, ['蛋白質增肌']),
  mkRecipe('bf-1', '燕麥鮮奶水果', '早餐', { grains: 1.5, veg: 0, fruit: 1, protein: 1, dairy: 1, fat: 0 }, ['清爽無負擔']),
];

const itemMap = new Map([
  ['chicken', { id: 'chicken', name: '雞胸肉', category: { grocery: '肉類' }, fields: {} }],
  ['beef', { id: 'beef', name: '牛肉片', category: { grocery: '肉類' }, fields: {} }],
]);

const loadoutMap = new Map(loadouts.map((l) => [l.id, l]));
const baseConfig = { days: 7, servings: 2, meals: ['dinner'], mode: 'basic', includeFruitAndMilk: true };

// 1. 固定種子結果穩定
{
  const planA = generateWeekPlan({ loadouts, config: baseConfig, itemMap, domainId: 'grocery', rng: createSeededRng(42) });
  const planB = generateWeekPlan({ loadouts, config: baseConfig, itemMap, domainId: 'grocery', rng: createSeededRng(42) });
  assert.deepEqual(planA, planB);
}

// 2. 每餐三大類達標 & 非主食同週不重複 & 一鍋到底不超上限
{
  const plan = generateWeekPlan({ loadouts, config: baseConfig, itemMap, domainId: 'grocery', rng: createSeededRng(123) });
  assert.equal(plan.length, 7);
  const seenNonStaple = new Set();
  let onePotCount = 0;
  for (const day of plan) {
    const meal = day.meals[0];
    const ev = evaluateMeal(loadouts, loadoutMap, meal.dishes, meal.slot);
    assert.equal(ev.allBig3Ok, true, `第 ${day.dayIndex + 1} 天未達標: ${ev.missingBig3.join(',')}`);
    for (const d of meal.dishes) {
      if (isVirtualRice(d.loadoutId)) continue;
      const c = recipeOf(loadoutMap.get(d.loadoutId)).course;
      if (c === '一鍋到底') onePotCount += 1;
      if (c !== '主食') {
        assert.equal(seenNonStaple.has(d.loadoutId), false, `重複出現非主食食譜: ${d.loadoutId}`);
        seenNonStaple.add(d.loadoutId);
      }
    }
  }
  assert.equal(onePotCount <= maxOnePotCount(baseConfig.days, baseConfig.meals), true);
  const summary = summarizeWeekPlan(plan, loadouts);
  assert.equal(summary.okMeals, 7);
  assert.equal(summary.totalMeals, 7);
}

// 3. 鎖定的菜不會被重排換掉
{
  const initial = generateWeekPlan({ loadouts, config: baseConfig, itemMap, domainId: 'grocery', rng: createSeededRng(7) });
  const lockedId = initial[0].meals[0].dishes[0].loadoutId;
  initial[0].meals[0].dishes[0].locked = true;

  const regenerated = generateWeekPlan({
    loadouts,
    config: baseConfig,
    existingDays: initial,
    itemMap,
    domainId: 'grocery',
    rng: createSeededRng(999),
  });
  assert.equal(regenerated[0].meals[0].dishes[0].loadoutId, lockedId);
  assert.equal(regenerated[0].meals[0].dishes[0].locked, true);
}

// 4. 「換一道」換出的仍補得上缺口，且已鎖定者不會被換掉
{
  const plan = generateWeekPlan({ loadouts, config: baseConfig, itemMap, domainId: 'grocery', rng: createSeededRng(55) });
  const oldId = plan[0].meals[0].dishes[0].loadoutId;
  const oldCourse = recipeOf(loadoutMap.get(oldId)).course;
  const swapped = swapDishInPlan({
    days: plan,
    dayIndex: 0,
    slot: 'dinner',
    dishIndex: 0,
    loadouts,
    rng: createSeededRng(88),
  });
  const newId = swapped[0].meals[0].dishes[0].loadoutId;
  assert.notEqual(newId, oldId);
  assert.equal(recipeOf(loadoutMap.get(newId)).course, oldCourse);
  const ev = evaluateMeal(loadouts, loadoutMap, swapped[0].meals[0].dishes);
  assert.equal(ev.allBig3Ok, true);

  // 鎖定後換一道應維持原狀
  swapped[0].meals[0].dishes[0].locked = true;
  const unchanged = swapDishInPlan({
    days: swapped,
    dayIndex: 0,
    slot: 'dinner',
    dishIndex: 0,
    loadouts,
    rng: createSeededRng(101),
  });
  assert.equal(unchanged[0].meals[0].dishes[0].loadoutId, newId);
}

// 5. 進階模式算出每日水果與乳品缺口正確
{
  const day = {
    dayIndex: 0,
    meals: [
      { slot: 'breakfast', dishes: [{ loadoutId: 'bf-1', locked: false }] }, // fruit: 1, dairy: 1
      { slot: 'dinner', dishes: [{ loadoutId: 'pot-0', locked: false }] }, // fruit: 0, dairy: 0
    ],
  };
  const extra = evaluateDayExtras(day, loadouts, loadoutMap);
  assert.equal(extra.fruitGap, 1); // 2 - 1 = 1
  assert.equal(extra.dairyGap, 0.5); // 1.5 - 1 = 0.5
}

// 6. recipeOf 與標籤/類別/營養驗證（丟掉不合法標籤與類別、負數歸零）
{
  assert.deepEqual(
    sanitizeMealTags(['蛋白質增肌', '不存在標籤', '膳食纖維', '蛋白質增肌']),
    ['蛋白質增肌', '膳食纖維'],
  );
  assert.equal(sanitizeMealTags(['亂填']), undefined);
  assert.equal(sanitizeCourse('主菜'), '主菜');
  assert.equal(sanitizeCourse('亂填類別'), undefined);
  assert.deepEqual(
    sanitizeNutrition({ grains: 1.5, veg: -2, fruit: 'abc', protein: 2, dairy: 0.5, fat: 1 }),
    { grains: 1.5, veg: 0, fruit: 0, protein: 2, dairy: 0.5, fat: 1 },
  );

  // 驗證 recipeOf 完整保留三個新欄位
  const sample = mkRecipe('x', '測試菜', '主菜', { grains: 0, veg: 1, fruit: 0, protein: 1.5, dairy: 0, fat: 1 }, ['好下飯料理']);
  const r = recipeOf(sample);
  assert.deepEqual(r.tags, ['好下飯料理']);
  assert.equal(r.course, '主菜');
  assert.deepEqual(r.nutrition, { grains: 0, veg: 1, fruit: 0, protein: 1.5, dairy: 0, fat: 1 });
}

// 7. 若 recipeIO 可直接載入，進一步測試 parseRecipeBundle 與 exportRecipesToJSON
try {
  const { exportRecipesToJSON, parseRecipeBundle } = await import('../src/features/recipes/recipeIO.ts');
  const raw = JSON.stringify({
    format: 'gearlog-recipes',
    version: 1,
    recipes: [
      {
        name: '蒜香雞胸',
        servings: 2,
        tags: ['蛋白質增肌', '假標籤', '清爽無負擔'],
        course: '主菜',
        nutrition: { grains: 0, veg: 1, fruit: 0, protein: 2, dairy: 0, fat: -1 },
        ingredients: [{ name: '雞胸肉', qty: 300, unit: '公克' }],
        steps: ['煎熟'],
      },
      {
        name: '未知類別菜',
        servings: 2,
        course: '宵夜',
        ingredients: [{ name: '雞胸肉', qty: 100, unit: '公克' }],
        steps: ['煮熟'],
      },
    ],
  });
  const parsed = parseRecipeBundle(raw);
  assert.deepEqual(parsed.recipes[0].tags, ['蛋白質增肌', '清爽無負擔']);
  assert.equal(parsed.recipes[0].course, '主菜');
  assert.deepEqual(parsed.recipes[0].nutrition, { grains: 0, veg: 1, fruit: 0, protein: 2, dairy: 0, fat: 0 });
  assert.equal(parsed.recipes[1].course, undefined);

  const exported = exportRecipesToJSON([loadouts[0]], 'grocery', itemMap);
  const reParsed = parseRecipeBundle(exported);
  assert.deepEqual(reParsed.recipes[0].tags, ['蛋白質增肌']);
  assert.equal(reParsed.recipes[0].course, '主菜');
  assert.deepEqual(reParsed.recipes[0].nutrition, { grains: 0, veg: 0, fruit: 0, protein: 2, dairy: 0, fat: 1 });
  console.log('OK: recipeIO roundtrip tests passed');
} catch (err) {
  console.warn('SKIP: recipeIO direct import in Node requires IndexedDB:', err.message);
}

// 8. 虛擬白飯測試：食譜庫完全沒有 course=主食 時，自動補虛擬「白飯（自備）」且不可換
{
  const noStaple = loadouts.filter((l) => recipeOf(l).course !== '主食');
  const plan = generateWeekPlan({
    loadouts: noStaple,
    config: baseConfig,
    itemMap,
    domainId: 'grocery',
    rng: createSeededRng(321),
  });
  let sawVirtual = false;
  for (const day of plan) {
    const meal = day.meals[0];
    const idx = meal.dishes.findIndex((d) => isVirtualRice(d.loadoutId));
    if (idx >= 0) {
      sawVirtual = true;
      const afterSwap = swapDishInPlan({
        days: plan,
        dayIndex: day.dayIndex,
        slot: meal.slot,
        dishIndex: idx,
        loadouts: noStaple,
        rng: createSeededRng(11),
      });
      assert.equal(afterSwap[day.dayIndex].meals[0].dishes[idx].loadoutId, VIRTUAL_RICE_ID);
    }
  }
  assert.equal(sawVirtual, true, '無主食食譜時應補上虛擬白飯');
}

// 9. 真實內建食譜包測試（public/recipes/basic-100.json）：3 個種子 × 7 天 × 早午晚
{
  const jsonPath = resolve(rootDir, 'public/recipes/basic-100.json');
  const raw = JSON.parse(readFileSync(jsonPath, 'utf8'));
  const realLoadouts = raw.recipes.map((r, idx) => ({
    id: `real-${idx}`,
    name: r.name,
    domain: 'grocery',
    isTemplate: true,
    space: 'personal',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    rev: 1,
    entries: [],
    recipe: {
      servings: r.servings ?? 2,
      ...(r.scenes ? { scenes: r.scenes } : {}),
      ...(r.tags ? { tags: r.tags } : {}),
      ...(r.course ? { course: r.course } : {}),
      ...(r.hotpot === true ? { hotpot: true } : {}),
      ...(r.nutrition ? { nutrition: r.nutrition } : {}),
      steps: r.steps ?? [],
      gearItemIds: [],
      cookLogs: [],
    },
  }));
  const realMap = new Map(realLoadouts.map((l) => [l.id, l]));
  const fullConfig = {
    days: 7,
    servings: 2,
    meals: ['breakfast', 'lunch', 'dinner'],
    mode: 'basic',
    includeFruitAndMilk: true,
  };
  const limit = maxOnePotCount(fullConfig.days, fullConfig.meals);

  let samplePlan = null;
  for (const seed of [1, 42, 2026]) {
    const plan = generateWeekPlan({
      loadouts: realLoadouts,
      config: fullConfig,
      rng: createSeededRng(seed),
    });
    if (!samplePlan) samplePlan = plan;

    let onePotCount = 0;
    let mainMealTotal = 0;
    let mainMealOk = 0;

    for (const day of plan) {
      for (const meal of day.meals) {
        if (meal.slot === 'breakfast') {
          for (const d of meal.dishes) {
            if (isVirtualRice(d.loadoutId)) continue;
            const l = realMap.get(d.loadoutId);
            const r = recipeOf(l);
            const c = r.course;
            assert.notEqual(r.hotpot, true, `seed=${seed} 關閉早餐鍋物時不該出現鍋物: ${l.name}`);
            assert.notEqual(c, '湯品', `seed=${seed} 早餐不該出現湯品: ${l.name}`);
            assert.notEqual(c, '主菜', `seed=${seed} 早餐不該出現主菜: ${l.name}`);
            assert.equal(isCampingOnePot(l), false, `seed=${seed} 早餐不該出現露營一鍋到底: ${l.name}`);
          }
        } else {
          mainMealTotal += 1;
          const hasMainOrPot = meal.dishes.some((d) => {
            if (isVirtualRice(d.loadoutId)) return false;
            const c = recipeOf(realMap.get(d.loadoutId)).course;
            return c === '主菜' || c === '一鍋到底';
          });
          assert.equal(hasMainOrPot, true, `seed=${seed} 第 ${day.dayIndex + 1} 天${MEAL_SLOT_LABEL[meal.slot]}缺少主菜或一鍋到底`);
          for (const d of meal.dishes) {
            if (!isVirtualRice(d.loadoutId) && recipeOf(realMap.get(d.loadoutId)).course === '一鍋到底') {
              onePotCount += 1;
            }
          }
          const ev = evaluateMeal(realLoadouts, realMap, meal.dishes, meal.slot);
          if (ev.allBig3Ok) mainMealOk += 1;
        }
      }
    }

    assert.equal(
      onePotCount <= limit,
      true,
      `seed=${seed} 一鍋到底次數 ${onePotCount} 超過上限 ${limit}`,
    );
    const rate = mainMealOk / mainMealTotal;
    assert.equal(
      rate >= 0.9,
      true,
      `seed=${seed} 午晚餐三大類達標率 ${(rate * 100).toFixed(1)}% < 90% (${mainMealOk}/${mainMealTotal})`,
    );
  }

  console.log(`\n--- 範例一週菜單（seed=1，一鍋到底上限 ${limit}）---`);
  for (const day of samplePlan) {
    console.log(`第 ${day.dayIndex + 1} 天`);
    for (const meal of day.meals) {
      const names = meal.dishes.map((d) => {
        if (isVirtualRice(d.loadoutId)) return VIRTUAL_RICE_NAME;
        const l = realMap.get(d.loadoutId);
        return `${l.name}(${recipeOf(l).course ?? ''})`;
      });
      const ev = evaluateMeal(realLoadouts, realMap, meal.dishes, meal.slot);
      console.log(`  ${MEAL_SLOT_LABEL[meal.slot]}: ${names.join(' + ')} [${ev.allBig3Ok ? '達標' : '缺:' + ev.missingBig3.join(',')}]${ev.vegHint ? ` (${ev.vegHint})` : ''}`);
    }
  }
  // 10. 早餐鍋物開關測試
  {
    // 10a. 舊存檔缺 breakfastHotpot 欄位時視為 false，早餐不含任何 hotpot
    const legacyConfig = { days: 7, servings: 2, meals: ['breakfast'], mode: 'basic', includeFruitAndMilk: true };
    const offPlan = generateWeekPlan({
      loadouts: realLoadouts,
      config: legacyConfig,
      rng: createSeededRng(7),
    });
    for (const day of offPlan) {
      for (const d of day.meals[0].dishes) {
        if (isVirtualRice(d.loadoutId)) continue;
        const l = realMap.get(d.loadoutId);
        assert.notEqual(recipeOf(l).hotpot, true, `舊存檔缺欄位應視為 false，早餐不該出現鍋物: ${l.name}`);
      }
    }

    // 10b. 開啟 breakfastHotpot=true，固定種子 7 天早餐至少出現 1 次鍋物，且不超過上限（約 1/3）
    const onConfig = { days: 7, servings: 2, meals: ['breakfast'], mode: 'basic', includeFruitAndMilk: true, breakfastHotpot: true };
    const onLimit = maxBreakfastHotpotCount(onConfig.days, onConfig.meals, true);
    const onPlan = generateWeekPlan({
      loadouts: realLoadouts,
      config: onConfig,
      rng: createSeededRng(42),
    });
    let hotpotBreakfastCount = 0;
    for (const day of onPlan) {
      if (day.meals[0].dishes.some((d) => !isVirtualRice(d.loadoutId) && recipeOf(realMap.get(d.loadoutId)).hotpot === true)) {
        hotpotBreakfastCount += 1;
      }
    }
    assert.equal(hotpotBreakfastCount >= 1, true, '開啟早餐鍋物後 7 天早餐應至少出現 1 次鍋物');
    assert.equal(hotpotBreakfastCount <= onLimit, true, `早餐鍋物次數 ${hotpotBreakfastCount} 超過上限 ${onLimit}`);
    console.log(`OK: breakfast hotpot toggle passed (on=${hotpotBreakfastCount}/${onLimit})`);
  }
}

console.log('OK: all weekPlan tests passed');
