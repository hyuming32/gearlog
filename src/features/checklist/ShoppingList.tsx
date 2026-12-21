import { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/db';
import { domainsRepo, itemsRepo, tripsRepo } from '@/db/repo';
import type { DomainConfig, Item, Loadout, Trip, TripCheck } from '@/db/types';
import { groupByCategory } from '@/lib/grouping';
import { todayStr } from '@/lib/domainKind';
import { ItemIcon } from '@/components/ItemIcon';
import { iconForItem } from '@/lib/itemIcon';
import { QtyStepper } from '@/features/loadouts/LoadoutsPage';
import { useDomain } from '@/app/DomainContext';
import { SUPERMARKET_CATEGORY_ORDER } from '@/features/recipes/nutrition';
import { fmtQty, recipeAdds, recipeOf } from '@/features/recipes/recipe';
import { RecipeBrowser, type RecipeBrowserSelection } from '@/features/recipes/RecipeBrowser';
import type { WeekPlanState } from '@/features/recipes/weekPlan';
import { createWeekPlanShoppingList } from '@/features/recipes/weekPlanShopping';
import { fmtPackLabel, packsNeeded, packsOf, selectedPackOf, unitOf } from '@/features/recipes/pack';
import { fmtShoppingConversion } from '@/features/locker/units';
import { addLot, buyInQty, stockOf } from '@/features/stock/stock';
import { tripToText } from './exportText';

/** 取得採買項目的完成來源：未勾選回傳 undefined，舊資料 packed=true 沒 source 視為 'buy' */
function checkSource(c: TripCheck): 'buy' | 'stock' | undefined {
  if (!c.packed) return undefined;
  return c.source ?? 'buy';
}

/** 把食譜或食材加進採買清單：同一樣食材合併數量 */
export function mergeChecks(checks: TripCheck[], adds: { itemId: string; qty: number }[]): TripCheck[] {
  const next = checks.map((c) => ({ ...c }));
  for (const a of adds) {
    const hit = next.find((c) => c.itemId === a.itemId);
    if (hit) {
      hit.qty += a.qty;
      hit.packed = false; // 數量變多了，要再買
      delete hit.source;
    } else {
      next.push({ itemId: a.itemId, qty: a.qty, packed: false, returned: false });
    }
  }
  return next;
}

/** 開新的採買清單：三個大入口（從一週菜單產生、挑幾道食譜、空白清單） */
export function NewShoppingList({ domain, menus }: { domain: DomainConfig; menus: Loadout[] }) {
  const nav = useNavigate();
  const [pickingRecipes, setPickingRecipes] = useState(false);
  const [busy, setBusy] = useState(false);
  const foods =
    useLiveQuery(
      () =>
        db.items
          .where('domains')
          .equals(domain.id)
          .filter((i) => !i.deleted)
          .toArray(),
      [domain.id],
    ) ?? [];
  const itemMap = useMemo(() => new Map(foods.map((f) => [f.id, f])), [foods]);

  const savedWeekPlan = useLiveQuery(
    async () => {
      const row = await db.settings.get(`weekPlan:${domain.id}`);
      const val = row?.value as Partial<WeekPlanState> | undefined;
      if (val?.config && Array.isArray(val.days) && val.days.length > 0) {
        return val as WeekPlanState;
      }
      return null;
    },
    [domain.id],
  );

  const createEmptyList = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const t = await tripsRepo.add({
        name: `採買清單 ${todayStr()}`,
        domain: domain.id,
        startDate: todayStr(),
        phase: 'packing',
        checks: [],
        review: { redundantItemIds: [], missingNotes: [] },
        photoIds: [],
      });
      nav(`/checklist/${t.id}`);
    } finally {
      setBusy(false);
    }
  };

  const createFromWeekPlan = async () => {
    if (busy) return;
    if (!savedWeekPlan || savedWeekPlan.days.length === 0) {
      nav('/loadouts?tab=weekplan');
      return;
    }
    setBusy(true);
    try {
      const t = await createWeekPlanShoppingList({
        domain,
        config: savedWeekPlan.config,
        days: savedWeekPlan.days,
        loadouts: menus,
        foods,
        foodMap: itemMap,
      });
      nav(`/checklist/${t.id}`);
    } finally {
      setBusy(false);
    }
  };

  const createFromPicked = async (selections: RecipeBrowserSelection[], listName: string) => {
    if (busy) return;
    setBusy(true);
    try {
      const recipes = selections.map((s) => ({ loadoutId: s.loadout.id, servings: s.servings }));
      const checks = selections.reduce<TripCheck[]>(
        (acc, s) => mergeChecks(acc, recipeAdds(s.loadout, s.servings, itemMap)),
        [],
      );
      const t = await tripsRepo.add({
        name:
          listName.trim() ||
          (selections.length
            ? `${selections.map((s) => s.loadout.name).join(' + ')} 採買`
            : `採買清單 ${todayStr()}`),
        domain: domain.id,
        ...(selections.length === 1 ? { loadoutId: selections[0].loadout.id } : {}),
        ...(recipes.length > 0 ? { recipes } : {}),
        startDate: todayStr(),
        phase: 'packing',
        checks,
        review: { redundantItemIds: [], missingNotes: [] },
        photoIds: [],
      });
      nav(`/checklist/${t.id}`);
    } finally {
      setBusy(false);
    }
  };

  if (pickingRecipes) {
    return (
      <>
        <div className="card row spread">
          <button type="button" onClick={() => setPickingRecipes(false)}>
            ← 返回
          </button>
          <strong>📖 挑幾道食譜開清單</strong>
        </div>
        <RecipeBrowser
          domain={domain}
          loadouts={menus}
          foodMap={itemMap}
          mode="pick"
          onConfirmPick={(selections, listName) => void createFromPicked(selections, listName)}
        />
      </>
    );
  }

  const hasSavedPlan = Boolean(savedWeekPlan && savedWeekPlan.days.length > 0);

  return (
    <div className="card form">
      <strong>{domain.icon} 新的採買清單</strong>
      <div className="new-list-actions">
        <button
          type="button"
          className="new-list-btn"
          disabled={busy}
          onClick={() => void createFromWeekPlan()}
        >
          <span className="new-list-btn-title">📅 從一週菜單產生</span>
          <span className="new-list-btn-desc muted">
            {hasSavedPlan
              ? `直接用已存的 ${savedWeekPlan!.config.days} 天菜單合併整週採買`
              : '尚未建立菜單，前往一週菜單排好再產生'}
          </span>
        </button>

        <button
          type="button"
          className="new-list-btn"
          disabled={busy}
          onClick={() => setPickingRecipes(true)}
        >
          <span className="new-list-btn-title">📖 挑幾道食譜</span>
          <span className="new-list-btn-desc muted">
            依風格、食材或最愛勾選食譜，調整人數並自動合併食材
          </span>
        </button>

        <button
          type="button"
          className="new-list-btn"
          disabled={busy}
          onClick={() => void createEmptyList()}
        >
          <span className="new-list-btn-title">📝 空白清單</span>
          <span className="new-list-btn-desc muted">
            直接建立空白採買清單，想到什麼再自己加
          </span>
        </button>
      </div>
    </div>
  );
}

