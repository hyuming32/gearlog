import type { Course, Item, Loadout, NutritionServings } from '@/db/types';
import { DAILY_TARGETS, emptyNutrition, MEAL_TARGETS } from './nutrition';
import { recipeOf } from './recipe';

export type MealSlot = 'breakfast' | 'lunch' | 'dinner';
export type NutritionMode = 'basic' | 'advanced';

export const MEAL_SLOT_LABEL: Record<MealSlot, string> = {
  breakfast: '早餐',
  lunch: '午餐',
  dinner: '晚餐',
};

/** 虛擬白飯（當食譜庫完全沒有 course=主食 時用來補澱粉，不加入採買清單、不可換） */
export const VIRTUAL_RICE_ID = '__virtual_white_rice__';
export const VIRTUAL_RICE_NAME = '白飯（自備）';
export const VIRTUAL_RICE_NUTRITION: NutritionServings = {
  grains: 4,
  veg: 0,
  fruit: 0,
  protein: 0,
  dairy: 0,
  fat: 0,
};

export function isVirtualRice(loadoutId: string): boolean {
  return loadoutId === VIRTUAL_RICE_ID;
}

export interface WeekPlanConfig {
  days: number;
  servings: number;
  meals: MealSlot[];
  mode: NutritionMode;
  includeFruitAndMilk: boolean;
  /** 早餐是否可以排 hotpot=true 的鍋物（預設 false） */
  breakfastHotpot?: boolean;
}

export interface PlannedDish {
  loadoutId: string;
  locked: boolean;
}

export interface PlannedMeal {
  slot: MealSlot;
  dishes: PlannedDish[];
}

export interface PlannedDay {
  dayIndex: number; // 0-based
  meals: PlannedMeal[];
}

export interface WeekPlanState {
  config: WeekPlanConfig;
  days: PlannedDay[];
  updatedAt: string;
}

export const DEFAULT_WEEK_PLAN_CONFIG: WeekPlanConfig = {
  days: 7,
  servings: 2,
  meals: ['dinner'],
  mode: 'basic',
  includeFruitAndMilk: true,
  breakfastHotpot: false,
};

/** 簡單可重現的 PRNG（mulberry32），用於可注入亂數種子 */
export function createSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/** 計算一週午晚餐中「一鍋到底」允許出現的上限（最多 30%，無條件捨去，至少 1 次） */
export function maxOnePotCount(days: number, meals: MealSlot[]): number {
  const mainMealsPerDay = meals.filter((m) => m === 'lunch' || m === 'dinner').length;
  const totalMainMeals = Math.max(0, days) * mainMealsPerDay;
  if (totalMainMeals === 0) return 0;
  return Math.max(1, Math.floor(totalMainMeals * 0.3));
}

/** 顯示排序權重：主菜／一鍋到底／早餐 → 配菜／湯品 → 主食／虛擬白飯 → 其他 */
export function dishSortRank(course: Course | undefined, loadoutId: string): number {
  if (isVirtualRice(loadoutId) || course === '主食') return 2;
  if (course === '配菜' || course === '湯品') return 1;
  if (course === '主菜' || course === '一鍋到底' || course === '早餐') return 0;
  return 3;
}

/** 將單餐菜色依「主菜 → 配菜/湯品 → 主食」排序 */
export function sortMealDishes(
  dishes: PlannedDish[],
  loadoutMap: Map<string, Loadout>,
): PlannedDish[] {
  return [...dishes].sort((a, b) => {
    const ca = isVirtualRice(a.loadoutId) ? '主食' : loadoutMap.get(a.loadoutId) ? recipeOf(loadoutMap.get(a.loadoutId)!).course : undefined;
    const cb = isVirtualRice(b.loadoutId) ? '主食' : loadoutMap.get(b.loadoutId) ? recipeOf(loadoutMap.get(b.loadoutId)!).course : undefined;
    return dishSortRank(ca, a.loadoutId) - dishSortRank(cb, b.loadoutId);
  });
}

/** 計算多道菜的合計營養份數（每 1 人份） */
export function sumNutrition(
  loadouts: Loadout[],
  loadoutMap: Map<string, Loadout>,
  dishes: PlannedDish[],
): NutritionServings {
  const total = emptyNutrition();
  for (const d of dishes) {
    let n: NutritionServings | undefined;
    if (isVirtualRice(d.loadoutId)) {
      n = VIRTUAL_RICE_NUTRITION;
    } else {
      const l = loadoutMap.get(d.loadoutId) ?? loadouts.find((x) => x.id === d.loadoutId);
      n = l ? recipeOf(l).nutrition : undefined;
    }
    if (!n) continue;
    total.grains = round1(total.grains + n.grains);
    total.veg = round1(total.veg + n.veg);
    total.fruit = round1(total.fruit + n.fruit);
    total.protein = round1(total.protein + n.protein);
    total.dairy = round1(total.dairy + n.dairy);
    total.fat = round1(total.fat + n.fat);
  }
  return total;
}

