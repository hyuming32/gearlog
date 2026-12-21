import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { db } from '@/db/db';
import { tripsRepo } from '@/db/repo';
import type { DomainConfig, Item, Loadout, TripCheck } from '@/db/types';
import { todayStr } from '@/lib/domainKind';
import { mergeChecks } from '@/features/checklist/ShoppingList';
import { expiringSoon } from '@/features/stock/stock';
import { fmtServingsNum } from './nutrition';
import { recipeAdds, recipeOf } from './recipe';
import {
  DEFAULT_WEEK_PLAN_CONFIG,
  evaluateDayExtras,
  evaluateMeal,
  generateWeekPlan,
  isVirtualRice,
  MEAL_SLOT_LABEL,
  sortMealDishes,
  summarizeWeekPlan,
  swapDishInPlan,
  VIRTUAL_RICE_NAME,
  type MealSlot,
  type NutritionMode,
  type PlannedDay,
  type WeekPlanConfig,
  type WeekPlanState,
} from './weekPlan';

interface WeekPlanPanelProps {
  domain: DomainConfig;
  loadouts: Loadout[];
  foods: Item[];
  foodMap: Map<string, Item>;
  onOpenRecipe: (id: string) => void;
  onOpenIO: () => void;
}

const ALL_SLOTS: MealSlot[] = ['breakfast', 'lunch', 'dinner'];

