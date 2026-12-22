import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const RECIPE_FILE = resolve(__dirname, '../public/recipes/basic-100.json');
const DATA_RECIPE_FILE = resolve(__dirname, '../data/recipes/basic-100.json');

const ALLOWED_TAGS = new Set([
  '蛋白質增肌',
  '膳食纖維',
  '碳水補體力',
  '好下飯料理',
  '清爽無負擔',
]);

const ALLOWED_COURSES = new Set([
  '主菜',
  '配菜',
  '湯品',
  '主食',
  '一鍋到底',
  '早餐',
  '點心',
  '飲品',
]);

const ALLOWED_CUISINES = new Set([
  '台式',
  '中式',
  '日式',
  '韓式',
  '西式',
  '地中海',
  '東南亞',
  '印度',
  '墨西哥',
  '南美',
  '其他',
]);

const ALLOWED_CHINESE_STYLES = new Set([
  '川菜',
  '粵港',
  '江浙',
  '客家',
  '北方麵食',
  '魯菜',
  '湘菜',
]);

const ALLOWED_WESTERN_STYLES = new Set([
  '英式',
  '美式',
  '德式',
  '義式',
  '法式',
  '西班牙',
  '夏威夷',
  '東歐',
  '北歐',
]);

const ALLOWED_MED_STYLES = new Set([
  '希臘',
  '中東',
  '北非',
  '土耳其',
]);

const ALLOWED_SEA_STYLES = new Set([
  '泰式',
  '越式',
  '星馬',
  '印尼',
]);

const ALLOWED_DIETARY_TAGS = new Set([
  '全素',
  '蛋奶素',
  '五辛素',
  '低醣',
  '兒童友善',
  '便當菜',
  '一人料理',
  '宴客菜',
  '夜市小吃',
  '宵夜',
  '下酒菜',
]);

const NUTRITION_KEYS = ['grains', 'veg', 'fruit', 'protein', 'dairy', 'fat'];

const ALLOWED_CATEGORIES = new Set([
  '蔬菜',
  '水果',
  '肉類',
  '海鮮',
  '蛋奶豆製品',
  '主食',
  '調味料',
  '飲品',
  '零食點心',
  '冷凍食品',
  '日用消耗品',
  '其他',
]);

const ALLOWED_UNITS = new Set([
  '個',
  '顆',
  '包',
  '盒',
  '袋',
  '瓶',
  '罐',
  '條',
  '把',
  '片',
  '斤',
  '公斤',
  '公克',
  '公升',
  '打',
  '箱',
]);

const errors = [];

let data;
let publicText;
let dataText;
try {
  publicText = readFileSync(RECIPE_FILE, 'utf8');
  data = JSON.parse(publicText);
} catch (err) {
  console.error(`無法解析 JSON（${err.message}）`);
  process.exit(1);
}

try {
  dataText = readFileSync(DATA_RECIPE_FILE, 'utf8');
  if (publicText !== dataText) {
    errors.push('public/recipes/basic-100.json 與 data/recipes/basic-100.json 內容不一致');
  }
} catch (err) {
  errors.push(`無法讀取 data/recipes/basic-100.json（${err.message}）`);
}

if (data.format !== 'gearlog-recipes') {
  errors.push(`format 必須為 "gearlog-recipes"（目前為 ${JSON.stringify(data.format)}）`);
}
if (data.version !== 1) {
  errors.push(`version 必須為 1（目前為 ${JSON.stringify(data.version)}）`);
}
if (!Array.isArray(data.recipes)) {
  errors.push('recipes 必須為陣列');
  for (const e of errors) console.error(e);
  process.exit(1);
}
if (data.recipes.length < 467) {
  errors.push(`recipes.length 必須至少為 467（目前為 ${data.recipes.length}）`);
}

const recipeNames = new Set();
const approxRecipeNames = new Map();
const normalizeApproxName = (name) =>
  name.replace(/簡易|風味|家常|川味|版|[的式風\s]/g, '').toLowerCase();
const ingredientSpec = new Map();
const sceneCounts = new Map();
const tagCounts = new Map();
const courseCounts = new Map();
const cuisineCounts = new Map();
const chineseStyleCounts = new Map();
const westernStyleCounts = new Map();
const medStyleCounts = new Map();
const seaStyleCounts = new Map();
const dietaryCounts = new Map();
let mediterraneanFlagCount = 0;

