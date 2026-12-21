import { useEffect, useMemo, useRef, useState } from 'react';
import { useBlocker } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/db';
import { itemsRepo } from '@/db/repo';
import type { DomainConfig, FieldValue, Item, ItemStatus, Ownership, PackOption, Photo, Priority, WishInfo } from '@/db/types';
import { defaultPackOf, packsOf } from '@/features/recipes/pack';
import { isShopping, isWishlistDomain, todayStr } from '@/lib/domainKind';
import { PRIORITY_META, PRIORITY_ORDER } from '@/lib/grouping';
import { useDomain } from '@/app/DomainContext';
import { ALL_DOMAINS } from '@/domains';
import { findSimilar } from './duplicate';
import { makeThumbnail } from '@/sync/thumbnail';
import { newId, nowIso } from '@/lib/id';
import { LEVELS } from '@/components/LevelDot';
import { PhotoThumb } from '@/components/PhotoThumb';

interface PackDraft {
  id: string;
  unit: string;
  size: string;
  brand: string;
  label: string;
  store: string;
  price: string;
}

function seedPackDrafts(seed?: Pick<Item, 'pack' | 'packs' | 'defaultPackId'>): {
  drafts: PackDraft[];
  defaultId: string;
} {
  const existing = packsOf(seed);
  if (existing.length === 0) return { drafts: [], defaultId: '' };
  const def = defaultPackOf(seed);
  let defaultId = '';
  const drafts = existing.map((p) => {
    const id = p.id === 'legacy' ? newId() : p.id;
    if (def && p.id === def.id) defaultId = id;
    return {
      id,
      unit: p.unit,
      size: String(p.size),
      brand: p.brand ?? '',
      label: p.label ?? '',
      store: p.store ?? '',
      price: p.price !== undefined ? String(p.price) : '',
    };
  });
  return { drafts, defaultId: defaultId || drafts[0].id };
}

export const STATUS_LABEL: Record<ItemStatus, string> = {
  ok: '正常',
  needs_repair: '待修',
  lent: '借出',
  retired: '退役',
};

interface Props {
  onDone: () => void;
  item?: Item;
  initial?: Partial<
    Pick<
      Item,
      | 'name'
      | 'brand'
      | 'model'
      | 'domains'
      | 'category'
      | 'priority'
      | 'weightG'
      | 'price'
      | 'purchasedAt'
      | 'quantity'
      | 'status'
      | 'pack'
      | 'packs'
      | 'defaultPackId'
      | 'fields'
      | 'notes'
    >
  >;
  onSaved?: (item: Item) => void | Promise<void>;
  /** 新增「考慮購入」 */
  wishlist?: boolean;
  /** 考慮購入 → 已購入：開啟後直接轉成正式裝備 */
  convert?: boolean;
}

