import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/db';
import { itemsRepo } from '@/db/repo';
import type { FieldDef, FieldValue, LevelLight, Photo } from '@/db/types';
import { useDomain } from '@/app/DomainContext';
import { fmtMoney, fmtWeight } from '@/lib/format';
import { priorityOf } from '@/lib/grouping';
import { LEVELS, LevelDot } from '@/components/LevelDot';
import { ItemIcon } from '@/components/ItemIcon';
import { PriorityBadge } from '@/components/PriorityBadge';
import { iconForItem } from '@/lib/itemIcon';
import { ItemForm, STATUS_LABEL } from './ItemForm';
import { safeUrl } from './WishlistSection';
import { isShopping, todayStr } from '@/lib/domainKind';
import { defaultPackOf, fmtPackLabel, fmtUnitPrice, packsOf, unitOf } from '@/features/recipes/pack';
import { fmtQty } from '@/features/recipes/recipe';
import { expiredLots, expiringSoon, lotExpiryStatus, sortLotsFifo, stockOf } from '@/features/stock/stock';

function hasFieldValue(v: FieldValue | undefined, type: FieldDef['type']): boolean {
  if (v === undefined || v === null) return false;
  if (type === 'boolean') return typeof v === 'boolean';
  return v !== '';
}

function BlobImage({ blob, className, alt }: { blob: Blob; className?: string; alt: string }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url ? <img className={className} src={url} alt={alt} /> : null;
}