export interface MealEvaluation {
  nutrition: NutritionServings;
  grainsOk: boolean;
  vegOk: boolean;
  proteinOk: boolean;
  fatOk: boolean;
  allBig3Ok: boolean;
  missingBig3: ('澱粉' | '蔬菜' | '蛋白質')[];
  /** 早餐放寬蔬菜標準時，若蔬菜不足會填入提示文字 */
  vegHint?: string;
}

export function evaluateMeal(
  loadouts: Loadout[],
  loadoutMap: Map<string, Loadout>,
  dishes: PlannedDish[],
  slot?: MealSlot,
): MealEvaluation {
  const nutrition = sumNutrition(loadouts, loadoutMap, dishes);
  const grainsOk = nutrition.grains + 1e-9 >= MEAL_TARGETS.grains;
  const vegOk = nutrition.veg + 1e-9 >= MEAL_TARGETS.veg;
  const proteinOk = nutrition.protein + 1e-9 >= MEAL_TARGETS.protein;
  const fatOk = nutrition.fat + 1e-9 >= MEAL_TARGETS.fat;

  const missingBig3: ('澱粉' | '蔬菜' | '蛋白質')[] = [];
  if (!proteinOk) missingBig3.push('蛋白質');
  if (slot !== 'breakfast' && !vegOk) missingBig3.push('蔬菜');
  if (!grainsOk) missingBig3.push('澱粉');

  return {
    nutrition,
    grainsOk,
    vegOk,
    proteinOk,
    fatOk,
    allBig3Ok: missingBig3.length === 0,
    missingBig3,
    ...(slot === 'breakfast' && !vegOk ? { vegHint: '蔬菜偏少' } : {}),
  };
}

export interface DayExtraEvaluation {
  total: NutritionServings;
  fruitGap: number;
  dairyGap: number;
}

/** 計算一天還差多少水果與乳品（進階六大類模式用，不計算卡路里） */
export function evaluateDayExtras(
  day: PlannedDay,
  loadouts: Loadout[],
  loadoutMap: Map<string, Loadout>,
): DayExtraEvaluation {
  const allDishes = day.meals.flatMap((m) => m.dishes);
  const total = sumNutrition(loadouts, loadoutMap, allDishes);
  return {
    total,
    fruitGap: round1(Math.max(0, DAILY_TARGETS.fruit - total.fruit)),
    dairyGap: round1(Math.max(0, DAILY_TARGETS.dairy - total.dairy)),
  };
}

/** 計算一週早餐中「鍋物」允許出現的上限（最多約 1/3，至少 1 次） */
export function maxBreakfastHotpotCount(days: number, meals: MealSlot[], allow: boolean): number {
  if (!allow || !meals.includes('breakfast') || days <= 0) return 0;
  return Math.max(1, Math.floor(days / 3));
}

/** 判斷是否為露營一鍋到底（非鍋物時仍不當早餐） */
export function isCampingOnePot(loadout: Loadout): boolean {
  const r = recipeOf(loadout);
  if (r.course !== '一鍋到底') return false;
  const scenes = r.scenes ?? [];
  return scenes.includes('露營');
}

/**
 * 早餐主要候選：
 * - breakfastHotpot = false：排除所有 hotpot=true；從 course=早餐 或 scenes 含「早餐」挑（排除 湯品 / 主菜 / 露營一鍋到底）
 * - breakfastHotpot = true：額外加入所有 hotpot=true 的食譜（不論 course）
 */
export function isBreakfastPrimary(loadout: Loadout, breakfastHotpot = false): boolean {
  const r = recipeOf(loadout);
  if (!r.nutrition) return false;
  if (r.hotpot === true) {
    return breakfastHotpot;
  }
  if (r.course === '湯品' || r.course === '主菜') return false;
  if (isCampingOnePot(loadout)) return false;
  if (r.course === '早餐') return true;
  if ((r.scenes ?? []).includes('早餐')) return true;
  return false;
}

