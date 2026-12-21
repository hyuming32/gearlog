import { db } from '@/db/db';
import { domainsRepo, itemsRepo, loadoutsRepo } from '@/db/repo';
import type {
  ChineseStyle,
  Course,
  Cuisine,
  DietaryTag,
  DomainConfig,
  Item,
  Loadout,
  LoadoutEntry,
  MealTag,
  MedStyle,
  NutritionServings,
  PackOption,
  PackOptionJSON,
  PackSpec,
  RecipeInfo,
  SeaStyle,
  WesternStyle,
} from '@/db/types';
import { isShopping, isWishlist } from '@/lib/domainKind';
import { newId } from '@/lib/id';
import {
  sanitizeChineseStyle,
  sanitizeCourse,
  sanitizeCuisine,
  sanitizeDietaryTags,
  sanitizeMealTags,
  sanitizeMedStyle,
  sanitizeNutrition,
  sanitizeSeaStyle,
  sanitizeWesternStyle,
} from './nutrition';
import { defaultPackOf, packIdentityKey, packsOf } from './pack';
import { recipeOf } from './recipe';
import { compareWithBuiltin, extractBuiltinSuggestions, normIngredientName } from '@/features/locker/units';

export const RECIPE_FORMAT = 'gearlog-recipes' as const;
export const RECIPE_FORMAT_VERSION = 1 as const;

export interface RecipeIngredientJSON {
  name: string;
  qty: number;
  unit?: string;
  category?: string;
  note?: string;
  /** true = 常備調味料／常備品，不自動加入採買清單 */
  pantry?: boolean;
  /** @deprecated 舊版單一購買包裝規格，建議改用 packs */
  pack?: PackSpec;
  /** 選填購買包裝選項（陣列，可帶 brand/label/store/price/default） */
  packs?: PackOptionJSON[];
}

export interface RecipeEntryJSON {
  name: string;
  servings: number;
  timeMin?: number;
  scenes?: string[];
  tags?: MealTag[];
  course?: Course;
  cuisine?: Cuisine;
  chineseStyle?: ChineseStyle;
  westernStyle?: WesternStyle;
  medStyle?: MedStyle;
  seaStyle?: SeaStyle;
  mediterranean?: boolean;
  dietary?: DietaryTag[];
  hotpot?: boolean;
  nutrition?: NutritionServings;
  gear?: string[];
  ingredients: RecipeIngredientJSON[];
  steps: string[];
  notes?: string;
}

export interface RecipeBundleJSON {
  format: typeof RECIPE_FORMAT;
  version: typeof RECIPE_FORMAT_VERSION;
  recipes: RecipeEntryJSON[];
}

export interface ImportRecipesResult {
  added: number;
  updated: number;
  newIngredients: number;
  /** 從「以包計」自動轉換成「計量單位 + 包裝」的食材名稱 */
  adjustedUnits: string[];
  /** 其他無法自動轉換的單位衝突說明 */
  unitConflicts: string[];
}

const normKey = (s: string) => s.trim().toLowerCase();

function parsePackOption(raw: unknown, errPrefix: string): PackOptionJSON {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`${errPrefix}必須是物件。`);
  }
  const p = raw as Record<string, unknown>;
  const pSize = Number(p.size);
  const pUnit = typeof p.unit === 'string' ? p.unit.trim() : '';
  if (!Number.isFinite(pSize) || pSize <= 0 || !pUnit) {
    throw new Error(`${errPrefix}必須包含大於 0 的 size 與非空 unit。`);
  }
  const priceNum = p.price !== undefined && p.price !== null && p.price !== '' ? Number(p.price) : NaN;
  return {
    size: pSize,
    unit: pUnit,
    ...(typeof p.brand === 'string' && p.brand.trim() ? { brand: p.brand.trim() } : {}),
    ...(typeof p.label === 'string' && p.label.trim() ? { label: p.label.trim() } : {}),
    ...(typeof p.store === 'string' && p.store.trim() ? { store: p.store.trim() } : {}),
    ...(Number.isFinite(priceNum) && priceNum > 0 ? { price: priceNum } : {}),
    ...(p.default === true ? { default: true } : {}),
  };
}

