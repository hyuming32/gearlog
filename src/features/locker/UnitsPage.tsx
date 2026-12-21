import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { useDomain } from '@/app/DomainContext';
import { ALL_DOMAINS } from '@/domains';
import groceryTemplate from '@/domains/templates/grocery.json';
import { db } from '@/db/db';
import { itemsRepo } from '@/db/repo';
import type { DomainConfig, Item, PackOption, PackOptionJSON } from '@/db/types';
import { isShopping } from '@/lib/domainKind';
import { newId } from '@/lib/id';
import { defaultPackOf, packsOf, unitOf } from '@/features/recipes/pack';
import { fetchBuiltinRecipePack } from '@/features/recipes/recipeIO';
import { classifyFoods } from './myFoods';
import {
  PackListEditor,
  materializePackDrafts,
  seedPackDrafts,
  type PackDraft,
} from './PackListEditor';
import {
  ALLOWED_UNITS,
  compareWithBuiltin,
  computeUsageStats,
  detectUnitMismatch,
  extractBuiltinSuggestions,
  fmtBuiltinSuggestion,
  formatUsageRange,
  normIngredientName,
  type BuiltinIngredientSuggestion,
} from './units';

const GROCERY_TEMPLATE_NAMES = groceryTemplate.suggestedItems.map((i) => i.name);

type UndoSnapshot = {
  id: string;
  name: string;
  patch: Pick<Item, 'fields' | 'pack' | 'packs' | 'defaultPackId'>;
}[];

function materializeSuggestedPacks(inputs: PackOptionJSON[]): {
  packs: PackOption[];
  defaultPackId?: string;
} {
  if (inputs.length === 0) return { packs: [] };
  let defaultPackId: string | undefined;
  const packs: PackOption[] = inputs.map((p) => {
    const id = newId();
    if (p.default && !defaultPackId) defaultPackId = id;
    return {
      id,
      size: p.size,
      unit: p.unit.trim(),
      ...(p.brand?.trim() ? { brand: p.brand.trim() } : {}),
      ...(p.label?.trim() ? { label: p.label.trim() } : {}),
      ...(p.store?.trim() ? { store: p.store.trim() } : {}),
      ...(p.price !== undefined && Number.isFinite(p.price) && p.price > 0 ? { price: p.price } : {}),
    };
  });
  return { packs, defaultPackId: defaultPackId ?? packs[0].id };
}

function snapshotOf(item: Item): UndoSnapshot[number] {
  return {
    id: item.id,
    name: item.name,
    patch: {
      fields: { ...item.fields },
      pack: item.pack ? { ...item.pack } : undefined,
      packs: item.packs ? item.packs.map((p) => ({ ...p })) : undefined,
      defaultPackId: item.defaultPackId,
    },
  };
}

/** 集中的「單位與包裝」設定頁（僅食材採購領域） */
export function UnitsPage() {
  const nav = useNavigate();
  const [searchParams] = useSearchParams();
  const initialQ = searchParams.get('q') ?? '';
  const { current, domains, domainById } = useDomain();

  const currentDomain: DomainConfig | undefined =
    current === ALL_DOMAINS ? undefined : domainById(current);
  const shoppingDomain: DomainConfig | undefined = isShopping(currentDomain)
    ? currentDomain
    : domains.find((d) => isShopping(d));

  if (!shoppingDomain) {
    return (
      <div className="card form">
        <strong>⚖️ 單位與包裝</strong>
        <p className="muted">這個功能僅適用於「食材採購」類型的領域。</p>
        <button type="button" onClick={() => nav('/locker')}>← 返回</button>
      </div>
    );
  }

  return <UnitsPageInner domain={shoppingDomain} initialQ={initialQ} />;
}

