import { tripsRepo } from '@/db/repo';
import type { DomainConfig, Item, Loadout, Trip, TripCheck } from '@/db/types';
import { todayStr } from '@/lib/domainKind';
import { recipeAdds } from './recipe';
import { evaluateDayExtras, isVirtualRice, type PlannedDay, type WeekPlanConfig } from './weekPlan';

function mergeShoppingChecks(checks: TripCheck[], adds: { itemId: string; qty: number }[]): TripCheck[] {
  const next = checks.map((c) => ({ ...c }));
  for (const a of adds) {
    const hit = next.find((c) => c.itemId === a.itemId);
    if (hit) {
      hit.qty += a.qty;
      hit.packed = false;
      delete hit.source;
    } else {
      next.push({ itemId: a.itemId, qty: a.qty, packed: false, returned: false });
    }
  }
  return next;
}

export interface CreateWeekPlanShoppingListParams {
  domain: DomainConfig;
  config: WeekPlanConfig;
  days: PlannedDay[];
  loadouts: Loadout[];
  foods: Item[];
  foodMap: Map<string, Item>;
}

/** 依一週菜單產生整週採買清單並寫入 DB（供 WeekPlanPanel 與 NewShoppingList 共用） */
export async function createWeekPlanShoppingList({
  domain,
  config,
  days,
  loadouts,
  foods,
  foodMap,
}: CreateWeekPlanShoppingListParams): Promise<Trip> {
  const loadoutMap = new Map(loadouts.map((l) => [l.id, l]));
  const recipes: { loadoutId: string; servings: number }[] = [];
  let checks: TripCheck[] = [];

  for (const d of days) {
    for (const m of d.meals) {
      for (const dish of m.dishes) {
        if (isVirtualRice(dish.loadoutId)) continue;
        const l = loadoutMap.get(dish.loadoutId);
        if (!l) continue;
        recipes.push({ loadoutId: l.id, servings: config.servings });
        checks = mergeShoppingChecks(checks, recipeAdds(l, config.servings, foodMap));
      }
    }
  }

  // 進階六大類模式：勾選「把水果、鮮奶一起加進採買清單」
  if (config.mode === 'advanced' && config.includeFruitAndMilk) {
    const totalFruitGap = days.reduce(
      (acc, d) => acc + evaluateDayExtras(d, loadouts, loadoutMap).fruitGap,
      0,
    );
    const totalDairyGap = days.reduce(
      (acc, d) => acc + evaluateDayExtras(d, loadouts, loadoutMap).dairyGap,
      0,
    );

    if (totalFruitGap > 0) {
      const fruitItem = foods.find((f) => f.category[domain.id] === '水果');
      if (fruitItem) {
        const qty = Math.max(1, Math.ceil(totalFruitGap * config.servings));
        checks = mergeShoppingChecks(checks, [{ itemId: fruitItem.id, qty }]);
      }
    }

    if (totalDairyGap > 0) {
      const milkItem =
        foods.find((f) => f.name.trim() === '鮮奶') ??
        foods.find((f) => f.name.includes('鮮奶') || f.name.includes('牛奶'));
      if (milkItem) {
        const unit =
          typeof milkItem.fields[`${domain.id}.unit`] === 'string'
            ? (milkItem.fields[`${domain.id}.unit`] as string)
            : '';
        const totalCups = totalDairyGap * config.servings;
        const qty =
          unit.includes('瓶') || unit.includes('罐') || unit.includes('公升')
            ? Math.max(1, Math.ceil((totalCups * 240) / 1000))
            : Math.max(1, Math.ceil(totalCups));
        checks = mergeShoppingChecks(checks, [{ itemId: milkItem.id, qty }]);
      }
    }
  }

  return tripsRepo.add({
    name: `${config.days}天菜單採買（${todayStr()}）`,
    domain: domain.id,
    recipes,
    startDate: todayStr(),
    phase: 'packing',
    checks,
    review: { redundantItemIds: [], missingNotes: [] },
    photoIds: [],
  });
}