function incomingPacksOf(ing: Pick<RecipeIngredientJSON, 'pack' | 'packs'>): PackOptionJSON[] {
  if (ing.packs && ing.packs.length > 0) return ing.packs;
  if (ing.pack) return [{ size: ing.pack.size, unit: ing.pack.unit }];
  return [];
}

function materializePacks(inputs: PackOptionJSON[]): { packs: PackOption[]; defaultPackId?: string } {
  if (inputs.length === 0) return { packs: [] };
  let defaultPackId: string | undefined;
  const packs: PackOption[] = inputs.map((p) => {
    const id = newId();
    if (p.default && !defaultPackId) defaultPackId = id;
    return {
      id,
      size: p.size,
      unit: p.unit.trim(),
      ...(p.brand?.trim() ? { brand: p.brand.trim() } : {}),
      ...(p.label?.trim() ? { label: p.label.trim() } : {}),
      ...(p.store?.trim() ? { store: p.store.trim() } : {}),
      ...(p.price !== undefined && Number.isFinite(p.price) && p.price > 0 ? { price: p.price } : {}),
    };
  });
  return { packs, defaultPackId: defaultPackId ?? packs[0].id };
}

/** 解析並驗證食譜 JSON 文字，錯誤時丟出清楚的中文訊息 */
export function parseRecipeBundle(raw: string): RecipeBundleJSON {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error('請先選擇檔案或貼上食譜 JSON 內容。');

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`JSON 格式錯誤，無法解析：${msg}`);
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('最外層必須是 JSON 物件。');
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.format !== RECIPE_FORMAT) {
    throw new Error(`格式不符：format 必須是 "${RECIPE_FORMAT}"。`);
  }
  if (obj.version !== RECIPE_FORMAT_VERSION) {
    throw new Error(`版本不支援：version 必須是 ${RECIPE_FORMAT_VERSION}。`);
  }
  if (!Array.isArray(obj.recipes)) {
    throw new Error('缺少 recipes 陣列欄位。');
  }
  if (obj.recipes.length === 0) {
    throw new Error('recipes 陣列是空的，沒有可匯入的食譜。');
  }

  const recipes: RecipeEntryJSON[] = obj.recipes.map((item, idx) => {
    const label = `第 ${idx + 1} 筆食譜`;
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error(`${label}必須是物件。`);
    }
    const r = item as Record<string, unknown>;
    if (typeof r.name !== 'string' || !r.name.trim()) {
      throw new Error(`${label}缺少有效的 name（食譜名稱）。`);
    }
    const rName = r.name.trim();
    const servings = r.servings === undefined ? 2 : Number(r.servings);
    if (!Number.isFinite(servings) || servings <= 0) {
      throw new Error(`食譜「${rName}」的 servings（基準人數）必須是大於 0 的數字。`);
    }
    let timeMin: number | undefined;
    if (r.timeMin !== undefined && r.timeMin !== null) {
      const t = Number(r.timeMin);
      if (!Number.isFinite(t) || t < 0) {
        throw new Error(`食譜「${rName}」的 timeMin（時間）必須是非負數字。`);
      }
      timeMin = Math.round(t);
    }
    const scenes =
      Array.isArray(r.scenes)
        ? r.scenes.filter((s): s is string => typeof s === 'string' && s.trim().length > 0).map((s) => s.trim())
        : undefined;
    const tags = sanitizeMealTags(r.tags);
    const course = sanitizeCourse(r.course);
    const cuisine = sanitizeCuisine(r.cuisine);
    const chineseStyle = cuisine === '中式' ? sanitizeChineseStyle(r.chineseStyle) : undefined;
    const westernStyle = cuisine === '西式' ? sanitizeWesternStyle(r.westernStyle) : undefined;
    const medStyle = cuisine === '地中海' ? sanitizeMedStyle(r.medStyle) : undefined;
    const seaStyle = cuisine === '東南亞' ? sanitizeSeaStyle(r.seaStyle) : undefined;
    const mediterranean = r.mediterranean === true ? true : undefined;
    const dietary = sanitizeDietaryTags(r.dietary);
    const hotpot = r.hotpot === true ? true : undefined;
    const nutrition = sanitizeNutrition(r.nutrition);
    const gear =
      Array.isArray(r.gear)
        ? r.gear.filter((g): g is string => typeof g === 'string' && g.trim().length > 0).map((g) => g.trim())
        : undefined;

    if (!Array.isArray(r.ingredients)) {
      throw new Error(`食譜「${rName}」缺少 ingredients（食材）陣列。`);
    }
    const ingredients: RecipeIngredientJSON[] = r.ingredients.map((ing, iIdx) => {
      if (!ing || typeof ing !== 'object' || Array.isArray(ing)) {
        throw new Error(`食譜「${rName}」第 ${iIdx + 1} 項食材必須是物件。`);
      }
      const g = ing as Record<string, unknown>;
      if (typeof g.name !== 'string' || !g.name.trim()) {
        throw new Error(`食譜「${rName}」第 ${iIdx + 1} 項食材缺少有效的 name。`);
      }
      const gName = g.name.trim();
      const qty = g.qty === undefined ? 1 : Number(g.qty);
      if (!Number.isFinite(qty) || qty <= 0) {
        throw new Error(`食譜「${rName}」食材「${gName}」的 qty 必須是大於 0 的數字。`);
      }
      let pack: PackSpec | undefined;
      if (g.pack !== undefined && g.pack !== null) {
        const parsedPack = parsePackOption(g.pack, `食譜「${rName}」食材「${gName}」的 pack `);
        pack = { size: parsedPack.size, unit: parsedPack.unit };
      }
      let packs: PackOptionJSON[] | undefined;
      if (g.packs !== undefined && g.packs !== null) {
        if (!Array.isArray(g.packs)) {
          throw new Error(`食譜「${rName}」食材「${gName}」的 packs 必須是陣列。`);
        }
        packs = g.packs.map((rawPack, pIdx) =>
          parsePackOption(rawPack, `食譜「${rName}」食材「${gName}」的 packs[${pIdx}] `),
        );
      }
      return {
        name: gName,
        qty,
        ...(typeof g.unit === 'string' && g.unit.trim() ? { unit: g.unit.trim() } : {}),
        ...(typeof g.category === 'string' && g.category.trim() ? { category: g.category.trim() } : {}),
        ...(typeof g.note === 'string' && g.note.trim() ? { note: g.note.trim() } : {}),
        ...(g.pantry === true ? { pantry: true } : {}),
        ...(pack ? { pack } : {}),
        ...(packs && packs.length > 0 ? { packs } : {}),
      };
    });

    const steps = Array.isArray(r.steps)
      ? r.steps.filter((s): s is string => typeof s === 'string' && s.trim().length > 0).map((s) => s.trim())
      : [];

    return {
      name: rName,
      servings,
      ...(timeMin !== undefined ? { timeMin } : {}),
      ...(scenes && scenes.length > 0 ? { scenes } : {}),
      ...(tags && tags.length > 0 ? { tags } : {}),
      ...(course ? { course } : {}),
      ...(cuisine ? { cuisine } : {}),
      ...(chineseStyle ? { chineseStyle } : {}),
      ...(westernStyle ? { westernStyle } : {}),
      ...(medStyle ? { medStyle } : {}),
      ...(seaStyle ? { seaStyle } : {}),
      ...(mediterranean ? { mediterranean: true } : {}),
      ...(dietary && dietary.length > 0 ? { dietary } : {}),
      ...(hotpot ? { hotpot: true } : {}),
      ...(nutrition ? { nutrition } : {}),
      ...(gear && gear.length > 0 ? { gear } : {}),
      ingredients,
      steps,
      ...(typeof r.notes === 'string' && r.notes.trim() ? { notes: r.notes.trim() } : {}),
    };
  });

  return {
    format: RECIPE_FORMAT,
    version: RECIPE_FORMAT_VERSION,
    recipes,
  };
}

