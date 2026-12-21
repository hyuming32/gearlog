import { useMemo } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/db';
import { tripsRepo } from '@/db/repo';
import type { Item, LevelLight, Trip, TripCheck } from '@/db/types';
import { useDomain } from '@/app/DomainContext';
import { ALL_DOMAINS } from '@/domains';
import { groupByCategory, priorityOf } from '@/lib/grouping';
import { CategorySection } from '@/components/CategorySection';
import { ItemIcon } from '@/components/ItemIcon';
import { LEVELS, LevelDot } from '@/components/LevelDot';
import { iconForItem } from '@/lib/itemIcon';
import { tripToText } from './exportText';
import { NewShoppingList, ShoppingTripView } from './ShoppingList';
import { isShopping } from '@/lib/domainKind';
import { recipeOf } from '@/features/recipes/recipe';

/** 3 出勤核對：出發打包 → 回程撤收，手機大按鈕 */
export function ChecklistPage() {
  const { tripId } = useParams();
  const nav = useNavigate();
  const { current, domains, domainById } = useDomain();
  const trips = useLiveQuery(() => db.trips.orderBy('updatedAt').reverse().filter((t) => !t.deleted && t.phase !== 'done').toArray(), []) ?? [];
  const loadouts = useLiveQuery(() => db.loadouts.filter((l) => !l.deleted).toArray(), []) ?? [];
  const trip = trips.find((t) => t.id === tripId);
  const items = useLiveQuery(() => (trip ? db.items.bulkGet(trip.checks.map((c) => c.itemId)) : []), [trip]) ?? [];
  const itemMap = useMemo(() => new Map(items.filter(Boolean).map((i) => [i!.id, i!])), [items]);
  const allDomainGear =
    useLiveQuery(
      () =>
        trip && !isShopping(domainById(trip.domain))
          ? db.items.where('domains').equals(trip.domain).filter((i) => !i.deleted).toArray()
          : [],
      [trip?.id, trip?.domain],
    ) ?? [];
  const allDomainGearMap = useMemo(() => new Map(allDomainGear.map((i) => [i.id, i])), [allDomainGear]);

  // 提醒：尚未結束的採買清單所用食譜需要的器具，若屬於本次出勤領域且還沒在 checks 裡
  const missingRecipeGear = useMemo(() => {
    if (!trip || isShopping(domainById(trip.domain))) {
      return { items: [] as Item[], names: [] as string[] };
    }
    const shoppingTrips = trips.filter((t) => isShopping(domainById(t.domain)));
    if (shoppingTrips.length === 0) return { items: [] as Item[], names: [] as string[] };

    const recipeIds = new Set<string>();
    for (const st of shoppingTrips) {
      if (st.recipes && st.recipes.length > 0) {
        for (const r of st.recipes) recipeIds.add(r.loadoutId);
      } else if (st.loadoutId) {
        recipeIds.add(st.loadoutId);
      }
    }
    if (recipeIds.size === 0) return { items: [] as Item[], names: [] as string[] };

    const inChecks = new Set(trip.checks.map((c) => c.itemId));
    const missingItemMap = new Map<string, Item>();
    const plainNames = new Set<string>();

    for (const rId of recipeIds) {
      const l = loadouts.find((x) => x.id === rId);
      if (!l) continue;
      const r = recipeOf(l);
      for (const gId of r.gearItemIds) {
        if (inChecks.has(gId)) continue;
        const g = allDomainGearMap.get(gId);
        if (g) missingItemMap.set(g.id, g);
      }
      for (const n of r.gearNames ?? []) {
        if (n.trim()) plainNames.add(n.trim());
      }
    }

    return {
      items: [...missingItemMap.values()],
      names: [...plainNames],
    };
  }, [trip, trips, loadouts, allDomainGearMap, domainById]);

  const tripDomain = trip ? domainById(trip.domain) : undefined;
  const checkGroups = useMemo(() => {
    if (!trip) return [];
    const indexed = trip.checks.map((check, idx) => ({ check, idx }));
    return groupByCategory(
      indexed,
      tripDomain,
      (row) => itemMap.get(row.check.itemId)?.category[trip.domain] || '其他',
      (row) => priorityOf(itemMap.get(row.check.itemId), trip.domain),
      (row) => itemMap.get(row.check.itemId)?.name ?? '（已刪除的裝備）',
    );
  }, [trip, tripDomain, itemMap]);

  const startFromLoadout = async (loadoutId: string) => {
    const l = loadouts.find((x) => x.id === loadoutId);
    if (!l) return;
    const t = await tripsRepo.add({
      name: `${l.name} ${new Date().toLocaleDateString('zh-TW')}`,
      domain: l.domain,
      loadoutId: l.id,
      startDate: new Date().toISOString().slice(0, 10),
      phase: 'packing',
      checks: l.entries
        .filter((e): e is { itemId: string; qty: number; note?: string } => Boolean(e.itemId))
        .map((e) => ({ itemId: e.itemId, qty: e.qty, packed: false, returned: false })),
      review: { redundantItemIds: [], missingNotes: [] },
      photoIds: [],
    });
    nav(`/checklist/${t.id}`);
  };

  if (!trip) {
    const isShopDomain = (id: string) => isShopping(domainById(id));
    const visible = (current === ALL_DOMAINS ? loadouts : loadouts.filter((l) => l.domain === current)).filter(
      (l) => !isShopDomain(l.domain),
    );
    const shopDomains = current === ALL_DOMAINS ? [] : domains.filter((d) => isShopping(d) && d.id === current);
    const showGear = current === ALL_DOMAINS || !isShopDomain(current);
    const visibleTrips =
      current === ALL_DOMAINS
        ? trips.filter((t) => !isShopDomain(t.domain))
        : trips.filter((t) => t.domain === current);
    const statusOf = (t: Trip) =>
      isShopDomain(t.domain) ? `已買 ${t.checks.filter((c) => c.packed).length}/${t.checks.length}` : t.phase === 'unpacking' ? '撤收中' : '打包中';
    return (
      <>
        <div className="card">
          <strong>{showGear ? '進行中的出勤' : '進行中的採買清單'}</strong>
          {visibleTrips.length === 0 && <p className="muted">目前沒有進行中的清單。</p>}
          {visibleTrips.map((t) => (
            <button key={t.id} className="big" style={{ marginTop: 8 }} onClick={() => nav(`/checklist/${t.id}`)}>
              {domainById(t.domain)?.icon} {t.name} <span className="muted">· {statusOf(t)}</span>
            </button>
          ))}
        </div>
        {shopDomains.map((d) => (
          <NewShoppingList key={d.id} domain={d} menus={loadouts.filter((l) => l.domain === d.id)} />
        ))}
        {showGear && <div className="card">
          <strong>從組合包開始新出勤</strong>
          {visible.length === 0 && <p className="muted">先到「組合包」建立一個。</p>}
          {visible.map((l) => {
            const pendingCount = l.entries.filter((e) => !e.itemId && Boolean(e.suggestionId)).length;
            return (
              <div key={l.id} style={{ marginTop: 8 }}>
                <button className="big" onClick={() => startFromLoadout(l.id)}>
                  {domainById(l.domain)?.icon} {l.name}（{l.entries.length} 項）
                </button>
                {pendingCount > 0 && (
                  <div className="muted" style={{ marginTop: 4, paddingLeft: 4 }}>
                    有 {pendingCount} 項建議物品尚未確認，不會列入清單
                  </div>
                )}
              </div>
            );
          })}
        </div>}
      </>
    );
  }

  if (tripDomain && isShopping(tripDomain)) {
    return <ShoppingTripView trip={trip} domain={tripDomain} />;
  }

  const key: 'packed' | 'returned' = trip.phase === 'unpacking' ? 'returned' : 'packed';
  const done = trip.checks.filter((c) => c[key]).length;

  const updateCheck = (idx: number, patch: Partial<TripCheck>) => {
    const checks = trip.checks.map((c, i) => (i === idx ? { ...c, ...patch } : c));
    tripsRepo.update(trip.id, { checks });
  };
  const setPhase = (phase: Trip['phase']) => tripsRepo.update(trip.id, { phase });
  const addGearToTrip = (itemId: string) => {
    if (trip.checks.some((c) => c.itemId === itemId)) return;
    tripsRepo.update(trip.id, {
      checks: [...trip.checks, { itemId, qty: 1, packed: false, returned: false }],
    });
  };

  const handleSwitchToUnpacking = () => {
    const unpackedMustNames = trip.checks
      .filter((c) => !c.packed)
      .map((c) => itemMap.get(c.itemId))
      .filter((it): it is Item => Boolean(it) && priorityOf(it, trip.domain) === 'must')
      .map((it) => it.name);
    if (unpackedMustNames.length > 0) {
      const preview =
        unpackedMustNames.slice(0, 5).join('、') +
        (unpackedMustNames.length > 5 ? '…等' : '');
      if (!confirm(`還有 ${unpackedMustNames.length} 件必帶裝備沒打包：${preview}。確定要切到撤收嗎？`)) {
        return;
      }
    }
    setPhase('unpacking');
  };

  const copy = async () => {
    await navigator.clipboard.writeText(tripToText(trip, itemMap, tripDomain));
  };
  const levelFieldOf = (itemId: string) => {
    const it = itemMap.get(itemId);
    return tripDomain?.fields.find(
      (f) => f.showInChecklist && (!f.categories || f.categories.includes(it?.category[trip.domain] ?? '')),
    );
  };

  return (
    <>
      <div className="card row spread">
        <div>
          <strong>{trip.name}</strong>
          <div className="muted">{key === 'packed' ? '出發打包' : '回程撤收'} · {done}/{trip.checks.length}</div>
        </div>
        <div className="row">
          <button onClick={copy}>複製到 LINE</button>
          {trip.phase !== 'unpacking' ? (
            <button className="primary" onClick={handleSwitchToUnpacking}>切到撤收</button>
          ) : (
            <button className="primary" onClick={async () => { await setPhase('done'); nav('/logs'); }}>完成，去覆盤</button>
          )}
        </div>
      </div>

      {(missingRecipeGear.items.length > 0 || missingRecipeGear.names.length > 0) && (
        <div className="card warn form" style={{ marginBottom: 12 }}>
          <div>
            🍳 <strong>食譜需要的器具還沒加入：</strong>
            {[...missingRecipeGear.items.map((i) => i.name), ...missingRecipeGear.names].join('、')}
          </div>
          {missingRecipeGear.items.length > 0 && (
            <div className="row" style={{ gap: 6 }}>
              {missingRecipeGear.items.map((g) => (
                <button key={g.id} type="button" onClick={() => addGearToTrip(g.id)}>
                  ＋ 加入 {g.name}
                </button>
              ))}
            </div>
          )}
          {missingRecipeGear.names.length > 0 && (
            <div className="muted" style={{ fontSize: '.85rem' }}>
              未對應到裝備庫（僅提醒）：{missingRecipeGear.names.join('、')}
            </div>
          )}
        </div>
      )}

      <div className="card">
        {checkGroups.map((g) => {
          const groupDone = g.rows.filter((r) => r.check[key]).length;
          return (
            <CategorySection
              key={g.category}
              scope="checklist"
              domainId={trip.domain}
              category={g.category}
              summary={`已勾 ${groupDone}／${g.rows.length}`}
            >
              <div className="checklist-group">
                {g.rows.map(({ check: c, idx }) => {
                  const it = itemMap.get(c.itemId);
                  const lf = levelFieldOf(c.itemId);
                  const isMustUnchecked = priorityOf(it, trip.domain) === 'must' && !c[key];
                  return (
                    <div key={c.itemId} className="row" style={{ marginBottom: 8 }}>
                      <button
                        className={`big checklist-item-btn ${c[key] ? 'checked' : ''} ${isMustUnchecked ? 'must-unchecked' : ''}`}
                        style={{ flex: 1 }}
                        onClick={() => updateCheck(idx, { [key]: !c[key] })}
                      >
                        <span className="checklist-item-box">{c[key] ? '☑' : '☐'}</span>
                        {it && <ItemIcon src={iconForItem(it, trip.domain)} size={24} />}
                        <span style={{ flex: 1, minWidth: 0 }}>
                          {isMustUnchecked ? '🔴 ' : ''}
                          {it?.name ?? '（已刪除的裝備）'} {c.qty > 1 && `×${c.qty}`}
                        </span>
                      </button>
                      {lf && (
                        <label className="row" title={lf.label}>
                          <LevelDot level={c.level} />
                          <select value={c.level ?? 'unknown'} onChange={(e) => updateCheck(idx, { level: e.target.value as LevelLight })}>
                            {LEVELS.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
                          </select>
                        </label>
                      )}
                    </div>
                  );
                })}
              </div>
            </CategorySection>
          );
        })}
      </div>
    </>
  );
}