/** 一週菜單面板：設定、隨機排一週、換一道、鎖定、進階六大類缺口、產生整週採買清單 */
export function WeekPlanPanel({
  domain,
  loadouts,
  foods,
  foodMap,
  onOpenRecipe,
  onOpenIO,
}: WeekPlanPanelProps) {
  const nav = useNavigate();
  const settingKey = `weekPlan:${domain.id}`;
  const [config, setConfig] = useState<WeekPlanConfig>(DEFAULT_WEEK_PLAN_CONFIG);
  const [days, setDays] = useState<PlannedDay[]>([]);
  const [loaded, setLoaded] = useState(false);

  const loadoutMap = useMemo(() => new Map(loadouts.map((l) => [l.id, l])), [loadouts]);
  const eligibleCount = useMemo(
    () => loadouts.filter((l) => Boolean(recipeOf(l).nutrition)).length,
    [loadouts],
  );
  const expiringItemIds = useMemo(() => {
    const s = new Set<string>();
    for (const f of foods) {
      if (expiringSoon(f, 3).length > 0) s.add(f.id);
    }
    return s;
  }, [foods]);

  // 讀取 db.settings 裡的既有設定與菜單
  useEffect(() => {
    let alive = true;
    db.settings
      .get(settingKey)
      .then((row) => {
        if (!alive) return;
        const saved = row?.value as Partial<WeekPlanState> | undefined;
        if (saved?.config) {
          setConfig({
            days: Number.isFinite(saved.config.days) && saved.config.days >= 1 ? Math.min(14, Math.round(saved.config.days)) : 7,
            servings: Number.isFinite(saved.config.servings) && saved.config.servings >= 1 ? Math.round(saved.config.servings) : 2,
            meals: Array.isArray(saved.config.meals) && saved.config.meals.length > 0 ? saved.config.meals : ['dinner'],
            mode: saved.config.mode === 'advanced' ? 'advanced' : 'basic',
            includeFruitAndMilk: saved.config.includeFruitAndMilk !== false,
            breakfastHotpot: saved.config.breakfastHotpot === true,
          });
        }
        if (Array.isArray(saved?.days)) {
          setDays(saved.days);
        }
      })
      .finally(() => {
        if (alive) setLoaded(true);
      });
    return () => {
      alive = false;
    };
  }, [settingKey]);

  const persist = async (nextConfig: WeekPlanConfig, nextDays: PlannedDay[]) => {
    const payload: WeekPlanState = {
      config: nextConfig,
      days: nextDays,
      updatedAt: new Date().toISOString(),
    };
    await db.settings.put({ key: settingKey, value: payload });
  };

  const updateConfig = (patch: Partial<WeekPlanConfig>) => {
    const next = { ...config, ...patch };
    setConfig(next);
    void persist(next, days);
  };

  const toggleSlot = (slot: MealSlot) => {
    const has = config.meals.includes(slot);
    let nextMeals: MealSlot[];
    if (has) {
      if (config.meals.length <= 1) return; // 至少留一餐
      nextMeals = config.meals.filter((m) => m !== slot);
    } else {
      nextMeals = ALL_SLOTS.filter((m) => m === slot || config.meals.includes(m));
    }
    updateConfig({ meals: nextMeals });
  };

  const handleGenerate = () => {
    const nextDays = generateWeekPlan({
      loadouts,
      config,
      existingDays: days,
      itemMap: foodMap,
      domainId: domain.id,
      expiringItemIds,
    });
    setDays(nextDays);
    void persist(config, nextDays);
  };

  const handleSwap = (dayIndex: number, slot: MealSlot, dishIndex: number) => {
    const nextDays = swapDishInPlan({
      days,
      dayIndex,
      slot,
      dishIndex,
      loadouts,
      breakfastHotpot: config.breakfastHotpot === true,
      expiringItemIds,
    });
    setDays(nextDays);
    void persist(config, nextDays);
  };

  const handleToggleLock = (dayIndex: number, slot: MealSlot, dishIndex: number) => {
    const nextDays = days.map((d) => {
      if (d.dayIndex !== dayIndex) return d;
      return {
        ...d,
        meals: d.meals.map((m) => {
          if (m.slot !== slot) return m;
          return {
            ...m,
            dishes: m.dishes.map((dish, idx) =>
              idx === dishIndex ? { ...dish, locked: !dish.locked } : dish,
            ),
          };
        }),
      };
    });
    setDays(nextDays);
    void persist(config, nextDays);
  };

  const summary = useMemo(() => summarizeWeekPlan(days, loadouts), [days, loadouts]);

  const handleCreateShoppingList = async () => {
    if (days.length === 0) return;

    const recipes: { loadoutId: string; servings: number }[] = [];
    let checks: TripCheck[] = [];

    for (const d of days) {
      for (const m of d.meals) {
        for (const dish of m.dishes) {
          if (isVirtualRice(dish.loadoutId)) continue;
          const l = loadoutMap.get(dish.loadoutId);
          if (!l) continue;
          recipes.push({ loadoutId: l.id, servings: config.servings });
          checks = mergeChecks(checks, recipeAdds(l, config.servings, foodMap));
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
          checks = mergeChecks(checks, [{ itemId: fruitItem.id, qty }]);
        }
      }

      if (totalDairyGap > 0) {
        const milkItem =
          foods.find((f) => f.name.trim() === '鮮奶') ??
          foods.find((f) => f.name.includes('鮮奶') || f.name.includes('牛奶'));
        if (milkItem) {
          // 1 杯約 240ml；若單位是公升/瓶，估算瓶數，否則以杯估算
          const unit = typeof milkItem.fields[`${domain.id}.unit`] === 'string'
            ? (milkItem.fields[`${domain.id}.unit`] as string)
            : '';
          const totalCups = totalDairyGap * config.servings;
          const qty = unit.includes('瓶') || unit.includes('罐') || unit.includes('公升')
            ? Math.max(1, Math.ceil((totalCups * 240) / 1000))
            : Math.max(1, Math.ceil(totalCups));
          checks = mergeChecks(checks, [{ itemId: milkItem.id, qty }]);
        }
      }
    }

    const trip = await tripsRepo.add({
      name: `${config.days}天菜單採買（${todayStr()}）`,
      domain: domain.id,
      recipes,
      startDate: todayStr(),
      phase: 'packing',
      checks,
      review: { redundantItemIds: [], missingNotes: [] },
      photoIds: [],
    });
    nav(`/checklist/${trip.id}`);
  };

  if (!loaded) {
    return <div className="card muted">載入菜單設定中…</div>;
  }

  if (eligibleCount === 0) {
    return (
      <div className="card form">
        <strong>還沒有填寫營養份數的食譜</strong>
        <p className="muted" style={{ margin: 0 }}>
          一週菜單需要食譜的「菜色類別」與「營養份數」才能自動搭配三大類均衡。你可以先補上內建食譜的類型與營養，或在編輯食譜時填入營養份數。
        </p>
        <div className="row">
          <button type="button" className="primary" onClick={onOpenIO}>
            前往補上內建食譜的類型與營養
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="card form">
        <div className="row spread">
          <strong style={{ fontSize: '1.05rem' }}>一週菜單設定</strong>
          <span className="muted" style={{ fontSize: '.82rem' }}>可用食譜 {eligibleCount} 道</span>
        </div>

        <div className="row" style={{ gap: 12 }}>
          <div className="row" style={{ gap: 6 }}>
            <span className="muted" style={{ fontSize: '.88rem' }}>每天哪幾餐</span>
            {ALL_SLOTS.map((slot) => {
              const active = config.meals.includes(slot);
              return (
                <button
                  key={slot}
                  type="button"
                  className={`chip ${active ? 'chip-active' : ''}`}
                  onClick={() => toggleSlot(slot)}
                >
                  {MEAL_SLOT_LABEL[slot]}
                </button>
              );
            })}
          </div>
        </div>

        <div className="row" style={{ gap: 12 }}>
          <label className="row" style={{ gap: 6, fontSize: '.88rem' }}>
            <span className="muted">天數</span>
            <select
              value={config.days}
              onChange={(e) => updateConfig({ days: Number(e.target.value) })}
            >
              {[3, 5, 7].map((d) => (
                <option key={d} value={d}>{d} 天</option>
              ))}
            </select>
          </label>

          <label className="row" style={{ gap: 6, fontSize: '.88rem' }}>
            <span className="muted">人數</span>
            <select
              value={config.servings}
              onChange={(e) => updateConfig({ servings: Number(e.target.value) })}
            >
              {[1, 2, 3, 4, 5, 6].map((s) => (
                <option key={s} value={s}>{s} 人</option>
              ))}
            </select>
          </label>

          <label className="row" style={{ gap: 6, fontSize: '.88rem' }}>
            <span className="muted">營養模式</span>
            <select
              value={config.mode}
              onChange={(e) => updateConfig({ mode: e.target.value as NutritionMode })}
            >
              <option value="basic">三大類（蛋白質・蔬菜・澱粉）</option>
              <option value="advanced">進階六大類（含水果・乳品・油脂）</option>
            </select>
          </label>
        </div>

        {config.meals.includes('breakfast') && (
          <label className="row" style={{ gap: 6, fontSize: '.86rem', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={config.breakfastHotpot === true}
              onChange={(e) => updateConfig({ breakfastHotpot: e.target.checked })}
            />
            早餐可以排鍋物（例：牛奶燕麥地瓜鍋、味噌鮭魚豆腐鍋，每週最多約 1/3）
          </label>
        )}

        {config.mode === 'advanced' && (
          <label className="row" style={{ gap: 6, fontSize: '.86rem', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={config.includeFruitAndMilk}
              onChange={(e) => updateConfig({ includeFruitAndMilk: e.target.checked })}
            />
            產生採買清單時，把水果、鮮奶一起加進採買清單（按人數 × 天數估量）
          </label>
        )}

        <div className="row" style={{ gap: 8 }}>
          <button type="button" className="primary" onClick={handleGenerate}>
            🎲 隨機排一週
          </button>
          {days.length > 0 && (
            <button type="button" onClick={() => void handleCreateShoppingList()}>
              🛒 產生整週採買清單
            </button>
          )}
        </div>
      </div>

      {days.length > 0 && (
        <div
          className="card"
          style={{
            borderColor: summary.okMeals === summary.totalMeals ? 'var(--ok)' : 'var(--mid)',
            background: summary.okMeals === summary.totalMeals ? '#f4fbf6' : '#fffaf0',
          }}
        >
          <strong>{summary.summaryText}</strong>
          <div className="muted" style={{ fontSize: '.82rem', marginTop: 2 }}>
            每餐目標（每人）：蛋白質 ≥1・蔬菜 ≥1・澱粉 ≥1（不計算卡路里）
          </div>
        </div>
      )}

      {days.length === 0 ? (
        <div className="card muted">
          按上方「🎲 隨機排一週」，系統會依三大類均衡與冰箱快過期食材自動排好菜單。
        </div>
      ) : (
        <div className="weekplan-grid">
          {days.map((day) => {
            const extra = config.mode === 'advanced' ? evaluateDayExtras(day, loadouts, loadoutMap) : null;
            return (
              <div key={day.dayIndex} className="card form" style={{ marginBottom: 0 }}>
                <div className="row spread">
                  <strong style={{ fontSize: '1.02rem' }}>第 {day.dayIndex + 1} 天</strong>
                  {extra && (extra.fruitGap > 0 || extra.dairyGap > 0) && (
                    <span className="muted" style={{ fontSize: '.78rem' }}>
                      今天還差 {[
                        extra.fruitGap > 0 ? `水果 ${fmtServingsNum(extra.fruitGap)} 份` : '',
                        extra.dairyGap > 0 ? `乳品 ${fmtServingsNum(extra.dairyGap)} 杯` : '',
                      ].filter(Boolean).join('、')}
                    </span>
                  )}
                </div>

                {day.meals.map((meal) => {
                  const ev = evaluateMeal(loadouts, loadoutMap, meal.dishes, meal.slot);
                  const sortedDishes = sortMealDishes(meal.dishes, loadoutMap);
                  return (
                    <div key={meal.slot} className="weekplan-meal">
                      <div className="row spread" style={{ marginBottom: 6 }}>
                        <span className="muted" style={{ fontWeight: 600, fontSize: '.86rem' }}>
                          {MEAL_SLOT_LABEL[meal.slot]}
                          {ev.vegHint && (
                            <span style={{ fontWeight: 400, fontSize: '.74rem', marginLeft: 4 }}>
                              （{ev.vegHint}）
                            </span>
                          )}
                        </span>
                        <div className="row" style={{ gap: 6 }}>
                          <span className={`big3-dot ${ev.proteinOk ? 'ok' : ''}`} title={`蛋白質 ${fmtServingsNum(ev.nutrition.protein)}`}>
                            蛋
                          </span>
                          <span className={`big3-dot ${ev.vegOk ? 'ok' : ''}`} title={`蔬菜 ${fmtServingsNum(ev.nutrition.veg)}`}>
                            菜
                          </span>
                          <span className={`big3-dot ${ev.grainsOk ? 'ok' : ''}`} title={`澱粉 ${fmtServingsNum(ev.nutrition.grains)}`}>
                            飯
                          </span>
                          {config.meals.includes('breakfast') && (
          <label className="row" style={{ gap: 6, fontSize: '.86rem', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={config.breakfastHotpot === true}
              onChange={(e) => updateConfig({ breakfastHotpot: e.target.checked })}
            />
            早餐可以排鍋物（例：牛奶燕麥地瓜鍋、味噌鮭魚豆腐鍋，每週最多約 1/3）
          </label>
        )}

        {config.mode === 'advanced' && (
                            <span
                              className={`big3-dot ${ev.fatOk ? 'ok' : ''}`}
                              title={`油脂 ${fmtServingsNum(ev.nutrition.fat)}`}
                            >
                              油
                            </span>
                          )}
                        </div>
                      </div>

                      {sortedDishes.length === 0 ? (
                        <div className="muted" style={{ fontSize: '.84rem' }}>沒有符合條件的食譜</div>
                      ) : (
                        <div className="form" style={{ gap: 6 }}>
                          {sortedDishes.map((dish, idx) => {
                            if (isVirtualRice(dish.loadoutId)) {
                              return (
                                <div key={`${dish.loadoutId}-${idx}`} className="weekplan-dish" style={{ background: 'var(--bg)' }}>
                                  <span className="chip" style={{ color: 'var(--muted)', fontSize: '.82rem' }}>
                                    {VIRTUAL_RICE_NAME}
                                  </span>
                                  <span className="muted" style={{ fontSize: '.74rem' }}>補澱粉・不入清單</span>
                                </div>
                              );
                            }
                            const origIdx = meal.dishes.indexOf(dish);
                            const l = loadoutMap.get(dish.loadoutId);
                            const r = l ? recipeOf(l) : undefined;
                            return (
                              <div key={`${dish.loadoutId}-${idx}`} className="weekplan-dish">
                                <button
                                  type="button"
                                  className="weekplan-dish-name"
                                  onClick={() => l && onOpenRecipe(l.id)}
                                >
                                  {l?.name ?? '（已刪除的食譜）'}
                                  {r?.course && <span className="muted" style={{ fontSize: '.76rem', marginLeft: 4 }}>· {r.course}</span>}
                                </button>
                                <div className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
                                  <button
                                    type="button"
                                    className="weekplan-action-btn"
                                    disabled={dish.locked}
                                    onClick={() => handleSwap(day.dayIndex, meal.slot, origIdx >= 0 ? origIdx : idx)}
                                    title="換一道同類別且能補同樣缺口的菜"
                                  >
                                    換一道
                                  </button>
                                  <button
                                    type="button"
                                    className={`weekplan-action-btn ${dish.locked ? 'chip-active' : ''}`}
                                    onClick={() => handleToggleLock(day.dayIndex, meal.slot, origIdx >= 0 ? origIdx : idx)}
                                    title={dish.locked ? '已鎖定（重排不會換掉）' : '鎖定這道菜'}
                                  >
                                    {dish.locked ? '🔒' : '🔓'}
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
