import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDomain } from '@/app/DomainContext';
import { ALL_DOMAINS } from '@/domains';
import { itemsRepo } from '@/db/repo';
import type { DomainConfig, Item, ItemStatus, Priority } from '@/db/types';
import { fmtMoney, fmtWeight } from '@/lib/format';
import { groupByCategory, priorityOf } from '@/lib/grouping';
import { CategorySection } from '@/components/CategorySection';
import { ItemIcon } from '@/components/ItemIcon';
import { PhotoThumb } from '@/components/PhotoThumb';
import { PriorityBadge } from '@/components/PriorityBadge';
import { iconForCategory, iconForItem } from '@/lib/itemIcon';
import { ItemForm, STATUS_LABEL } from './ItemForm';
import { SuggestionList } from './SuggestionList';
import { useItems } from './useItems';
import { WishlistSection, safeUrl } from './WishlistSection';
import { isShopping, isWishlistDomain } from '@/lib/domainKind';
import { defaultPackOf, fmtPackLabel, packsOf, unitOf } from '@/features/recipes/pack';

function sectionSummary(rows: Item[], shopping = false): string {
  if (shopping) return `${rows.length} 種`;
  const count = rows.reduce((sum, i) => sum + i.quantity, 0);
  const weight = rows.reduce((sum, i) => sum + (i.weightG ?? 0) * i.quantity, 0);
  return `${count} 件 · ${fmtWeight(weight)}`;
}

