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

const { INGREDIENT_GROUPS, ingredientGroupOf } = await import(
  '../src/features/recipes/ingredientGroups.ts'
);

// 1. 單元測試：排除規則與群組歸類
assert.notEqual(ingredientGroupOf('雞蛋', '蛋奶豆製品'), '雞肉');
assert.equal(ingredientGroupOf('雞蛋', '蛋奶豆製品'), '蛋');
assert.notEqual(ingredientGroupOf('牛奶', '蛋奶豆製品'), '牛肉');
assert.equal(ingredientGroupOf('牛奶', '蛋奶豆製品'), null);
assert.equal(ingredientGroupOf('牛蒡', '蔬菜'), null);
assert.equal(ingredientGroupOf('牛五花肉片', '肉類'), '牛肉');
assert.equal(ingredientGroupOf('雞腿塊', '肉類'), '雞肉');
assert.equal(ingredientGroupOf('雞胸肉', '肉類'), '雞肉');
assert.equal(ingredientGroupOf('豬排骨', '肉類'), '豬肉');
assert.equal(ingredientGroupOf('火鍋肉片', '肉類'), '豬肉');
assert.equal(ingredientGroupOf('鮭魚片', '海鮮'), '魚');
assert.equal(ingredientGroupOf('魚丸', '冷凍食品'), null);
assert.equal(ingredientGroupOf('雞蛋豆腐', '蛋奶豆製品'), '豆腐豆製品');
assert.equal(ingredientGroupOf('豆腐乳', '調味料'), null);
assert.equal(ingredientGroupOf('高麗菜', '蔬菜'), null);
assert.equal(ingredientGroupOf('香菇', '蔬菜'), '菇類');
assert.equal(ingredientGroupOf('木耳', '蔬菜'), '菇類');
assert.equal(ingredientGroupOf('白蝦', '海鮮'), '蝦／海鮮');

// 2. 讀取 public/recipes/basic-100.json 統計各群組食譜數（排除 pantry）
const jsonPath = resolve(rootDir, 'public/recipes/basic-100.json');
const raw = JSON.parse(readFileSync(jsonPath, 'utf8'));
const counts = new Map(INGREDIENT_GROUPS.map((g) => [g.name, 0]));

for (const recipe of raw.recipes) {
  const seen = new Set();
  for (const ing of recipe.ingredients ?? []) {
    if (ing.pantry) continue;
    const grp = ingredientGroupOf(ing.name, ing.category);
    if (grp) seen.add(grp);
  }
  for (const grp of seen) {
    counts.set(grp, (counts.get(grp) ?? 0) + 1);
  }
}

console.log(`--- basic-100.json（${raw.recipes.length} 道）各主食材群組食譜數 ---`);
for (const g of INGREDIENT_GROUPS) {
  console.log(`${g.emoji} ${g.name}: ${counts.get(g.name) ?? 0}`);
}

const chickenCount = counts.get('雞肉') ?? 0;
assert.equal(chickenCount >= 15, true, `雞肉群組食譜數應 >= 15，實際為 ${chickenCount}`);

console.log('OK: all ingredientGroups tests passed');
