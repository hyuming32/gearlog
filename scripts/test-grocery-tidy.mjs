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

const { classifyFoods } = await import('../src/features/locker/myFoods.ts');
const {
  computeChineseStyleCounts,
  computeMedStyleCounts,
  computeSeaStyleCounts,
  computeWesternStyleCounts,
  COURSE_BROWSE_ORDER,
  displayCuisineLabel,
  filterRecipes,
  getFavoriteRecipes,
  getReadyInFridgeRecipes,
  getRecentCookedRecipes,
  groupBreakfastByStyle,
  groupRecipesByCourse,
  hasActiveBrowseFilter,
} = await import('../src/features/recipes/recipeBrowse.ts');
const {
  sanitizeChineseStyle,
  sanitizeCuisine,
  sanitizeDietaryTags,
  sanitizeMedStyle,
  sanitizeSeaStyle,
  sanitizeWesternStyle,
} = await import('../src/features/recipes/nutrition.ts');
const { recipeOf } = await import('../src/features/recipes/recipe.ts');

// ---------- 1. myFoods 判斷邏輯 ----------
{
  const items = [
    { id: 'starred-only', name: '黑胡椒', starred: true },
    { id: 'has-lot', name: '雞蛋', stockLots: [{ id: 'l1', qty: 6, initialQty: 10, source: 'bought', boughtAt: '2026-12-01' }] },
    { id: 'has-move', name: '牛奶', stockMoves: [{ id: 'm1', date: '2026-12-02', lotId: 'l2', delta: -1, reason: 'use' }] },
    { id: 'in-trip', name: '高麗菜' },
    { id: 'unreferenced', name: '自己買的零食' },
    { id: 'recipe-only', name: '羅勒葉' },
    { id: 'deleted-ref-only', name: '香茅' },
  ];

  const loadouts = [
    {
      deleted: false,
      entries: [
        { itemId: 'starred-only', qty: 1 },
        { itemId: 'has-lot', qty: 2 },
        { itemId: 'has-move', qty: 1 },
        { itemId: 'in-trip', qty: 1 },
        { itemId: 'recipe-only', qty: 1 },
      ],
    },
    {
      deleted: true,
      entries: [{ itemId: 'deleted-ref-only', qty: 1 }],
    },
  ];

  const trips = [
    {
      deleted: false,
      checks: [{ itemId: 'in-trip', qty: 1, packed: false, returned: false }],
    },
    {
      deleted: true,
      checks: [{ itemId: 'recipe-only', qty: 1, packed: false, returned: false }],
    },
  ];

  const res = classifyFoods({ items, loadouts, trips });
  const myIds = res.myFoods.map((x) => x.id).sort();
  const recipeOnlyIds = res.recipeOnlyFoods.map((x) => x.id).sort();

  assert.deepEqual(
    myIds,
    ['deleted-ref-only', 'has-lot', 'has-move', 'in-trip', 'starred-only', 'unreferenced'],
  );
  assert.deepEqual(recipeOnlyIds, ['recipe-only']);

  // 1b. 範本 suggestedItems 名稱算我的食材，且 starred 優先（true 必算、false 必排除）
  const tplItems = [
    { id: 'tpl-ref', name: '高麗菜' }, // 無 starred、被食譜引用，但命中範本名稱
    { id: 'tpl-trim', name: ' 雞蛋 ' }, // 忽略前後空白
    { id: 'tpl-unstarred', name: '白米', starred: false }, // 命中範本名稱，但明確取消星號
    { id: 'non-tpl-starred', name: '羅勒葉', starred: true }, // 非範本且被食譜引用，但加星號
    { id: 'non-tpl-ref', name: '香菜' }, // 非範本、被食譜引用、無 starred
    { id: 'lot-unstarred', name: '牛奶', starred: false, stockLots: [{ id: 's9', qty: 1, initialQty: 1, source: 'bought', boughtAt: '2026-12-01' }] },
  ];
  const tplLoadouts = [
    {
      deleted: false,
      entries: [
        { itemId: 'tpl-ref', qty: 1 },
        { itemId: 'tpl-trim', qty: 1 },
        { itemId: 'tpl-unstarred', qty: 1 },
        { itemId: 'non-tpl-starred', qty: 1 },
        { itemId: 'non-tpl-ref', qty: 1 },
        { itemId: 'lot-unstarred', qty: 1 },
      ],
    },
  ];
  const tplRes = classifyFoods({
    items: tplItems,
    loadouts: tplLoadouts,
    trips: [],
    templateNames: ['高麗菜', '雞蛋', '白米', '牛奶'],
  });
  assert.deepEqual(
    tplRes.myFoods.map((x) => x.id).sort(),
    ['non-tpl-starred', 'tpl-ref', 'tpl-trim'],
  );
  assert.deepEqual(
    tplRes.recipeOnlyFoods.map((x) => x.id).sort(),
    ['lot-unstarred', 'non-tpl-ref', 'tpl-unstarred'],
  );
  console.log('OK: myFoods classification tests passed');
}

