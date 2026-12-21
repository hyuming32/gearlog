import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { itemsRepo } from '@/db/repo';
import type { Item } from '@/db/types';
import { useDomain } from '@/app/DomainContext';
import { fmtMoney } from '@/lib/format';
import { PRIORITY_META, priorityOf } from '@/lib/grouping';
import { ItemForm } from './ItemForm';

/** 只接受 http(s) 連結，避免 javascript: 之類的網址 */
export function safeUrl(url?: string): string | undefined {
  if (!url) return undefined;
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : undefined;
  } catch {
    return undefined;
  }
}

/** 裝備庫裡的「考慮購入」：還沒買、正在評估的裝備。買了按「已購入」直接轉成正式裝備 */
export function WishlistSection({ items }: { items: Item[] }) {
  const nav = useNavigate();
  const { domainById } = useDomain();
  const [expanded, setExpanded] = useState(true);
  const [converting, setConverting] = useState<Item | null>(null);

  if (items.length === 0 && !converting) return null;

  // 依「必帶（很想買）→ 一般 → 備選」排序，同級依名稱
  const rank = (i: Item) => Math.min(...i.domains.map((d) => PRIORITY_META[priorityOf(i, d)].weight), 9);
  const sorted = [...items].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'zh-Hant'));
  const totalExpected = items.reduce((sum, i) => sum + (i.wish?.expectedPrice ?? 0) * i.quantity, 0);

  return (
    <>
      {converting && (
        <ItemForm key={`convert-${converting.id}`} item={converting} convert onDone={() => setConverting(null)} />
      )}
      <div className="card wish-card">
        <div className="row spread">
          <button type="button" className="collapse-btn" onClick={() => setExpanded((v) => !v)}>
            <span>{expanded ? '▾' : '▸'}</span>
            <strong>🛍 考慮購入（{items.length}）</strong>
          </button>
          {totalExpected > 0 && <span className="muted">預計 {fmtMoney(totalExpected)}・不算進總資產</span>}
        </div>
        {expanded && (
          <ul className="list">
            {sorted.map((i) => {
              const href = safeUrl(i.wish?.url);
              const p = PRIORITY_META[i.domains.length ? priorityOf(i, i.domains[0]) : 'normal'];
              return (
                <li key={i.id} className="wish-row">
                  <div
                    className="clickable"
                    role="button"
                    tabIndex={0}
                    style={{ flex: 1, minWidth: 0, cursor: 'pointer' }}
                    onClick={() => nav(`/locker/item/${i.id}`)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') nav(`/locker/item/${i.id}`);
                    }}
                  >
                    <div>
                      {p.icon} {i.name} {i.quantity > 1 && <span className="muted">×{i.quantity}</span>}
                    </div>
                    <div className="row" style={{ gap: 4, marginTop: 2 }}>
                      {i.domains.map((d) => (
                        <span key={d} className="chip">{domainById(d)?.icon} {i.category[d]}</span>
                      ))}
                      {i.wish?.expectedPrice !== undefined && <span className="chip">預計 {fmtMoney(i.wish.expectedPrice)}</span>}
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
        )}
      </div>
    </>
  );
}
