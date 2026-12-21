import type { Item, PackOption } from '@/db/types';
import { defaultPackOf, packsOf } from '@/features/recipes/pack';
import { newId } from '@/lib/id';

export interface PackDraft {
  id: string;
  unit: string;
  size: string;
  brand: string;
  label: string;
  store: string;
  price: string;
}

/** 將既有食材的包裝轉換為編輯草稿 */
export function seedPackDrafts(seed?: Pick<Item, 'pack' | 'packs' | 'defaultPackId'>): {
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

/** 將包裝編輯草稿轉回可儲存的 packs 與 defaultPackId */
export function materializePackDrafts(
  drafts: PackDraft[],
  defaultPackId: string,
): { packs: PackOption[]; defaultPackId?: string } {
  const packs: PackOption[] = drafts.flatMap((d) => {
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
  });
  const nextDefaultPackId =
    packs.length > 0
      ? packs.some((p) => p.id === defaultPackId)
        ? defaultPackId
        : packs[0].id
      : undefined;
  return { packs, defaultPackId: nextDefaultPackId };
}

export interface PackListEditorProps {
  /** radio group 的名稱前綴，確保不同食材互不干擾 */
  namePrefix: string;
  measureUnit: string;
  unitOptions: readonly string[];
  drafts: PackDraft[];
  defaultPackId: string;
  onDrafts: (next: PackDraft[]) => void;
  onDefaultPackId: (id: string) => void;
  /** 標題文字（預設「購買包裝（可設多個品牌／規格）」） */
  title?: string;
}

/** 共用購買包裝清單編輯器：新增、刪除、設預設、品牌／規格／地點／價格 */
export function PackListEditor({
  namePrefix,
  measureUnit,
  unitOptions,
  drafts,
  defaultPackId,
  onDrafts,
  onDefaultPackId,
  title = '購買包裝（可設多個品牌／規格）',
}: PackListEditorProps) {
  const updateDraft = (id: string, patch: Partial<PackDraft>) => {
    onDrafts(drafts.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  };
  const addDraft = () => {
    const id = newId();
    const next = [...drafts, { id, unit: '包', size: '', brand: '', label: '', store: '', price: '' }];
    onDrafts(next);
    if (!defaultPackId || !drafts.some((d) => d.id === defaultPackId)) {
      onDefaultPackId(id);
    }
  };
  const removeDraft = (id: string) => {
    const next = drafts.filter((d) => d.id !== id);
    onDrafts(next);
    if (defaultPackId === id) {
      onDefaultPackId(next[0]?.id ?? '');
    }
  };

  return (
    <div className="form" style={{ gap: 8 }}>
      <div className="row spread" style={{ alignItems: 'center' }}>
        <span className="muted" style={{ fontSize: '.9rem' }}>{title}</span>
        <button type="button" onClick={addDraft}>＋ 新增包裝</button>
      </div>
      {drafts.length === 0 && (
        <div className="muted" style={{ fontSize: '.85rem' }}>尚未設定包裝，採買清單會直接以計量單位計算。</div>
      )}
      {drafts.map((d, idx) => (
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
                name={`default-pack-${namePrefix}`}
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
              {d.unit && !unitOptions.includes(d.unit) && (
                <option value={d.unit}>{d.unit}</option>
              )}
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
            <span className="muted" style={{ fontSize: '.85rem' }}>{measureUnit || '計量單位'}</span>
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
  );
}