/** 裝備詳細頁（檢視模式、照片大圖、編輯模式、刪除） */
export function ItemDetailPage() {
  const { id } = useParams<{ id: string }>();
  const nav = useNavigate();
  const { domainById, setCurrent } = useDomain();

  const item = useLiveQuery(async () => (id ? (await db.items.get(id)) ?? null : null), [id]);
  const photoKey = item?.photoIds.join(',') ?? '';
  const photos =
    useLiveQuery(async () => {
      if (!item || item.photoIds.length === 0) return [];
      const list = await db.photos.bulkGet(item.photoIds);
      return list.filter((p): p is Photo => Boolean(p && !p.deleted));
    }, [item?.id, photoKey]) ?? [];

  const loadouts =
    useLiveQuery(async () => {
      if (!item) return [];
      return db.loadouts
        .filter((l) => !l.deleted && l.entries.some((e) => e.itemId === item.id))
        .toArray();
    }, [item?.id]) ?? [];

  const [editing, setEditing] = useState(false);
  const [converting, setConverting] = useState(false);
  const [activePhoto, setActivePhoto] = useState<Photo | null>(null);

  if (item === undefined) {
    return <div className="card muted">載入中…</div>;
  }

  if (item === null || item.deleted) {
    return (
      <div className="card">
        <p>找不到這件裝備</p>
        <button type="button" onClick={() => nav('/locker')}>
          ← 返回裝備庫
        </button>
      </div>
    );
  }

  if (editing) {
    return <ItemForm key={item.id} item={item} onDone={() => setEditing(false)} />;
  }
  if (converting) {
    return <ItemForm key={`convert-${item.id}`} item={item} convert onDone={() => setConverting(false)} />;
  }

  const isWish = item.ownership === 'wishlist';
  const isFood = item.domains.length > 0 && item.domains.every((d) => isShopping(domainById(d)));
  const noun = isFood ? '食材' : '裝備';
  const wishHref = safeUrl(item.wish?.url);
  const measureUnit = item.domains[0] ? unitOf(item, item.domains[0]) : '';
  const itemPacks = isFood ? packsOf(item) : [];
  const defaultPack = isFood ? defaultPackOf(item) : undefined;

  const handleDelete = async () => {
    if (!confirm(`確定要刪除「${item.name}」？所有${isFood ? '菜單' : '組合包'}中的此${noun}也會一併移除。`)) return;
    await itemsRepo.removeEverywhere(item.id);
    nav('/locker', { replace: true });
  };

  const priceText =
    item.price !== undefined
      ? `單價 ${fmtMoney(item.price)} / 小計 ${fmtMoney(item.price * item.quantity)}`
      : '—';

  const weightText =
    item.weightG !== undefined
      ? item.quantity > 1
        ? `${fmtWeight(item.weightG)}（總計 ${fmtWeight(item.weightG * item.quantity)}）`
        : fmtWeight(item.weightG)
      : '—';

  return (
    <>
      <div className="row spread" style={{ marginBottom: 12 }}>
        <button type="button" onClick={() => nav('/locker')}>
          ← 返回{isFood ? '食材庫' : '裝備庫'}
        </button>
        <div className="row">
          {isWish && (
            <button type="button" className="primary" onClick={() => setConverting(true)}>
              已購入，轉成裝備
            </button>
          )}
          <button type="button" className={isWish ? '' : 'primary'} onClick={() => setEditing(true)}>
            編輯
          </button>
        </div>
      </div>

      {item.wish && (
        <div className="card wish-banner">
          <strong style={{ display: 'block', marginBottom: 6 }}>
            {isWish ? '🛍 考慮購入中（不算進總資產，也不會出現在組合包）' : '🛍 購入前的評估'}
          </strong>
          <dl className="detail-grid">
            <dt>想買原因</dt>
            <dd style={{ whiteSpace: 'pre-wrap' }}>{item.wish.reason || '—'}</dd>
            <dt>預計價格</dt>
            <dd>{item.wish.expectedPrice !== undefined ? fmtMoney(item.wish.expectedPrice) : '—'}</dd>
            <dt>參考連結</dt>
            <dd>{wishHref ? <a href={wishHref} target="_blank" rel="noopener noreferrer">{wishHref}</a> : '—'}</dd>
            <dt>開始考慮</dt>
            <dd>{item.wish.addedAt || '—'}</dd>
          </dl>
        </div>
      )}

      {photos.length > 0 && (
        <div className="card">
          <div className="photo-strip">
            {photos.map((p, idx) => (
              <button
                key={p.id}
                type="button"
                className="photo-strip-btn"
                onClick={() => setActivePhoto(p)}
                aria-label={`檢視第 ${idx + 1} 張照片`}
              >
                <BlobImage blob={p.thumb} className="photo-strip-thumb" alt={item.name} />
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="card">
        <div className="row spread" style={{ marginBottom: 10 }}>
          <div className="row" style={{ gap: 8, minWidth: 0, flex: 1 }}>
            <ItemIcon src={iconForItem(item, item.domains[0] ?? '')} size={32} />
            <h2 style={{ margin: 0, fontSize: '1.2rem' }}>{item.name}</h2>
          </div>
          <span className="chip">{isWish ? '考慮購入' : isFood ? '食材' : STATUS_LABEL[item.status]}</span>
        </div>

        <dl className="detail-grid">
          <dt>品牌</dt>
          <dd>{item.brand || '—'}</dd>
          <dt>型號</dt>
          <dd>{item.model || '—'}</dd>
          <dt>狀態</dt>
          <dd>{STATUS_LABEL[item.status]}</dd>
          <dt>數量</dt>
          <dd>{item.quantity}</dd>
          {isFood && itemPacks.length > 0 && (
            <>
              <dt>購買包裝</dt>
              <dd>
                <div className="form" style={{ gap: 6 }}>
                  {itemPacks.map((p) => {
                    const isDef = defaultPack?.id === p.id;
                    const unitPrice = fmtUnitPrice(p, measureUnit);
                    const meta = [
                      p.store,
                      p.price !== undefined ? fmtMoney(p.price) : undefined,
                      unitPrice,
                    ].filter(Boolean);
                    return (
                      <div key={p.id}>
                        <div className="row" style={{ gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                          <span>{fmtPackLabel(p, measureUnit)}</span>
                          {isDef && <span className="chip">預設</span>}
                        </div>
                        {meta.length > 0 && (
                          <div className="muted" style={{ fontSize: '.85rem' }}>
                            {meta.join(' · ')}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </dd>
            </>
          )}
          <dt>重量</dt>
          <dd>{weightText}</dd>
          <dt>價格</dt>
          <dd>{priceText}</dd>
          <dt>購買日期</dt>
          <dd>{item.purchasedAt || '—'}</dd>
          <dt>備註</dt>
          <dd style={{ whiteSpace: 'pre-wrap' }}>{item.notes || '—'}</dd>
        </dl>
      </div>

      {item.domains.map((dId) => {
        const domain = domainById(dId);
        const cat = item.category[dId];
        const visibleFields = domain
          ? domain.fields.filter(
              (f) =>
                (!f.categories || (cat && f.categories.includes(cat))) &&
                hasFieldValue(item.fields[f.key], f.type),
            )
          : [];

        return (
          <div
            key={dId}
            className="card"
            style={domain ? { borderLeft: `4px solid ${domain.color}` } : undefined}
          >
            <div className="row spread" style={{ marginBottom: 8 }}>
              <strong>{domain ? `${domain.icon} ${domain.name}` : dId}</strong>
              <div className="row" style={{ gap: 6 }}>
                <PriorityBadge priority={priorityOf(item, dId)} />
                <span className="chip">{cat || '未分類'}</span>
              </div>
            </div>
            {visibleFields.length === 0 ? (
              <div className="muted">無專屬欄位資料</div>
            ) : (
              <dl className="detail-grid">
                {visibleFields.map((f) => {
                  const v = item.fields[f.key];
                  return (
                    <div key={f.key} className="detail-pair">
                      <dt>{f.label}</dt>
                      <dd>
                        {f.type === 'level' ? (
                          <span className="row" style={{ gap: 6 }}>
                            <LevelDot level={v as LevelLight} />
                            <span>{LEVELS.find((l) => l.value === v)?.label ?? String(v)}</span>
                          </span>
                        ) : f.type === 'boolean' ? (
                          v ? '是' : '否'
                        ) : (
                          `${v}${f.unit ? ` ${f.unit}` : ''}`
                        )}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            )}
          </div>
        );
      })}

      {isFood && (
        <div className="card">
          <div className="row spread" style={{ marginBottom: 8 }}>
            <strong>🧊 冰箱庫存</strong>
            <button type="button" onClick={() => nav('/stock')}>
              前往冰箱頁 →
            </button>
          </div>
          {(() => {
            const today = todayStr();
            const total = stockOf(item);
            const activeLots = sortLotsFifo((item.stockLots ?? []).filter((l) => l.qty > 0));
            const soon = expiringSoon(item, 3, today);
            const expired = expiredLots(item, today);
            if (activeLots.length === 0) {
              return <div className="muted">目前沒有庫存批次</div>;
            }
            return (
              <div className="form" style={{ gap: 6 }}>
                <div className="row" style={{ gap: 6 }}>
                  <strong>
                    {fmtQty(total)}
                    {measureUnit ? ` ${measureUnit}` : ''}
                  </strong>
                  <span className="muted">· {activeLots.length} 批</span>
                  {soon.length > 0 && <span className="chip stock-soon-chip">快到期 {soon.length} 批</span>}
                  {soon.length === 0 && expired.length > 0 && (
                    <span className="chip stock-expired-chip">已過期 {expired.length} 批</span>
                  )}
                </div>
                <ul className="list">
                  {activeLots.map((lot) => {
                    const status = lotExpiryStatus(lot, 3, today);
                    return (
                      <li key={lot.id} className="row spread">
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
                          {fmtQty(lot.qty)}
                          {measureUnit ? ` ${measureUnit}` : ''}
                        </strong>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })()}
        </div>
      )}

      <div className="card">
        <div className="row spread" style={{ marginBottom: 8 }}>
          <strong>出現在{isFood ? '菜單' : '組合包'}</strong>
          {isFood && (
            <button
              type="button"
              className="chip recipe-chip-link"
              onClick={() => {
                if (item.domains[0]) setCurrent(item.domains[0]);
                nav(`/loadouts?ingredient=${encodeURIComponent(item.name)}`);
              }}
            >
              用這個食材的食譜（{loadouts.length}）
            </button>
          )}
        </div>
        {loadouts.length === 0 ? (
          <div className="muted">尚未加入任何{isFood ? '菜單' : '組合包'}</div>
        ) : (
          <div className="row">
            {loadouts.map((l) => (
              <span key={l.id} className="chip">
                {l.name}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="card danger-zone">
        <button type="button" className="danger" onClick={handleDelete}>
          {isWish ? '不考慮了，刪除' : `刪除這件${noun}`}
        </button>
      </div>

      {activePhoto && (
        <div
          className="lightbox"
          role="dialog"
          aria-modal="true"
          onClick={() => setActivePhoto(null)}
        >
          <div className="lightbox-inner" onClick={(e) => e.stopPropagation()}>
            <BlobImage
              blob={activePhoto.original ?? activePhoto.thumb}
              className="lightbox-img"
              alt={item.name}
            />
            {!activePhoto.original && (
              <div className="lightbox-note">原圖只存在拍照的裝置</div>
            )}
            <button type="button" onClick={() => setActivePhoto(null)}>
              關閉
            </button>
          </div>
        </div>
      )}
    </>
  );
}