/** 判斷食譜是否適合指定餐別 */
export function isEligibleForSlot(loadout: Loadout, slot: MealSlot, breakfastHotpot = false): boolean {
  const r = recipeOf(loadout);
  if (!r.nutrition) return false;
  const c = r.course;
  if (slot === 'breakfast') {
    if (isBreakfastPrimary(loadout, breakfastHotpot)) return true;
    // 退回主食，但仍排除鍋物（當開關關閉）、露營一鍋到底與湯品／主菜
    if (r.hotpot === true && !breakfastHotpot) return false;
    return c === '主食';
  }
  // 午晚餐排除早餐、飲品與點心
  if (c === '飲品' || c === '點心' || c === '早餐') return false;
  return true;
}

const PROTEIN_CATEGORIES = new Set(['肉類', '海鮮', '蛋奶豆製品']);

/** 推測一道食譜的主要蛋白質食材 ID（用來避免連續兩餐撞同一種蛋白質主料） */
export function primaryProteinIds(
  loadout: Loadout,
  itemMap: Map<string, Item>,
  domainId?: string,
): Set<string> {
  const r = recipeOf(loadout);
  if ((r.nutrition?.protein ?? 0) < 0.5) return new Set();
  const ids = new Set<string>();
  for (const e of loadout.entries) {
    if (!e.itemId || e.pantry) continue;
    const it = itemMap.get(e.itemId);
    if (!it) continue;
    const cat = domainId ? it.category[domainId] : Object.values(it.category)[0];
    if (cat && PROTEIN_CATEGORIES.has(cat)) {
      ids.add(e.itemId);
    }
  }
  return ids;
}

function hasOverlap(a: Set<string>, b: Set<string>): boolean {
  for (const x of a) {
    if (b.has(x)) return true;
  }
  return false;
}

/** 計算食譜用到的「快到期食材」數量 */
function countExpiringHits(loadout: Loadout, expiringItemIds: Set<string>): number {
  if (expiringItemIds.size === 0) return 0;
  let hits = 0;
  for (const e of loadout.entries) {
    if (e.itemId && !e.pantry && expiringItemIds.has(e.itemId)) hits += 1;
  }
  return hits;
}

/** 依絕對權重做加權隨機挑選（供主食輪替：白飯權重 3、其他 1） */
function pickByWeight<T>(items: T[], weightOf: (item: T) => number, rng: () => number): T {
  if (items.length === 1) return items[0];
  const weights = items.map((x) => Math.max(0.01, weightOf(x)));
  const total = weights.reduce((acc, w) => acc + w, 0);
  let r = rng() * total;
  for (let i = 0; i < items.length; i += 1) {
    r -= weights[i];
    if (r <= 0) return items[i];
  }
  return items[items.length - 1];
}

function weightedTopPick<T>(items: T[], scoreOf: (item: T) => number, rng: () => number): T {
  if (items.length === 1) return items[0];
  const scored = items.map((item) => ({ item, score: scoreOf(item) }));
  scored.sort((a, b) => b.score - a.score);
  const top = scored.slice(0, Math.min(5, scored.length));
  const minScore = Math.min(...top.map((x) => x.score));
  return pickByWeight(top, (x) => Math.max(0.2, x.score - minScore + 1), rng).item;
}

/** 從主食清單中挑選一道（白飯權重 3、其他 1，可重複） */
function pickStaple(staples: Loadout[], rng: () => number, excludeId?: string): Loadout | null {
  const pool = excludeId && staples.length > 1 ? staples.filter((s) => s.id !== excludeId) : staples;
  if (pool.length === 0) return null;
  return pickByWeight(pool, (l) => (l.name.includes('白飯') ? 3 : 1), rng);
}

export interface GenerateWeekPlanOptions {
  loadouts: Loadout[];
  config: WeekPlanConfig;
  existingDays?: PlannedDay[];
  itemMap?: Map<string, Item>;
  domainId?: string;
  expiringItemIds?: Set<string>;
  rng?: () => number;
}

/**
 * 產生一週菜單（純函式，可注入亂數種子）。
 * - 午晚餐預設組合：「主菜 1 + 配菜/湯品 1（補蔬菜）+ 主食 1（白飯類）」
 * - 一鍋到底每週最多佔午晚餐總數 30%（無條件捨去，至少 1 次）；若蔬菜不足再配一道配菜
 * - 主食允許重複（白飯權重 3、其他 1）；完全沒有主食食譜時補上虛擬「白飯（自備）」
 * - 早餐只從 course=早餐 或 scenes 含「早餐」挑（排除湯品/主菜/露營火鍋），不足才退回主食
 */