function UnitsPageInner({ domain, initialQ }: { domain: DomainConfig; initialQ: string }) {
  const nav = useNavigate();
  const unitKey = `${domain.id}.unit`;
  const unitField = domain.fields.find((f) => f.key === unitKey);
  const unitOptions = unitField?.options ?? [...ALLOWED_UNITS];

  const [q, setQ] = useState(initialQ);
  const [catFilter, setCatFilter] = useState('');
  const [myFoodsOnly, setMyFoodsOnly] = useState(!initialQ);
  const [missingPackOnly, setMissingPackOnly] = useState(false);
  const [mismatchOnly, setMismatchOnly] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [lastUndo, setLastUndo] = useState<{ label: string; snapshots: UndoSnapshot } | null>(null);
  const [suggestions, setSuggestions] = useState<Map<string, BuiltinIngredientSuggestion>>(
    () => new Map(),
  );
  const [builtinError, setBuiltinError] = useState<string | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const toastTimer = useRef<number | null>(null);

  useEffect(() => {
    const paramQ = initialQ.trim();
    if (paramQ) {
      setQ(paramQ);
      setMyFoodsOnly(false);
    }
  }, [initialQ]);

  useEffect(() => {
    let alive = true;
    fetchBuiltinRecipePack()
      .then((bundle) => {
        if (!alive) return;
        setSuggestions(extractBuiltinSuggestions(bundle.recipes));
      })
      .catch((err) => {
        if (!alive) return;
        setBuiltinError(err instanceof Error ? err.message : '無法讀取內建食譜包。');
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, []);

  const showToast = (msg: string) => {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  };

  const items =
    useLiveQuery(
      () =>
        db.items
          .where('domains')
          .equals(domain.id)
          .filter((i) => !i.deleted && i.ownership !== 'wishlist')
          .toArray(),
      [domain.id],
    ) ?? [];
  const loadouts =
    useLiveQuery(
      () =>
        db.loadouts
          .where('domain')
          .equals(domain.id)
          .filter((l) => !l.deleted)
          .toArray(),
      [domain.id],
    ) ?? [];
  const trips =
    useLiveQuery(
      () =>
        db.trips
          .where('domain')
          .equals(domain.id)
          .filter((t) => !t.deleted)
          .toArray(),
      [domain.id],
    ) ?? [];

  const classified = useMemo(
    () =>
      classifyFoods({
        items,
        loadouts,
        trips,
        templateNames: GROCERY_TEMPLATE_NAMES,
      }),
    [items, loadouts, trips],
  );

  const usageStats = useMemo(() => computeUsageStats(loadouts), [loadouts]);

  const categories = useMemo(() => {
    const present = new Set<string>();
    for (const i of items) {
      present.add(i.category[domain.id] || '其他');
    }
    const ordered = domain.categories.filter((c) => present.has(c));
    const extras = [...present]
      .filter((c) => !domain.categories.includes(c))
      .sort((a, b) => a.localeCompare(b, 'zh-Hant'));
    return [...ordered, ...extras];
  }, [items, domain.categories, domain.id]);

  const rowMetaMap = useMemo(() => {
    const map = new Map<
      string,
      {
        unit: string;
        packs: PackOption[];
        defaultPack?: PackOption;
        stat: ReturnType<typeof computeUsageStats> extends Map<string, infer V> ? V : never;
        usageText: string;
        mismatch: ReturnType<typeof detectUnitMismatch>;
        suggestion?: BuiltinIngredientSuggestion;
        compare: ReturnType<typeof compareWithBuiltin>;
      }
    >();
    for (const it of items) {
      const unit = unitOf(it, domain.id);
      const packs = packsOf(it);
      const defaultPack = defaultPackOf(it);
      const stat = usageStats.get(it.id);
      const suggestion = suggestions.get(normIngredientName(it.name));
      const mismatch = detectUnitMismatch(unit, stat, suggestion?.unit);
      const compare = compareWithBuiltin(it, domain.id, suggestion);
      map.set(it.id, {
        unit,
        packs,
        defaultPack,
        stat: stat!,
        usageText: formatUsageRange(stat, unit),
        mismatch,
        suggestion,
        compare,
      });
    }
    return map;
  }, [items, domain.id, usageStats, suggestions]);

  const baseScope = useMemo(
    () => (myFoodsOnly ? items.filter((i) => classified.myFoodIds.has(i.id)) : items),
    [items, myFoodsOnly, classified.myFoodIds],
  );

  const missingPackCount = useMemo(
    () => baseScope.filter((i) => packsOf(i).length === 0).length,
    [baseScope],
  );

  const batchFillCandidates = useMemo(
    () => baseScope.filter((i) => rowMetaMap.get(i.id)?.compare.needsFill),
    [baseScope, rowMetaMap],
  );

  const filtered = useMemo(() => {
    const kw = q.trim().toLowerCase();
    const list = baseScope.filter((i) => {
      const cat = i.category[domain.id] || '其他';
      if (catFilter && cat !== catFilter) return false;
      if (kw && !`${i.name} ${cat}`.toLowerCase().includes(kw)) return false;
      const meta = rowMetaMap.get(i.id);
      if (missingPackOnly && (meta?.packs.length ?? 0) > 0) return false;
      if (mismatchOnly && !meta?.mismatch.mismatch) return false;
      return true;
    });
    const catOrder = new Map(categories.map((c, idx) => [c, idx]));
    return list.sort((a, b) => {
      const ca = a.category[domain.id] || '其他';
      const cb = b.category[domain.id] || '其他';
      const ia = catOrder.get(ca) ?? 999;
      const ib = catOrder.get(cb) ?? 999;
      if (ia !== ib) return ia - ib;
      return a.name.localeCompare(b.name, 'zh-Hant');
    });
  }, [baseScope, q, catFilter, missingPackOnly, mismatchOnly, domain.id, rowMetaMap, categories]);

  const commitUpdate = async (
    item: Item,
    patch: Partial<Pick<Item, 'fields' | 'pack' | 'packs' | 'defaultPackId'>>,
    label: string,
  ) => {
    const snap = snapshotOf(item);
    await itemsRepo.update(item.id, patch);
    setLastUndo({ label, snapshots: [snap] });
    showToast('已儲存');
  };

  const handleUnitChange = async (item: Item, nextUnit: string) => {
    const trimmed = nextUnit.trim();
    const curUnit = unitOf(item, domain.id);
    if (trimmed === curUnit) return;
    await commitUpdate(
      item,
      { fields: { ...item.fields, [unitKey]: trimmed || null } },
      `修改「${item.name}」單位`,
    );
  };

  const handleDefaultPackQuickChange = async (
    item: Item,
    nextPackUnit: string,
    nextSizeStr: string,
  ) => {
    const cleanUnit = nextPackUnit.trim();
    const sizeNum = Number(nextSizeStr);
    if (!cleanUnit || !Number.isFinite(sizeNum) || sizeNum <= 0) return;

    const existing = packsOf(item);
    const def = defaultPackOf(item);
    if (def && def.unit === cleanUnit && Math.abs(def.size - sizeNum) < 1e-9) return;

    let nextPacks: PackOption[];
    let nextDefaultPackId: string;
    if (def) {
      const targetId = def.id === 'legacy' ? newId() : def.id;
      nextPacks = existing.map((p) => {
        const id = p.id === 'legacy' ? newId() : p.id;
        return p.id === def.id
          ? { ...p, id: targetId, unit: cleanUnit, size: sizeNum }
          : { ...p, id };
      });
      nextDefaultPackId = targetId;
    } else {
      const id = newId();
      nextPacks = [{ id, unit: cleanUnit, size: sizeNum }];
      nextDefaultPackId = id;
    }
    await commitUpdate(
      item,
      { pack: undefined, packs: nextPacks, defaultPackId: nextDefaultPackId },
      `修改「${item.name}」預設包裝`,
    );
  };

  const handleApplySuggestion = async (item: Item) => {
    const meta = rowMetaMap.get(item.id);
    if (!meta?.compare.hasDiff) return;
    const applyPatch = meta.compare.applyPatch;
    const patch: Partial<Pick<Item, 'fields' | 'pack' | 'packs' | 'defaultPackId'>> = {};
    if (applyPatch.unit) {
      patch.fields = { ...item.fields, [unitKey]: applyPatch.unit };
    }
    if (applyPatch.packs && applyPatch.packs.length > 0) {
      const { packs, defaultPackId } = materializeSuggestedPacks(applyPatch.packs);
      patch.pack = undefined;
      patch.packs = packs;
      patch.defaultPackId = defaultPackId;
    }
    await commitUpdate(item, patch, `套用「${item.name}」內建建議`);
  };

  const handleBatchApplyMissing = async () => {
    if (batchBusy || batchFillCandidates.length === 0) return;
    setBatchBusy(true);
    try {
      const snaps: UndoSnapshot = [];
      let count = 0;
      for (const item of batchFillCandidates) {
        const meta = rowMetaMap.get(item.id);
        if (!meta?.compare.needsFill) continue;
        const fill = meta.compare.fillPatch;
        const patch: Partial<Pick<Item, 'fields' | 'pack' | 'packs' | 'defaultPackId'>> = {};
        if (fill.unit) {
          patch.fields = { ...item.fields, [unitKey]: fill.unit };
        }
        if (fill.packs && fill.packs.length > 0) {
          const { packs, defaultPackId } = materializeSuggestedPacks(fill.packs);
          patch.pack = undefined;
          patch.packs = packs;
          patch.defaultPackId = defaultPackId;
        }
        if (Object.keys(patch).length > 0) {
          snaps.push(snapshotOf(item));
          await itemsRepo.update(item.id, patch);
          count += 1;
        }
      }
      if (count > 0) {
        setLastUndo({ label: `批次補上 ${count} 項內建建議`, snapshots: snaps });
        showToast(`已儲存：補上 ${count} 項食材的單位與包裝`);
      }
    } finally {
      setBatchBusy(false);
    }
  };

  const handleUndo = async () => {
    if (!lastUndo) return;
    const { snapshots } = lastUndo;
    for (const s of snapshots) {
      await itemsRepo.update(s.id, s.patch);
    }
    setLastUndo(null);
    showToast('已復原');
  };

  return (
    <>
      <div className="card">
        <div className="row spread" style={{ gap: 8 }}>
          <div className="row" style={{ gap: 8 }}>
            <button type="button" onClick={() => nav('/locker')}>← 返回</button>
            <strong style={{ fontSize: '1.1rem' }}>⚖️ 單位與包裝</strong>
          </div>
          <span className="muted" style={{ fontSize: '.9rem' }}>
            共 {baseScope.length} 種，{missingPackCount} 種未設定包裝
          </span>
        </div>

        {(toast || lastUndo) && (
          <div className="row spread units-status-bar">
            <span className="units-toast" role="status" aria-live="polite">
              {toast ?? ''}
            </span>
            {lastUndo && (
              <button type="button" onClick={() => void handleUndo()}>
                ↶ 復原：{lastUndo.label}
              </button>
            )}
          </div>
        )}

        {builtinError && (
          <div className="warn" style={{ marginTop: 8, fontSize: '.85rem' }}>
            內建建議暫時無法載入：{builtinError}
          </div>
        )}
      </div>

      <div className="card form" style={{ gap: 8 }}>
        <div className="row" style={{ gap: 8 }}>
          <input
            placeholder="搜尋食材或分類"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            style={{ flex: 1, minWidth: 160 }}
          />
          <button
            type="button"
            className="primary"
            disabled={batchBusy || batchFillCandidates.length === 0}
            onClick={() => void handleBatchApplyMissing()}
          >
            全部套用內建建議（只補未設定的{batchFillCandidates.length > 0 ? `・${batchFillCandidates.length}` : ''}）
          </button>
        </div>

        <div className="row" style={{ gap: 6 }}>
          <label className="check-chip">
            <input
              type="checkbox"
              checked={myFoodsOnly}
              onChange={(e) => setMyFoodsOnly(e.target.checked)}
            />
            只看我的食材
          </label>
          <label className="check-chip">
            <input
              type="checkbox"
              checked={missingPackOnly}
              onChange={(e) => setMissingPackOnly(e.target.checked)}
            />
            只看未設定包裝
          </label>
          <label className="check-chip">
            <input
              type="checkbox"
              checked={mismatchOnly}
              onChange={(e) => setMismatchOnly(e.target.checked)}
            />
            單位跟食譜不一致
          </label>
        </div>

        {categories.length > 0 && (
          <div className="cat-jump-bar" role="group" aria-label="分類篩選">
            <button
              type="button"
              className={`chip cat-jump-chip ${catFilter === '' ? 'chip-active' : ''}`}
              onClick={() => setCatFilter('')}
            >
              全部
            </button>
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                className={`chip cat-jump-chip ${catFilter === cat ? 'chip-active' : ''}`}
                onClick={() => setCatFilter((prev) => (prev === cat ? '' : cat))}
              >
                {cat}
              </button>
            ))}
          </div>
        )}
      </div>

      {filtered.length === 0 ? (
        <div className="card">
          <p className="muted">
            沒有符合條件的食材。
            {myFoodsOnly && '（可取消勾選「只看我的食材」查看食譜用到的其他食材）'}
          </p>
        </div>
      ) : (
        <div className="card units-list-card">
          <div className="units-table-head muted" aria-hidden="true">
            <span>食材</span>
            <span>分類</span>
            <span>計量單位</span>
            <span>預設包裝</span>
            <span>食譜用量</span>
            <span>內建建議／其他包裝</span>
          </div>
          {filtered.map((item) => {
            const meta = rowMetaMap.get(item.id)!;
            const cat = item.category[domain.id] || '其他';
            const otherCount = Math.max(0, meta.packs.length - 1);
            const isExpanded = expandedId === item.id;
            return (
              <UnitRow
                key={item.id}
                item={item}
                category={cat}
                unit={meta.unit}
                unitOptions={unitOptions}
                defaultPack={meta.defaultPack}
                otherPackCount={otherCount}
                usageText={meta.usageText}
                mismatch={meta.mismatch}
                suggestion={meta.suggestion}
                hasDiff={meta.compare.hasDiff}
                isExpanded={isExpanded}
                onToggleExpand={() => setExpandedId((prev) => (prev === item.id ? null : item.id))}
                onUnitChange={(u) => void handleUnitChange(item, u)}
                onQuickPackChange={(pu, sz) => void handleDefaultPackQuickChange(item, pu, sz)}
                onApplySuggestion={() => void handleApplySuggestion(item)}
                onSavePacks={async (drafts, defaultPackId) => {
                  const { packs, defaultPackId: nextDef } = materializePackDrafts(
                    drafts,
                    defaultPackId,
                  );
                  await commitUpdate(
                    item,
                    {
                      pack: undefined,
                      packs: packs.length > 0 ? packs : undefined,
                      defaultPackId: nextDef,
                    },
                    `修改「${item.name}」包裝列表`,
                  );
                }}
              />
            );
          })}
        </div>
      )}
    </>
  );
}