/** 1 裝備庫：領域 → 分類 → 物品 */
export function LockerPage() {
  const nav = useNavigate();
  const { current, domains, domainById } = useDomain();
  const allItems = useItems(current, { includeWishlist: true });
  const items = useMemo(() => allItems.filter((i) => i.ownership !== 'wishlist'), [allItems]);
  const wishItems = useMemo(() => allItems.filter((i) => i.ownership === 'wishlist'), [allItems]);
  const [adding, setAdding] = useState<false | 'item' | 'wishlist'>(false);
  const [converting, setConverting] = useState<Item | null>(null);
  const [status, setStatus] = useState<ItemStatus | ''>('');
  const [q, setQ] = useState('');

  const domain = current === ALL_DOMAINS ? undefined : domainById(current);
  const shopping = isShopping(domain);
  const wishlistMode = isWishlistDomain(domain);
  const shoppingIds = useMemo(() => new Set(domains.filter((d) => isShopping(d)).map((d) => d.id)), [domains]);
  const isFoodOnly = (i: Item) => i.domains.length > 0 && i.domains.every((d) => shoppingIds.has(d));

  const filtered = useMemo(
    () =>
      items.filter(
        (i) =>
          (!status || i.status === status) &&
          (!q || `${i.name} ${i.brand ?? ''} ${i.model ?? ''}`.toLowerCase().includes(q.toLowerCase())),
      ),
    [items, status, q],
  );

  // 總資產：同一件物品只算一次（物品只存一份，所以「全部」不會重複計算）
  // 食材（只屬於採買類領域的物品）不算進總資產與總重
  const totals = useMemo(
    () =>
      filtered.filter((i) => !isFoodOnly(i)).reduce(
        (acc, i) => ({
          count: acc.count + i.quantity,
          value: acc.value + (i.price ?? 0) * i.quantity,
          weight: acc.weight + (i.weightG ?? 0) * i.quantity,
          attention: acc.attention + (i.status === 'needs_repair' ? 1 : 0),
        }),
        { count: 0, value: 0, weight: 0, attention: 0 },
      ),
    [filtered, shoppingIds],
  );

  const filteredWish = useMemo(
    () =>
      wishItems.filter(
        (i) => !q || `${i.name} ${i.brand ?? ''} ${i.model ?? ''} ${i.wish?.reason ?? ''}`.toLowerCase().includes(q.toLowerCase()),
      ),
    [wishItems, q],
  );

  const wishTotals = useMemo(
    () =>
      filteredWish.reduce(
        (acc, i) => ({
          count: acc.count + i.quantity,
          expected: acc.expected + (i.wish?.expectedPrice ?? 0) * i.quantity,
          mustCount: acc.mustCount + (domain && priorityOf(i, domain.id) === 'must' ? i.quantity : 0),
        }),
        { count: 0, expected: 0, mustCount: 0 },
      ),
    [filteredWish, domain],
  );

  const wishGroups = useMemo(() => {
    if (!domain || !wishlistMode) return [];
    return groupByCategory(
      filteredWish,
      domain,
      (i) => i.category[domain.id] || '其他',
      (i) => priorityOf(i, domain.id),
      (i) => i.name,
    );
  }, [filteredWish, domain, wishlistMode]);

  const singleGroups = useMemo(() => {
    if (!domain) return [];
    return groupByCategory(
      filtered,
      domain,
      (i) => i.category[domain.id] || '其他',
      (i) => priorityOf(i, domain.id),
      (i) => i.name,
    );
  }, [filtered, domain]);

  const allDomainGroups = useMemo(() => {
    if (domain) return [];
    return domains
      .map((d) => {
        const domainItems = filtered.filter((i) => i.domains.includes(d.id));
        const groups = groupByCategory(
          domainItems,
          d,
          (i) => i.category[d.id] || '其他',
          (i) => priorityOf(i, d.id),
          (i) => i.name,
        );
        return { domain: d, groups };
      })
      .filter((entry) => entry.groups.length > 0);
  }, [domain, domains, filtered]);

  const updatePriority = (item: Item, domainId: string, next: Priority) => {
    itemsRepo.update(item.id, {
      priority: { ...item.priority, [domainId]: next },
    });
  };

  const renderGroupList = (rows: Item[], domainId: string) => (
    <ul className="list">
      {rows.map((i) => (
        <li
          key={`${domainId}-${i.id}`}
          className="clickable"
          role="button"
          tabIndex={0}
          onClick={() => nav(`/locker/item/${i.id}`)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              nav(`/locker/item/${i.id}`);
            }
          }}
        >
          {/* 重要性放在最前面，跟點進詳細頁的區域分開，避免誤按 */}
          <span className="row-priority" onKeyDown={(e) => e.stopPropagation()}>
            <PriorityBadge
              priority={priorityOf(i, domainId)}
              onChange={(next) => updatePriority(i, domainId, next)}
            />
          </span>
          {i.photoIds[0] ? (
            <PhotoThumb photoId={i.photoIds[0]} />
          ) : (
            <div className="thumb item-icon-thumb">
              <ItemIcon src={iconForItem(i, domainId)} size={28} />
            </div>
          )}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div>
              {i.name} {i.quantity > 1 && <span className="muted">×{i.quantity}</span>}
            </div>
            {(() => {
              if (!isShopping(domainById(domainId))) return null;
              const packs = packsOf(i);
              const def = defaultPackOf(i);
              if (!def) return null;
              const label = fmtPackLabel(def, unitOf(i, domainId));
              const extra = packs.length > 1 ? ` · 另 ${packs.length - 1} 種包裝` : '';
              return (
                <div className="muted" style={{ fontSize: '.8rem', marginTop: 2 }}>
                  {label}{extra}
                </div>
              );
            })()}
            <div className="row" style={{ gap: 4, marginTop: 2 }}>
              {i.domains
                .filter((d) => d !== domainId)
                .map((d) => (
                  <span key={d} className="chip">
                    {domainById(d)?.icon} {i.category[d]}
                  </span>
                ))}
              {i.status !== 'ok' && <span className="chip">{STATUS_LABEL[i.status]}</span>}
            </div>
          </div>
          <div className="muted">{i.weightG ? fmtWeight(i.weightG) : ''}</div>
        </li>
      ))}
    </ul>
  );

  const renderWishGroupList = (rows: Item[], domainId: string) => (
    <ul className="list">
      {rows.map((i) => {
        const href = safeUrl(i.wish?.url);
        return (
          <li key={`${domainId}-wish-${i.id}`} className="wish-row">
            <span className="row-priority" onKeyDown={(e) => e.stopPropagation()}>
              <PriorityBadge
                priority={priorityOf(i, domainId)}
                onChange={(next) => updatePriority(i, domainId, next)}
              />
            </span>
            <div
              className="clickable"
              role="button"
              tabIndex={0}
              style={{ flex: 1, minWidth: 0, cursor: 'pointer' }}
              onClick={() => nav(`/locker/item/${i.id}`)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  nav(`/locker/item/${i.id}`);
                }
              }}
            >
              <div>
                {i.name} {i.quantity > 1 && <span className="muted">×{i.quantity}</span>}
              </div>
              <div className="row" style={{ gap: 4, marginTop: 2 }}>
                {i.domains
                  .filter((d) => d !== domainId)
                  .map((d) => (
                    <span key={d} className="chip">{domainById(d)?.icon} {i.category[d]}</span>
                  ))}
                {i.wish?.expectedPrice !== undefined && (
                  <span className="chip">預計 {fmtMoney(i.wish.expectedPrice)}</span>
                )}
              </div>
              {i.wish?.reason && <div className="muted" style={{ marginTop: 2 }}>💬 {i.wish.reason}</div>}
            </div>
            <div className="row" style={{ gap: 4 }}>
              {href && (
                <a className="btn-like" href={href} target="_blank" rel="noopener noreferrer">連結</a>
              )}
              <button type="button" className="primary" onClick={() => setConverting(i)}>已購入</button>
              <button
                type="button"
                title="不考慮了"
                onClick={async () => {
                  if (confirm(`不考慮「${i.name}」了？會從清單移除。`)) await itemsRepo.removeEverywhere(i.id);
                }}
              >
                ✕
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );

  const renderDomainGroups = (d: DomainConfig, groups: { category: string; rows: Item[] }[], withJumpIds: boolean) =>
    groups.map((g) => (
      <CategorySection
        key={`${d.id}-${g.category}`}
        id={withJumpIds ? `locker-cat-${d.id}-${g.category}` : undefined}
        scope="locker"
        domainId={d.id}
        category={g.category}
        iconSrc={iconForCategory(g.category)}
        summary={sectionSummary(g.rows, isShopping(d))}
      >
        {renderGroupList(g.rows, d.id)}
      </CategorySection>
    ));

  return (
    <>
      {wishlistMode ? (
        <div className="stats">
          <div className="stat"><span className="muted">件數</span><b>{wishTotals.count}</b></div>
          <div className="stat"><span className="muted">預估總花費</span><b>{fmtMoney(wishTotals.expected)}</b></div>
          <div className="stat"><span className="muted">很想買</span><b>{wishTotals.mustCount}</b></div>
        </div>
      ) : shopping ? (
        <div className="stats">
          <div className="stat"><span className="muted">常買食材</span><b>{filtered.length} 種</b></div>
          <div className="stat"><span className="muted">分類</span><b>{singleGroups.length}</b></div>
        </div>
      ) : (
        <div className="stats">
          <div className="stat"><span className="muted">件數</span><b>{totals.count}</b></div>
          <div className="stat"><span className="muted">總資產</span><b>{fmtMoney(totals.value)}</b></div>
          <div className="stat"><span className="muted">總重</span><b>{fmtWeight(totals.weight)}</b></div>
          <div className="stat"><span className="muted">待修</span><b>{totals.attention}</b></div>
        </div>
      )}

      {converting && (
        <ItemForm key={`convert-${converting.id}`} item={converting} convert onDone={() => setConverting(null)} />
      )}

      {adding ? (
        <ItemForm key={adding} wishlist={adding === 'wishlist' || wishlistMode} onDone={() => setAdding(false)} />
      ) : wishlistMode ? (
        <div className="row" style={{ marginBottom: 12 }}>
          <button className="primary" onClick={() => setAdding('wishlist')}>＋ 新增想買的東西</button>
        </div>
      ) : (
        <div className="row" style={{ marginBottom: 12 }}>
          <button className="primary" onClick={() => setAdding('item')}>＋ 新增{shopping ? '食材' : '裝備'}</button>
          {!shopping && <button onClick={() => setAdding('wishlist')}>🛍 考慮購入</button>}
        </div>
      )}

      <div className="card">
        <div className="row">
          <input
            placeholder={wishlistMode ? '搜尋想買的東西' : shopping ? '搜尋食材' : '搜尋名稱、品牌、型號'}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            style={{ flex: 1 }}
          />
          {!shopping && !wishlistMode && (
            <select value={status} onChange={(e) => setStatus(e.target.value as ItemStatus | '')}>
              <option value="">全部狀態</option>
              {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          )}
        </div>

        {domain && (wishlistMode ? wishGroups : singleGroups).length > 0 && (
          <div className="cat-jump-bar" aria-label="分類快速跳轉">
            {(wishlistMode ? wishGroups : singleGroups).map((g) => (
              <button
                key={g.category}
                type="button"
                className="chip cat-jump-chip"
                onClick={() => {
                  document
                    .getElementById(`locker-cat-${domain.id}-${g.category}`)
                    ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
              >
                {g.category}
              </button>
            ))}
          </div>
        )}
      </div>

      {domain && <SuggestionList domainId={domain.id} />}

      {wishlistMode && domain ? (
        <>
          {wishGroups.length === 0 && filtered.length === 0 ? (
            <div className="card">
              <p className="muted">還沒有想買的東西，按「新增想買的東西」開始。</p>
            </div>
          ) : wishGroups.length > 0 ? (
            <div className="card">
              {wishGroups.map((g) => {
                const count = g.rows.reduce((sum, i) => sum + i.quantity, 0);
                const subtotal = g.rows.reduce((sum, i) => sum + (i.wish?.expectedPrice ?? 0) * i.quantity, 0);
                const summary = subtotal > 0 ? `${count} 件 · 預計 ${fmtMoney(subtotal)}` : `${count} 件`;
                return (
                  <CategorySection
                    key={`${domain.id}-wish-${g.category}`}
                    id={`locker-cat-${domain.id}-${g.category}`}
                    scope="locker"
                    domainId={domain.id}
                    category={g.category}
                    iconSrc={iconForCategory(g.category)}
                    summary={summary}
                  >
                    {renderWishGroupList(g.rows, domain.id)}
                  </CategorySection>
                );
              })}
            </div>
          ) : null}

          {filtered.length > 0 && (
            <div className="card">
              <div className="domain-group-header" style={{ borderLeftColor: domain.color }}>
                <strong>已擁有的物品</strong>
              </div>
              {renderDomainGroups(domain, singleGroups, false)}
            </div>
          )}
        </>
      ) : (
        <>
          {!shopping && <WishlistSection items={filteredWish} />}

          {filtered.length === 0 ? (
            <div className="card">
              <p className="muted">{shopping ? '還沒有食材，按「新增食材」開始。' : '還沒有裝備，按「新增裝備」開始。'}</p>
            </div>
          ) : domain ? (
            <div className="card">
              {renderDomainGroups(domain, singleGroups, true)}
            </div>
          ) : (
            allDomainGroups.map(({ domain: d, groups }) => (
              <div key={d.id} className="card">
                <div className="domain-group-header" style={{ borderLeftColor: d.color }}>
                  <strong>{d.icon} {d.name}</strong>
                </div>
                {renderDomainGroups(d, groups, false)}
              </div>
            ))
          )}
        </>
      )}
    </>
  );
}