/** 讀取內建食譜包（附加時間戳並關閉快取，避免讀到舊版 JSON） */
export async function fetchBuiltinRecipePack(): Promise<RecipeBundleJSON> {
  const url = `${import.meta.env.BASE_URL}recipes/basic-100.json?v=${Date.now()}`;
  const resp = await fetch(url, { cache: 'no-store' });
  if (!resp.ok) {
    throw new Error(`讀取內建食譜包失敗（HTTP ${resp.status}）。`);
  }
  const text = await resp.text();
  return parseRecipeBundle(text);
}

/** 匯入食譜 JSON 到指定的 shopping 領域 */
export async function importRecipesToDomain(
  domain: DomainConfig,
  bundle: RecipeBundleJSON,
): Promise<ImportRecipesResult> {
  const allDomains = await db.domains.filter((d) => !d.deleted).toArray();
  const nonShoppingDomainIds = new Set(allDomains.filter((d) => !isShopping(d)).map((d) => d.id));

  const domainItems = await db.items
    .where('domains')
    .equals(domain.id)
    .filter((i) => !i.deleted)
    .toArray();
  const foodByName = new Map<string, Item>();
  for (const it of domainItems) {
    foodByName.set(normKey(it.name), it);
  }

  const allItems = await db.items.filter((i) => !i.deleted && !isWishlist(i)).toArray();
  const gearByName = new Map<string, Item>();
  for (const it of allItems) {
    if (it.domains.some((dId) => nonShoppingDomainIds.has(dId))) {
      gearByName.set(normKey(it.name), it);
    }
  }

  const existingLoadouts = await db.loadouts
    .where('domain')
    .equals(domain.id)
    .filter((l) => !l.deleted)
    .toArray();
  const loadoutByName = new Map<string, Loadout>();
  for (const l of existingLoadouts) {
    loadoutByName.set(normKey(l.name), l);
  }

  let added = 0;
  let updated = 0;
  let newIngredients = 0;
  const adjustedUnitsSet = new Set<string>();
  const unitConflictsSet = new Set<string>();
  const unitKey = `${domain.id}.unit`;
  let ensuredOtherCategory = domain.categories.includes('其他');

  for (const r of bundle.recipes) {
    const entries: LoadoutEntry[] = [];
    for (const ing of r.ingredients) {
      const k = normKey(ing.name);
      let item = foodByName.get(k);
      if (!item) {
        const useCat = ing.category && domain.categories.includes(ing.category) ? ing.category : '其他';
        if (useCat === '其他' && !ensuredOtherCategory) {
          await domainsRepo.update(domain.id, { categories: [...domain.categories, '其他'] });
          ensuredOtherCategory = true;
        }
        const fields: Record<string, string> = {};
        if (ing.unit) {
          fields[unitKey] = ing.unit;
        }
        const { packs, defaultPackId } = materializePacks(incomingPacksOf(ing));
        item = await itemsRepo.add({
          name: ing.name,
          domains: [domain.id],
          category: { [domain.id]: useCat },
          priority: { [domain.id]: 'normal' },
          quantity: 1,
          status: 'ok',
          ...(packs.length > 0 ? { packs, defaultPackId } : {}),
          fields,
          photoIds: [],
        });
        foodByName.set(k, item);
        newIngredients += 1;
      } else {
        const existingUnit = typeof item.fields[unitKey] === 'string' ? (item.fields[unitKey] as string).trim() : '';
        const existingPacks = packsOf(item);
        const incoming = incomingPacksOf(ing);
        if (existingPacks.length === 0 && incoming.length > 0) {
          const { packs, defaultPackId } = materializePacks(incoming);
          const primaryPack = packs.find((p) => p.id === defaultPackId) ?? packs[0];
          if (existingUnit && ing.unit && existingUnit !== ing.unit) {
            if (primaryPack && existingUnit === primaryPack.unit) {
              const nextFields = { ...item.fields, [unitKey]: ing.unit };
              const patch = { fields: nextFields, pack: undefined, packs, defaultPackId };
              await itemsRepo.update(item.id, patch);
              item = { ...item, ...patch };
              foodByName.set(k, item);
              adjustedUnitsSet.add(item.name);
            } else {
              unitConflictsSet.add(`${item.name}（食材庫 ${existingUnit}、食譜 ${ing.unit}）`);
            }
          } else {
            const nextFields = !existingUnit && ing.unit ? { ...item.fields, [unitKey]: ing.unit } : item.fields;
            const patch = { fields: nextFields, pack: undefined, packs, defaultPackId };
            await itemsRepo.update(item.id, patch);
            item = { ...item, ...patch };
            foodByName.set(k, item);
          }
        } else {
          if (existingPacks.length > 0 && incoming.length > 0) {
            const seen = new Set(existingPacks.map(packIdentityKey));
            const toAppendInputs = incoming.filter((p) => {
              const key = packIdentityKey(p);
              if (seen.has(key)) return false;
              seen.add(key);
              return true;
            });
            if (toAppendInputs.length > 0) {
              const { packs: appended } = materializePacks(toAppendInputs);
              const nextPacks = [...existingPacks, ...appended];
              const nextDefaultPackId = defaultPackOf(item)?.id ?? nextPacks[0].id;
              const patch = { pack: undefined, packs: nextPacks, defaultPackId: nextDefaultPackId };
              await itemsRepo.update(item.id, patch);
              item = { ...item, ...patch };
              foodByName.set(k, item);
            }
          }
          if (existingUnit && ing.unit && existingUnit !== ing.unit) {
            unitConflictsSet.add(`${item.name}（食材庫 ${existingUnit}、食譜 ${ing.unit}）`);
          }
        }
      }
      entries.push({
        itemId: item.id,
        qty: ing.qty,
        ...(ing.note ? { note: ing.note } : {}),
        ...(ing.pantry ? { pantry: true } : {}),
      });
    }

    const gearItemIds: string[] = [];
    const gearNames: string[] = [];
    const seenGearIds = new Set<string>();
    const seenGearNames = new Set<string>();
    for (const gName of r.gear ?? []) {
      const k = normKey(gName);
      const gear = gearByName.get(k);
      if (gear) {
        if (!seenGearIds.has(gear.id)) {
          seenGearIds.add(gear.id);
          gearItemIds.push(gear.id);
        }
      } else {
        if (!seenGearNames.has(k)) {
          seenGearNames.add(k);
          gearNames.push(gName);
        }
      }
    }

    const existing = loadoutByName.get(normKey(r.name));
    const prevRecipe = existing ? recipeOf(existing) : undefined;
    const recipe: RecipeInfo = {
      servings: r.servings,
      ...(r.timeMin !== undefined ? { timeMin: r.timeMin } : {}),
      ...(r.scenes && r.scenes.length > 0 ? { scenes: r.scenes } : {}),
      ...(r.tags && r.tags.length > 0 ? { tags: r.tags } : {}),
      ...(r.course ? { course: r.course } : {}),
      ...(r.cuisine ? { cuisine: r.cuisine } : {}),
      ...(r.cuisine === '中式' && r.chineseStyle ? { chineseStyle: r.chineseStyle } : {}),
      ...(r.cuisine === '西式' && r.westernStyle ? { westernStyle: r.westernStyle } : {}),
      ...(r.cuisine === '地中海' && r.medStyle ? { medStyle: r.medStyle } : {}),
      ...(r.cuisine === '東南亞' && r.seaStyle ? { seaStyle: r.seaStyle } : {}),
      ...(r.mediterranean === true ? { mediterranean: true } : {}),
      ...(r.dietary && r.dietary.length > 0 ? { dietary: r.dietary } : {}),
      ...(prevRecipe?.favorite === true ? { favorite: true } : {}),
      ...(r.hotpot === true ? { hotpot: true } : {}),
      ...(r.nutrition ? { nutrition: r.nutrition } : {}),
      steps: r.steps,
      gearItemIds,
      ...(gearNames.length > 0 ? { gearNames } : {}),
      cookLogs: prevRecipe?.cookLogs ?? [],
    };

    if (existing) {
      await loadoutsRepo.update(existing.id, {
        entries,
        recipe,
        ...(r.notes !== undefined ? { notes: r.notes } : {}),
      });
      updated += 1;
    } else {
      const created = await loadoutsRepo.add({
        name: r.name,
        domain: domain.id,
        isTemplate: true,
        entries,
        recipe,
        ...(r.notes !== undefined ? { notes: r.notes } : {}),
      });
      loadoutByName.set(normKey(created.name), created);
      added += 1;
    }
  }

  return {
    added,
    updated,
    newIngredients,
    adjustedUnits: [...adjustedUnitsSet],
    unitConflicts: [...unitConflictsSet],
  };
}