export function generateWeekPlan(opts: GenerateWeekPlanOptions): PlannedDay[] {
  const {
    loadouts,
    config,
    existingDays = [],
    itemMap = new Map<string, Item>(),
    domainId,
    expiringItemIds = new Set<string>(),
    rng = Math.random,
  } = opts;

  const loadoutMap = new Map(loadouts.map((l) => [l.id, l]));
  const allowBreakfastHotpot = config.breakfastHotpot === true;
  const eligibleBase = loadouts.filter((l) => Boolean(recipeOf(l).nutrition));
  const staplePool = eligibleBase.filter((l) => recipeOf(l).course === '主食');
  const onePotLimit = maxOnePotCount(config.days, config.meals);
  const breakfastHotpotLimit = maxBreakfastHotpotCount(config.days, config.meals, allowBreakfastHotpot);

  const usedIds = new Set<string>();
  const proteinCache = new Map<string, Set<string>>();
  let onePotUsed = 0;
  let breakfastHotpotUsed = 0;

  const getProtein = (l: Loadout): Set<string> => {
    let cached = proteinCache.get(l.id);
    if (!cached) {
      cached = primaryProteinIds(l, itemMap, domainId);
      proteinCache.set(l.id, cached);
    }
    return cached;
  };

  // 先建立骨架並記錄所有已鎖定的食譜
  const days: PlannedDay[] = [];
  for (let d = 0; d < config.days; d += 1) {
    const oldDay = existingDays[d];
    const meals: PlannedMeal[] = config.meals.map((slot) => {
      const oldMeal = oldDay?.meals.find((m) => m.slot === slot);
      const lockedDishes = (oldMeal?.dishes ?? []).filter(
        (dish) => dish.locked && !isVirtualRice(dish.loadoutId) && loadoutMap.has(dish.loadoutId),
      );
      for (const dish of lockedDishes) {
        const l = loadoutMap.get(dish.loadoutId)!;
        if (recipeOf(l).course !== '主食') {
          usedIds.add(dish.loadoutId);
        }
        if ((slot === 'lunch' || slot === 'dinner') && recipeOf(l).course === '一鍋到底') {
          onePotUsed += 1;
        }
        if (slot === 'breakfast' && recipeOf(l).hotpot === true) {
          breakfastHotpotUsed += 1;
        }
      }
      return { slot, dishes: lockedDishes.map((x) => ({ ...x })) };
    });
    days.push({ dayIndex: d, meals });
  }

  let prevMealProteins = new Set<string>();
  let prevMainProteins = new Set<string>();

  for (const day of days) {
    for (const meal of day.meals) {
      const currentIds = new Set(meal.dishes.map((d) => d.loadoutId));

      const scoreCandidate = (l: Loadout, needG: number, needV: number, needP: number) => {
        const n = recipeOf(l).nutrition!;
        const fillG = Math.min(needG, n.grains);
        const fillV = Math.min(needV, n.veg);
        const fillP = Math.min(needP, n.protein);
        const expHits = countExpiringHits(l, expiringItemIds);
        return fillG * 3 + fillV * 3 + fillP * 3 + expHits * 2.5 + rng() * 0.5;
      };

      const pickFromCourses = (
        pool: Loadout[],
        courses: Course[],
        avoidProteins: Set<string>,
        needG: number,
        needV: number,
        needP: number,
      ): Loadout | null => {
        const matchesCourse = (l: Loadout) => {
          const c = recipeOf(l).course;
          return c !== undefined && courses.includes(c);
        };
        let candidates = pool.filter((l) => matchesCourse(l) && !currentIds.has(l.id) && !usedIds.has(l.id));
        if (candidates.length === 0) {
          candidates = pool.filter((l) => matchesCourse(l) && !currentIds.has(l.id));
        }
        if (candidates.length === 0) return null;

        if (avoidProteins.size > 0) {
          const noClash = candidates.filter((l) => !hasOverlap(getProtein(l), avoidProteins));
          if (noClash.length > 0) candidates = noClash;
        }
        return weightedTopPick(candidates, (l) => scoreCandidate(l, needG, needV, needP), rng);
      };

      const addDish = (l: Loadout) => {
        meal.dishes.push({ loadoutId: l.id, locked: false });
        currentIds.add(l.id);
        const c = recipeOf(l).course;
        if (c !== '主食') usedIds.add(l.id);
        if ((meal.slot === 'lunch' || meal.slot === 'dinner') && c === '一鍋到底') {
          onePotUsed += 1;
        }
        if (meal.slot === 'breakfast' && recipeOf(l).hotpot === true) {
          breakfastHotpotUsed += 1;
        }
      };

      const addStapleOrVirtual = () => {
        if (staplePool.length > 0) {
          const st = pickStaple(staplePool, rng);
          if (st && !currentIds.has(st.id)) {
            addDish(st);
            return;
          }
        }
        if (!currentIds.has(VIRTUAL_RICE_ID)) {
          meal.dishes.push({ loadoutId: VIRTUAL_RICE_ID, locked: false });
          currentIds.add(VIRTUAL_RICE_ID);
        }
      };

      if (meal.slot === 'breakfast') {
        // 早餐：依 allowBreakfastHotpot 決定是否納入 hotpot=true（開啟時每週上限約 1/3）
        const primaryPool = eligibleBase.filter((l) => isBreakfastPrimary(l, allowBreakfastHotpot));
        const bfPool = primaryPool.length > 0 ? primaryPool : staplePool;

        if (meal.dishes.length === 0 && bfPool.length > 0) {
          const canPickHotpot = allowBreakfastHotpot && breakfastHotpotUsed < breakfastHotpotLimit;
          let candidates = bfPool.filter((l) => {
            if (currentIds.has(l.id) || usedIds.has(l.id)) return false;
            if (recipeOf(l).hotpot === true && !canPickHotpot) return false;
            return true;
          });
          // 開啟鍋物時，若尚未達上限，讓鍋物有合理機會入選（約 30% 機率優先從鍋物挑）
          const hotpotCandidates = canPickHotpot
            ? candidates.filter((l) => recipeOf(l).hotpot === true)
            : [];
          if (hotpotCandidates.length > 0 && rng() < 0.35) {
            candidates = hotpotCandidates;
          } else {
            // 優先選真正 course=早餐 的品項（而非飲品/配菜）
            const coreBreakfast = candidates.filter((l) => recipeOf(l).course === '早餐');
            if (coreBreakfast.length > 0) candidates = coreBreakfast;
          }

          if (candidates.length === 0) {
            candidates = bfPool.filter((l) => {
              if (currentIds.has(l.id)) return false;
              if (recipeOf(l).hotpot === true && !canPickHotpot) return false;
              return true;
            });
            const coreRepeat = candidates.filter((l) => recipeOf(l).course === '早餐');
            if (coreRepeat.length > 0) candidates = coreRepeat;
          }

          if (candidates.length > 0) {
            const first = weightedTopPick(candidates, (l) => scoreCandidate(l, 1, 0, 1), rng);
            addDish(first);
          }
        }

        // 若早餐蛋白質或澱粉不足，最多補到 2–3 道（仍只從早餐候選挑，遵守鍋物上限）
        while (meal.dishes.length < 3) {
          const ev = evaluateMeal(loadouts, loadoutMap, meal.dishes, 'breakfast');
          if (ev.proteinOk && ev.grainsOk) break;
          const needP = ev.proteinOk ? 0 : Math.max(0, MEAL_TARGETS.protein - ev.nutrition.protein);
          const needG = ev.grainsOk ? 0 : Math.max(0, MEAL_TARGETS.grains - ev.nutrition.grains);
          const canPickHotpotMore = allowBreakfastHotpot && breakfastHotpotUsed < breakfastHotpotLimit;

          let candidates = bfPool.filter((l) => {
            if (currentIds.has(l.id)) return false;
            if (recipeOf(l).hotpot === true && !canPickHotpotMore) return false;
            const n = recipeOf(l).nutrition!;
            return (needP > 0 && n.protein > 0) || (needG > 0 && n.grains > 0);
          });
          const fresh = candidates.filter((l) => !usedIds.has(l.id));
          if (fresh.length > 0) candidates = fresh;

          if (candidates.length === 0) {
            // 澱粉還是不夠才退回主食
            if (!ev.grainsOk) {
              if (staplePool.length > 0) {
                const st = pickStaple(staplePool, rng);
                if (st && !currentIds.has(st.id)) {
                  addDish(st);
                  continue;
                }
              }
              if (!currentIds.has(VIRTUAL_RICE_ID)) {
                meal.dishes.push({ loadoutId: VIRTUAL_RICE_ID, locked: false });
                currentIds.add(VIRTUAL_RICE_ID);
              }
            }
            break;
          }

          const nextDish = weightedTopPick(candidates, (l) => scoreCandidate(l, needG, 0, needP), rng);
          addDish(nextDish);
        }
      } else {
        // 午晚餐：預設「主菜 1 + 配菜/湯品 1（補蔬菜）+ 主食 1」
        const mainPool = eligibleBase.filter((l) => isEligibleForSlot(l, meal.slot));
        const hasMain = meal.dishes.some((d) => {
          const c = loadoutMap.get(d.loadoutId) ? recipeOf(loadoutMap.get(d.loadoutId)!).course : undefined;
          return c === '主菜' || c === '一鍋到底';
        });

        // 步驟 1：若沒有鎖定的主菜／一鍋到底，先排主菜（一鍋到底嚴格受 30% 上限控制）
        if (!hasMain) {
          const canPickOnePot =
            onePotUsed < onePotLimit &&
            mainPool.some((l) => recipeOf(l).course === '一鍋到底' && !usedIds.has(l.id));
          // 預設優先主菜；僅在上限內以約 25% 機率穿插一鍋到底
          const tryOnePot = canPickOnePot && rng() < 0.25;
          const picked = tryOnePot
            ? pickFromCourses(mainPool, ['一鍋到底'], prevMealProteins, 1, 1, 1)
            : pickFromCourses(mainPool, ['主菜'], prevMainProteins.size > 0 ? prevMainProteins : prevMealProteins, 0, 0.5, 1.5);

          if (picked) {
            addDish(picked);
          } else if (onePotUsed < onePotLimit) {
            const fallbackPot = pickFromCourses(mainPool, ['一鍋到底'], prevMealProteins, 1, 1, 1);
            if (fallbackPot) addDish(fallbackPot);
          }
        }

        const isOnePotMeal = meal.dishes.some(
          (d) => loadoutMap.get(d.loadoutId) && recipeOf(loadoutMap.get(d.loadoutId)!).course === '一鍋到底',
        );

        // 步驟 2：一鍋到底若蔬菜不足，再配一道配菜（或湯品）
        if (isOnePotMeal) {
          const ev1 = evaluateMeal(loadouts, loadoutMap, meal.dishes, meal.slot);
          if (!ev1.vegOk) {
            const side = pickFromCourses(
              mainPool,
              ['配菜', '湯品'],
              prevMealProteins,
              0,
              Math.max(0.5, MEAL_TARGETS.veg - ev1.nutrition.veg),
              0,
            );
            if (side) addDish(side);
          }
          const ev2 = evaluateMeal(loadouts, loadoutMap, meal.dishes, meal.slot);
          if (!ev2.grainsOk) {
            addStapleOrVirtual();
          }
          const ev3 = evaluateMeal(loadouts, loadoutMap, meal.dishes, meal.slot);
          if (!ev3.proteinOk) {
            const main = pickFromCourses(mainPool, ['主菜'], prevMealProteins, 0, 0, 1);
            if (main) addDish(main);
          }
        } else {
          // 步驟 2（家常組合）：補一道配菜或湯品（優先能補蔬菜的）
          const hasSideOrSoup = meal.dishes.some((d) => {
            const c = loadoutMap.get(d.loadoutId) ? recipeOf(loadoutMap.get(d.loadoutId)!).course : undefined;
            return c === '配菜' || c === '湯品';
          });
          if (!hasSideOrSoup) {
            const ev1 = evaluateMeal(loadouts, loadoutMap, meal.dishes, meal.slot);
            const needV = Math.max(0.5, MEAL_TARGETS.veg - ev1.nutrition.veg);
            const vegSidePool = mainPool.filter(
              (l) => (recipeOf(l).course === '配菜' || recipeOf(l).course === '湯品') && (recipeOf(l).nutrition?.veg ?? 0) >= 0.5,
            );
            const chosenSide =
              pickFromCourses(vegSidePool.length > 0 ? vegSidePool : mainPool, ['配菜', '湯品'], new Set(), 0, needV, ev1.proteinOk ? 0 : 1) ??
              pickFromCourses(mainPool, ['配菜', '湯品'], new Set(), 0, needV, ev1.proteinOk ? 0 : 1);
            if (chosenSide) addDish(chosenSide);
          }

          // 步驟 3（家常組合）：補主食（白飯類，允許重複；沒主食食譜則用虛擬白飯）
          const hasStaple = meal.dishes.some((d) => {
            if (isVirtualRice(d.loadoutId)) return true;
            return loadoutMap.get(d.loadoutId) && recipeOf(loadoutMap.get(d.loadoutId)!).course === '主食';
          });
          if (!hasStaple) {
            addStapleOrVirtual();
          }

          // 檢查三大類若還有缺，盡量補齊（最多 3 道；只有虛擬白飯不算擠掉配菜時可替換）
          const evFinal = evaluateMeal(loadouts, loadoutMap, meal.dishes, meal.slot);
          if (!evFinal.proteinOk && meal.dishes.length < 3) {
            const extraMain = pickFromCourses(mainPool, ['主菜'], prevMainProteins, 0, 0, 1);
            if (extraMain) addDish(extraMain);
          }
        }
      }

      // 依「主菜 → 配菜/湯品 → 主食」排序
      meal.dishes = sortMealDishes(meal.dishes, loadoutMap);

      // 更新上一餐主要蛋白質集合
      const mealProteins = new Set<string>();
      const mainOnlyProteins = new Set<string>();
      for (const d of meal.dishes) {
        if (isVirtualRice(d.loadoutId)) continue;
        const l = loadoutMap.get(d.loadoutId);
        if (!l) continue;
        const ps = getProtein(l);
        for (const pid of ps) mealProteins.add(pid);
        if (recipeOf(l).course === '主菜') {
          for (const pid of ps) mainOnlyProteins.add(pid);
        }
      }
      prevMealProteins = mealProteins;
      if (meal.slot === 'lunch' || meal.slot === 'dinner') {
        prevMainProteins = mainOnlyProteins.size > 0 ? mainOnlyProteins : mealProteins;
      }
    }
  }

  return days;
}

