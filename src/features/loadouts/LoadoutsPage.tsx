import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/db';
import { itemsRepo, loadoutsRepo } from '@/db/repo';
import type { Item, Priority } from '@/db/types';
import { useDomain } from '@/app/DomainContext';
import { ALL_DOMAINS } from '@/domains';
import { useItems } from '@/features/locker/useItems';
import { fmtWeight } from '@/lib/format';
import { groupByCategory, priorityOf } from '@/lib/grouping';
import { CategorySection } from '@/components/CategorySection';
import { PriorityBadge } from '@/components/PriorityBadge';
import { computeWeight } from './weight';
import { QuickAddFood } from '@/components/QuickAddFood';
import { isShopping, isWishlistDomain, labelsFor } from '@/lib/domainKind';
import { RecipePage } from '@/features/recipes/RecipePage';
import { fmtQty } from '@/features/recipes/recipe';

/** 2 組合包：範本、即時負重、分類重量 */
export function LoadoutsPage() {
  const { current, domains, domainById } = useDomain();
  const defaultGearDomain = domains.find((d) => !isShopping(d) && !isWishlistDomain(d)) ?? domains[0];
  const domainId = current === ALL_DOMAINS ? defaultGearDomain?.id : current;
  const domain = domainId ? domainById(domainId) : undefined;
  const shopping = isShopping(domain);
  const L = labelsFor(domain);
  const items = useItems(domainId ?? ALL_DOMAINS);
  const itemMap = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const loadouts =
    useLiveQuery(
      () => (domainId ? db.loadouts.where('domain').equals(domainId).filter((l) => !l.deleted).toArray() : []),
      [domainId],
    ) ?? [];
  const suggestions =
    useLiveQuery(
      () => (domainId ? db.suggestions.where('domain').equals(domainId).toArray() : []),
      [domainId],
    ) ?? [];
  const suggestionMap = useMemo(() => new Map(suggestions.map((s) => [s.id, s])), [suggestions]);
  const [selectedId, setSelectedId] = useState<string>();
  const selected = loadouts.find((l) => l.id === selectedId);

  const create = async () => {
    if (!domainId) return;
    const name = prompt(`${L.loadout}名稱`, shopping ? '週末早餐' : '週末兩天一夜');
    if (!name) return;
    const l = await loadoutsRepo.add({ name, domain: domainId, isTemplate: true, entries: [] });
    setSelectedId(l.id);
  };

  const toggleItem = (itemId: string) => {
    if (!selected) return;
    const has = selected.entries.some((e) => e.itemId === itemId);
    const entries = has ? selected.entries.filter((e) => e.itemId !== itemId) : [...selected.entries, { itemId, qty: 1 }];
    loadoutsRepo.update(selected.id, { entries });
  };

  const setQty = (itemId: string, qty: number) => {
    if (!selected || qty < 1) return;
    const entries = selected.entries.map((e) => (e.itemId === itemId ? { ...e, qty } : e));
    loadoutsRepo.update(selected.id, { entries });
  };

  const addItem = (itemId: string) => {
    if (!selected || selected.entries.some((e) => e.itemId === itemId)) return;
    loadoutsRepo.update(selected.id, { entries: [...selected.entries, { itemId, qty: 1 }] });
  };

  const renameSelected = () => {
    if (!selected) return;
    const name = prompt(`${L.loadout}名稱`, selected.name);
    if (name && name.trim()) loadoutsRepo.update(selected.id, { name: name.trim() });
  };

  const removeSelected = async () => {
    if (!selected) return;
    if (!confirm(`確定要刪除${L.loadout}「${selected.name}」？已經開始的${shopping ? '採買清單' : '出勤'}不受影響。`)) return;
    await loadoutsRepo.remove(selected.id);
    setSelectedId(undefined);
  };

  const removeSuggestion = (suggestionId: string) => {
    if (!selected) return;
    const entries = selected.entries.filter((e) => e.suggestionId !== suggestionId);
    loadoutsRepo.update(selected.id, { entries });
  };

  const entryQtyMap = useMemo(() => {
    const m = new Map<string, number>();
    if (!selected) return m;
    for (const e of selected.entries) {
      if (e.itemId) m.set(e.itemId, (m.get(e.itemId) ?? 0) + e.qty);
    }
    return m;
  }, [selected]);

  const missingMustItems = useMemo(() => {
    if (!selected || !domainId || shopping) return [];
    return items.filter((i) => priorityOf(i, domainId) === 'must' && !entryQtyMap.has(i.id));
  }, [selected, domainId, items, entryQtyMap, shopping]);

  const updatePriority = (item: Item, next: Priority) => {
    if (!domainId) return;
    itemsRepo.update(item.id, { priority: { ...item.priority, [domainId]: next } });
  };

  const addAllMissingMust = () => {
    if (!selected || missingMustItems.length === 0) return;
    const additions = missingMustItems.map((i) => ({ itemId: i.id, qty: 1 }));
    loadoutsRepo.update(selected.id, { entries: [...selected.entries, ...additions] });
  };

  const itemGroups = useMemo(() => {
    if (!domainId) return [];
    return groupByCategory(
      items,
      domain,
      (i) => i.category[domainId] || '其他',
      (i) => priorityOf(i, domainId),
      (i) => i.name,
    );
  }, [items, domain, domainId]);

  const weight =
    selected && domainId
      ? computeWeight(selected.entries, itemMap, domainId, domain?.categories)
      : undefined;
  const suggestionEntries = selected?.entries.filter((e) => !e.itemId && Boolean(e.suggestionId)) ?? [];

  if (!domainId) return <p className="muted">請先在設定中啟用至少一個領域。</p>;
  if (shopping && domain) return <RecipePage domain={domain} />;

  return (
    <>
      {current === ALL_DOMAINS && <p className="muted">組合包依領域建立，目前顯示第一個領域。可在上方切換。</p>}
      {shopping && !selected && (
        <p className="muted">菜單是可以重複使用的食材組合（例如 火鍋、早餐）。到「採買」可以一次挑好幾份菜單合成一張採買清單。</p>
      )}
      <div className="card row">
        <select value={selectedId ?? ''} onChange={(e) => setSelectedId(e.target.value || undefined)} style={{ flex: 1 }}>
          <option value="">選擇{L.loadout}</option>
          {loadouts.map((l) => <option key={l.id} value={l.id}>{l.name}{l.isTemplate && !shopping ? '（範本）' : ''}</option>)}
        </select>
        <button className="primary" onClick={create}>＋ 新{L.loadout}</button>
        {selected && (
          <>
            <button onClick={renameSelected}>改名</button>
            <button onClick={removeSelected}>刪除</button>
          </>
        )}
      </div>

      {selected && weight && (
        <>
          {missingMustItems.length > 0 && (
            <div className="warn row spread" style={{ marginBottom: 12 }}>
              <span>此領域共有 <strong>{missingMustItems.length}</strong> 件必帶未加入</span>
              <button type="button" className="primary" onClick={addAllMissingMust}>
                全部加入
              </button>
            </div>
          )}

          <div className="stats">
            <div className="stat"><span className="muted">品項</span><b>{selected.entries.length}</b></div>
            {!shopping && <div className="stat"><span className="muted">即時負重</span><b>{fmtWeight(weight.total)}</b></div>}
            {weight.pendingCount > 0 && (
              <div className="stat"><span className="muted">未確認</span><b>{weight.pendingCount} 項</b></div>
            )}
          </div>
          {shopping && domain && (
            <div className="card add-food">
              <strong>新增食材到這份菜單</strong>
              <QuickAddFood domain={domain} onAdd={(it) => addItem(it.id)} />
            </div>
          )}
          {!shopping && (
          <div className="card">
            <strong>分類重量</strong>
            {/* TODO: 圓餅圖（v1 先用表格） */}
            <ul className="list">
              {weight.byCategory.map(([cat, w]) => (
                <li key={cat}><span style={{ flex: 1 }}>{cat}</span><span>{fmtWeight(w)}</span>
                  <span className="muted">{weight.total ? Math.round((w / weight.total) * 100) : 0}%</span></li>
              ))}
            </ul>
          </div>
          )}
          <div className="card">
            <strong style={{ display: 'block', marginBottom: 6 }}>{shopping ? '勾選這份菜單要買的食材' : '勾選要帶的裝備'}</strong>
            {itemGroups.map((g) => {
              const selectedRows = g.rows.filter((i) => entryQtyMap.has(i.id));
              const selectedWeight = selectedRows.reduce(
                (sum, i) => sum + (i.weightG ?? 0) * (entryQtyMap.get(i.id) ?? 1),
                0,
              );
              const missingInCat = g.rows.filter(
                (i) => priorityOf(i, domainId) === 'must' && !entryQtyMap.has(i.id),
              ).length;

              return (
                <CategorySection
                  key={g.category}
                  scope="loadout"
                  domainId={domainId}
                  category={g.category}
                  summary={
                    <span className="row" style={{ gap: 6 }}>
                      <span>已選 {selectedRows.length}／{g.rows.length} 項{shopping ? '' : ` · ${fmtWeight(selectedWeight)}`}</span>
                      {missingInCat > 0 && (
                        <span className="chip warn-chip">還有 {missingInCat} 件必帶未加入</span>
                      )}
                    </span>
                  }
                >
                  <ul className="list">
                    {g.rows.map((i) => (
                      <li key={i.id}>
                        <input
                          type="checkbox"
                          checked={entryQtyMap.has(i.id)}
                          onChange={() => toggleItem(i.id)}
                        />
                        {!shopping && (
                          <span className="row-priority">
                            <PriorityBadge
                              priority={priorityOf(i, domainId)}
                              onChange={(next) => updatePriority(i, next)}
                            />
                          </span>
                        )}
                        <span style={{ flex: 1, minWidth: 0 }}>{i.name}</span>
                        {entryQtyMap.has(i.id) && (
                          <QtyStepper value={entryQtyMap.get(i.id) ?? 1} onChange={(n) => setQty(i.id, n)} />
                        )}
                        {!shopping && <span className="muted">{i.weightG ? fmtWeight(i.weightG) : '—'}</span>}
                      </li>
                    ))}
                  </ul>
                </CategorySection>
              );
            })}
            {suggestionEntries.length > 0 && (
              <>
                <div className="muted" style={{ marginTop: 12, marginBottom: 4 }}>建議物品（尚未確認）</div>
                <ul className="list">
                  {suggestionEntries.map((entry) => {
                    const s = entry.suggestionId ? suggestionMap.get(entry.suggestionId) : undefined;
                    return (
                      <li key={entry.suggestionId} className="pending-entry">
                        <span style={{ flex: 1 }}>
                          {s?.name ?? '（已移除的建議）'}
                          {entry.qty > 1 && ` ×${entry.qty}`}
                        </span>
                        {s?.category && <span className="chip">{s.category}</span>}
                        <span className="chip">未確認</span>
                        <button
                          type="button"
                          onClick={() => entry.suggestionId && removeSuggestion(entry.suggestionId)}
                        >
                          移除
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </div>
        </>
      )}
    </>
  );
}

export function QtyStepper({
  value,
  onChange,
  min = 1,
  step = 1,
}: {
  value: number;
  onChange: (n: number) => void;
  min?: number;
  step?: number;
}) {
  return (
    <span className="qty-stepper" aria-label="數量">
      <button type="button" disabled={value <= min} onClick={() => onChange(Math.max(min, value - step))}>−</button>
      <span>×{fmtQty(value)}</span>
      <button type="button" onClick={() => onChange(value + step)}>＋</button>
    </span>
  );
}