/** 將指定食譜匯出成標準 JSON 字串 */
export function exportRecipesToJSON(
  loadouts: Loadout[],
  domainId: string,
  allItemsMap: Map<string, Item>,
): string {
  const bundle: RecipeBundleJSON = {
    format: RECIPE_FORMAT,
    version: RECIPE_FORMAT_VERSION,
    recipes: loadouts.map((l) => {
      const r = recipeOf(l);
      const gearNamesFromIds = r.gearItemIds
        .map((id) => allItemsMap.get(id)?.name)
        .filter((n): n is string => Boolean(n));
      const gear = [...gearNamesFromIds, ...(r.gearNames ?? [])];

      const ingredients: RecipeIngredientJSON[] = l.entries
        .filter((e): e is LoadoutEntry & { itemId: string } => Boolean(e.itemId))
        .map((e) => {
          const it = allItemsMap.get(e.itemId);
          const unit = it?.fields[`${domainId}.unit`];
          const cat = it?.category[domainId];
          const itemPacks = packsOf(it);
          const defPack = defaultPackOf(it);
          const packs: PackOptionJSON[] = itemPacks.map((p) => ({
            size: p.size,
            unit: p.unit,
            ...(p.brand ? { brand: p.brand } : {}),
            ...(p.label ? { label: p.label } : {}),
            ...(p.store ? { store: p.store } : {}),
            ...(p.price !== undefined ? { price: p.price } : {}),
            ...(defPack && p.id === defPack.id ? { default: true } : {}),
          }));
          return {
            name: it?.name ?? '未知食材',
            qty: e.qty,
            ...(typeof unit === 'string' && unit ? { unit } : {}),
            ...(cat ? { category: cat } : {}),
            ...(e.note ? { note: e.note } : {}),
            ...(e.pantry ? { pantry: true } : {}),
            ...(packs.length > 0 ? { packs } : {}),
          };
        });

      return {
        name: l.name,
        servings: r.servings,
        ...(r.timeMin !== undefined ? { timeMin: r.timeMin } : {}),
        ...(r.scenes && r.scenes.length > 0 ? { scenes: r.scenes } : {}),
        ...(r.tags && r.tags.length > 0 ? { tags: r.tags } : {}),
        ...(r.course ? { course: r.course } : {}),
        ...(r.cuisine ? { cuisine: r.cuisine } : {}),
        ...(r.cuisine === '中式' && r.chineseStyle ? { chineseStyle: r.chineseStyle } : {}),
        ...(r.cuisine === '西式' && r.westernStyle ? { westernStyle: r.westernStyle } : {}),
        ...(r.cuisine === '地中海' && r.medStyle ? { medStyle: r.medStyle } : {}),
        ...(r.cuisine === '東南亞' && r.seaStyle ? { seaStyle: r.seaStyle } : {}),
        ...(r.mediterranean === true ? { mediterranean: true } : {}),
        ...(r.dietary && r.dietary.length > 0 ? { dietary: r.dietary } : {}),
        ...(r.hotpot === true ? { hotpot: true } : {}),
        ...(r.nutrition ? { nutrition: r.nutrition } : {}),
        ...(gear.length > 0 ? { gear } : {}),
        ingredients,
        steps: r.steps,
        ...(l.notes ? { notes: l.notes } : {}),
      };
    }),
  };

  return JSON.stringify(bundle, null, 2);
}