/** 採買清單：買完勾掉，可以隨時加食譜、加食材、改數量、刪項目 */
export function ShoppingTripView({ trip, domain }: { trip: Trip; domain: DomainConfig }) {
  const nav = useNavigate();
  const { setCurrent } = useDomain();
  const foods =
    useLiveQuery(
      () =>
        db.items
          .where('domains')
          .equals(domain.id)
          .filter((i) => !i.deleted)
          .toArray(),
      [domain.id],
    ) ?? [];
  const menus =
    useLiveQuery(() => db.loadouts.where('domain').equals(domain.id).filter((l) => !l.deleted).toArray(), [domain.id]) ?? [];
  const listedItems =
    useLiveQuery(() => db.items.bulkGet(trip.checks.map((c) => c.itemId)), [trip]) ?? [];
  const itemMap = useMemo(
    () => new Map(listedItems.filter((i): i is Item => Boolean(i)).map((i) => [i.id, i])),
    [listedItems],
  );
  const allDbItems = useLiveQuery(() => db.items.filter((i) => !i.deleted).toArray(), []) ?? [];
  const allItemsMap = useMemo(() => new Map(allDbItems.map((i) => [i.id, i])), [allDbItems]);
  const [hideBought, setHideBought] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showAddTools, setShowAddTools] = useState(false);
  const [quickName, setQuickName] = useState('');
  const [quickBusy, setQuickBusy] = useState(false);
  const [collapsedCats, setCollapsedCats] = useState<Set<string>>(() => new Set());
  const quickInputRef = useRef<HTMLInputElement>(null);

  const save = (checks: TripCheck[]) => tripsRepo.update(trip.id, { checks });
  const add = (adds: { itemId: string; qty: number }[]) => save(mergeChecks(trip.checks, adds));
  const patch = (itemId: string, p: Partial<TripCheck>) =>
    save(trip.checks.map((c) => (c.itemId === itemId ? { ...c, ...p } : c)));
  const toggleCheck = (c: TripCheck) => {
    if (c.packed) {
      patch(c.itemId, { packed: false, source: undefined });
    } else {
      patch(c.itemId, { packed: true, source: 'buy' });
    }
  };
  const toggleSource = (c: TripCheck, target: 'buy' | 'stock') => {
    const cur = checkSource(c);
    if (cur === target) {
      patch(c.itemId, { packed: false, source: undefined });
    } else {
      patch(c.itemId, { packed: true, source: target });
    }
  };
  const remove = (itemId: string) => {
    if (expandedId === itemId) setExpandedId(null);
    save(trip.checks.filter((c) => c.itemId !== itemId));
  };

  const quickAddItem = async () => {
    const n = quickName.trim();
    if (!n || quickBusy) return;
    setQuickBusy(true);
    try {
      const existing = await db.items
        .where('domains')
        .equals(domain.id)
        .filter((i) => !i.deleted && i.name.trim() === n)
        .first();
      const item =
        existing ??
        (await itemsRepo.add({
          name: n,
          domains: [domain.id],
          category: { [domain.id]: '其他' },
          priority: { [domain.id]: 'normal' },
          quantity: 1,
          status: 'ok',
          fields: {},
          photoIds: [],
        }));
      if (!existing && !domain.categories.includes('其他')) {
        await domainsRepo.update(domain.id, { categories: [...domain.categories, '其他'] });
      }
      await add([{ itemId: item.id, qty: 1 }]);
      setQuickName('');
    } finally {
      setQuickBusy(false);
      // 保持輸入框焦點方便連續輸入
      requestAnimationFrame(() => quickInputRef.current?.focus());
    }
  };

  const toggleCatCollapse = (cat: string) => {
    setCollapsedCats((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) next.delete(cat);
      else next.add(cat);
      return next;
    });
  };

  const addRecipeWithPrompt = async (m: Loadout) => {
    const base = recipeOf(m).servings;
    const raw = prompt(`「${m.name}」要煮幾人份？`, String(base));
    if (raw === null) return;
    const parsed = Number(raw);
    const servings = Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : base;
    const nextChecks = mergeChecks(trip.checks, recipeAdds(m, servings, allItemsMap));
    const prevRecipes = trip.recipes ?? [];
    const nextRecipes = [...prevRecipes, { loadoutId: m.id, servings }];
    await tripsRepo.update(trip.id, { checks: nextChecks, recipes: nextRecipes });
  };

  const tripRecipes = useMemo(() => {
    if (trip.recipes && trip.recipes.length > 0) return trip.recipes;
    if (trip.loadoutId) {
      const m = menus.find((x) => x.id === trip.loadoutId);
      if (m) return [{ loadoutId: m.id, servings: recipeOf(m).servings }];
    }
    return [];
  }, [trip.recipes, trip.loadoutId, menus]);

  const neededGearNames = useMemo(() => {
    const names = new Set<string>();
    for (const tr of tripRecipes) {
      const m = menus.find((x) => x.id === tr.loadoutId);
      if (!m) continue;
      const r = recipeOf(m);
      for (const id of r.gearItemIds) {
        const it = allItemsMap.get(id);
        if (it) names.add(it.name);
      }
      for (const n of r.gearNames ?? []) {
        if (n.trim()) names.add(n.trim());
      }
    }
    return [...names];
  }, [tripRecipes, menus, allItemsMap]);

  const pantryNames = useMemo(() => {
    const names = new Set<string>();
    for (const tr of tripRecipes) {
      const m = menus.find((x) => x.id === tr.loadoutId);
      if (!m) continue;
      for (const e of m.entries) {
        if (e.pantry && e.itemId) {
          const it = allItemsMap.get(e.itemId);
          if (it?.name) names.add(it.name);
        }
      }
    }
    return [...names];
  }, [tripRecipes, menus, allItemsMap]);

  const openRecipe = (loadoutId: string) => {
    setCurrent(domain.id);
    nav(`/loadouts?recipe=${encodeURIComponent(loadoutId)}`);
  };

  const done = trip.checks.filter((c) => c.packed).length;
  const remainingCount = trip.checks.length - done;
  const inList = new Set(trip.checks.map((c) => c.itemId));
  const pickable = groupByCategory(
    foods.filter((f) => !inList.has(f.id)),
    domain,
    (i) => i.category[domain.id] || '其他',
    () => 'normal',
    (i) => i.name,
  );

  // 依超市動線順序分區；未完成排前面、已勾沉到該分區最底下；全部勾完的分區沉到最下面
  const supermarketOrder = useMemo(() => {
    const m = new Map<string, number>();
    SUPERMARKET_CATEGORY_ORDER.forEach((cat, idx) => m.set(cat, idx));
    return m;
  }, []);

  const sections = useMemo(() => {
    const byCat = new Map<string, TripCheck[]>();
    for (const c of trip.checks) {
      if (hideBought && c.packed) continue;
      const cat = itemMap.get(c.itemId)?.category[domain.id] || '其他';
      const arr = byCat.get(cat);
      if (arr) arr.push(c);
      else byCat.set(cat, [c]);
    }

    const list = [...byCat.entries()].map(([category, rows]) => {
      const sortedRows = [...rows].sort((a, b) => {
        if (a.packed !== b.packed) return a.packed ? 1 : -1;
        const na = itemMap.get(a.itemId)?.name ?? '';
        const nb = itemMap.get(b.itemId)?.name ?? '';
        return na.localeCompare(nb, 'zh-Hant');
      });
      const leftInCat = sortedRows.filter((c) => !c.packed).length;
      return {
        category,
        rows: sortedRows,
        left: leftInCat,
        allDone: leftInCat === 0,
      };
    });

    list.sort((a, b) => {
      if (a.allDone !== b.allDone) return a.allDone ? 1 : -1;
      const ia = supermarketOrder.get(a.category) ?? 999;
      const ib = supermarketOrder.get(b.category) ?? 999;
      if (ia !== ib) return ia - ib;
      return a.category.localeCompare(b.category, 'zh-Hant');
    });

    return list;
  }, [trip.checks, hideBought, domain.id, itemMap, supermarketOrder]);

  const rename = () => {
    const n = prompt('清單名稱', trip.name);
    if (n && n.trim()) tripsRepo.update(trip.id, { name: n.trim() });
  };
  const finish = async () => {
    const left = trip.checks.length - done;
    const toBuyIn = trip.checks.filter((c) => checkSource(c) === 'buy' && itemMap.has(c.itemId));
    const lines: string[] = [];
    if (left > 0) lines.push(`還有 ${left} 項未處理。`);
    lines.push(`將入庫 ${toBuyIn.length} 項新買食材。`);
    lines.push('確定完成這張採買清單？');
    if (!confirm(lines.join('\n'))) return;

    const today = todayStr();
    for (const c of toBuyIn) {
      const it = await db.items.get(c.itemId);
      if (!it || it.deleted) continue;
      const qty = buyInQty(c, it);
      if (qty <= 0) continue;
      const pack = selectedPackOf(it, c.packId);
      const next = addLot(
        it,
        {
          qty,
          initialQty: qty,
          source: 'bought',
          boughtAt: today,
          ...(pack ? { packId: pack.id } : {}),
          ...(pack?.brand ? { brand: pack.brand } : {}),
          tripId: trip.id,
        },
        { date: today, reason: 'buy', refId: trip.id, note: trip.name },
      );
      await itemsRepo.update(it.id, next);
    }

    await tripsRepo.update(trip.id, { phase: 'done', endDate: today });
    nav('/checklist');
  };
  const discard = async () => {
    if (!confirm(`刪除「${trip.name}」這張採買清單？`)) return;
    await tripsRepo.remove(trip.id);
    nav('/checklist');
  };
  const copy = async () => {
    await navigator.clipboard.writeText(tripToText(trip, itemMap, domain));
  };

  return (
    <>
      <div className="card">
        <div className="row spread" style={{ gap: 8 }}>
          <div style={{ minWidth: 0 }}>
            <strong role="button" style={{ cursor: 'pointer', fontSize: '1.1rem' }} onClick={rename} title="點一下改名">
              {trip.name}
            </strong>
            <div className="muted" style={{ fontSize: '.85rem' }}>
              🛒 採買中 · 已處理 {done}/{trip.checks.length}
            </div>
          </div>
          <div className="row" style={{ gap: 6 }}>
            <button type="button" onClick={copy}>複製</button>
            <button type="button" onClick={discard}>刪除</button>
            <button type="button" className="primary" onClick={finish}>採買完成</button>
          </div>
        </div>
      </div>

      {/* 待辦清單主卡片 */}
      <div className="card todo-list-card">
        {/* 最上方一行：「還剩 N 項」＋「隱藏已買」切換 */}
        <div className="row spread todo-topbar">
          <div className="row" style={{ gap: 8 }}>
            <strong style={{ fontSize: '1.02rem' }}>還剩 {remainingCount} 項</strong>
            <button
              type="button"
              className="chip"
              onClick={() => setShowAddTools((v) => !v)}
            >
              {showAddTools ? '收合加食譜' : '＋ 加食譜/挑食材'}
            </button>
          </div>
          {done > 0 && (
            <label className="row muted" style={{ gap: 4, cursor: 'pointer', fontSize: '.88rem' }}>
              <input type="checkbox" checked={hideBought} onChange={(e) => setHideBought(e.target.checked)} />
              隱藏已買
            </label>
          )}
        </div>

        {showAddTools && (
          <div className="row" style={{ marginTop: 8, paddingBottom: 10, borderBottom: '1px solid var(--line)' }}>
            <select
              style={{ flex: 1, minWidth: 140 }}
              value=""
              onChange={(e) => {
                const m = menus.find((x) => x.id === e.target.value);
                if (m) void addRecipeWithPrompt(m);
              }}
            >
              <option value="">＋ 加入一份食譜…</option>
              {menus.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
            <select
              style={{ flex: 1, minWidth: 140 }}
              value=""
              onChange={(e) => {
                const f = foods.find((x) => x.id === e.target.value);
                if (f) add([{ itemId: f.id, qty: f.quantity || 1 }]);
              }}
            >
              <option value="">＋ 從食材庫挑…</option>
              {pickable.map((g) => (
                <optgroup key={g.category} label={g.category}>
                  {g.rows.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                </optgroup>
              ))}
            </select>
          </div>
        )}

        {trip.checks.length === 0 ? (
          <p className="muted" style={{ margin: '14px 0' }}>清單是空的，直接在最下方輸入項目按 Enter 就能加入。</p>
        ) : (
          sections.map((sec) => {
            const isCollapsed = collapsedCats.has(sec.category);
            return (
              <section key={sec.category} className={`todo-section ${sec.allDone ? 'todo-section-done' : ''}`}>
                <button
                  type="button"
                  className="todo-section-header"
                  onClick={() => toggleCatCollapse(sec.category)}
                >
                  <span className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
                    <span className="muted" style={{ fontSize: '.75rem' }}>{isCollapsed ? '▸' : '▾'}</span>
                    <strong>{sec.category}</strong>
                  </span>
                  <span className="muted" style={{ fontSize: '.82rem' }}>
                    {sec.allDone ? '已全勾完' : `剩 ${sec.left}`}
                  </span>
                </button>

                {!isCollapsed && (
                  <div className="todo-items">
                    {sec.rows.map((c) => {
                      const it = itemMap.get(c.itemId);
                      const unit = unitOf(it, domain.id);
                      const allPacks = packsOf(it);
                      const pack = selectedPackOf(it, c.packId);
                      const src = checkSource(c);
                      const have = stockOf(it);
                      const isExpanded = expandedId === c.itemId;
                      const isStockDone = src === 'stock';

                      const conversion = fmtShoppingConversion(c.qty, unit, pack);
                      const extraParts: string[] = [];
                      if (have > 0) {
                        extraParts.push(`冰箱有 ${fmtQty(have)}${unit ? ` ${unit}` : ''}`);
                      }
                      if (isStockDone) {
                        extraParts.push('家裡有・不入庫');
                      }

                      return (
                        <div key={c.itemId} className={`todo-row-wrap ${c.packed ? 'todo-row-done' : ''}`}>
                          <div className="todo-row">
                            <button
                              type="button"
                              className={`todo-circle-btn ${c.packed ? (isStockDone ? 'todo-circle-stock' : 'todo-circle-checked') : ''}`}
                              aria-label={c.packed ? `取消勾選 ${it?.name ?? '項目'}` : `勾選 ${it?.name ?? '項目'}`}
                              aria-pressed={c.packed}
                              onClick={() => toggleCheck(c)}
                            >
                              <span className="todo-circle">{c.packed ? '✓' : ''}</span>
                            </button>

                            <button
                              type="button"
                              className="todo-main-btn"
                              onClick={() => setExpandedId((prev) => (prev === c.itemId ? null : c.itemId))}
                            >
                              <div className="row" style={{ gap: 6, flexWrap: 'nowrap', minWidth: 0 }}>
                                {it && <ItemIcon src={iconForItem(it, domain.id)} size={18} />}
                                <span className={`todo-title ${c.packed ? 'checked' : ''}`}>
                                  {it?.name ?? '（已刪除的食材）'}
                                </span>
                              </div>
                              <div className="todo-meta">
                                {conversion.text}
                                {conversion.needsPack && it && (
                                  <>
                                    {' · '}
                                    <span
                                      role="link"
                                      tabIndex={0}
                                      className="shopping-pack-link"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        nav(`/locker/units?q=${encodeURIComponent(it.name)}`);
                                      }}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter' || e.key === ' ') {
                                          e.preventDefault();
                                          e.stopPropagation();
                                          nav(`/locker/units?q=${encodeURIComponent(it.name)}`);
                                        }
                                      }}
                                    >
                                      設定包裝
                                    </span>
                                  </>
                                )}
                                {extraParts.length > 0 && ` · ${extraParts.join(' · ')}`}
                              </div>
                            </button>

                            <button
                              type="button"
                              className={`todo-stock-btn ${isStockDone ? 'stock-active' : ''}`}
                              title="標記家裡已經有（不入庫）"
                              onClick={() => toggleSource(c, 'stock')}
                            >
                              {isStockDone ? '家裡有✓' : '家裡有'}
                            </button>
                          </div>

                          {isExpanded && (
                            <div className="todo-edit-drawer">
                              {pack ? (
                                <div className="row" style={{ gap: 8 }}>
                                  {allPacks.length > 0 && (
                                    <select
                                      aria-label={`${it?.name ?? '食材'} 購買包裝`}
                                      value={pack.id}
                                      onChange={(e) => patch(c.itemId, { packId: e.target.value })}
                                      style={{ flex: 1, minWidth: 140 }}
                                    >
                                      {allPacks.map((p) => (
                                        <option key={p.id} value={p.id}>
                                          {fmtPackLabel(p, unit)}
                                        </option>
                                      ))}
                                    </select>
                                  )}
                                  <span className="qty-stepper" aria-label={`${it?.name ?? '食材'} 包裝數量`}>
                                    <button
                                      type="button"
                                      disabled={c.qty <= pack.size}
                                      onClick={() =>
                                        patch(c.itemId, {
                                          qty: Math.max(pack.size, Math.round((c.qty - pack.size) * 10) / 10),
                                        })
                                      }
                                    >
                                      −
                                    </button>
                                    <span style={{ minWidth: '3.2em' }}>{packsNeeded(c.qty, pack)} {pack.unit}</span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        patch(c.itemId, {
                                          qty: Math.round((c.qty + pack.size) * 10) / 10,
                                        })
                                      }
                                    >
                                      ＋
                                    </button>
                                  </span>
                                </div>
                              ) : (
                                <div className="row" style={{ gap: 8 }}>
                                  <span className="muted" style={{ fontSize: '.85rem' }}>數量</span>
                                  <QtyStepper value={c.qty} min={0.5} step={1} onChange={(n) => patch(c.itemId, { qty: n })} />
                                  {unit && <span className="muted">{unit}</span>}
                                </div>
                              )}
                              <div className="row spread" style={{ marginTop: 8 }}>
                                <span className="muted" style={{ fontSize: '.78rem' }}>
                                  {c.packed ? (isStockDone ? '已標記為家裡有（完成時不入庫）' : '已打勾（完成時自動入庫）') : '點左側圓圈打勾'}
                                </span>
                                <button type="button" className="danger-link-btn" onClick={() => remove(c.itemId)}>
                                  從清單移除
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })
        )}

        {/* 最下方「＋ 新增項目」快速輸入列 */}
        <form
          className="todo-quick-add"
          onSubmit={(e) => {
            e.preventDefault();
            void quickAddItem();
          }}
        >
          <span className="todo-quick-plus" aria-hidden="true">＋</span>
          <input
            ref={quickInputRef}
            className="todo-quick-input"
            placeholder="新增項目（輸入後按 Enter 連續加入）"
            value={quickName}
            onChange={(e) => setQuickName(e.target.value)}
          />
          {quickName.trim() && (
            <button type="submit" className="primary" disabled={quickBusy}>
              加入
            </button>
          )}
        </form>
      </div>

      {(tripRecipes.length > 0 || neededGearNames.length > 0 || pantryNames.length > 0) && (
        <div className="card form">
          {tripRecipes.length > 0 && (
            <div>
              <strong style={{ display: 'block', marginBottom: 6 }}>這次的食譜</strong>
              <div className="row" style={{ gap: 6 }}>
                {tripRecipes.map((tr, idx) => {
                  const m = menus.find((x) => x.id === tr.loadoutId);
                  if (!m) return null;
                  return (
                    <button
                      key={`${tr.loadoutId}-${idx}`}
                      type="button"
                      className="chip recipe-chip-link"
                      onClick={() => openRecipe(m.id)}
                    >
                      📖 {m.name} ×{tr.servings}人
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {neededGearNames.length > 0 && (
            <div>
              <strong style={{ display: 'block', marginBottom: 6 }}>需要的器具</strong>
              <div className="row" style={{ gap: 6 }}>
                {neededGearNames.map((n) => (
                  <span key={n} className="chip">{n}</span>
                ))}
              </div>
            </div>
          )}
          {pantryNames.length > 0 && (
            <div className="muted" style={{ fontSize: '.85rem' }}>
              常備調味料請確認家裡還有：{pantryNames.join('、')}
            </div>
          )}
        </div>
      )}
    </>
  );
}