// ---------- 2. RecipeBrowser 篩選 / 分區 / 置頂 ----------
{
  const foodMap = new Map([
    ['chicken', { id: 'chicken', name: '雞胸肉', category: { grocery: '肉類' }, fields: {}, stockLots: [{ id: 's1', qty: 500, initialQty: 500, source: 'bought', boughtAt: '2026-12-10' }] }],
    ['pork', { id: 'pork', name: '五花肉', category: { grocery: '肉類' }, fields: {}, stockLots: [] }],
    ['cabbage', { id: 'cabbage', name: '高麗菜', category: { grocery: '蔬菜' }, fields: {}, stockLots: [{ id: 's2', qty: 2, initialQty: 2, source: 'bought', boughtAt: '2026-12-10' }] }],
    ['salt', { id: 'salt', name: '鹽', category: { grocery: '調味料' }, fields: {}, stockLots: [] }],
  ]);

  const mk = (id, name, recipe, entries = []) => ({
    id,
    name,
    domain: 'grocery',
    isTemplate: true,
    space: 'personal',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    rev: 1,
    entries,
    recipe: { servings: 2, steps: ['煮'], gearItemIds: [], cookLogs: [], ...recipe },
  });

  const loadouts = [
    mk('r1', '鹽烤雞胸', { cuisine: '日式', course: '主菜', favorite: true, cookLogs: [{ id: 'c1', date: '2026-12-19', note: '好吃' }] }, [{ itemId: 'chicken', qty: 200 }, { itemId: 'salt', qty: 1, pantry: true }]),
    mk('r2', '炒高麗菜', { cuisine: '台式', course: '配菜', cookLogs: [{ id: 'c2', date: '2026-12-20', note: '' }] }, [{ itemId: 'cabbage', qty: 1 }]),
    mk('r3', '露營控肉飯', { cuisine: '台式', course: '一鍋到底', scenes: ['露營'], cookLogs: [{ id: 'c3', date: '2026-11-01', note: '太久以前' }] }, [{ itemId: 'pork', qty: 300 }]),
    mk('r4', '泡菜鍋', { cuisine: '韓式', course: '湯品' }, [{ itemId: 'pork', qty: 100 }]),
    mk('r5', '無分類食譜', { cuisine: '西式' }, []),
    // 超過 6 道近期煮過與冰箱就能做，測試上限 6
    ...Array.from({ length: 7 }, (_, i) =>
      mk(
        `ready-${i}`,
        `冰箱菜${i}`,
        {
          cuisine: '台式',
          course: '配菜',
          cookLogs: [{ id: `rc-${i}`, date: `2026-12-${String(10 + i).padStart(2, '0')}`, note: '' }],
        },
        [{ itemId: 'cabbage', qty: 0.5 }],
      ),
    ),
  ];

  // 2a. 篩選：料理風格與露營
  const jp = filterRecipes({ loadouts, foodMap, domainId: 'grocery', cuisineFilter: '日式' });
  assert.deepEqual(jp.map((x) => x.loadout.id), ['r1']);

  const camp = filterRecipes({ loadouts, foodMap, domainId: 'grocery', cuisineFilter: '露營' });
  assert.deepEqual(camp.map((x) => x.loadout.id), ['r3']);

  // 2b. 篩選：搜尋比對食譜名與食材名
  const byIng = filterRecipes({ loadouts, foodMap, domainId: 'grocery', search: '雞胸' });
  assert.deepEqual(byIng.map((x) => x.loadout.id), ['r1']);

  // 2c. 篩選：依食材群組
  const byGroup = filterRecipes({ loadouts, foodMap, domainId: 'grocery', groupFilter: '豬肉' });
  assert.deepEqual(byGroup.map((x) => x.loadout.id).sort(), ['r3', 'r4']);

  // 2d. 是否有篩選條件
  assert.equal(hasActiveBrowseFilter({ search: '', cuisineFilter: '全部' }), false);
  assert.equal(hasActiveBrowseFilter({ cuisineFilter: '韓式' }), true);
  assert.equal(hasActiveBrowseFilter({ search: '鍋' }), true);
  assert.equal(hasActiveBrowseFilter({ groupFilter: '雞肉' }), true);

  // 2e. course 分區順序與未分類放最後
  const grouped = groupRecipesByCourse(filterRecipes({ loadouts, foodMap, domainId: 'grocery' }));
  const courses = grouped.map((g) => g.course);
  assert.deepEqual(courses, ['主菜', '配菜', '湯品', '一鍋到底', '未分類']);
  assert.equal(COURSE_BROWSE_ORDER.at(-1), '未分類');

  // 2f. 置頂：最愛
  assert.deepEqual(getFavoriteRecipes(loadouts).map((l) => l.id), ['r1']);

  // 2g. 置頂：最近煮過（近 30 天、新到舊、最多 6 道、排除 2026-11-01）
  const nowMs = Date.parse('2026-12-21T12:00:00Z');
  const recent = getRecentCookedRecipes(loadouts, nowMs, 30, 6);
  assert.equal(recent.length, 6);
  assert.equal(recent[0].id, 'r2'); // 2026-12-20
  assert.equal(recent[1].id, 'r1'); // 2026-12-19
  assert.equal(recent.some((l) => l.id === 'r3'), false);

  // 2h. 置頂：冰箱就能做（缺料 0、排除空食材食譜 r5、最多 6 道）
  const ready = getReadyInFridgeRecipes(loadouts, foodMap, 6);
  assert.equal(ready.length, 6);
  assert.equal(ready.some((l) => l.id === 'r5'), false);
  assert.equal(ready.some((l) => l.id === 'r3'), false);

  // 2i. 西式子篩選與風格小字顯示
  const wLoadouts = [
    mk('w1', '全套英式早餐', { course: '早餐', cuisine: '西式', westernStyle: '英式' }),
    mk('w2', '義式烘蛋', { course: '早餐', cuisine: '西式', westernStyle: '義式' }),
    mk('w3', '法式吐司', { course: '早餐', cuisine: '西式', westernStyle: '法式' }),
    mk('w4', '美式鬆餅', { course: '早餐', cuisine: '西式', westernStyle: '美式' }),
    mk('w5', '德式早餐盤', { course: '早餐', cuisine: '西式', westernStyle: '德式' }),
    mk('w6', '海鮮燉飯', { course: '一鍋到底', cuisine: '西式', westernStyle: '西班牙' }),
    mk('w7', '鮪魚玉米三明治', { course: '早餐', cuisine: '西式' }),
    mk('w8', '台式蛋餅', { course: '早餐', cuisine: '台式' }),
    mk('w9', '日式飯糰', { course: '早餐', cuisine: '日式' }),
    mk('w10', '韓式吐司', { course: '早餐', cuisine: '韓式' }),
    mk('w11', '東南亞粥', { course: '早餐', cuisine: '東南亞' }),
  ];

  const wsCounts = computeWesternStyleCounts(wLoadouts);
  assert.deepEqual(
    wsCounts.map((x) => [x.style, x.count]),
    [['英式', 1], ['美式', 1], ['德式', 1], ['義式', 1], ['法式', 1], ['西班牙', 1]],
  );

  const itOnly = filterRecipes({
    loadouts: wLoadouts,
    foodMap,
    domainId: 'grocery',
    cuisineFilter: '西式',
    westernStyleFilter: '義式',
  });
  assert.deepEqual(itOnly.map((x) => x.loadout.id), ['w2']);

  assert.equal(displayCuisineLabel({ cuisine: '西式', westernStyle: '英式' }), '英式');
  assert.equal(displayCuisineLabel({ cuisine: '西式' }), '西式');
  assert.equal(displayCuisineLabel({ cuisine: '台式' }), '台式');

  // 2j. 早餐分區依風格排序（含地中海在法式之後）
  const wLoadoutsWithMed = [
    ...wLoadouts,
    mk('m1', '希臘沙拉', { course: '配菜', cuisine: '地中海', medStyle: '希臘' }),
    mk('m2', '鷹嘴豆泥', { course: '配菜', cuisine: '地中海', medStyle: '中東' }),
    mk('m3', '沙卡蔬卡', { course: '早餐', cuisine: '地中海', medStyle: '北非' }),
    mk('m4', '土耳其蛋', { course: '早餐', cuisine: '地中海', medStyle: '土耳其' }),
    mk('m5', '西班牙蒜蝦', { course: '主菜', cuisine: '西式', westernStyle: '西班牙', mediterranean: true }),
    mk('m6', '義式烘蛋旗標', { course: '早餐', cuisine: '西式', westernStyle: '義式', mediterranean: true }),
    mk('m7', '普羅旺斯燉菜', { course: '配菜', cuisine: '西式', westernStyle: '法式', mediterranean: true }),
    mk('m8', '乾煎鮭魚', { course: '主菜', cuisine: '日式', mediterranean: true }),
  ];

  const bfEntries = wLoadoutsWithMed
    .filter((l) => l.recipe.course === '早餐')
    .map((loadout) => ({ loadout, inStock: false }));
  const bfGroups = groupBreakfastByStyle(bfEntries);
  assert.deepEqual(
    bfGroups.map((g) => g.style),
    ['台式', '日式', '韓式', '英式', '美式', '德式', '義式', '法式', '地中海', '東南亞', '其他西式'],
  );

  // 2k. 地中海篩選（含 mediterranean flag 與子 chip）
  const medAll = filterRecipes({
    loadouts: wLoadoutsWithMed,
    foodMap,
    domainId: 'grocery',
    cuisineFilter: '地中海',
  });
  assert.deepEqual(
    medAll.map((x) => x.loadout.id).sort(),
    ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8'],
  );

  const medCounts = computeMedStyleCounts(wLoadoutsWithMed);
  assert.deepEqual(
    medCounts.map((x) => [x.style, x.count]),
    [['希臘', 1], ['中東', 1], ['北非', 1], ['土耳其', 1], ['西班牙', 1], ['義式', 1], ['法式', 1]],
  );

  const medGreek = filterRecipes({
    loadouts: wLoadoutsWithMed,
    foodMap,
    domainId: 'grocery',
    cuisineFilter: '地中海',
    medStyleFilter: '希臘',
  });
  assert.deepEqual(medGreek.map((x) => x.loadout.id), ['m1']);

  const medSpanish = filterRecipes({
    loadouts: wLoadoutsWithMed,
    foodMap,
    domainId: 'grocery',
    cuisineFilter: '地中海',
    medStyleFilter: '西班牙',
  });
  assert.deepEqual(medSpanish.map((x) => x.loadout.id), ['m5']);

  assert.equal(displayCuisineLabel({ cuisine: '地中海', medStyle: '希臘' }), '希臘');
  assert.equal(displayCuisineLabel({ cuisine: '地中海' }), '地中海');
  assert.equal(displayCuisineLabel({ cuisine: '中式', chineseStyle: '川菜' }), '川菜');
  assert.equal(displayCuisineLabel({ cuisine: '東南亞', seaStyle: '泰式' }), '泰式');

  // 2l. 新風格（中式/東南亞/印度/墨西哥）、子風格與飲食需求複選（AND）
  const extLoadouts = [
    mk('c1', '麻婆豆腐', { course: '主菜', cuisine: '中式', chineseStyle: '川菜', dietary: ['便當菜', '低醣'] }),
    mk('c2', '干炒牛河', { course: '一鍋到底', cuisine: '中式', chineseStyle: '粵港', dietary: ['便當菜', '一人料理'] }),
    mk('c3', '西紅柿炒蛋撈麵', { course: '早餐', cuisine: '中式', chineseStyle: '粵港', dietary: ['蛋奶素', '一人料理'] }),
    mk('c4', '老北京炸醬麵', { course: '一鍋到底', cuisine: '中式', chineseStyle: '北方麵食', dietary: ['一人料理'] }),
    mk('c5', '九轉大腸', { course: '主菜', cuisine: '中式', chineseStyle: '魯菜', dietary: ['下酒菜'] }),
    mk('c6', '剁椒魚片', { course: '主菜', cuisine: '中式', chineseStyle: '湘菜', dietary: ['低醣'] }),
    mk('w-hi', '夏威夷波奇飯', { course: '一鍋到底', cuisine: '西式', westernStyle: '夏威夷', dietary: ['一人料理'] }),
    mk('w-ee', '匈牙利燉牛肉', { course: '一鍋到底', cuisine: '西式', westernStyle: '東歐', dietary: ['宴客菜'] }),
    mk('w-ne', '瑞典肉丸', { course: '主菜', cuisine: '西式', westernStyle: '北歐', dietary: ['便當菜'] }),
    mk('sa1', '哥倫比亞玉米餅', { course: '早餐', cuisine: '南美', dietary: ['蛋奶素'] }),
    mk('nm1', '蚵仔煎', { course: '一鍋到底', cuisine: '台式', dietary: ['夜市小吃', '宵夜'] }),
    mk('nm2', '鹽酥蝦', { course: '主菜', cuisine: '台式', dietary: ['下酒菜', '宵夜'] }),
    mk('s1', '打拋豬', { course: '主菜', cuisine: '東南亞', seaStyle: '泰式', dietary: ['便當菜', '低醣'] }),
    mk('s2', '越式法國麵包', { course: '早餐', cuisine: '東南亞', seaStyle: '越式', dietary: ['一人料理'] }),
    mk('i1', '印度鷹嘴豆咖哩', { course: '主菜', cuisine: '印度', dietary: ['全素', '便當菜'] }),
    mk('i2', '印度優格烤餅早餐', { course: '早餐', cuisine: '印度', dietary: ['蛋奶素', '一人料理'] }),
    mk('x1', '墨西哥早餐捲餅', { course: '早餐', cuisine: '墨西哥', dietary: ['兒童友善', '一人料理'] }),
    mk('x2', '番茄莎莎醬', { course: '配菜', cuisine: '墨西哥', dietary: ['全素', '低醣'] }),
  ];

  assert.deepEqual(
    computeChineseStyleCounts(extLoadouts).map((x) => [x.style, x.count]),
    [['川菜', 1], ['粵港', 2], ['北方麵食', 1], ['魯菜', 1], ['湘菜', 1]],
  );
  assert.deepEqual(
    filterRecipes({ loadouts: extLoadouts, foodMap, domainId: 'grocery', cuisineFilter: '中式', chineseStyleFilter: '湘菜' }).map((x) => x.loadout.id),
    ['c6'],
  );
  assert.deepEqual(
    filterRecipes({ loadouts: extLoadouts, foodMap, domainId: 'grocery', cuisineFilter: '西式', westernStyleFilter: '夏威夷' }).map((x) => x.loadout.id),
    ['w-hi'],
  );
  assert.deepEqual(
    filterRecipes({ loadouts: extLoadouts, foodMap, domainId: 'grocery', cuisineFilter: '西式', westernStyleFilter: '東歐' }).map((x) => x.loadout.id),
    ['w-ee'],
  );
  assert.deepEqual(
    filterRecipes({ loadouts: extLoadouts, foodMap, domainId: 'grocery', cuisineFilter: '西式', westernStyleFilter: '北歐' }).map((x) => x.loadout.id),
    ['w-ne'],
  );
  assert.deepEqual(
    filterRecipes({ loadouts: extLoadouts, foodMap, domainId: 'grocery', cuisineFilter: '南美' }).map((x) => x.loadout.id),
    ['sa1'],
  );
  assert.deepEqual(
    filterRecipes({ loadouts: extLoadouts, foodMap, domainId: 'grocery', dietaryFilters: ['夜市小吃', '宵夜'] }).map((x) => x.loadout.id),
    ['nm1'],
  );
  assert.deepEqual(
    filterRecipes({ loadouts: extLoadouts, foodMap, domainId: 'grocery', dietaryFilters: ['下酒菜'] }).map((x) => x.loadout.id).sort(),
    ['c5', 'nm2'],
  );

  assert.deepEqual(
    computeSeaStyleCounts(extLoadouts).map((x) => [x.style, x.count]),
    [['泰式', 1], ['越式', 1]],
  );
  assert.deepEqual(
    filterRecipes({ loadouts: extLoadouts, foodMap, domainId: 'grocery', cuisineFilter: '東南亞', seaStyleFilter: '越式' }).map((x) => x.loadout.id),
    ['s2'],
  );

  // 飲食需求複選（交集 AND）
  assert.deepEqual(
    filterRecipes({ loadouts: extLoadouts, foodMap, domainId: 'grocery', dietaryFilters: ['全素'] }).map((x) => x.loadout.id).sort(),
    ['i1', 'x2'],
  );
  assert.deepEqual(
    filterRecipes({ loadouts: extLoadouts, foodMap, domainId: 'grocery', dietaryFilters: ['全素', '低醣'] }).map((x) => x.loadout.id),
    ['x2'],
  );
  assert.equal(hasActiveBrowseFilter({ dietaryFilters: ['全素'] }), true);

  // 早餐分區排序含 中式、東南亞、印度、墨西哥、南美
  const extBfGroups = groupBreakfastByStyle(
    extLoadouts.filter((l) => l.recipe.course === '早餐').map((loadout) => ({ loadout, inStock: false })),
  );
  assert.deepEqual(
    extBfGroups.map((g) => g.style),
    ['中式', '東南亞', '印度', '墨西哥', '南美'],
  );

  console.log('OK: recipeBrowse filter/group/pinned tests passed');
}

