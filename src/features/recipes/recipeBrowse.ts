import type {
  ChineseStyle,
  Course,
  Cuisine,
  DietaryTag,
  Item,
  Loadout,
  MedStyle,
  SeaStyle,
  WesternStyle,
} from '@/db/types';
import { recipeCoverage, stockOf } from '@/features/stock/stock';
import { INGREDIENT_GROUPS, ingredientGroupOf } from './ingredientGroups';
import { CHINESE_STYLES, MED_STYLES, SEA_STYLES, WESTERN_STYLES } from './nutrition';
import { recipeOf } from './recipe';

/** 料理風格篩選 chip（含「全部」與「露營」） */
export type CuisineFilter = '全部' | Exclude<Cuisine, '其他'> | '露營';

/** 中式子風格篩選 chip */
export type ChineseStyleFilter = '全部中式' | ChineseStyle;

/** 西式子風格篩選 chip */
export type WesternStyleFilter = '全部西式' | WesternStyle;

/** 東南亞子風格篩選 chip */
export type SeaStyleFilter = '全部東南亞' | SeaStyle;

/** 地中海子風格篩選 chip（後三者依 westernStyle 判斷） */
export type MedSubStyle = MedStyle | '西班牙' | '義式' | '法式';
export type MedStyleFilter = '全部地中海' | MedSubStyle;

export const MED_SUB_STYLE_ORDER: readonly MedSubStyle[] = [
  ...MED_STYLES,
  '西班牙',
  '義式',
  '法式',
] as const;

const MED_DIRECT_STYLE_SET = new Set<string>(MED_STYLES);

/** 早餐分區內的風格排序 */
export type BreakfastStyleKey =
  | '台式'
  | '中式'
  | '日式'
  | '韓式'
  | '英式'
  | '美式'
  | '德式'
  | '義式'
  | '法式'
  | '地中海'
  | '東南亞'
  | '印度'
  | '墨西哥'
  | '南美'
  | '其他西式'
  | '其他';

export const BREAKFAST_STYLE_ORDER: readonly BreakfastStyleKey[] = [
  '台式',
  '中式',
  '日式',
  '韓式',
  '英式',
  '美式',
  '德式',
  '義式',
  '法式',
  '地中海',
  '東南亞',
  '印度',
  '墨西哥',
  '南美',
  '其他西式',
  '其他',
] as const;

export const CUISINE_FILTER_CHIPS: readonly CuisineFilter[] = [
  '全部',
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
  '露營',
] as const;

/** 卡片上顯示的風格小字：有細分時顯示細分（例如「川菜」、「英式」、「希臘」、「泰式」） */
export function displayCuisineLabel(recipe: {
  cuisine?: Cuisine;
  chineseStyle?: ChineseStyle;
  westernStyle?: WesternStyle;
  medStyle?: MedStyle;
  seaStyle?: SeaStyle;
}): string | undefined {
  if (recipe.cuisine === '中式' && recipe.chineseStyle) return recipe.chineseStyle;
  if (recipe.cuisine === '西式' && recipe.westernStyle) return recipe.westernStyle;
  if (recipe.cuisine === '地中海' && recipe.medStyle) return recipe.medStyle;
  if (recipe.cuisine === '東南亞' && recipe.seaStyle) return recipe.seaStyle;
  return recipe.cuisine;
}

/** 統計中式子風格食譜數量（只回傳數量 > 0 的） */
export function computeChineseStyleCounts(
  loadouts: Loadout[],
): { style: ChineseStyle; count: number }[] {
  const counts = new Map<ChineseStyle, number>();
  for (const l of loadouts) {
    const r = recipeOf(l);
    if (r.cuisine === '中式' && r.chineseStyle) {
      counts.set(r.chineseStyle, (counts.get(r.chineseStyle) ?? 0) + 1);
    }
  }
  return CHINESE_STYLES
    .map((style) => ({ style, count: counts.get(style) ?? 0 }))
    .filter((x) => x.count > 0);
}

/** 統計東南亞子風格食譜數量（只回傳數量 > 0 的） */
export function computeSeaStyleCounts(
  loadouts: Loadout[],
): { style: SeaStyle; count: number }[] {
  const counts = new Map<SeaStyle, number>();
  for (const l of loadouts) {
    const r = recipeOf(l);
    if (r.cuisine === '東南亞' && r.seaStyle) {
      counts.set(r.seaStyle, (counts.get(r.seaStyle) ?? 0) + 1);
    }
  }
  return SEA_STYLES
    .map((style) => ({ style, count: counts.get(style) ?? 0 }))
    .filter((x) => x.count > 0);
}