/** 新增／編輯裝備表單。依勾選的領域與分類顯示專屬欄位。 */
export function ItemForm({ onDone, item, initial, onSaved, wishlist, convert }: Props) {
  const isEdit = Boolean(item);
  const seed = item ?? initial;
  const { current, domains: allDomains } = useDomain();
  const currentDomainObj = current === ALL_DOMAINS ? undefined : allDomains.find((d) => d.id === current);
  const defaultWish = Boolean(wishlist) || (!isEdit && !convert && isWishlistDomain(currentDomainObj));
  const ownership: Ownership = convert ? 'owned' : (item?.ownership ?? (defaultWish ? 'wishlist' : 'owned'));
  const isWish = ownership === 'wishlist';
  // 考慮購入只用在裝備（含「想買還沒買」領域），採買類領域（食材）不需要
  const domains = isWish ? allDomains.filter((d) => !isShopping(d)) : allDomains;
  // 「已購入」且原本屬於「想買還沒買」領域時，預設移除該領域並要求至少選一個其他非採買領域
  const hadWishlistDomain = Boolean(
    convert && item?.domains.some((id) => isWishlistDomain(allDomains.find((d) => d.id === id))),
  );
  const otherGearDomains = allDomains.filter((d) => !isShopping(d) && !isWishlistDomain(d));
  const mustPickOtherDomain = hadWishlistDomain && otherGearDomains.length > 0;
  const allItems = useLiveQuery(() => (isEdit ? [] : db.items.toArray()), [isEdit]) ?? [];

  const [name, setName] = useState(seed?.name ?? '');
  const [brand, setBrand] = useState(seed?.brand ?? '');
  const [model, setModel] = useState(seed?.model ?? '');
  const [selDomains, setSelDomains] = useState<string[]>(() => {
    if (convert && hadWishlistDomain && otherGearDomains.length > 0) {
      return (seed?.domains ?? []).filter(
        (id) => !isWishlistDomain(allDomains.find((d) => d.id === id)),
      );
    }
    return seed?.domains ?? (current === ALL_DOMAINS || !domains.some((d) => d.id === current) ? [] : [current]);
  });
  const [category, setCategory] = useState<Record<string, string>>(seed?.category ?? {});
  const [priority, setPriority] = useState<Record<string, Priority>>(seed?.priority ?? {});
  const [weightG, setWeightG] = useState(seed?.weightG !== undefined ? String(seed.weightG) : '');
  const [price, setPrice] = useState(
    seed?.price !== undefined
      ? String(seed.price)
      : convert && item?.wish?.expectedPrice !== undefined
        ? String(item.wish.expectedPrice)
        : '',
  );
  const [purchasedAt, setPurchasedAt] = useState(seed?.purchasedAt ?? (convert ? todayStr() : ''));
  const [wishReason, setWishReason] = useState(item?.wish?.reason ?? '');
  const [wishUrl, setWishUrl] = useState(item?.wish?.url ?? '');
  const [wishPrice, setWishPrice] = useState(
    item?.wish?.expectedPrice !== undefined ? String(item.wish.expectedPrice) : '',
  );
  const [quantity, setQuantity] = useState(seed?.quantity !== undefined ? String(seed.quantity) : '1');
  const [status, setStatus] = useState<ItemStatus>(seed?.status ?? 'ok');
  const initialPacks = useMemo(() => seedPackDrafts(seed), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [packDrafts, setPackDrafts] = useState<PackDraft[]>(initialPacks.drafts);
  const [defaultPackId, setDefaultPackId] = useState<string>(initialPacks.defaultId);
  const [fields, setFields] = useState<Record<string, FieldValue>>(seed?.fields ?? {});
  const [notes, setNotes] = useState(seed?.notes ?? '');
  const [existingPhotoIds, setExistingPhotoIds] = useState<string[]>(item?.photoIds ?? []);
  const [removedPhotoIds, setRemovedPhotoIds] = useState<string[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);

  // ---- 未儲存提醒：跟打開表單時比對，有改過才提醒 ----
  const snapshot = JSON.stringify([
    name, brand, model, selDomains, category, priority, weightG, price, purchasedAt, quantity,
    status, packDrafts, defaultPackId, fields, notes, wishReason, wishUrl, wishPrice, existingPhotoIds, removedPhotoIds, files.length,
  ]);
  const initialSnapshot = useRef(snapshot);
  const leavingOk = useRef(false); // 儲存或確認離開後就不再擋
  const dirty = snapshot !== initialSnapshot.current;
  const LEAVE_MSG = '還沒儲存，離開的話剛剛填的資料會不見。確定要離開嗎？';

  // 換頁（下方分頁、返回）時擋下來問一次
  const blocker = useBlocker(() => dirty && !leavingOk.current);
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    if (confirm(LEAVE_MSG)) {
      leavingOk.current = true;
      blocker.proceed();
    } else {
      blocker.reset();
    }
  }, [blocker]);

  // 關分頁、重新整理時由瀏覽器跳提醒
  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      if (leavingOk.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  const cancel = () => {
    if (dirty && !confirm(LEAVE_MSG)) return;
    leavingOk.current = true;
    onDone();
  };

  const similar = useMemo(
    () => (isEdit ? [] : findSimilar(allItems, name, model)),
    [isEdit, allItems, name, model],
  );
  const activeDomains = domains.filter((d) => selDomains.includes(d.id));
  // 只勾了採買類領域 → 這是食材，隱藏重量、狀態、購買日期
  const isFood = activeDomains.length > 0 && activeDomains.every((d) => isShopping(d));
  const hasOtherGearDomain = selDomains.some((id) => {
    const d = allDomains.find((x) => x.id === id);
    return Boolean(d && !isShopping(d) && !isWishlistDomain(d));
  });
  const convertDomainInvalid = mustPickOtherDomain && !hasOtherGearDomain;
  const noun = isFood ? '食材' : '裝備';
  const title = convert
    ? `已購入：轉成${noun}`
    : isWish
      ? isEdit ? '編輯考慮購入' : '新增考慮購入'
      : `${isEdit ? '編輯' : '新增'}${noun}`;

  const toggleDomain = (id: string) => {
    setSelDomains((s) => {
      if (s.includes(id)) {
        // 取消勾選時一併移除該領域的分類與重要性，專屬欄位值保留在 fields 不刪除
        setCategory((c) => {
          const next = { ...c };
          delete next[id];
          return next;
        });
        setPriority((p) => {
          const next = { ...p };
          delete next[id];
          return next;
        });
        return s.filter((x) => x !== id);
      }
      return [...s, id];
    });
  };

  const setAsCover = (pid: string) => {
    setExistingPhotoIds((ids) => [pid, ...ids.filter((id) => id !== pid)]);
  };

  const removeExistingPhoto = (pid: string) => {
    setExistingPhotoIds((ids) => ids.filter((id) => id !== pid));
    setRemovedPhotoIds((ids) => (ids.includes(pid) ? ids : [...ids, pid]));
  };

  /** 「把現有的加入這個領域」：不新增，只在現有物品加上領域標籤 */
  const addDomainToExisting = async (it: Item) => {
    if (current === ALL_DOMAINS) return;
    await itemsRepo.update(it.id, { domains: Array.from(new Set([...it.domains, current])) });
    await onSaved?.(it);
    onDone();
  };

  const save = async () => {
    if (!name.trim() || selDomains.length === 0 || convertDomainInvalid) return;
    setSaving(true);
    leavingOk.current = true;
    try {
      const targetId = item?.id ?? newId();
      const newPhotoIds: string[] = [];
      const newPhotos: Photo[] = [];
      for (const f of files) {
        const { thumb, width, height } = await makeThumbnail(f);
        const pid = newId();
        newPhotoIds.push(pid);
        newPhotos.push({
          id: pid,
          ownerType: 'item',
          ownerId: targetId,
          original: f,
          thumb,
          width,
          height,
          createdAt: nowIso(),
          dirty: 1,
        });
      }

      const nextCategory = Object.fromEntries(selDomains.map((d) => [d, category[d] || '其他']));
      const nextPriority = Object.fromEntries(selDomains.map((d) => [d, priority[d] ?? 'normal']));
      const wish: WishInfo | undefined =
        isWish || item?.wish
          ? {
              reason: wishReason.trim() || undefined,
              url: wishUrl.trim() || undefined,
              expectedPrice: wishPrice !== '' ? Number(wishPrice) : undefined,
              addedAt: item?.wish?.addedAt ?? todayStr(),
            }
          : undefined;
      const packs: PackOption[] = isFood
        ? packDrafts.flatMap((d) => {
            const unit = d.unit.trim();
            const size = d.size.trim() !== '' ? Number(d.size) : NaN;
            if (!unit || !Number.isFinite(size) || size <= 0) return [];
            const priceNum = d.price.trim() !== '' ? Number(d.price) : NaN;
            return [
              {
                id: d.id || newId(),
                size,
                unit,
                ...(d.brand.trim() ? { brand: d.brand.trim() } : {}),
                ...(d.label.trim() ? { label: d.label.trim() } : {}),
                ...(d.store.trim() ? { store: d.store.trim() } : {}),
                ...(Number.isFinite(priceNum) && priceNum > 0 ? { price: priceNum } : {}),
              },
            ];
          })
        : [];
      const nextDefaultPackId =
        packs.length > 0
          ? packs.some((p) => p.id === defaultPackId)
            ? defaultPackId
            : packs[0].id
          : undefined;
      const basePatch = {
        ownership: isWish ? ('wishlist' as const) : undefined,
        wish,
        name: name.trim(),
        brand: brand.trim() || undefined,
        model: model.trim() || undefined,
        domains: selDomains,
        category: nextCategory,
        priority: nextPriority,
        weightG: weightG !== '' ? Number(weightG) : undefined,
        price: isWish ? undefined : price !== '' ? Number(price) : undefined,
        purchasedAt: isWish ? undefined : purchasedAt || undefined,
        quantity: Number(quantity) || 1,
        status: isWish ? ('ok' as const) : status,
        ...(isFood
          ? {
              pack: undefined,
              packs: packs.length > 0 ? packs : undefined,
              defaultPackId: nextDefaultPackId,
            }
          : {}),
        fields,
        notes: notes.trim() || undefined,
      };

      let savedItem: Item | undefined;
      await db.transaction('rw', db.items, db.photos, async () => {
        if (item) {
          for (const pid of removedPhotoIds) {
            const p = await db.photos.get(pid);
            if (p) await db.photos.put({ ...p, deleted: true, dirty: 1 });
          }
          if (newPhotos.length > 0) {
            await db.photos.bulkAdd(newPhotos);
          }
          await itemsRepo.update(item.id, {
            ...basePatch,
            photoIds: [...existingPhotoIds, ...newPhotoIds],
          });
          savedItem = await db.items.get(item.id);
        } else {
          const created = await itemsRepo.add({
            ...basePatch,
            photoIds: newPhotoIds,
          });
          // repo 產生的 id 與照片 ownerId 對齊
          if (newPhotos.length > 0) {
            await db.photos.bulkAdd(newPhotos.map((p) => ({ ...p, ownerId: created.id })));
          }
          savedItem = created;
        }
      });

      if (savedItem) {
        await onSaved?.(savedItem);
      }
      onDone();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="card form">
      <div className="row spread">
        <strong>{title}</strong>
        <button type="button" className="cancel-btn" onClick={cancel}>✕ 取消</button>
      </div>

      <label>名稱<input value={name} onChange={(e) => setName(e.target.value)} placeholder={isFood ? '例如 雞蛋' : '例如 Sony A7C'} /></label>
      {!isFood && (
        <div className="row">
          <label style={{ flex: 1 }}>品牌<input value={brand} onChange={(e) => setBrand(e.target.value)} /></label>
          <label style={{ flex: 1 }}>型號<input value={model} onChange={(e) => setModel(e.target.value)} /></label>
        </div>
      )}

      {isWish && (
        <fieldset className="form wish-fieldset">
          <legend>🛍 考慮購入</legend>
          <label>想買的原因
            <textarea rows={2} value={wishReason} onChange={(e) => setWishReason(e.target.value)} placeholder="例如：露營看到朋友用，收納很小" />
          </label>
          <div className="row">
            <label style={{ flex: 1 }}>預計價格<input inputMode="decimal" value={wishPrice} onChange={(e) => setWishPrice(e.target.value)} /></label>
            <label style={{ flex: 2 }}>參考連結<input type="url" value={wishUrl} onChange={(e) => setWishUrl(e.target.value)} placeholder="https://" /></label>
          </div>
        </fieldset>
      )}

      {similar.length > 0 && (
        <div className="warn">
          <div>可能已經有這件裝備：</div>
          {similar.slice(0, 3).map((it) => (
            <div key={it.id} className="row spread">
              <span>{it.name} <span className="muted">{it.domains.join('、')}</span></span>
              {current !== ALL_DOMAINS && !it.domains.includes(current) && (
                <button type="button" onClick={() => addDomainToExisting(it)}>加到目前領域</button>
              )}
            </div>
          ))}
          <div className="muted">不是同一件的話，繼續填寫即可新增。</div>
        </div>
      )}

      <div>
        {convert && hadWishlistDomain && (
          <div className="warn" style={{ marginBottom: 6 }}>
            買了！選它要放到哪個領域{mustPickOtherDomain ? '（至少選一個其他裝備領域）' : ''}
          </div>
        )}
        <div className="muted">領域（可複選，至少留一個）{isWish && '・考慮購入只適用裝備類領域'}</div>
        <div className="row">
          {domains.map((d) => (
            <label key={d.id} className="row" style={{ display: 'flex' }}>
              <input type="checkbox" checked={selDomains.includes(d.id)} onChange={() => toggleDomain(d.id)} />
              {d.icon} {d.name}
            </label>
          ))}
        </div>
      </div>

      {activeDomains.map((d) => (
        <DomainSection
          key={d.id}
          domain={d}
          category={category[d.id] ?? ''}
          onCategory={(c) => setCategory((s) => ({ ...s, [d.id]: c }))}
          fields={fields}
          onField={(k, v) => setFields((s) => ({ ...s, [k]: v }))}
          showPack={isFood}
          packDrafts={packDrafts}
          defaultPackId={defaultPackId}
          onPackDrafts={setPackDrafts}
          onDefaultPackId={setDefaultPackId}
        />
      ))}

      {activeDomains.map((d) => (
        <PrioritySelector
          key={`priority-${d.id}`}
          domain={d}
          showDomainName={activeDomains.length > 1}
          priority={priority[d.id] ?? 'normal'}
          onPriority={(p) => setPriority((s) => ({ ...s, [d.id]: p }))}
        />
      ))}

      <div className="row">
        {!isFood && (
          <label style={{ flex: 1 }}>重量 (g)<input inputMode="decimal" value={weightG} onChange={(e) => setWeightG(e.target.value)} /></label>
        )}
        {!isWish && (
          <label style={{ flex: 1 }}>{isFood ? '參考價格' : convert ? '實際價格' : '價格'}<input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /></label>
        )}
        <label style={{ width: isFood ? 110 : 80 }}>{isFood ? '每次買幾份' : '數量'}<input inputMode="numeric" value={quantity} onChange={(e) => setQuantity(e.target.value)} /></label>
      </div>
      {!isFood && !isWish && (
        <div className="row">
          <label style={{ flex: 1 }}>狀態
            <select value={status} onChange={(e) => setStatus(e.target.value as ItemStatus)}>
              {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label style={{ flex: 1 }}>購買日期
            <input type="date" value={purchasedAt} onChange={(e) => setPurchasedAt(e.target.value)} />
          </label>
        </div>
      )}
      <label>備註
        <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={isFood ? '口味、品牌偏好等' : '購買管道、保固、配件說明等'} />
      </label>

      {isEdit && existingPhotoIds.length > 0 && (
        <div>
          <div className="muted" style={{ marginBottom: 6 }}>現有照片（第一張為封面）</div>
          <div className="photo-manage-list">
            {existingPhotoIds.map((pid, idx) => (
              <div key={pid} className="photo-manage-item">
                <PhotoThumb photoId={pid} />
                <div className="row" style={{ gap: 4 }}>
                  {idx === 0 ? (
                    <span className="chip">封面</span>
                  ) : (
                    <button type="button" onClick={() => setAsCover(pid)}>設為封面</button>
                  )}
                  <button type="button" onClick={() => removeExistingPhoto(pid)}>刪除</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <label>{isEdit ? '新增照片（原圖只存在這台裝置，同步時只上傳縮圖）' : '照片（原圖只存在這台裝置，同步時只上傳縮圖）'}
        <input type="file" accept="image/*" multiple onChange={(e) => setFiles(Array.from(e.target.files ?? []))} />
        {files.length > 0 && <span className="muted">已選擇 {files.length} 張新照片</span>}
      </label>

      <button type="button" className="primary" disabled={saving || !name.trim() || selDomains.length === 0 || convertDomainInvalid} onClick={save}>
        {saving ? '儲存中…' : convert ? `確認已購入，轉成${noun}` : '儲存'}
      </button>
    </div>
  );
}

/** 重要性選擇（放在重量欄之前，避免編輯時誤按） */
function PrioritySelector(props: {
  domain: DomainConfig;
  showDomainName: boolean;
  priority: Priority;
  onPriority: (p: Priority) => void;
}) {
  const { domain, showDomainName, priority, onPriority } = props;
  return (
    <div>
      <div className="muted" style={{ fontSize: '.9rem', marginBottom: 4 }}>
        重要性{showDomainName && `（${domain.icon} ${domain.name}）`}
      </div>
      <div className="segmented" role="radiogroup" aria-label={`${domain.name} 重要性`}>
        {PRIORITY_ORDER.map((p) => {
          const meta = PRIORITY_META[p];
          return (
            <button
              key={p}
              type="button"
              role="radio"
              aria-checked={priority === p}
              className={priority === p ? 'on' : ''}
              onClick={() => onPriority(p)}
            >
              {meta.icon} {meta.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function DomainSection(props: {
  domain: DomainConfig;
  category: string;
  onCategory: (c: string) => void;
  fields: Record<string, FieldValue>;
  onField: (key: string, v: FieldValue) => void;
  showPack?: boolean;
  packDrafts?: PackDraft[];
  defaultPackId?: string;
  onPackDrafts?: (next: PackDraft[]) => void;
  onDefaultPackId?: (id: string) => void;
}) {
  const { domain, category, onCategory, fields, onField, showPack, packDrafts = [], defaultPackId = '', onPackDrafts, onDefaultPackId } = props;
  const visible = domain.fields.filter((f) => !f.categories || (category && f.categories.includes(category)));
  const unitKey = `${domain.id}.unit`;
  const unitField = domain.fields.find((f) => f.key === unitKey);
  const currentUnit = typeof fields[unitKey] === 'string' ? (fields[unitKey] as string) : '';
  const unitOptions = unitField?.options ?? ['個', '顆', '包', '盒', '袋', '瓶', '罐', '條', '把', '片', '斤', '公斤', '公克', '公升', '打', '箱'];
  const updateDraft = (id: string, patch: Partial<PackDraft>) => {
    onPackDrafts?.(packDrafts.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  };
  const addDraft = () => {
    const id = newId();
    const next = [...packDrafts, { id, unit: '包', size: '', brand: '', label: '', store: '', price: '' }];
    onPackDrafts?.(next);
    if (!defaultPackId || !packDrafts.some((d) => d.id === defaultPackId)) {
      onDefaultPackId?.(id);
    }
  };
  const removeDraft = (id: string) => {
    const next = packDrafts.filter((d) => d.id !== id);
    onPackDrafts?.(next);
    if (defaultPackId === id) {
      onDefaultPackId?.(next[0]?.id ?? '');
    }
  };
  const packRow =
    showPack && onPackDrafts && onDefaultPackId ? (
      <div className="form" style={{ gap: 8 }}>
        <div className="row spread" style={{ alignItems: 'center' }}>
          <span className="muted" style={{ fontSize: '.9rem' }}>購買包裝（可設多個品牌／規格）</span>
          <button type="button" onClick={addDraft}>＋ 新增包裝</button>
        </div>
        {packDrafts.length === 0 && (
          <div className="muted" style={{ fontSize: '.85rem' }}>尚未設定包裝，採買清單會直接以計量單位計算。</div>
        )}
        {packDrafts.map((d, idx) => (
          <div
            key={d.id}
            className="form"
            style={{
              gap: 6,
              padding: 8,
              border: '1px solid var(--border, #d8d8d8)',
              borderRadius: 8,
            }}
          >
            <div className="row spread" style={{ alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <label className="row" style={{ display: 'flex', gap: 4, fontSize: '.85rem' }}>
                <input
                  type="radio"
                  name={`default-pack-${domain.id}`}
                  checked={defaultPackId === d.id || (!defaultPackId && idx === 0)}
                  onChange={() => onDefaultPackId(d.id)}
                />
                設為預設
              </label>
              <button type="button" onClick={() => removeDraft(d.id)}>✕ 刪除</button>
            </div>
            <div className="row" style={{ alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <span className="muted" style={{ fontSize: '.85rem' }}>1</span>
              <select
                aria-label="包裝單位"
                value={d.unit}
                onChange={(e) => updateDraft(d.id, { unit: e.target.value })}
              >
                <option value="">選擇單位</option>
                {unitOptions.map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
              <span>=</span>
              <input
                type="number"
                inputMode="decimal"
                min={0.1}
                step="any"
                aria-label="每包裝含量"
                placeholder="數量"
                style={{ width: 90 }}
                value={d.size}
                onChange={(e) => updateDraft(d.id, { size: e.target.value })}
              />
              <span className="muted" style={{ fontSize: '.85rem' }}>{currentUnit || '計量單位'}</span>
            </div>
            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              <input
                style={{ flex: 1, minWidth: 100 }}
                aria-label="品牌"
                placeholder="品牌（例：黑橋牌）"
                value={d.brand}
                onChange={(e) => updateDraft(d.id, { brand: e.target.value })}
              />
              <input
                style={{ flex: 1, minWidth: 100 }}
                aria-label="規格"
                placeholder="規格（例：原味、家庭號）"
                value={d.label}
                onChange={(e) => updateDraft(d.id, { label: e.target.value })}
              />
            </div>
            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              <input
                style={{ flex: 1, minWidth: 100 }}
                aria-label="常買地點"
                placeholder="地點（例：全聯）"
                value={d.store}
                onChange={(e) => updateDraft(d.id, { store: e.target.value })}
              />
              <input
                type="number"
                inputMode="decimal"
                min={0}
                step="any"
                style={{ width: 110 }}
                aria-label="參考價格"
                placeholder="價格（元）"
                value={d.price}
                onChange={(e) => updateDraft(d.id, { price: e.target.value })}
              />
            </div>
          </div>
        ))}
      </div>
    ) : null;
  const hasUnitField = visible.some((f) => f.key === unitKey);
  return (
    <fieldset className="form" style={{ border: `1px solid ${domain.color}`, borderRadius: 8 }}>
      <legend>{domain.icon} {domain.name}</legend>
      <label>分類
        <select value={category} onChange={(e) => onCategory(e.target.value)}>
          <option value="">選擇分類</option>
          {domain.categories.map((c) => <option key={c}>{c}</option>)}
        </select>
      </label>
      {visible.map((f) => {
        const v = fields[f.key];
        const label = `${f.label}${f.unit ? ` (${f.unit})` : ''}`;
        let fieldEl;
        switch (f.type) {
          case 'select':
          case 'level': {
            const opts = f.type === 'level' ? LEVELS.map((l) => [l.value, l.label]) : (f.options ?? []).map((o) => [o, o]);
            fieldEl = (
              <label key={f.key}>{label}
                <select value={(v as string) ?? ''} onChange={(e) => onField(f.key, e.target.value || null)}>
                  <option value="">—</option>
                  {opts.map(([val, text]) => <option key={val} value={val}>{text}</option>)}
                </select>
              </label>
            );
            break;
          }
          case 'boolean':
            fieldEl = (
              <label key={f.key} className="row" style={{ display: 'flex' }}>
                <input type="checkbox" checked={!!v} onChange={(e) => onField(f.key, e.target.checked)} />{label}
              </label>
            );
            break;
          case 'number':
            fieldEl = <label key={f.key}>{label}<input inputMode="decimal" value={(v as number | null) ?? ''} onChange={(e) => onField(f.key, e.target.value === '' ? null : Number(e.target.value))} /></label>;
            break;
          default:
            fieldEl = <label key={f.key}>{label}<input type={f.type === 'date' ? 'date' : 'text'} value={(v as string) ?? ''} onChange={(e) => onField(f.key, e.target.value)} /></label>;
            break;
        }
        if (f.key === unitKey && packRow) {
          return (
            <div key={f.key} className="form" style={{ gap: 6 }}>
              {fieldEl}
              {packRow}
            </div>
          );
        }
        return fieldEl;
      })}
      {!hasUnitField && packRow}
    </fieldset>
  );
}