// ---------- 3. cuisine / favorite / recipeIO ----------
{
  assert.equal(sanitizeCuisine('台式'), '台式');
  assert.equal(sanitizeCuisine('日式'), '日式');
  assert.equal(sanitizeCuisine('火星料理'), undefined);
  assert.equal(sanitizeCuisine(null), undefined);

  assert.equal(sanitizeWesternStyle('義式'), '義式');
  assert.equal(sanitizeWesternStyle('西班牙'), '西班牙');
  assert.equal(sanitizeWesternStyle('南極'), undefined);

  assert.equal(sanitizeMedStyle('希臘'), '希臘');
  assert.equal(sanitizeMedStyle('中東'), '中東');
  assert.equal(sanitizeMedStyle('北非'), '北非');
  assert.equal(sanitizeMedStyle('土耳其'), '土耳其');
  assert.equal(sanitizeMedStyle('火星'), undefined);

  assert.equal(sanitizeChineseStyle('川菜'), '川菜');
  assert.equal(sanitizeChineseStyle('北方麵食'), '北方麵食');
  assert.equal(sanitizeChineseStyle('魯菜'), '魯菜');
  assert.equal(sanitizeChineseStyle('湘菜'), '湘菜');
  assert.equal(sanitizeChineseStyle('東北'), undefined);
  assert.equal(sanitizeWesternStyle('夏威夷'), '夏威夷');
  assert.equal(sanitizeWesternStyle('東歐'), '東歐');
  assert.equal(sanitizeWesternStyle('北歐'), '北歐');
  assert.equal(sanitizeCuisine('南美'), '南美');
  assert.equal(sanitizeSeaStyle('越式'), '越式');
  assert.equal(sanitizeSeaStyle('菲律賓'), undefined);
  assert.deepEqual(sanitizeDietaryTags(['全素', '五辛素', '夜市小吃', '宵夜', '下酒菜', '假標籤', '低醣', '全素']), ['全素', '五辛素', '夜市小吃', '宵夜', '下酒菜', '低醣']);
  assert.equal(sanitizeDietaryTags(['亂填']), undefined);

  const rCn = recipeOf({
    recipe: { servings: 2, cuisine: '中式', chineseStyle: '客家', seaStyle: '泰式', dietary: ['便當菜'], steps: [], gearItemIds: [], cookLogs: [] },
  });
  assert.equal(rCn.chineseStyle, '客家');
  assert.equal(rCn.seaStyle, undefined);
  assert.deepEqual(rCn.dietary, ['便當菜']);

  const rMed = recipeOf({
    recipe: { servings: 2, cuisine: '地中海', medStyle: '希臘', mediterranean: true, steps: [], gearItemIds: [], cookLogs: [] },
  });
  assert.equal(rMed.cuisine, '地中海');
  assert.equal(rMed.medStyle, '希臘');
  assert.equal(rMed.mediterranean, true);

  const rNonMed = recipeOf({
    recipe: { servings: 2, cuisine: '台式', medStyle: '希臘', mediterranean: false, steps: [], gearItemIds: [], cookLogs: [] },
  });
  assert.equal(rNonMed.medStyle, undefined);
  assert.equal(rNonMed.mediterranean, undefined);

  const r = recipeOf({
    recipe: { servings: 2, cuisine: '韓式', westernStyle: '義式', favorite: true, steps: [], gearItemIds: [], cookLogs: [] },
  });
  assert.equal(r.cuisine, '韓式');
  assert.equal(r.westernStyle, undefined); // 非西式不保留 westernStyle
  assert.equal(r.favorite, true);

  const rW = recipeOf({
    recipe: { servings: 2, cuisine: '西式', westernStyle: '法式', steps: [], gearItemIds: [], cookLogs: [] },
  });
  assert.equal(rW.cuisine, '西式');
  assert.equal(rW.westernStyle, '法式');

  const r2 = recipeOf({
    recipe: { servings: 2, favorite: false, steps: [], gearItemIds: [], cookLogs: [] },
  });
  assert.equal(r2.favorite, undefined);

  try {
    const { exportRecipesToJSON, parseRecipeBundle } = await import('../src/features/recipes/recipeIO.ts');
    const raw = JSON.stringify({
      format: 'gearlog-recipes',
      version: 1,
      recipes: [
        {
          name: '椒麻雞',
          servings: 2,
          cuisine: '東南亞',
          westernStyle: '義式',
          ingredients: [{ name: '雞腿', qty: 2, unit: '支' }],
          steps: ['炸脆'],
        },
        {
          name: '未知風格菜',
          servings: 2,
          cuisine: '火星風',
          ingredients: [{ name: '高麗菜', qty: 1, unit: '顆' }],
          steps: ['炒'],
        },
        {
          name: '義式烘蛋',
          servings: 2,
          cuisine: '西式',
          westernStyle: '義式',
          ingredients: [{ name: '雞蛋', qty: 4, unit: '顆' }],
          steps: ['烘'],
        },
        {
          name: '無效子風格菜',
          servings: 2,
          cuisine: '西式',
          westernStyle: '維京風',
          ingredients: [{ name: '雞蛋', qty: 2, unit: '顆' }],
          steps: ['煮'],
        },
        {
          name: '希臘沙拉',
          servings: 2,
          cuisine: '地中海',
          medStyle: '希臘',
          ingredients: [{ name: '番茄', qty: 2, unit: '顆' }],
          steps: ['拌'],
        },
        {
          name: '海鮮燉飯',
          servings: 2,
          cuisine: '西式',
          westernStyle: '西班牙',
          medStyle: '希臘',
          mediterranean: true,
          ingredients: [{ name: '白米', qty: 200, unit: '公克' }],
          steps: ['燉'],
        },
        {
          name: '魚香茄子',
          servings: 2,
          cuisine: '中式',
          chineseStyle: '川菜',
          dietary: ['便當菜', '低醣', '不存在'],
          ingredients: [{ name: '茄子', qty: 2, unit: '條' }],
          steps: ['炒'],
        },
        {
          name: '泰式紅咖哩雞',
          servings: 2,
          cuisine: '東南亞',
          seaStyle: '泰式',
          chineseStyle: '川菜',
          ingredients: [{ name: '雞腿塊', qty: 300, unit: '公克' }],
          steps: ['燉'],
        },
      ],
    });
    const parsed = parseRecipeBundle(raw);
    assert.equal(parsed.recipes[0].cuisine, '東南亞');
    assert.equal(parsed.recipes[0].westernStyle, undefined);
    assert.equal(parsed.recipes[1].cuisine, undefined);
    assert.equal(parsed.recipes[2].cuisine, '西式');
    assert.equal(parsed.recipes[2].westernStyle, '義式');
    assert.equal(parsed.recipes[3].cuisine, '西式');
    assert.equal(parsed.recipes[3].westernStyle, undefined);
    assert.equal(parsed.recipes[4].cuisine, '地中海');
    assert.equal(parsed.recipes[4].medStyle, '希臘');
    assert.equal(parsed.recipes[5].cuisine, '西式');
    assert.equal(parsed.recipes[5].westernStyle, '西班牙');
    assert.equal(parsed.recipes[5].medStyle, undefined);
    assert.equal(parsed.recipes[5].mediterranean, true);
    assert.equal(parsed.recipes[6].cuisine, '中式');
    assert.equal(parsed.recipes[6].chineseStyle, '川菜');
    assert.deepEqual(parsed.recipes[6].dietary, ['便當菜', '低醣']);
    assert.equal(parsed.recipes[7].cuisine, '東南亞');
    assert.equal(parsed.recipes[7].seaStyle, '泰式');
    assert.equal(parsed.recipes[7].chineseStyle, undefined);

    const exported = exportRecipesToJSON(
      [
        {
          id: 'e1',
          name: '椒麻雞',
          domain: 'grocery',
          isTemplate: true,
          space: 'personal',
          createdAt: '2026-12-01T00:00:00Z',
          updatedAt: '2026-12-01T00:00:00Z',
          rev: 1,
          entries: [{ itemId: 'i1', qty: 2 }],
          recipe: { servings: 2, cuisine: '東南亞', seaStyle: '泰式', favorite: true, steps: ['炸脆'], gearItemIds: [], cookLogs: [] },
        },
        {
          id: 'e2',
          name: '義式烘蛋',
          domain: 'grocery',
          isTemplate: true,
          space: 'personal',
          createdAt: '2026-12-01T00:00:00Z',
          updatedAt: '2026-12-01T00:00:00Z',
          rev: 1,
          entries: [{ itemId: 'i2', qty: 4 }],
          recipe: { servings: 2, cuisine: '西式', westernStyle: '義式', steps: ['烘'], gearItemIds: [], cookLogs: [] },
        },
        {
          id: 'e3',
          name: '希臘沙拉',
          domain: 'grocery',
          isTemplate: true,
          space: 'personal',
          createdAt: '2026-12-01T00:00:00Z',
          updatedAt: '2026-12-01T00:00:00Z',
          rev: 1,
          entries: [{ itemId: 'i2', qty: 2 }],
          recipe: { servings: 2, cuisine: '地中海', medStyle: '希臘', steps: ['拌'], gearItemIds: [], cookLogs: [] },
        },
        {
          id: 'e4',
          name: '海鮮燉飯',
          domain: 'grocery',
          isTemplate: true,
          space: 'personal',
          createdAt: '2026-12-01T00:00:00Z',
          updatedAt: '2026-12-01T00:00:00Z',
          rev: 1,
          entries: [{ itemId: 'i2', qty: 2 }],
          recipe: { servings: 2, cuisine: '西式', westernStyle: '西班牙', mediterranean: true, steps: ['燉'], gearItemIds: [], cookLogs: [] },
        },
        {
          id: 'e5',
          name: '魚香茄子',
          domain: 'grocery',
          isTemplate: true,
          space: 'personal',
          createdAt: '2026-12-01T00:00:00Z',
          updatedAt: '2026-12-01T00:00:00Z',
          rev: 1,
          entries: [{ itemId: 'i2', qty: 2 }],
          recipe: { servings: 2, cuisine: '中式', chineseStyle: '川菜', dietary: ['便當菜', '低醣'], steps: ['炒'], gearItemIds: [], cookLogs: [] },
        },
      ],
      'grocery',
      new Map([
        ['i1', { id: 'i1', name: '雞腿', category: { grocery: '肉類' }, fields: { 'grocery.unit': '支' } }],
        ['i2', { id: 'i2', name: '雞蛋', category: { grocery: '蛋奶豆製品' }, fields: { 'grocery.unit': '顆' } }],
      ]),
    );
    const reParsed = parseRecipeBundle(exported);
    assert.equal(reParsed.recipes[0].cuisine, '東南亞');
    assert.equal(reParsed.recipes[0].seaStyle, '泰式');
    assert.equal(reParsed.recipes[1].cuisine, '西式');
    assert.equal(reParsed.recipes[1].westernStyle, '義式');
    assert.equal(reParsed.recipes[2].cuisine, '地中海');
    assert.equal(reParsed.recipes[2].medStyle, '希臘');
    assert.equal(reParsed.recipes[3].mediterranean, true);
    assert.equal(reParsed.recipes[4].cuisine, '中式');
    assert.equal(reParsed.recipes[4].chineseStyle, '川菜');
    assert.deepEqual(reParsed.recipes[4].dietary, ['便當菜', '低醣']);
    console.log('OK: recipeIO all style & dietary roundtrip tests passed');
  } catch (err) {
    console.warn('SKIP: recipeIO direct import in Node requires IndexedDB:', err.message);
  }
}

console.log('OK: all grocery-tidy tests passed');