/** 統計西式子風格食譜數量（只回傳數量 > 0 的） */
export function computeWesternStyleCounts(
  loadouts: Loadout[],
): { style: WesternStyle; count: number }[] {
  const counts = new Map<WesternStyle, number>();
  for (const l of loadouts) {
    const r = recipeOf(l);
    if (r.cuisine === '西式' && r.westernStyle) {
      counts.set(r.westernStyle, (counts.get(r.westernStyle) ?? 0) + 1);
    }
  }
  return WESTERN_STYLES
    .map((style) => ({ style, count: counts.get(style) ?? 0 }))
    .filter((x) => x.count > 0);
}

/** 統計地中海子風格食譜數量（只回傳數量 > 0 的） */
export function computeMedStyleCounts(
  loadouts: Loadout[],
): { style: MedSubStyle; count: number }[] {
  const counts = new Map<MedSubStyle, number>();
  for (const l of loadouts) {
    const r = recipeOf(l);
    if (r.cuisine !== '地中海' && r.mediterranean !== true) continue;
    if (r.cuisine === '地中海' && r.medStyle) {
      counts.set(r.medStyle, (counts.get(r.medStyle) ?? 0) + 1);
    } else if (
      r.cuisine === '西式' &&
      (r.westernStyle === '西班牙' || r.westernStyle === '義式' || r.westernStyle === '法式')
    ) {
      counts.set(r.westernStyle, (counts.get(r.westernStyle) ?? 0) + 1);
    }
  }
  return MED_SUB_STYLE_ORDER
    .map((style) => ({ style, count: counts.get(style) ?? 0 }))
    .filter((x) => x.count > 0);
}

/** 早餐依風格分組（只回傳有食譜的組別，依 BREAKFAST_STYLE_ORDER 排序） */
export function groupBreakfastByStyle(
  entries: FilteredRecipeEntry[],
): { style: BreakfastStyleKey; entries: FilteredRecipeEntry[] }[] {
  const buckets = new Map<BreakfastStyleKey, FilteredRecipeEntry[]>();
  for (const key of BREAKFAST_STYLE_ORDER) buckets.set(key, []);

  for (const entry of entries) {
    const r = recipeOf(entry.loadout);
    let key: BreakfastStyleKey;
    if (
      r.cuisine === '台式' ||
      r.cuisine === '中式' ||
      r.cuisine === '日式' ||
      r.cuisine === '韓式' ||
      r.cuisine === '地中海' ||
      r.cuisine === '東南亞' ||
      r.cuisine === '印度' ||
      r.cuisine === '墨西哥' ||
      r.cuisine === '南美'
    ) {
      key = r.cuisine;
    } else if (r.cuisine === '西式') {
      if (
        r.westernStyle === '英式' ||
        r.westernStyle === '美式' ||
        r.westernStyle === '德式' ||
        r.westernStyle === '義式' ||
        r.westernStyle === '法式'
      ) {
        key = r.westernStyle;
      } else {
        key = '其他西式';
      }
    } else {
      key = '其他';
    }
    buckets.get(key)!.push(entry);
  }

  return BREAKFAST_STYLE_ORDER
    .map((style) => ({ style, entries: buckets.get(style) ?? [] }))
    .filter((g) => g.entries.length > 0);
}

/** 食譜分區顯示順序（未分類放最後） */
export type BrowseCourseKey = Course | '未分類';

export const COURSE_BROWSE_ORDER: readonly BrowseCourseKey[] = [
  '主菜',
  '配菜',
  '湯品',
  '一鍋到底',
  '主食',
  '早餐',
  '點心',
  '飲品',
  '未分類',
] as const;

export interface FilteredRecipeEntry {
  loadout: Loadout;
  inStock: boolean;
}

export interface CourseSectionGroup {
  course: BrowseCourseKey;
  entries: FilteredRecipeEntry[];
}

export interface GroupStats {
  groups: { name: string; emoji: string; count: number }[];
  subItemsByGroup: Map<string, { name: string; count: number }[]>;
}

