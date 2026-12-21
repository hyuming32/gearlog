import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/db';
import { itemsRepo } from '@/db/repo';
import type { DomainConfig, Item, Loadout, StockLot, StockMove, Trip } from '@/db/types';
import { ALL_DOMAINS } from '@/domains';
import { useDomain } from '@/app/DomainContext';
import { isShopping, todayStr } from '@/lib/domainKind';
import { groupByCategory, priorityOf } from '@/lib/grouping';
import { CategorySection } from '@/components/CategorySection';
import { ItemIcon } from '@/components/ItemIcon';
import { iconForItem } from '@/lib/itemIcon';
import { fmtQty, recipeOf } from '@/features/recipes/recipe';
import { unitOf } from '@/features/recipes/pack';
import {
  STOCK_REASON_LABEL,
  addLot,
  adjustLot,
  applyConsume,
  expiredLots,
  expiringSoon,
  lotExpiryStatus,
  recipeCoverage,
  sortLotsFifo,
  stockOf,
  updateLotExpiry,
} from './stock';

/** 批次 inline 操作類型 */
type LotAction =
  | { itemId: string; lotId: string; kind: 'use' | 'discard' | 'adjust' | 'expiry' }
  | null;

interface MoveRow {
  move: StockMove;
  item: Item;
  unit: string;
}