export interface SwapDishOptions {
  days: PlannedDay[];
  dayIndex: number;
  slot: MealSlot;
  dishIndex: number;
  loadouts: Loadout[];
  breakfastHotpot?: boolean;
  expiringItemIds?: Set<string>;
  rng?: () => number;
}

/** 判斷兩個 course 是否屬於同一個可互換群組：主食換主食、主菜換主菜、配菜/湯品互換 */
function compatibleSwapCourses(course: Course | undefined, slot: MealSlot): Course[] {
  if (course === '主食') return ['主食'];
  if (course === '主菜') return ['主菜'];
  if (course === '配菜' || course === '湯品') return ['配菜', '湯品'];
  if (course === '一鍋到底') return ['一鍋到底'];
  if (slot === 'breakfast') return ['早餐', '配菜', '點心', '飲品'];
  return course ? [course] : ['主菜'];
}

/**
 * 換一道：
 * - 主食換主食、主菜換主菜、配菜／湯品互換、一鍋到底換一鍋到底
 * - 虛擬白飯與已鎖定（locked=true）的菜色不可換
 */
export function swapDishInPlan(opts: SwapDishOptions): PlannedDay[] {
  const { days, dayIndex, slot, dishIndex, loadouts, breakfastHotpot = false, expiringItemIds = new Set<string>(), rng = Math.random } = opts;
  const day = days[dayIndex];
  if (!day) return days;
  const meal = day.meals.find((m) => m.slot === slot);
  if (!meal) return days;
  const target = meal.dishes[dishIndex];
  if (!target || target.locked || isVirtualRice(target.loadoutId)) return days;

  const loadoutMap = new Map(loadouts.map((l) => [l.id, l]));
  const targetLoadout = loadoutMap.get(target.loadoutId);
  const targetCourse = targetLoadout ? recipeOf(targetLoadout).course : undefined;
  const allowedCourses = compatibleSwapCourses(targetCourse, slot);

  const otherDishes = meal.dishes.filter((_, idx) => idx !== dishIndex);
  const baseNut = sumNutrition(loadouts, loadoutMap, otherDishes);
  const needG = Math.max(0, MEAL_TARGETS.grains - baseNut.grains);
  const needV = slot === 'breakfast' ? 0 : Math.max(0, MEAL_TARGETS.veg - baseNut.veg);
  const needP = Math.max(0, MEAL_TARGETS.protein - baseNut.protein);

  const usedThisWeek = new Set<string>();
  for (const d of days) {
    for (const m of d.meals) {
      for (const dish of m.dishes) {
        if (!isVirtualRice(dish.loadoutId)) usedThisWeek.add(dish.loadoutId);
      }
    }
  }
  const sameMealIds = new Set(meal.dishes.map((d) => d.loadoutId));

  let candidates = loadouts.filter((l) => {
    if (!isEligibleForSlot(l, slot, breakfastHotpot)) return false;
    if (l.id === target.loadoutId || sameMealIds.has(l.id)) return false;
    if (slot === 'breakfast' && !isBreakfastPrimary(l, breakfastHotpot) && recipeOf(l).course !== '主食') return false;
    const c = recipeOf(l).course;
    if (targetCourse && (!c || !allowedCourses.includes(c))) return false;
    return true;
  });

  if (candidates.length === 0) return days;

  const fillsAllNeeds = (l: Loadout) => {
    const n = recipeOf(l).nutrition!;
    return (
      n.grains + 1e-9 >= needG &&
      n.veg + 1e-9 >= needV &&
      n.protein + 1e-9 >= needP
    );
  };

  // 主食允許重複；非主食優先挑選未在本週出現過的
  const isStapleSwap = targetCourse === '主食';
  const strictFresh = isStapleSwap
    ? candidates.filter((l) => fillsAllNeeds(l))
    : candidates.filter((l) => !usedThisWeek.has(l.id) && fillsAllNeeds(l));
  const strictAny = candidates.filter((l) => fillsAllNeeds(l));
  const freshAny = isStapleSwap ? candidates : candidates.filter((l) => !usedThisWeek.has(l.id));

  if (strictFresh.length > 0) candidates = strictFresh;
  else if (strictAny.length > 0) candidates = strictAny;
  else if (freshAny.length > 0) candidates = freshAny;

  const picked = isStapleSwap
    ? pickStaple(candidates, rng, target.loadoutId) ?? candidates[0]
    : weightedTopPick(
        candidates,
        (l) => {
          const n = recipeOf(l).nutrition!;
          const fillG = Math.min(needG, n.grains);
          const fillV = Math.min(needV, n.veg);
          const fillP = Math.min(needP, n.protein);
          const expHits = countExpiringHits(l, expiringItemIds);
          return fillG * 3 + fillV * 3 + fillP * 3 + expHits * 2 + rng() * 0.5;
        },
        rng,
      );

  return days.map((d) => {
    if (d.dayIndex !== dayIndex) return d;
    return {
      ...d,
      meals: d.meals.map((m) => {
        if (m.slot !== slot) return m;
        const nextDishes = m.dishes.map((dish, idx) =>
          idx === dishIndex ? { loadoutId: picked.id, locked: false } : dish,
        );
        return {
          ...m,
          dishes: sortMealDishes(nextDishes, loadoutMap),
        };
      }),
    };
  });
}