/** 統計食譜庫各主食材群組與細項食譜數（排除 pantry） */
export function computeIngredientGroupStats(
  loadouts: Loadout[],
  foodMap: Map<string, Pick<Item, 'name' | 'category'>>,
  domainId: string,
): GroupStats {
  const groupRecipeCounts = new Map<string, number>();
  const groupItems = new Map<string, Map<string, number>>();
  for (const g of INGREDIENT_GROUPS) {
    groupRecipeCounts.set(g.name, 0);
    groupItems.set(g.name, new Map());
  }

  for (const l of loadouts) {
    const seenGroups = new Set<string>();
    const seenGroupItems = new Map<string, Set<string>>();
    for (const e of l.entries) {
      if (!e.itemId || e.pantry) continue;
      const item = foodMap.get(e.itemId);
      if (!item) continue;
      const grp = ingredientGroupOf(item.name, item.category[domainId]);
      if (!grp) continue;
      seenGroups.add(grp);
      let itemSet = seenGroupItems.get(grp);
      if (!itemSet) {
        itemSet = new Set();
        seenGroupItems.set(grp, itemSet);
      }
      itemSet.add(item.name);
    }
    for (const grp of seenGroups) {
      groupRecipeCounts.set(grp, (groupRecipeCounts.get(grp) ?? 0) + 1);
    }
    for (const [grp, names] of seenGroupItems.entries()) {
      const m = groupItems.get(grp);
      if (!m) continue;
      for (const name of names) {
        m.set(name, (m.get(name) ?? 0) + 1);
      }
    }
  }

  const groups = INGREDIENT_GROUPS.map((g) => ({
    name: g.name,
    emoji: g.emoji,
    count: groupRecipeCounts.get(g.name) ?? 0,
  })).filter((g) => g.count > 0);

  const subItemsByGroup = new Map<string, { name: string; count: number }[]>();
  for (const [grp, m] of groupItems.entries()) {
    const list = [...m.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-Hant'));
    subItemsByGroup.set(grp, list);
  }

  return { groups, subItemsByGroup };
}

export interface FilterRecipesParams {
  loadouts: Loadout[];
  foodMap: Map<string, Pick<Item, 'name' | 'category' | 'stockLots' | 'stockMoves'>>;
  domainId: string;
  search?: string;
  cuisineFilter?: CuisineFilter | '';
  chineseStyleFilter?: ChineseStyleFilter | '';
  westernStyleFilter?: WesternStyleFilter | '';
  medStyleFilter?: MedStyleFilter | '';
  seaStyleFilter?: SeaStyleFilter | '';
  dietaryFilters?: DietaryTag[];
  groupFilter?: string;
  ingredientFilter?: string;
}

/** 篩選食譜（關鍵字、料理風格與子風格／露營、飲食需求交集、主食材群組／細項） */
export function filterRecipes({
  loadouts,
  foodMap,
  domainId,
  search = '',
  cuisineFilter = '全部',
  chineseStyleFilter = '全部中式',
  westernStyleFilter = '全部西式',
  medStyleFilter = '全部地中海',
  seaStyleFilter = '全部東南亞',
  dietaryFilters = [],
  groupFilter = '',
  ingredientFilter = '',
}: FilterRecipesParams): FilteredRecipeEntry[] {
  const q = search.trim().toLowerCase();
  const isIngredientFiltering = Boolean(groupFilter || ingredientFilter);
  const list: FilteredRecipeEntry[] = [];

  for (const l of loadouts) {
    const r = recipeOf(l);

    // 料理風格篩選（露營＝scenes 含「露營」；地中海＝cuisine='地中海' 或 mediterranean=true）
    if (cuisineFilter && cuisineFilter !== '全部') {
      if (cuisineFilter === '露營') {
        if (!(r.scenes ?? []).includes('露營')) continue;
      } else if (cuisineFilter === '地中海') {
        if (r.cuisine !== '地中海' && r.mediterranean !== true) continue;
        if (medStyleFilter && medStyleFilter !== '全部地中海') {
          if (MED_DIRECT_STYLE_SET.has(medStyleFilter)) {
            if (r.cuisine !== '地中海' || r.medStyle !== medStyleFilter) continue;
          } else {
            if (r.cuisine !== '西式' || r.westernStyle !== medStyleFilter) continue;
          }
        }
      } else if (r.cuisine !== cuisineFilter) {
        continue;
      } else if (
        cuisineFilter === '中式' &&
        chineseStyleFilter &&
        chineseStyleFilter !== '全部中式' &&
        r.chineseStyle !== chineseStyleFilter
      ) {
        continue;
      } else if (
        cuisineFilter === '西式' &&
        westernStyleFilter &&
        westernStyleFilter !== '全部西式' &&
        r.westernStyle !== westernStyleFilter
      ) {
        continue;
      } else if (
        cuisineFilter === '東南亞' &&
        seaStyleFilter &&
        seaStyleFilter !== '全部東南亞' &&
        r.seaStyle !== seaStyleFilter
      ) {
        continue;
      }
    }

    // 飲食需求複選（交集 AND）
    if (dietaryFilters.length > 0) {
      const rDiet = r.dietary ?? [];
      if (!dietaryFilters.every((tag) => rDiet.includes(tag))) continue;
    }

    const resolvedEntries = l.entries
      .map((e) => (e.itemId ? { entry: e, item: foodMap.get(e.itemId) } : null))
      .filter((x): x is { entry: typeof l.entries[number]; item: Pick<Item, 'name' | 'category' | 'stockLots' | 'stockMoves'> } => Boolean(x?.item));

    if (q) {
      const nameMatch = l.name.toLowerCase().includes(q);
      const ingMatch = resolvedEntries.some(({ item }) => item.name.toLowerCase().includes(q));
      if (!nameMatch && !ingMatch) continue;
    }

    let inStock = false;
    if (ingredientFilter) {
      const matched = resolvedEntries.filter(({ item }) => item.name === ingredientFilter);
      if (matched.length === 0) continue;
      inStock = matched.some(({ item }) => stockOf(item) > 0);
    } else if (groupFilter) {
      const matched = resolvedEntries.filter(
        ({ entry, item }) =>
          !entry.pantry && ingredientGroupOf(item.name, item.category[domainId]) === groupFilter,
      );
      if (matched.length === 0) continue;
      inStock = matched.some(({ item }) => stockOf(item) > 0);
    }

    list.push({ loadout: l, inStock });
  }

  if (isIngredientFiltering) {
    list.sort((a, b) => {
      if (a.inStock !== b.inStock) return a.inStock ? -1 : 1;
      return 0;
    });
  }

  return list;
}

/** 依 course 固定順序分區；預設保留所有非空區塊 */
export function groupRecipesByCourse(entries: FilteredRecipeEntry[]): CourseSectionGroup[] {
  const buckets = new Map<BrowseCourseKey, FilteredRecipeEntry[]>();
  for (const key of COURSE_BROWSE_ORDER) {
    buckets.set(key, []);
  }
  for (const entry of entries) {
    const c = recipeOf(entry.loadout).course;
    const key: BrowseCourseKey = c && buckets.has(c) ? c : '未分類';
    buckets.get(key)!.push(entry);
  }
  return COURSE_BROWSE_ORDER
    .map((course) => ({ course, entries: buckets.get(course) ?? [] }))
    .filter((sec) => sec.entries.length > 0);
}

/** 置頂：我的最愛 */
export function getFavoriteRecipes(loadouts: Loadout[]): Loadout[] {
  return loadouts
    .filter((l) => recipeOf(l).favorite === true)
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
}

/** 置頂：最近煮過（預設近 30 天，依日期新到舊，最多 6 道） */
export function getRecentCookedRecipes(
  loadouts: Loadout[],
  nowMs: number = Date.now(),
  days = 30,
  limit = 6,
): Loadout[] {
  const cutoffMs = nowMs - days * 24 * 60 * 60 * 1000;
  const rows: { loadout: Loadout; latestMs: number }[] = [];

  for (const l of loadouts) {
    const logs = recipeOf(l).cookLogs;
    if (logs.length === 0) continue;
    let latestMs = -Infinity;
    for (const log of logs) {
      const t = Date.parse(log.date);
      if (Number.isFinite(t) && t > latestMs) latestMs = t;
    }
    if (latestMs >= cutoffMs) {
      rows.push({ loadout: l, latestMs });
    }
  }

  rows.sort((a, b) => b.latestMs - a.latestMs || a.loadout.name.localeCompare(b.loadout.name, 'zh-Hant'));
  return rows.slice(0, limit).map((r) => r.loadout);
}

/** 置頂：冰箱就能做（缺料 0 且至少含 1 項非常備食材，最多 6 道） */
export function getReadyInFridgeRecipes(
  loadouts: Loadout[],
  foodMap: Map<string, Pick<Item, 'stockLots' | 'stockMoves'>>,
  limit = 6,
): Loadout[] {
  const ready: Loadout[] = [];
  for (const l of loadouts) {
    const nonPantryCount = l.entries.filter((e) => e.itemId && !e.pantry).length;
    if (nonPantryCount === 0) continue;
    const r = recipeOf(l);
    const cov = recipeCoverage(l, r.servings, foodMap as Map<string, Item>, 3);
    if (cov.missing.length === 0) {
      ready.push(l);
    }
  }
  ready.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
  return ready.slice(0, limit);
}

/** 是否有任何搜尋或篩選條件生效 */
export function hasActiveBrowseFilter(params: {
  search?: string;
  cuisineFilter?: CuisineFilter | '';
  dietaryFilters?: DietaryTag[];
  groupFilter?: string;
  ingredientFilter?: string;
}): boolean {
  return Boolean(
    params.search?.trim() ||
    (params.cuisineFilter && params.cuisineFilter !== '全部') ||
    (params.dietaryFilters && params.dietaryFilters.length > 0) ||
    params.groupFilter ||
    params.ingredientFilter,
  );
}