for (const [idx, r] of data.recipes.entries()) {
  const label = `第 ${idx + 1} 道`;
  if (!r || typeof r !== 'object' || Array.isArray(r)) {
    errors.push(`${label}: 必須為物件`);
    continue;
  }
  if (typeof r.name !== 'string' || !r.name.trim()) {
    errors.push(`${label}: 缺少有效的 name`);
    continue;
  }
  const rName = r.name.trim();
  const normName = rName.toLowerCase();
  if (recipeNames.has(normName)) {
    errors.push(`食譜名稱重複：「${rName}」`);
  }
  recipeNames.add(normName);

  const approxName = normalizeApproxName(rName);
  const prevApprox = approxRecipeNames.get(approxName);
  if (prevApprox && prevApprox.toLowerCase() !== normName) {
    errors.push(`食譜名稱近似重複：「${prevApprox}」與「${rName}」`);
  } else if (!prevApprox) {
    approxRecipeNames.set(approxName, rName);
  }

  if (typeof r.servings !== 'number' || !Number.isFinite(r.servings) || r.servings <= 0) {
    errors.push(`「${rName}」: servings 必須大於 0（目前為 ${r.servings}）`);
  }
  if (r.timeMin !== undefined && (typeof r.timeMin !== 'number' || !Number.isFinite(r.timeMin) || r.timeMin < 0)) {
    errors.push(`「${rName}」: timeMin 必須是非負數字（目前為 ${r.timeMin}）`);
  }

  if (Array.isArray(r.scenes)) {
    for (const s of r.scenes) {
      sceneCounts.set(s, (sceneCounts.get(s) ?? 0) + 1);
    }
  }

  // 檢查 tags（1–3 個、在允許清單、不重複）
  if (!Array.isArray(r.tags) || r.tags.length < 1 || r.tags.length > 3) {
    errors.push(
      `「${rName}」: tags 必須為 1–3 個項目的陣列（目前為 ${Array.isArray(r.tags) ? r.tags.length : '非陣列'}）`,
    );
  } else {
    const seenTags = new Set();
    for (const t of r.tags) {
      if (typeof t !== 'string' || !ALLOWED_TAGS.has(t)) {
        errors.push(`「${rName}」: tag「${t}」不在允許清單`);
      } else if (seenTags.has(t)) {
        errors.push(`「${rName}」: tag「${t}」重複`);
      } else {
        seenTags.add(t);
        tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
      }
    }
  }

  // 檢查 course（在允許清單）
  if (typeof r.course !== 'string' || !ALLOWED_COURSES.has(r.course)) {
    errors.push(`「${rName}」: course「${r.course}」不在允許清單`);
  } else {
    courseCounts.set(r.course, (courseCounts.get(r.course) ?? 0) + 1);
  }

  // 檢查 cuisine（在允許清單）
  if (typeof r.cuisine !== 'string' || !ALLOWED_CUISINES.has(r.cuisine)) {
    errors.push(`「${rName}」: cuisine「${r.cuisine}」不在允許清單`);
  } else {
    cuisineCounts.set(r.cuisine, (cuisineCounts.get(r.cuisine) ?? 0) + 1);
  }

  // 檢查 chineseStyle（若存在，僅允許出現在 cuisine='中式' 且值必須合法）
  if (r.chineseStyle !== undefined) {
    if (r.cuisine !== '中式') {
      errors.push(`「${rName}」: chineseStyle 只允許出現在 cuisine="中式" 的食譜（目前 cuisine=${r.cuisine}）`);
    } else if (typeof r.chineseStyle !== 'string' || !ALLOWED_CHINESE_STYLES.has(r.chineseStyle)) {
      errors.push(`「${rName}」: chineseStyle「${r.chineseStyle}」不在允許清單`);
    } else {
      chineseStyleCounts.set(r.chineseStyle, (chineseStyleCounts.get(r.chineseStyle) ?? 0) + 1);
    }
  }

  // 檢查 westernStyle（若存在，僅允許出現在 cuisine='西式' 且值必須合法）
  if (r.westernStyle !== undefined) {
    if (r.cuisine !== '西式') {
      errors.push(`「${rName}」: westernStyle 只允許出現在 cuisine="西式" 的食譜（目前 cuisine=${r.cuisine}）`);
    } else if (typeof r.westernStyle !== 'string' || !ALLOWED_WESTERN_STYLES.has(r.westernStyle)) {
      errors.push(`「${rName}」: westernStyle「${r.westernStyle}」不在允許清單`);
    } else {
      westernStyleCounts.set(r.westernStyle, (westernStyleCounts.get(r.westernStyle) ?? 0) + 1);
    }
  }

  // 檢查 medStyle（若存在，僅允許出現在 cuisine='地中海' 且值必須合法）
  if (r.medStyle !== undefined) {
    if (r.cuisine !== '地中海') {
      errors.push(`「${rName}」: medStyle 只允許出現在 cuisine="地中海" 的食譜（目前 cuisine=${r.cuisine}）`);
    } else if (typeof r.medStyle !== 'string' || !ALLOWED_MED_STYLES.has(r.medStyle)) {
      errors.push(`「${rName}」: medStyle「${r.medStyle}」不在允許清單`);
    } else {
      medStyleCounts.set(r.medStyle, (medStyleCounts.get(r.medStyle) ?? 0) + 1);
    }
  }

  // 檢查 seaStyle（若存在，僅允許出現在 cuisine='東南亞' 且值必須合法）
  if (r.seaStyle !== undefined) {
    if (r.cuisine !== '東南亞') {
      errors.push(`「${rName}」: seaStyle 只允許出現在 cuisine="東南亞" 的食譜（目前 cuisine=${r.cuisine}）`);
    } else if (typeof r.seaStyle !== 'string' || !ALLOWED_SEA_STYLES.has(r.seaStyle)) {
      errors.push(`「${rName}」: seaStyle「${r.seaStyle}」不在允許清單`);
    } else {
      seaStyleCounts.set(r.seaStyle, (seaStyleCounts.get(r.seaStyle) ?? 0) + 1);
    }
  }

  // 檢查 mediterranean（若存在必須為 boolean）
  if (r.mediterranean !== undefined) {
    if (typeof r.mediterranean !== 'boolean') {
      errors.push(`「${rName}」: mediterranean 若存在必須為布林值（目前為 ${JSON.stringify(r.mediterranean)}）`);
    } else if (r.mediterranean === true) {
      mediterraneanFlagCount += 1;
    }
  }

  // 檢查 dietary（若存在必須為合法且不重複的陣列）
  if (r.dietary !== undefined) {
    if (!Array.isArray(r.dietary)) {
      errors.push(`「${rName}」: dietary 必須為陣列`);
    } else {
      const seenDiet = new Set();
      for (const d of r.dietary) {
        if (typeof d !== 'string' || !ALLOWED_DIETARY_TAGS.has(d)) {
          errors.push(`「${rName}」: dietary「${d}」不在允許清單`);
        } else if (seenDiet.has(d)) {
          errors.push(`「${rName}」: dietary「${d}」重複`);
        } else {
          seenDiet.add(d);
          dietaryCounts.set(d, (dietaryCounts.get(d) ?? 0) + 1);
        }
      }
    }
  }

  // 檢查 hotpot（若存在必須為 boolean）
  if (r.hotpot !== undefined && typeof r.hotpot !== 'boolean') {
    errors.push(`「${rName}」: hotpot 若存在必須為布林值（目前為 ${JSON.stringify(r.hotpot)}）`);
  }

  // 檢查 nutrition（六個欄位皆為 0–6、0.5 的倍數，且非油脂總和大於 0）
  if (!r.nutrition || typeof r.nutrition !== 'object' || Array.isArray(r.nutrition)) {
    errors.push(`「${rName}」: 缺少有效的 nutrition 物件`);
  } else {
    let validAll = true;
    for (const key of NUTRITION_KEYS) {
      const val = r.nutrition[key];
      if (
        typeof val !== 'number' ||
        !Number.isFinite(val) ||
        val < 0 ||
        val > 6 ||
        Math.abs(val * 2 - Math.round(val * 2)) > 1e-9
      ) {
        errors.push(`「${rName}」: nutrition.${key} 必須為 0–6 之間且為 0.5 的倍數（目前為 ${val}）`);
        validAll = false;
      }
    }
    if (validAll) {
      const nonFatSum =
        r.nutrition.grains +
        r.nutrition.veg +
        r.nutrition.protein +
        r.nutrition.fruit +
        r.nutrition.dairy;
      if (nonFatSum <= 0) {
        errors.push(`「${rName}」: nutrition 非油脂份數總和必須大於 0`);
      }
    }
  }

  if (!Array.isArray(r.steps) || r.steps.length < 3 || r.steps.length > 8) {
    errors.push(`「${rName}」: steps 數量必須在 3–8 之間（目前為 ${Array.isArray(r.steps) ? r.steps.length : '非陣列'}）`);
  } else {
    for (const [sIdx, step] of r.steps.entries()) {
      if (typeof step !== 'string' || !step.trim()) {
        errors.push(`「${rName}」: 第 ${sIdx + 1} 步必須為非空字串`);
      }
    }
  }

  if (!Array.isArray(r.ingredients) || r.ingredients.length < 3 || r.ingredients.length > 16) {
    errors.push(
      `「${rName}」: ingredients 數量必須在 3–16 之間（目前為 ${Array.isArray(r.ingredients) ? r.ingredients.length : '非陣列'}）`,
    );
    continue;
  }

  const seenInRecipe = new Set();
  for (const [iIdx, ing] of r.ingredients.entries()) {
    if (!ing || typeof ing !== 'object' || Array.isArray(ing)) {
      errors.push(`「${rName}」第 ${iIdx + 1} 項食材必須為物件`);
      continue;
    }
    if (typeof ing.name !== 'string' || !ing.name.trim()) {
      errors.push(`「${rName}」第 ${iIdx + 1} 項食材缺少 name`);
      continue;
    }
    const iName = ing.name.trim();
    const normIng = iName.toLowerCase();
    if (seenInRecipe.has(normIng)) {
      errors.push(`「${rName}」: 食材「${iName}」在同一道食譜中重複`);
    }
    seenInRecipe.add(normIng);

    if (typeof ing.qty !== 'number' || !Number.isFinite(ing.qty) || ing.qty <= 0) {
      errors.push(`「${rName}」食材「${iName}」: qty 必須大於 0（目前為 ${ing.qty}）`);
    }
    if (!ALLOWED_UNITS.has(ing.unit)) {
      errors.push(`「${rName}」食材「${iName}」: 單位「${ing.unit}」不在允許清單`);
    }
    if (!ALLOWED_CATEGORIES.has(ing.category)) {
      errors.push(`「${rName}」食材「${iName}」: 分類「${ing.category}」不在允許清單`);
    }
    const pantry = Boolean(ing.pantry);
    if (ing.pantry !== undefined && ing.pantry !== true) {
      errors.push(`「${rName}」食材「${iName}」: pantry 只允許省略或 true`);
    }

    let packKey = '';
    if (ing.pack !== undefined) {
      if (!ing.pack || typeof ing.pack !== 'object' || Array.isArray(ing.pack)) {
        errors.push(`「${rName}」食材「${iName}」: pack 必須為物件`);
      } else {
        const { size, unit: pUnit } = ing.pack;
        if (typeof size !== 'number' || !Number.isFinite(size) || size <= 0) {
          errors.push(`「${rName}」食材「${iName}」: pack.size 必須大於 0（目前為 ${size}）`);
        }
        if (!ALLOWED_UNITS.has(pUnit)) {
          errors.push(`「${rName}」食材「${iName}」: pack.unit「${pUnit}」不在允許清單`);
        }
        packKey = `${size}:${pUnit}`;
      }
    }
    if (ing.packs !== undefined) {
      if (!Array.isArray(ing.packs)) {
        errors.push(`「${rName}」食材「${iName}」: packs 必須為陣列`);
      } else {
        const parts = [];
        for (const [pIdx, p] of ing.packs.entries()) {
          if (!p || typeof p !== 'object' || Array.isArray(p)) {
            errors.push(`「${rName}」食材「${iName}」: packs[${pIdx}] 必須為物件`);
            continue;
          }
          const { size, unit: pUnit, brand } = p;
          if (typeof size !== 'number' || !Number.isFinite(size) || size <= 0) {
            errors.push(`「${rName}」食材「${iName}」: packs[${pIdx}].size 必須大於 0（目前為 ${size}）`);
          }
          if (!ALLOWED_UNITS.has(pUnit)) {
            errors.push(`「${rName}」食材「${iName}」: packs[${pIdx}].unit「${pUnit}」不在允許清單`);
          }
          if (p.price !== undefined && (typeof p.price !== 'number' || !Number.isFinite(p.price) || p.price < 0)) {
            errors.push(`「${rName}」食材「${iName}」: packs[${pIdx}].price 必須為非負數字`);
          }
          if (p.default !== undefined && typeof p.default !== 'boolean') {
            errors.push(`「${rName}」食材「${iName}」: packs[${pIdx}].default 必須為布林值`);
          }
          parts.push(`${size}:${pUnit}:${(brand ?? '').trim()}`);
        }
        packKey = parts.join(',');
      }
    }

    const prev = ingredientSpec.get(normIng);
    if (!prev) {
      ingredientSpec.set(normIng, {
        name: iName,
        unit: ing.unit,
        category: ing.category,
        pantry,
        packKey,
        firstRecipe: rName,
      });
    } else {
      if (
        prev.unit !== ing.unit ||
        prev.category !== ing.category ||
        prev.pantry !== pantry ||
        prev.packKey !== packKey
      ) {
        errors.push(
          `食材「${iName}」規格不一致：「${prev.firstRecipe}」為 (${prev.unit}, ${prev.category}, pantry=${prev.pantry}, pack=${prev.packKey || '無'})，但「${rName}」為 (${ing.unit}, ${ing.category}, pantry=${pantry}, pack=${packKey || '無'})`,
        );
      }
    }
  }
}