/** 整週總結文字（例：「7 天 7 餐，三大類都達標」；早餐蔬菜不足僅在摘要提示） */
export function summarizeWeekPlan(
  days: PlannedDay[],
  loadouts: Loadout[],
): { totalMeals: number; okMeals: number; summaryText: string; deficitLines: string[]; breakfastVegLowCount: number } {
  const loadoutMap = new Map(loadouts.map((l) => [l.id, l]));
  let totalMeals = 0;
  let okMeals = 0;
  let breakfastVegLowCount = 0;
  const deficitLines: string[] = [];

  for (const d of days) {
    for (const m of d.meals) {
      totalMeals += 1;
      const ev = evaluateMeal(loadouts, loadoutMap, m.dishes, m.slot);
      if (m.slot === 'breakfast' && !ev.vegOk) breakfastVegLowCount += 1;
      if (ev.allBig3Ok) {
        okMeals += 1;
      } else {
        deficitLines.push(`第 ${d.dayIndex + 1} 天${MEAL_SLOT_LABEL[m.slot]}缺 ${ev.missingBig3.join('、')}`);
      }
    }
  }

  if (totalMeals === 0) {
    return { totalMeals: 0, okMeals: 0, summaryText: '尚未安排菜單', deficitLines: [], breakfastVegLowCount: 0 };
  }

  const vegTip = breakfastVegLowCount > 0 ? `（另有 ${breakfastVegLowCount} 餐早餐蔬菜偏少）` : '';
  if (okMeals === totalMeals) {
    return {
      totalMeals,
      okMeals,
      summaryText: `${days.length} 天 ${totalMeals} 餐，三大類都達標${vegTip}`,
      deficitLines: [],
      breakfastVegLowCount,
    };
  }
  return {
    totalMeals,
    okMeals,
    summaryText: `${days.length} 天 ${totalMeals} 餐，${okMeals} 餐達標（${deficitLines.slice(0, 3).join('；')}${deficitLines.length > 3 ? '…等' : ''}）${vegTip}`,
    deficitLines,
    breakfastVegLowCount,
  };
}