/** 冰箱批次庫存頁：庫存總覽、盤點既有庫存、清冰箱推薦、最近進出 */
export function StockPage() {
  const { current, domains, domainById, setCurrent } = useDomain();
  const nav = useNavigate();

  const currentDomain = current === ALL_DOMAINS ? undefined : domainById(current);
  const shoppingDomains = useMemo(() => domains.filter((d) => isShopping(d)), [domains]);
  const domain: DomainConfig | undefined =
    currentDomain && isShopping(currentDomain) ? currentDomain : shoppingDomains[0];

  const foods =
    useLiveQuery(
      () =>
        domain
          ? db.items
              .where('domains')
              .equals(domain.id)
              .filter((i) => !i.deleted)
              .toArray()
          : ([] as Item[]),
      [domain?.id],
    ) ?? [];

  const recipes =
    useLiveQuery(
      () =>
        domain
          ? db.loadouts
              .where('domain')
              .equals(domain.id)
              .filter((l) => !l.deleted)
              .toArray()
          : ([] as Loadout[]),
      [domain?.id],
    ) ?? [];

  const trips =
    useLiveQuery(
      () =>
        domain
          ? db.trips
              .where('domain')
              .equals(domain.id)
              .filter((t) => !t.deleted)
              .toArray()
          : ([] as Trip[]),
      [domain?.id],
    ) ?? [];

  const itemMap = useMemo(() => new Map(foods.map((f) => [f.id, f])), [foods]);
  const refNameMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of recipes) m.set(r.id, r.name);
    for (const t of trips) m.set(t.id, t.name);
    return m;
  }, [recipes, trips]);

  const today = todayStr();

  // 介面狀態
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [showEmptyLots, setShowEmptyLots] = useState<Set<string>>(() => new Set());
  const [lotAction, setLotAction] = useState<LotAction>(null);
  const [actionValue, setActionValue] = useState('');
  const [actionNote, setActionNote] = useState('');

  // 盤點既有庫存表單狀態
  const [showAddExisting, setShowAddExisting] = useState(false);
  const [searchFood, setSearchFood] = useState('');
  const [pickedFoodId, setPickedFoodId] = useState('');
  const [existingQty, setExistingQty] = useState('');
  const [existingExpiry, setExistingExpiry] = useState('');
  const [existingNote, setExistingNote] = useState('');

  // 展開/收合食材批次
  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const toggleShowEmpty = (id: string) => {
    setShowEmptyLots((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // 有庫存（或曾有已用完批次）的食材分組；預設主列表顯示有庫存者
  const inStockItems = useMemo(
    () => foods.filter((f) => stockOf(f) > 0),
    [foods],
  );
  const groups = useMemo(() => {
    if (!domain) return [];
    return groupByCategory(
      inStockItems,
      domain,
      (i) => i.category[domain.id] || '其他',
      (i) => priorityOf(i, domain.id),
      (i) => i.name,
    );
  }, [inStockItems, domain]);

  // 統計每個食材出現在幾道食譜裡
  const recipeCountByItemId = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of recipes) {
      const seen = new Set<string>();
      for (const e of r.entries) {
        if (e.itemId) seen.add(e.itemId);
      }
      for (const id of seen) {
        counts.set(id, (counts.get(id) ?? 0) + 1);
      }
    }
    return counts;
  }, [recipes]);

  // 統計快到期與已過期食材數量
  const expiringItemCount = useMemo(
    () => inStockItems.filter((i) => expiringSoon(i, 3, today).length > 0).length,
    [inStockItems, today],
  );
  const expiredItemCount = useMemo(
    () => inStockItems.filter((i) => expiredLots(i, today).length > 0).length,
    [inStockItems, today],
  );

  // 清冰箱推薦（前 10 道：用到快到期食材多者優先 → 覆蓋率高者優先）
  const recommendations = useMemo(() => {
    return recipes
      .map((r) => {
        const baseServings = recipeOf(r).servings;
        const cov = recipeCoverage(r, baseServings, itemMap, 3, today);
        return { loadout: r, cov };
      })
      .filter((x) => x.cov.total > 0)
      .sort((a, b) => {
        if (b.cov.expiringCount !== a.cov.expiringCount) return b.cov.expiringCount - a.cov.expiringCount;
        if (Math.abs(b.cov.ratio - a.cov.ratio) > 1e-9) return b.cov.ratio - a.cov.ratio;
        return a.loadout.name.localeCompare(b.loadout.name);
      })
      .slice(0, 10);
  }, [recipes, itemMap, today]);

  // 最近進出（全部食材 moves 依日期新到舊，前 50 筆）
  const recentMoves = useMemo<MoveRow[]>(() => {
    if (!domain) return [];
    const rows: MoveRow[] = [];
    for (const item of foods) {
      const unit = unitOf(item, domain.id);
      for (const move of item.stockMoves ?? []) {
        rows.push({ move, item, unit });
      }
    }
    rows.sort((a, b) => {
      const d = b.move.date.localeCompare(a.move.date);
      if (d !== 0) return d;
      return b.move.id.localeCompare(a.move.id);
    });
    return rows.slice(0, 50);
  }, [foods, domain]);

  // 盤點既有庫存的搜尋結果
  const filteredFoods = useMemo(() => {
    const q = searchFood.trim().toLowerCase();
    const list = q ? foods.filter((f) => f.name.toLowerCase().includes(q)) : foods;
    return [...list].sort((a, b) => a.name.localeCompare(b.name));
  }, [foods, searchFood]);

  if (!domain) {
    return (
      <div className="card">
        <strong>🧊 冰箱</strong>
        <p className="muted" style={{ marginBottom: 0 }}>目前沒有採買類（食材採購）領域。</p>
      </div>
    );
  }

  const openLotAction = (item: Item, lot: StockLot, kind: 'use' | 'discard' | 'adjust' | 'expiry') => {
    setLotAction({ itemId: item.id, lotId: lot.id, kind });
    setActionNote('');
    if (kind === 'expiry') setActionValue(lot.expiresAt ?? '');
    else if (kind === 'adjust') setActionValue(String(lot.qty));
    else setActionValue(String(lot.qty));
  };

  const submitLotAction = async () => {
    if (!lotAction) return;
    const latest = await db.items.get(lotAction.itemId);
    if (!latest || latest.deleted) return;
    const note = actionNote.trim() || undefined;

    if (lotAction.kind === 'expiry') {
      const stockLots = updateLotExpiry(latest, lotAction.lotId, actionValue);
      await itemsRepo.update(latest.id, { stockLots });
    } else {
      const num = Number(actionValue);
      if (!Number.isFinite(num) || num < 0) return;
      if (lotAction.kind === 'adjust') {
        const next = adjustLot(latest, lotAction.lotId, num, {
          date: today,
          reason: 'adjust',
          ...(note ? { note } : {}),
        });
        await itemsRepo.update(latest.id, next);
      } else {
        if (num <= 0) return;
        const next = applyConsume(
          latest,
          [{ lotId: lotAction.lotId, qty: num }],
          {
            date: today,
            reason: lotAction.kind === 'discard' ? 'discard' : 'use',
            ...(note ? { note } : {}),
          },
        );
        await itemsRepo.update(latest.id, next);
      }
    }
    setLotAction(null);
  };

  const submitExisting = async () => {
    const qty = Number(existingQty);
    if (!pickedFoodId || !Number.isFinite(qty) || qty <= 0) return;
    const latest = await db.items.get(pickedFoodId);
    if (!latest || latest.deleted) return;
    const expiresAt = existingExpiry.trim() || undefined;
    const note = existingNote.trim() || undefined;
    const next = addLot(
      latest,
      {
        qty,
        initialQty: qty,
        source: 'existing',
        boughtAt: today,
        ...(expiresAt ? { expiresAt } : {}),
        ...(note ? { note } : {}),
      },
      { date: today, reason: 'existing', ...(note ? { note } : {}) },
    );
    await itemsRepo.update(latest.id, next);
    setShowAddExisting(false);
    setPickedFoodId('');
    setExistingQty('');
    setExistingExpiry('');
    setExistingNote('');
    setSearchFood('');
    setExpandedIds((prev) => new Set(prev).add(latest.id));
  };

  const openRecipe = (loadoutId: string) => {
    setCurrent(domain.id);
    nav(`/loadouts?recipe=${encodeURIComponent(loadoutId)}`);
  };

  const openRecipesByIngredient = (ingredientName: string) => {
    setCurrent(domain.id);
    nav(`/loadouts?ingredient=${encodeURIComponent(ingredientName)}`);
  };

  return (
    <>
      <div className="card row spread">
        <div>
          <strong style={{ fontSize: '1.1rem' }}>🧊 {domain.name} · 冰箱</strong>
          <div className="muted">
            有庫存 {inStockItems.length} 項
            {expiringItemCount > 0 ? ` · 快到期 ${expiringItemCount} 項` : ''}
            {expiredItemCount > 0 ? ` · 已過期 ${expiredItemCount} 項` : ''}
          </div>
        </div>
        <button
          type="button"
          className="primary"
          onClick={() => setShowAddExisting((v) => !v)}
        >
          {showAddExisting ? '收合' : '＋ 盤點既有庫存'}
        </button>
      </div>

      {/* 盤點既有庫存表單 */}
      {showAddExisting && (
        <div className="card form">
          <strong>盤點既有庫存</strong>
          <div className="muted">新登記的既有庫存會單獨成批，不會和新買的批次混在一起。</div>
          <label>
            搜尋食材
            <input
              placeholder="輸入關鍵字篩選…"
              value={searchFood}
              onChange={(e) => setSearchFood(e.target.value)}
            />
          </label>
          <label>
            選擇食材
            <select value={pickedFoodId} onChange={(e) => setPickedFoodId(e.target.value)}>
              <option value="">請選擇…</option>
              {filteredFoods.map((f) => {
                const u = unitOf(f, domain.id);
                return (
                  <option key={f.id} value={f.id}>
                    {f.name}{u ? `（${u}）` : ''}
                  </option>
                );
              })}
            </select>
          </label>
          <div className="row">
            <label style={{ flex: 1, minWidth: 120 }}>
              數量
              <input
                type="number"
                min={0.1}
                step="any"
                placeholder="例如 300"
                value={existingQty}
                onChange={(e) => setExistingQty(e.target.value)}
              />
            </label>
            <label style={{ flex: 1, minWidth: 140 }}>
              到期日（選填）
              <input
                type="date"
                value={existingExpiry}
                onChange={(e) => setExistingExpiry(e.target.value)}
              />
            </label>
          </div>
          <label>
            備註（選填）
            <input
              placeholder="例如：冷凍庫下層"
              value={existingNote}
              onChange={(e) => setExistingNote(e.target.value)}
            />
          </label>
          <div className="row">
            <button
              type="button"
              className="primary"
              disabled={!pickedFoodId || !(Number(existingQty) > 0)}
              onClick={submitExisting}
            >
              加入既有批次
            </button>
            <button type="button" className="cancel-btn" onClick={() => setShowAddExisting(false)}>
              取消
            </button>
          </div>
        </div>
      )}

      {/* 庫存列表 */}
      <div className="card">
        <strong style={{ display: 'block', marginBottom: 8 }}>目前庫存</strong>
        {groups.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            冰箱目前是空的。完成採買清單時「已買」食材會自動入庫，也可以按右上角「＋ 盤點既有庫存」。
          </p>
        ) : (
          groups.map((g) => (
            <CategorySection
              key={g.category}
              scope="stock"
              domainId={domain.id}
              category={g.category}
              summary={`${g.rows.length} 項`}
            >
              <ul className="list">
                {g.rows.map((item) => {
                  const unit = unitOf(item, domain.id);
                  const total = stockOf(item);
                  const allLots = sortLotsFifo(item.stockLots ?? []);
                  const activeLots = allLots.filter((l) => l.qty > 0);
                  const emptyLots = allLots.filter((l) => l.qty <= 0);
                  const soon = expiringSoon(item, 3, today);
                  const expired = expiredLots(item, today);
                  const expanded = expandedIds.has(item.id);
                  const showingEmpty = showEmptyLots.has(item.id);
                  const visibleLots = showingEmpty ? allLots : activeLots;
                  const itemClass =
                    soon.length > 0 ? 'stock-expiring' : expired.length > 0 ? 'stock-expired' : '';

                  return (
                    <li
                      key={item.id}
                      style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}
                      className={itemClass}
                    >
                      <div className="row spread" style={{ gap: 6, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="collapse-btn row spread"
                          style={{ flex: 1, minWidth: 160 }}
                          onClick={() => toggleExpand(item.id)}
                        >
                          <span className="row" style={{ gap: 6, flexWrap: 'nowrap', minWidth: 0 }}>
                            <span>{expanded ? '▾' : '▸'}</span>
                            <ItemIcon src={iconForItem(item, domain.id)} size={24} />
                            <strong>{item.name}</strong>
                            {soon.length > 0 && <span className="chip stock-soon-chip">快到期</span>}
                            {soon.length === 0 && expired.length > 0 && (
                              <span className="chip stock-expired-chip">已過期</span>
                            )}
                          </span>
                          <span className="row" style={{ gap: 8 }}>
                            <strong>{fmtQty(total)}{unit ? ` ${unit}` : ''}</strong>
                            <span className="muted">{activeLots.length} 批</span>
                          </span>
                        </button>
                        <button
                          type="button"
                          className="chip recipe-chip-link"
                          style={{ whiteSpace: 'nowrap' }}
                          onClick={() => openRecipesByIngredient(item.name)}
                        >
                          用這個食材的食譜（{recipeCountByItemId.get(item.id) ?? 0}）
                        </button>
                      </div>

                      {expanded && (
                        <div className="stock-lots-panel">
                          {visibleLots.map((lot) => {
                            const status = lotExpiryStatus(lot, 3, today);
                            const isActing = lotAction?.itemId === item.id && lotAction.lotId === lot.id;
                            return (
                              <div
                                key={lot.id}
                                className={`stock-lot-card ${lot.qty <= 0 ? 'stock-lot-empty' : ''} ${
                                  status === 'soon' ? 'stock-lot-soon' : status === 'expired' ? 'stock-lot-expired' : ''
                                }`}
                              >
                                <div className="row spread">
                                  <div className="row" style={{ gap: 6 }}>
                                    <span className="chip">{lot.source === 'existing' ? '既有' : '新買'}</span>
                                    {lot.brand && <span className="muted">{lot.brand}</span>}
                                    <span className="muted">入庫 {lot.boughtAt}</span>
                                    {lot.expiresAt && (
                                      <span
                                        className={`chip ${
                                          status === 'soon'
                                            ? 'stock-soon-chip'
                                            : status === 'expired'
                                              ? 'stock-expired-chip'
                                              : ''
                                        }`}
                                      >
                                        到期 {lot.expiresAt}
                                      </span>
                                    )}
                                  </div>
                                  <strong>
                                    {fmtQty(lot.qty)} / {fmtQty(lot.initialQty)}{unit ? ` ${unit}` : ''}
                                  </strong>
                                </div>
                                {lot.note && <div className="muted" style={{ marginTop: 4 }}>{lot.note}</div>}
                                <div className="row" style={{ gap: 6, marginTop: 6 }}>
                                  {lot.qty > 0 && (
                                    <>
                                      <button type="button" onClick={() => openLotAction(item, lot, 'use')}>
                                        用掉…
                                      </button>
                                      <button type="button" onClick={() => openLotAction(item, lot, 'discard')}>
                                        丟棄…
                                      </button>
                                    </>
                                  )}
                                  <button type="button" onClick={() => openLotAction(item, lot, 'adjust')}>
                                    修正數量
                                  </button>
                                  <button type="button" onClick={() => openLotAction(item, lot, 'expiry')}>
                                    設定到期日
                                  </button>
                                </div>

                                {isActing && lotAction && (
                                  <div className="form" style={{ marginTop: 8, paddingTop: 8, borderTop: '1px dashed var(--line)' }}>
                                    <div className="row">
                                      <label style={{ flex: 1, minWidth: 130 }}>
                                        {lotAction.kind === 'use'
                                          ? '用掉數量'
                                          : lotAction.kind === 'discard'
                                            ? '丟棄數量'
                                            : lotAction.kind === 'adjust'
                                              ? '修正後剩餘量'
                                              : '到期日（留空可清除）'}
                                        <input
                                          type={lotAction.kind === 'expiry' ? 'date' : 'number'}
                                          step={lotAction.kind === 'expiry' ? undefined : 'any'}
                                          min={lotAction.kind === 'expiry' ? undefined : 0}
                                          value={actionValue}
                                          onChange={(e) => setActionValue(e.target.value)}
                                        />
                                      </label>
                                      {lotAction.kind !== 'expiry' && (
                                        <label style={{ flex: 1, minWidth: 140 }}>
                                          備註（選填）
                                          <input
                                            value={actionNote}
                                            onChange={(e) => setActionNote(e.target.value)}
                                            placeholder="選填說明"
                                          />
                                        </label>
                                      )}
                                    </div>
                                    <div className="row">
                                      <button type="button" className="primary" onClick={submitLotAction}>
                                        確定
                                      </button>
                                      <button type="button" className="cancel-btn" onClick={() => setLotAction(null)}>
                                        取消
                                      </button>
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                          {emptyLots.length > 0 && (
                            <button type="button" className="collapse-btn muted" onClick={() => toggleShowEmpty(item.id)}>
                              {showingEmpty ? `隱藏已用完批次（${emptyLots.length}）` : `展開已用完批次（${emptyLots.length}）`}
                            </button>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </CategorySection>
          ))
        )}
      </div>

      {/* 清冰箱推薦 */}
      <div className="card">
        <strong style={{ display: 'block', marginBottom: 8 }}>清冰箱推薦（前 10 道）</strong>
        {recommendations.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>目前沒有可計算覆蓋率的食譜。</p>
        ) : (
          <ul className="list">
            {recommendations.map(({ loadout, cov }) => {
              const expNames = cov.expiringItemIds.map((id) => itemMap.get(id)?.name ?? id);
              const missingNames = cov.missing.map((m) => itemMap.get(m.itemId)?.name ?? m.itemId);
              return (
                <li
                  key={loadout.id}
                  className="clickable"
                  style={{ flexDirection: 'column', alignItems: 'stretch', gap: 4 }}
                  onClick={() => openRecipe(loadout.id)}
                >
                  <div className="row spread">
                    <strong>📖 {loadout.name}</strong>
                    <span className="chip">
                      {cov.have}/{cov.total} 樣食材已有
                    </span>
                  </div>
                  {expNames.length > 0 && (
                    <div className="muted" style={{ fontSize: '.85rem', color: 'var(--empty)' }}>
                      用到快到期：{expNames.join('、')}
                    </div>
                  )}
                  {missingNames.length > 0 ? (
                    <div className="muted" style={{ fontSize: '.85rem' }}>
                      還缺：{missingNames.join('、')}
                    </div>
                  ) : (
                    <div className="muted" style={{ fontSize: '.85rem', color: 'var(--ok)' }}>
                      食材齊全，可以直接煮！
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* 最近進出 */}
      <div className="card">
        <strong style={{ display: 'block', marginBottom: 8 }}>最近進出（前 50 筆）</strong>
        {recentMoves.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>尚無進出紀錄。</p>
        ) : (
          <ul className="list">
            {recentMoves.map(({ move, item, unit }) => {
              const refName = move.refId ? refNameMap.get(move.refId) : undefined;
              const deltaText = `${move.delta > 0 ? '+' : ''}${fmtQty(move.delta)}${unit ? ` ${unit}` : ''}`;
              return (
                <li key={`${item.id}-${move.id}`} className="row spread">
                  <div className="row" style={{ gap: 6 }}>
                    <span className="muted">{move.date}</span>
                    <strong>{item.name}</strong>
                    <span className="chip">{STOCK_REASON_LABEL[move.reason]}</span>
                    {(refName || move.note) && (
                      <span className="muted" style={{ fontSize: '.85rem' }}>
                        {refName ?? move.note}
                      </span>
                    )}
                  </div>
                  <strong style={{ color: move.delta > 0 ? 'var(--ok)' : 'var(--ink)' }}>
                    {deltaText}
                  </strong>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </>
  );
}