interface UnitRowProps {
  item: Item;
  category: string;
  unit: string;
  unitOptions: readonly string[];
  defaultPack?: PackOption;
  otherPackCount: number;
  usageText: string;
  mismatch: { mismatch: boolean; reason?: string };
  suggestion?: BuiltinIngredientSuggestion;
  hasDiff: boolean;
  isExpanded: boolean;
  onToggleExpand: () => void;
  onUnitChange: (nextUnit: string) => void;
  onQuickPackChange: (nextPackUnit: string, nextSize: string) => void;
  onApplySuggestion: () => void;
  onSavePacks: (drafts: PackDraft[], defaultPackId: string) => Promise<void>;
}

function UnitRow({
  item,
  category,
  unit,
  unitOptions,
  defaultPack,
  otherPackCount,
  usageText,
  mismatch,
  suggestion,
  hasDiff,
  isExpanded,
  onToggleExpand,
  onUnitChange,
  onQuickPackChange,
  onApplySuggestion,
  onSavePacks,
}: UnitRowProps) {
  const [packUnit, setPackUnit] = useState(defaultPack?.unit ?? '');
  const [packSize, setPackSize] = useState(defaultPack ? String(defaultPack.size) : '');
  const [customUnitMode, setCustomUnitMode] = useState(false);
  const [customUnitText, setCustomUnitText] = useState('');

  // 同步外部更新（例如復原、套用建議、展開編輯器儲存）
  useEffect(() => {
    setPackUnit(defaultPack?.unit ?? '');
    setPackSize(defaultPack ? String(defaultPack.size) : '');
  }, [defaultPack?.id, defaultPack?.unit, defaultPack?.size]);

  const isCustomValue = Boolean(unit && !unitOptions.includes(unit));

  const [packDrafts, setPackDrafts] = useState<PackDraft[]>([]);
  const [draftDefaultId, setDraftDefaultId] = useState('');

  useEffect(() => {
    if (!isExpanded) return;
    const seeded = seedPackDrafts(item);
    setPackDrafts(seeded.drafts);
    setDraftDefaultId(seeded.defaultId);
  }, [isExpanded, item.id, item.packs, item.defaultPackId, item.pack]);

  const handleSelectUnit = (val: string) => {
    if (val === '__custom__') {
      setCustomUnitMode(true);
      setCustomUnitText(unit);
      return;
    }
    setCustomUnitMode(false);
    onUnitChange(val);
  };

  const commitCustomUnit = () => {
    const cleaned = customUnitText.trim();
    setCustomUnitMode(false);
    if (cleaned !== unit) onUnitChange(cleaned);
  };

  const saveExpandedPacks = async () => {
    await onSavePacks(packDrafts, draftDefaultId);
    onToggleExpand();
  };

  return (
    <div className={`units-row-wrap ${mismatch.mismatch ? 'units-row-warn' : ''}`}>
      <div className="units-row">
        <div className="units-col-name">
          <strong>{item.name}</strong>
          {mismatch.mismatch && (
            <div className="units-warn-text" title={mismatch.reason}>
              ⚠ {mismatch.reason}
            </div>
          )}
        </div>

        <div className="units-col-cat">
          <span className="chip">{category}</span>
        </div>

        <div className="units-col-unit">
          {customUnitMode ? (
            <span className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
              <input
                aria-label={`${item.name} 自訂計量單位`}
                value={customUnitText}
                autoFocus
                placeholder="單位"
                style={{ width: 68 }}
                onChange={(e) => setCustomUnitText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitCustomUnit();
                  if (e.key === 'Escape') setCustomUnitMode(false);
                }}
              />
              <button type="button" onClick={commitCustomUnit}>OK</button>
            </span>
          ) : (
            <select
              aria-label={`${item.name} 計量單位`}
              value={unit}
              onChange={(e) => handleSelectUnit(e.target.value)}
            >
              <option value="">未設</option>
              {isCustomValue && <option value={unit}>{unit}</option>}
              {unitOptions.map((u) => (
                <option key={u} value={u}>{u}</option>
              ))}
              <option value="__custom__">自訂…</option>
            </select>
          )}
        </div>

        <div className="units-col-pack">
          <div className="row" style={{ gap: 4, flexWrap: 'nowrap', alignItems: 'center' }}>
            <span className="muted" style={{ fontSize: '.85rem' }}>1</span>
            <select
              aria-label={`${item.name} 預設包裝單位`}
              value={packUnit}
              style={{ width: 68 }}
              onChange={(e) => {
                const nextU = e.target.value;
                setPackUnit(nextU);
                if (nextU && packSize) onQuickPackChange(nextU, packSize);
              }}
            >
              <option value="">—</option>
              {packUnit && !unitOptions.includes(packUnit) && (
                <option value={packUnit}>{packUnit}</option>
              )}
              {unitOptions.map((u) => (
                <option key={u} value={u}>{u}</option>
              ))}
            </select>
            <span>=</span>
            <input
              type="number"
              inputMode="decimal"
              min={0.1}
              step="any"
              aria-label={`${item.name} 預設包裝數量`}
              placeholder="數量"
              style={{ width: 70 }}
              value={packSize}
              onChange={(e) => setPackSize(e.target.value)}
              onBlur={() => {
                if (packUnit && packSize) onQuickPackChange(packUnit, packSize);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && packUnit && packSize) {
                  onQuickPackChange(packUnit, packSize);
                }
              }}
            />
            <span className="muted" style={{ fontSize: '.82rem', whiteSpace: 'nowrap' }}>
              {unit || '單位'}
            </span>
          </div>
        </div>

        <div className="units-col-usage muted" style={{ fontSize: '.84rem' }}>
          {usageText}
        </div>

        <div className="units-col-actions">
          <button type="button" onClick={onToggleExpand}>
            {isExpanded
              ? '收合包裝'
              : otherPackCount > 0
                ? `其他包裝 (${otherPackCount})`
                : '管理包裝'}
          </button>
          {hasDiff && suggestion && (
            <button
              type="button"
              className="units-suggest-btn"
              title={`套用內建建議：${fmtBuiltinSuggestion(suggestion)}`}
              onClick={onApplySuggestion}
            >
              套用建議（{fmtBuiltinSuggestion(suggestion)}）
            </button>
          )}
        </div>
      </div>

      {isExpanded && (
        <div className="units-expand-panel">
          <PackListEditor
            namePrefix={`units-${item.id}`}
            measureUnit={unit}
            unitOptions={unitOptions}
            drafts={packDrafts}
            defaultPackId={draftDefaultId}
            onDrafts={setPackDrafts}
            onDefaultPackId={setDraftDefaultId}
          />
          <div className="row" style={{ marginTop: 8, justifyContent: 'flex-end' }}>
            <button type="button" onClick={onToggleExpand}>取消</button>
            <button type="button" className="primary" onClick={() => void saveExpandedPacks()}>
              儲存包裝清單
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
