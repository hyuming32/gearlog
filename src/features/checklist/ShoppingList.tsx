import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/db';
import { itemsRepo, tripsRepo } from '@/db/repo';
import type { DomainConfig, Item, Loadout, Trip, TripCheck } from '@/db/types';
import { groupByCategory, priorityOf } from '@/lib/grouping';
import { todayStr } from '@/lib/domainKind';
import { CategorySection } from '@/components/CategorySection';
import { ItemIcon } from '@/components/ItemIcon';
import { QuickAddFood } from '@/components/QuickAddFood';
import { iconForItem } from '@/lib/itemIcon';
import { QtyStepper } from '@/features/loadouts/LoadoutsPage';
import { useDomain } from '@/app/DomainContext';
import { fmtQty, recipeAdds, recipeOf } from '@/features/recipes/recipe';
import { fmtPackLabel, packsNeeded, packsOf, selectedPackOf, unitOf } from '@/features/recipes/pack';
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

/** 開新的採買清單：可以勾好幾份食譜並調整人數合成一張，也可以開空白清單再自己加 */
export function NewShoppingList({ domain, menus }: { domain: DomainConfig; menus: Loadout[] }) {
  const nav = useNavigate();
  const [picked, setPicked] = useState<string[]>([]);
  const [servingsMap, setServingsMap] = useState<Record<string, number>>({});
  const [name, setName] = useState('');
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

  const getServings = (m: Loadout) => servingsMap[m.id] ?? recipeOf(m).servings;
  const setServings = (id: string, n: number) =>
    setServingsMap((prev) => ({ ...prev, [id]: Math.max(1, n) }));

  const previewChecks = useMemo(() => {
    const chosen = menus.filter((m) => picked.includes(m.id));
    return chosen.reduce<TripCheck[]>(
      (acc, m) => mergeChecks(acc, recipeAdds(m, getServings(m), itemMap)),
      [],
    );
  }, [menus, picked, servingsMap, itemMap]);

  const create = async () => {
    const chosen = menus.filter((m) => picked.includes(m.id));
    const recipes = chosen.map((m) => ({ loadoutId: m.id, servings: getServings(m) }));
    const checks = chosen.reduce<TripCheck[]>(
      (acc, m) => mergeChecks(acc, recipeAdds(m, getServings(m), itemMap)),
      [],
    );
    const t = await tripsRepo.add({
      name: name.trim() || (chosen.length ? `${chosen.map((m) => m.name).join(' + ')} 採買` : `採買清單 ${todayStr()}`),
      domain: domain.id,
      ...(chosen.length === 1 ? { loadoutId: chosen[0].id } : {}),
      ...(recipes.length > 0 ? { recipes } : {}),
      startDate: todayStr(),
      phase: 'packing',
      checks,
      review: { redundantItemIds: [], missingNotes: [] },
      photoIds: [],
    });
    nav(`/checklist/${t.id}`);
  };

  return (
    <div className="card form">
      <strong>{domain.icon} 新的採買清單</strong>
      <div className="muted">勾選要煮的食譜（可複選，可調整人數，同樣的食材會自動換算並合併數量），或直接開空白清單。</div>
      <div className="row">
        {menus.length === 0 && <span className="muted">還沒有食譜，可到「食譜」建立。</span>}
        {menus.map((m) => {
          const checked = picked.includes(m.id);
          const sv = getServings(m);
          return (
            <div key={m.id} className="row" style={{ gap: 4 }}>
              <label className="check-chip">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => {
                    if (!checked && servingsMap[m.id] === undefined) {
                      setServings(m.id, recipeOf(m).servings);
                    }
                    setPicked((p) => (p.includes(m.id) ? p.filter((x) => x !== m.id) : [...p, m.id]));
                  }}
                />
                {m.name}（{m.entries.filter((e) => e.itemId).length}）
              </label>
              {checked && (
                <span className="qty-stepper" aria-label={`${m.name} 人數`}>
                  <button type="button" disabled={sv <= 1} onClick={() => setServings(m.id, sv - 1)}>−</button>
                  <span style={{ minWidth: '2.8em' }}>{sv}人</span>
                  <button type="button" onClick={() => setServings(m.id, sv + 1)}>＋</button>
                </span>
              )}
            </div>
          );
        })}
      </div>
      <div className="row">
        <input style={{ flex: 1 }} placeholder="清單名稱（可不填）" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="primary" onClick={create}>{picked.length ? `用 ${picked.length} 份食譜開清單` : '開空白清單'}</button>
      </div>
      {previewChecks.length > 0 && (
        <div style={{ borderTop: '1px solid var(--line)', paddingTop: 8 }}>
          <div className="muted" style={{ marginBottom: 6 }}>預計加入食材（預設不自動標記，冰箱夠用會提示）</div>
          <div className="row" style={{ gap: 6 }}>
            {previewChecks.map((c) => {
              const it = itemMap.get(c.itemId);
              const unit = unitOf(it, domain.id);
              const have = stockOf(it);
              const enough = have > 0 && have + 1e-9 >= c.qty;
              return (
                <span key={c.itemId} className={`chip ${enough ? 'stock-enough-chip' : ''}`}>
                  {it?.name ?? '食材'} {fmtQty(c.qty)}{unit ? ` ${unit}` : ''}
                  {enough && ` · 冰箱夠用（有 ${fmtQty(have)}）`}
                </span>
              );
            })}
          </div>
        </div>
      )}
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

  const save = (checks: TripCheck[]) => tripsRepo.update(trip.id, { checks });
  const add = (adds: { itemId: string; qty: number }[]) => save(mergeChecks(trip.checks, adds));
  const patch = (itemId: string, p: Partial<TripCheck>) =>
    save(trip.checks.map((c) => (c.itemId === itemId ? { ...c, ...p } : c)));
  const toggleSource = (c: TripCheck, target: 'buy' | 'stock') => {
    const cur = checkSource(c);
    if (cur === target) {
      patch(c.itemId, { packed: false, source: undefined });
    } else {
      patch(c.itemId, { packed: true, source: target });
    }
  };
  const remove = (itemId: string) => save(trip.checks.filter((c) => c.itemId !== itemId));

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
  const inList = new Set(trip.checks.map((c) => c.itemId));
  const pickable = groupByCategory(
    foods.filter((f) => !inList.has(f.id)),
    domain,
    (i) => i.category[domain.id] || '其他',
    () => 'normal',
    (i) => i.name,
  );

  const groups = useMemo(
    () =>
      groupByCategory(
        trip.checks.filter((c) => !hideBought || !c.packed),
        domain,
        (c) => itemMap.get(c.itemId)?.category[domain.id] || '其他',
        (c) => priorityOf(itemMap.get(c.itemId), domain.id),
        (c) => itemMap.get(c.itemId)?.name ?? '',
      ),
    [trip.checks, hideBought, domain, itemMap],
  );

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
      <div className="card row spread">
        <div>
          <strong role="button" style={{ cursor: 'pointer' }} onClick={rename} title="點一下改名">{trip.name}</strong>
          <div className="muted">🛒 採買中 · 已買 {done}/{trip.checks.length}</div>
        </div>
        <div className="row">
          <button onClick={copy}>複製到 LINE</button>
          <button onClick={discard}>刪除清單</button>
          <button className="primary" onClick={finish}>採買完成</button>
        </div>
      </div>

      {(tripRecipes.length > 0 || neededGearNames.length > 0) && (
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

      <div className="card add-food">
        <strong>加東西到清單</strong>
        <div className="row">
          <select
            style={{ flex: 1 }}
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
            style={{ flex: 1 }}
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
        <QuickAddFood domain={domain} onAdd={(it) => add([{ itemId: it.id, qty: 1 }])} />
      </div>

      <div className="card">
        <div className="row spread" style={{ marginBottom: 4 }}>
          <span className="muted">{trip.checks.length === 0 ? '清單是空的，從上面加食譜或食材。' : '標記「已買」採買完成後自動入庫；「家裡有」不入庫'}</span>
          {done > 0 && (
            <label className="row muted" style={{ display: 'flex' }}>
              <input type="checkbox" checked={hideBought} onChange={(e) => setHideBought(e.target.checked)} />
              隱藏已處理
            </label>
          )}
        </div>
        {groups.map((g) => (
          <CategorySection
            key={g.category}
            scope="checklist"
            domainId={domain.id}
            category={g.category}
            summary={`已處理 ${g.rows.filter((c) => c.packed).length}／${g.rows.length}`}
          >
            <div className="checklist-group">
              {g.rows.map((c) => {
                const it = itemMap.get(c.itemId);
                const unit = unitOf(it, domain.id);
                const allPacks = packsOf(it);
                const pack = selectedPackOf(it, c.packId);
                const src = checkSource(c);
                const have = stockOf(it);
                const stockLabel = have > 0 ? `冰箱有 ${fmtQty(have)}${unit ? ` ${unit}` : ''}` : '';
                const sourceButtons = (
                  <span className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
                    <button
                      type="button"
                      className={src === 'buy' ? 'chip-active' : ''}
                      onClick={() => toggleSource(c, 'buy')}
                    >
                      {src === 'buy' ? '✓ 已買' : '已買'}
                    </button>
                    <button
                      type="button"
                      className={src === 'stock' ? 'stock-active' : ''}
                      onClick={() => toggleSource(c, 'stock')}
                    >
                      {src === 'stock' ? '✓ 家裡有' : '家裡有'}
                    </button>
                  </span>
                );
                if (pack) {
                  const packs = packsNeeded(c.qty, pack);
                  const needText = unit ? `${fmtQty(c.qty)} ${unit}` : fmtQty(c.qty);
                  const specText = fmtPackLabel(pack, unit);
                  return (
                    <div key={c.itemId} className="stock-check-row">
                      <div className="row spread" style={{ gap: 8 }}>
                        <div className={`row ${c.packed ? 'checked' : ''}`} style={{ flex: 1, minWidth: 150, gap: 6, flexWrap: 'nowrap' }}>
                          {it && <ItemIcon src={iconForItem(it, domain.id)} size={24} />}
                          <div style={{ minWidth: 0 }}>
                            <strong>{it?.name ?? '（已刪除的食材）'}</strong>
                            <span style={{ marginLeft: 8, fontWeight: 700 }}>買 {packs} {pack.unit}</span>
                            <span className="muted" style={{ marginLeft: 6, fontSize: '.82rem' }}>
                              需 {needText}（{specText}）
                            </span>
                            {stockLabel && (
                              <span className="chip" style={{ marginLeft: 6 }}>{stockLabel}</span>
                            )}
                          </div>
                        </div>
                        {sourceButtons}
                        <button type="button" title="從清單移除" onClick={() => remove(c.itemId)}>✕</button>
                      </div>
                      <div className="row" style={{ gap: 6, marginTop: 6 }}>
                        {allPacks.length > 0 && (
                          <select
                            aria-label={`${it?.name ?? '食材'} 購買包裝`}
                            value={pack.id}
                            onChange={(e) => patch(c.itemId, { packId: e.target.value })}
                            style={{ maxWidth: 200 }}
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
                            onClick={() => patch(c.itemId, { qty: Math.max(pack.size, Math.round((c.qty - pack.size) * 10) / 10) })}
                          >
                            −
                          </button>
                          <span style={{ minWidth: '3.2em' }}>{packs} {pack.unit}</span>
                          <button
                            type="button"
                            onClick={() => patch(c.itemId, { qty: Math.round((c.qty + pack.size) * 10) / 10 })}
                          >
                            ＋
                          </button>
                        </span>
                      </div>
                    </div>
                  );
                }
                return (
                  <div key={c.itemId} className="stock-check-row">
                    <div className="row spread" style={{ gap: 8 }}>
                      <div className={`row ${c.packed ? 'checked' : ''}`} style={{ flex: 1, minWidth: 140, gap: 6, flexWrap: 'nowrap' }}>
                        {it && <ItemIcon src={iconForItem(it, domain.id)} size={24} />}
                        <div style={{ minWidth: 0 }}>
                          <strong>{it?.name ?? '（已刪除的食材）'}</strong>
                          {stockLabel && (
                            <span className="chip" style={{ marginLeft: 6 }}>{stockLabel}</span>
                          )}
                        </div>
                      </div>
                      <span className="row" style={{ gap: 6 }}>
                        <QtyStepper value={c.qty} min={0.5} step={1} onChange={(n) => patch(c.itemId, { qty: n })} />
                        {unit && <span className="muted">{unit}</span>}
                      </span>
                      {sourceButtons}
                      <button type="button" title="從清單移除" onClick={() => remove(c.itemId)}>✕</button>
                    </div>
                  </div>
                );
              })}
            </div>
          </CategorySection>
        ))}
      </div>
    </>
  );
}