/** 補上內建食譜缺少的類型標籤、類別與營養份數，並補上食材缺少的單位與包裝（只補空的，不覆蓋已設定的值） */
export async function backfillRecipeMetaToDomain(
  domainId: string,
  bundle: RecipeBundleJSON,
): Promise<{ updated: number; matched: number; ingredientsUpdated: number }> {
  const byExactName = new Map<string, RecipeEntryJSON>();
  for (const r of bundle.recipes) {
    byExactName.set(r.name, r);
  }

  const existing = await db.loadouts
    .where('domain')
    .equals(domainId)
    .filter((l) => !l.deleted)
    .toArray();

  let matched = 0;
  let updated = 0;
  for (const l of existing) {
    const src = byExactName.get(l.name);
    if (!src) continue;
    matched += 1;
    const cur = recipeOf(l);
    let changed = false;
    const next: RecipeInfo = { ...cur };

    if ((!cur.tags || cur.tags.length === 0) && src.tags && src.tags.length > 0) {
      next.tags = src.tags;
      changed = true;
    }
    if (!cur.course && src.course) {
      next.course = src.course;
      changed = true;
    }
    if (!cur.cuisine && src.cuisine) {
      next.cuisine = src.cuisine;
      changed = true;
    }
    if (!cur.chineseStyle && next.cuisine === '中式' && src.chineseStyle) {
      next.chineseStyle = src.chineseStyle;
      changed = true;
    }
    if (!cur.westernStyle && (next.cuisine === '西式') && src.westernStyle) {
      next.westernStyle = src.westernStyle;
      changed = true;
    }
    if (!cur.medStyle && (next.cuisine === '地中海') && src.medStyle) {
      next.medStyle = src.medStyle;
      changed = true;
    }
    if (!cur.seaStyle && next.cuisine === '東南亞' && src.seaStyle) {
      next.seaStyle = src.seaStyle;
      changed = true;
    }
    if (!cur.mediterranean && src.mediterranean === true) {
      next.mediterranean = true;
      changed = true;
    }
    if ((!cur.dietary || cur.dietary.length === 0) && src.dietary && src.dietary.length > 0) {
      next.dietary = src.dietary;
      changed = true;
    }
    if (!cur.hotpot && src.hotpot === true) {
      next.hotpot = true;
      changed = true;
    }
    if (!cur.nutrition && src.nutrition) {
      next.nutrition = src.nutrition;
      changed = true;
    }

    if (changed) {
      await loadoutsRepo.update(l.id, { recipe: next });
      updated += 1;
    }
  }

  // 同時補上食材庫中缺少的計量單位與預設包裝（只補空的，不覆蓋已設定的值）
  const suggestions = extractBuiltinSuggestions(bundle.recipes);
  const domainItems = await db.items
    .where('domains')
    .equals(domainId)
    .filter((i) => !i.deleted && i.ownership !== 'wishlist')
    .toArray();
  const unitKey = `${domainId}.unit`;
  let ingredientsUpdated = 0;

  for (const item of domainItems) {
    const sug = suggestions.get(normIngredientName(item.name));
    if (!sug) continue;
    const cmp = compareWithBuiltin(item, domainId, sug);
    if (!cmp.needsFill) continue;
    const patch: Partial<Pick<Item, 'fields' | 'pack' | 'packs' | 'defaultPackId'>> = {};
    if (cmp.fillPatch.unit) {
      patch.fields = { ...item.fields, [unitKey]: cmp.fillPatch.unit };
    }
    if (cmp.fillPatch.packs && cmp.fillPatch.packs.length > 0) {
      const { packs, defaultPackId } = materializePacks(cmp.fillPatch.packs);
      patch.pack = undefined;
      patch.packs = packs;
      patch.defaultPackId = defaultPackId;
    }
    if (Object.keys(patch).length > 0) {
      await itemsRepo.update(item.id, patch);
      ingredientsUpdated += 1;
    }
  }

  return { updated, matched, ingredientsUpdated };
}
