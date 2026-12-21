import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const inputPath = resolve(rootDir, 'public/recipes/basic-100.json');
const outputPath = resolve(rootDir, 'docs/recipe-ingredient-units.md');

const CATEGORY_ORDER = [
  '肉類',
  '海鮮',
  '蔬菜',
  '水果',
  '蛋奶豆製品',
  '主食',
  '冷凍食品',
  '零食點心',
  '飲品',
  '調味料',
  '日用消耗品',
  '其他',
];

function fmtQty(n) {
  if (!Number.isFinite(n)) return '';
  if (Math.abs(n - Math.round(n)) < 1e-9) return String(Math.round(n));
  return String(Math.round(n * 100) / 100);
}

function fmtPack(packs, measureUnit) {
  if (!Array.isArray(packs) || packs.length === 0) return '—';
  const def = packs.find((p) => p && p.default) ?? packs[0];
  if (!def || !def.unit || !Number.isFinite(def.size)) return '—';
  const unitPart = measureUnit ? ` ${measureUnit}` : '';
  return `1 ${def.unit} = ${fmtQty(def.size)}${unitPart}`;
}

function fmtRange(min, max, unit) {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return '—';
  const rangeText = Math.abs(min - max) < 1e-9 ? fmtQty(min) : `${fmtQty(min)}–${fmtQty(max)}`;
  return unit ? `${rangeText} ${unit}` : rangeText;
}

const raw = readFileSync(inputPath, 'utf8');
const bundle = JSON.parse(raw);
const recipes = Array.isArray(bundle.recipes) ? bundle.recipes : [];

/** @type {Map<string, { name: string, category: string, unit: string, packs: any[], pantryOnly: boolean, min: number, max: number, recipeNames: Set<string>, notes: Set<string> }>} */
const stats = new Map();

for (const r of recipes) {
  for (const ing of r.ingredients ?? []) {
    const name = String(ing.name ?? '').trim();
    if (!name) continue;
    let s = stats.get(name);
    if (!s) {
      s = {
        name,
        category: String(ing.category ?? '其他').trim() || '其他',
        unit: String(ing.unit ?? '').trim(),
        packs: Array.isArray(ing.packs) ? ing.packs : [],
        pantryOnly: Boolean(ing.pantry),
        min: Infinity,
        max: -Infinity,
        recipeNames: new Set(),
        notes: new Set(),
      };
      stats.set(name, s);
    } else {
      if (!ing.pantry) s.pantryOnly = false;
      if (!s.unit && ing.unit) s.unit = String(ing.unit).trim();
      if (s.packs.length === 0 && Array.isArray(ing.packs) && ing.packs.length > 0) {
        s.packs = ing.packs;
      }
    }

    s.recipeNames.add(r.name);
    const qty = Number(ing.qty);
    if (Number.isFinite(qty) && qty > 0) {
      if (qty < s.min) s.min = qty;
      if (qty > s.max) s.max = qty;
    }
    const note = String(ing.note ?? '').trim();
    if (note && s.notes.size < 2) s.notes.add(note);
  }
}

const catRank = new Map(CATEGORY_ORDER.map((c, idx) => [c, idx]));

const buyable = [...stats.values()]
  .filter((s) => !s.pantryOnly)
  .sort((a, b) => {
    const ra = catRank.get(a.category) ?? 999;
    const rb = catRank.get(b.category) ?? 999;
    if (ra !== rb) return ra - rb;
    if (a.category !== b.category) return a.category.localeCompare(b.category, 'zh-Hant');
    return a.name.localeCompare(b.name, 'zh-Hant');
  });

const pantry = [...stats.values()]
  .filter((s) => s.pantryOnly)
  .sort((a, b) => {
    const diff = b.recipeNames.size - a.recipeNames.size;
    if (diff !== 0) return diff;
    return a.name.localeCompare(b.name, 'zh-Hant');
  });

const lines = [
  `# 內建食譜的食材單位對照表（${recipes.length} 道）`,
  '',
  `要買的食材（${buyable.length} 種）`,
  '',
  '| 分類 | 食材 | 食譜用單位 | 預設包裝（1 X = N 單位） | 食譜用量範圍 | 用到幾道 |',
  '|---|---|---|---|---|---|',
  ...buyable.map(
    (s) =>
      `| ${s.category} | ${s.name} | ${s.unit || '—'} | ${fmtPack(s.packs, s.unit)} | ${fmtRange(s.min, s.max, s.unit)} | ${s.recipeNames.size} |`,
  ),
  '',
  `常備調味料（${pantry.length} 種，不進採買清單，只寫用量）`,
  '',
  '| 食材 | 用到幾道 | 用量說明範例 |',
  '|---|---|---|',
  ...pantry.map((s) => {
    const ex = [...s.notes].join('；') || '適量';
    return `| ${s.name} | ${s.recipeNames.size} | ${ex} |`;
  }),
  '',
];

writeFileSync(outputPath, lines.join('\n'), 'utf8');
console.log(`已更新 ${outputPath}（${recipes.length} 道食譜：要買的食材 ${buyable.length} 種，常備調味料 ${pantry.length} 種）`);