if (errors.length > 0) {
  for (const e of errors) console.error(e);
  console.error(`\n共發現 ${errors.length} 個錯誤。`);
  process.exit(1);
}

let withPack = 0;
let withoutPack = 0;
for (const spec of ingredientSpec.values()) {
  if (spec.packKey) withPack += 1;
  else withoutPack += 1;
}

console.log('OK');
console.log(`食譜總數：${data.recipes.length}`);
console.log(`不重複食材數：${ingredientSpec.size}`);
console.log(`有 pack 的食材數：${withPack}`);
console.log(`無 pack 的食材數：${withoutPack}`);
console.log('各 tag 數量：');
for (const [tag, count] of [...tagCounts.entries()].sort((a, b) => b[1] - a[1])) {
  console.log(`  ${tag}: ${count}`);
}
console.log('各 course 數量：');
for (const [course, count] of [...courseCounts.entries()].sort((a, b) => b[1] - a[1])) {
  console.log(`  ${course}: ${count}`);
}
console.log('各 cuisine 數量：');
for (const [cuisine, count] of [...cuisineCounts.entries()].sort((a, b) => b[1] - a[1])) {
  console.log(`  ${cuisine}: ${count}`);
}
console.log('各 chineseStyle 數量：');
for (const [cs, count] of [...chineseStyleCounts.entries()].sort((a, b) => b[1] - a[1])) {
  console.log(`  ${cs}: ${count}`);
}
console.log('各 westernStyle 數量：');
for (const [ws, count] of [...westernStyleCounts.entries()].sort((a, b) => b[1] - a[1])) {
  console.log(`  ${ws}: ${count}`);
}
console.log('各 medStyle 數量：');
for (const [ms, count] of [...medStyleCounts.entries()].sort((a, b) => b[1] - a[1])) {
  console.log(`  ${ms}: ${count}`);
}
console.log('各 seaStyle 數量：');
for (const [ss, count] of [...seaStyleCounts.entries()].sort((a, b) => b[1] - a[1])) {
  console.log(`  ${ss}: ${count}`);
}
console.log(`mediterranean=true 標記數：${mediterraneanFlagCount}`);
console.log('各 dietary 數量：');
for (const [dt, count] of [...dietaryCounts.entries()].sort((a, b) => b[1] - a[1])) {
  console.log(`  ${dt}: ${count}`);
}
console.log('各場景數量：');
for (const [scene, count] of [...sceneCounts.entries()].sort((a, b) => b[1] - a[1])) {
  console.log(`  ${scene}: ${count}`);
}
