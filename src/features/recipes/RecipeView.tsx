import { useEffect, useMemo, useState } from 'react';
import { db } from '@/db/db';
import { itemsRepo, loadoutsRepo } from '@/db/repo';
import type { CookLog, DomainConfig, Item, Loadout } from '@/db/types';
import { todayStr } from '@/lib/domainKind';
import { newId } from '@/lib/id';
import { ItemIcon } from '@/components/ItemIcon';
import { iconForItem } from '@/lib/itemIcon';
import { formatBig3Summary, MEAL_TAG_META } from './nutrition';
import { fmtQty, recipeOf, scaleEntries } from './recipe';
import { applyConsume, planConsume, roundQty } from '@/features/stock/stock';

interface RecipeViewProps {
  loadout: Loadout;
  domain: DomainConfig;
  itemMap: Map<string, Item>;
  gearMap: Map<string, Item>;
}

const URL_PATTERN = /(https?:\/\/[^\s，。、）」]+)/g;

/** 將純文字備註中的 http(s) 網址轉為可點擊連結，其餘維持純文字 */
function renderNoteWithLinks(text: string) {
  return text.split(URL_PATTERN).map((part, idx) =>
    idx % 2 === 1 ? (
      <a key={idx} href={part} target="_blank" rel="noopener noreferrer">
        {part}
      </a>
    ) : (
      part
    ),
  );
}

/** 食譜檢視模式（現場照做用，大字、即時換算人數、可劃掉步驟、紀錄心得） */
export function RecipeView({ loadout, domain, itemMap, gearMap }: RecipeViewProps) {
  const recipe = recipeOf(loadout);
  const [servings, setServings] = useState(recipe.servings);
  const [doneSteps, setDoneSteps] = useState<Set<number>>(() => new Set());
  const [showLogForm, setShowLogForm] = useState(false);

  // 「煮了這道」扣庫存對話區塊
  const [showCookPanel, setShowCookPanel] = useState(false);
  const [cookServings, setCookServings] = useState(recipe.servings);
  const [cookQtyOverrides, setCookQtyOverrides] = useState<Record<string, string>>({});
  const [cookNote, setCookNote] = useState('');
  const [cookRating, setCookRating] = useState<1 | 2 | 3 | 4 | 5 | ''>('');
  const [cooking, setCooking] = useState(false);

  // 切換不同食譜時重設人數與步驟劃記
  useEffect(() => {
    setServings(recipeOf(loadout).servings);
    setDoneSteps(new Set());
    setShowLogForm(false);
    setShowCookPanel(false);
  }, [loadout.id]);

  // 心得表單狀態
  const [logDate, setLogDate] = useState(todayStr());
  const [logServings, setLogServings] = useState(String(recipe.servings));
  const [logRating, setLogRating] = useState<1 | 2 | 3 | 4 | 5 | ''>('');
  const [logNote, setLogNote] = useState('');

  const scaled = scaleEntries(loadout, servings);
  const gearItems = recipe.gearItemIds.map((id) => gearMap.get(id)).filter((i): i is Item => Boolean(i));
  const extraGearNames = recipe.gearNames ?? [];
  const hasGear = gearItems.length > 0 || extraGearNames.length > 0;

  const sortedLogs = [...recipe.cookLogs].sort((a, b) => b.date.localeCompare(a.date));

  const cookNeeds = useMemo(() => {
    const merged = new Map<string, number>();
    for (const e of scaleEntries(loadout, cookServings)) {
      if (e.pantry) continue;
      merged.set(e.itemId, roundQty((merged.get(e.itemId) ?? 0) + e.qty));
    }
    return [...merged.entries()].map(([itemId, defaultQty]) => {
      const it = itemMap.get(itemId);
      const rawOverride = cookQtyOverrides[itemId];
      const parsed = rawOverride !== undefined ? Number(rawOverride) : defaultQty;
      const qty = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
      const consumePlan = planConsume(it, qty);
      return { itemId, item: it, defaultQty, qty, consumePlan };
    });
  }, [loadout, cookServings, itemMap, cookQtyOverrides]);

  const openCookPanel = () => {
    setCookServings(servings);
    setCookQtyOverrides({});
    setCookNote('');
    setCookRating('');
    setShowCookPanel(true);
  };

  const confirmCook = async () => {
    if (cooking) return;
    setCooking(true);
    try {
      const today = todayStr();
      const consumed: { itemId: string; lotId: string; qty: number }[] = [];
      for (const row of cookNeeds) {
        if (row.consumePlan.plan.length === 0) continue;
        const latest = await db.items.get(row.itemId);
        if (!latest || latest.deleted) continue;
        const next = applyConsume(latest, row.consumePlan.plan, {
          date: today,
          reason: 'cook',
          refId: loadout.id,
          note: loadout.name,
        });
        await itemsRepo.update(latest.id, next);
        for (const p of row.consumePlan.plan) {
          consumed.push({ itemId: latest.id, lotId: p.lotId, qty: p.qty });
        }
      }

      const entry: CookLog = {
        id: newId(),
        date: today,
        servings: cookServings,
        ...(cookRating !== '' ? { rating: cookRating } : {}),
        note: cookNote.trim() || '出餐扣庫存',
        ...(consumed.length > 0 ? { consumed } : {}),
      };
      const nextRecipe = { ...recipe, cookLogs: [entry, ...recipe.cookLogs] };
      await loadoutsRepo.update(loadout.id, { recipe: nextRecipe });
      setShowCookPanel(false);
    } finally {
      setCooking(false);
    }
  };

  const toggleStep = (idx: number) => {
    setDoneSteps((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const openLogForm = () => {
    setLogDate(todayStr());
    setLogServings(String(servings));
    setLogRating('');
    setLogNote('');
    setShowLogForm(true);
  };

  const submitLog = async () => {
    const note = logNote.trim();
    if (!note) return;
    const parsedServings = Number(logServings);
    const entry: CookLog = {
      id: newId(),
      date: logDate || todayStr(),
      ...(Number.isFinite(parsedServings) && parsedServings > 0 ? { servings: parsedServings } : {}),
      ...(logRating !== '' ? { rating: logRating } : {}),
      note,
    };
    const nextRecipe = { ...recipe, cookLogs: [entry, ...recipe.cookLogs] };
    await loadoutsRepo.update(loadout.id, { recipe: nextRecipe });
    setShowLogForm(false);
    setLogNote('');
  };

  const removeLog = async (logId: string) => {
    if (!confirm('確定要刪除這筆心得紀錄？')) return;
    const nextRecipe = { ...recipe, cookLogs: recipe.cookLogs.filter((l) => l.id !== logId) };
    await loadoutsRepo.update(loadout.id, { recipe: nextRecipe });
  };

  return (
    <div className="recipe-view">
      {/* 基本資訊 */}
      <div className="card">
        <div className="row spread" style={{ alignItems: 'flex-start' }}>
          <div>
            <h2 style={{ margin: '0 0 6px', fontSize: '1.35rem' }}>{loadout.name}</h2>
            <div className="row" style={{ gap: 6 }}>
              <span className="chip">基準 {recipe.servings} 人份</span>
              {recipe.timeMin !== undefined && <span className="chip">⏱ 約 {recipe.timeMin} 分鐘</span>}
              {recipe.course && <span className="chip">{recipe.course}</span>}
              {recipe.hotpot && <span className="chip">🍲 鍋物</span>}
              {(recipe.scenes ?? []).map((s) => (
                <span key={s} className="chip">{s}</span>
              ))}
            </div>
            {((recipe.tags ?? []).length > 0 || recipe.nutrition) && (
              <div className="row" style={{ gap: 6, marginTop: 8 }}>
                {(recipe.tags ?? []).map((tag) => {
                  const meta = MEAL_TAG_META[tag];
                  return (
                    <span
                      key={tag}
                      className="chip"
                      style={{ background: meta.bg, borderColor: meta.border, color: meta.color, fontWeight: 600 }}
                    >
                      {meta.emoji} {tag}
                    </span>
                  );
                })}
                {recipe.nutrition && (
                  <span className="chip" style={{ background: '#f4f6f5' }}>
                    {formatBig3Summary(recipe.nutrition)}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
        {loadout.notes && (
          <p className="muted" style={{ margin: '10px 0 0', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
            {renderNoteWithLinks(loadout.notes)}
          </p>
        )}
      </div>

      {/* 人數調整器 */}
      <div className="card row spread">
        <strong style={{ fontSize: '1.05rem' }}>這次煮幾人份</strong>
        <div className="row" style={{ gap: 8 }}>
          <div className="qty-stepper">
            <button
              type="button"
              disabled={servings <= 1}
              onClick={() => setServings((s) => Math.max(1, s - 1))}
            >
              −
            </button>
            <span style={{ minWidth: '3.5em', fontWeight: 600 }}>{servings} 人</span>
            <button type="button" onClick={() => setServings((s) => s + 1)}>
              ＋
            </button>
          </div>
          {!showCookPanel && (
            <button type="button" className="primary" onClick={openCookPanel}>
              🍳 煮了這道
            </button>
          )}
        </div>
      </div>

      {/* 煮了這道：出餐扣庫存確認區塊 */}
      {showCookPanel && (
        <div className="card cook-panel form">
          <div className="row spread">
            <strong style={{ fontSize: '1.05rem' }}>🍳 確認出餐扣庫存</strong>
            <div className="qty-stepper">
              <button
                type="button"
                disabled={cookServings <= 1}
                onClick={() => {
                  setCookServings((s) => Math.max(1, s - 1));
                  setCookQtyOverrides({});
                }}
              >
                −
              </button>
              <span style={{ minWidth: '3.5em', fontWeight: 600 }}>{cookServings} 人</span>
              <button
                type="button"
                onClick={() => {
                  setCookServings((s) => s + 1);
                  setCookQtyOverrides({});
                }}
              >
                ＋
              </button>
            </div>
          </div>

          {cookNeeds.length === 0 ? (
            <div className="muted">這道食譜沒有需要扣庫存的非 pantry 食材。</div>
          ) : (
            <ul className="list">
              {cookNeeds.map((row) => {
                const unit = row.item?.fields[`${domain.id}.unit`];
                const unitText = typeof unit === 'string' && unit ? ` ${unit}` : '';
                const lotMap = new Map((row.item?.stockLots ?? []).map((l) => [l.id, l]));
                return (
                  <li key={row.itemId} style={{ flexDirection: 'column', alignItems: 'stretch', gap: 4 }}>
                    <div className="row spread" style={{ gap: 8 }}>
                      <strong>{row.item?.name ?? '（已刪除的食材）'}</strong>
                      <span className="row" style={{ gap: 4 }}>
                        <input
                          type="number"
                          min={0}
                          step="any"
                          style={{ width: 90 }}
                          aria-label={`${row.item?.name ?? '食材'} 扣量`}
                          value={cookQtyOverrides[row.itemId] ?? String(row.defaultQty)}
                          onChange={(e) =>
                            setCookQtyOverrides((prev) => ({ ...prev, [row.itemId]: e.target.value }))
                          }
                        />
                        {unitText && <span className="muted">{unitText}</span>}
                      </span>
                    </div>
                    <div className="row" style={{ gap: 6 }}>
                      {row.consumePlan.plan.map((p) => {
                        const lot = lotMap.get(p.lotId);
                        const label = lot?.source === 'existing' ? '既有' : '新買';
                        return (
                          <span key={p.lotId} className="chip">
                            {label}批（{lot?.expiresAt ? `到期 ${lot.expiresAt}` : lot?.boughtAt ?? ''}）扣 {fmtQty(p.qty)}{unitText}
                          </span>
                        );
                      })}
                      {row.consumePlan.shortage > 0 && (
                        <span className="chip warn-chip">
                          庫存不足 {fmtQty(row.consumePlan.shortage)}{unitText}
                        </span>
                      )}
                      {row.consumePlan.plan.length === 0 && row.qty > 0 && row.consumePlan.shortage === 0 && (
                        <span className="muted">不扣量</span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="row">
            <label style={{ width: 140 }}>
              評分（選填）
              <select
                value={cookRating}
                onChange={(e) => setCookRating(e.target.value ? (Number(e.target.value) as 1 | 2 | 3 | 4 | 5) : '')}
              >
                <option value="">不評分</option>
                <option value="5">★★★★★ (5)</option>
                <option value="4">★★★★ (4)</option>
                <option value="3">★★★ (3)</option>
                <option value="2">★★ (2)</option>
                <option value="1">★ (1)</option>
              </select>
            </label>
            <label style={{ flex: 1, minWidth: 180 }}>
              心得（選填）
              <input
                placeholder="例如：今天加了一點辣很好吃"
                value={cookNote}
                onChange={(e) => setCookNote(e.target.value)}
              />
            </label>
          </div>

          <div className="row">
            <button type="button" className="primary" disabled={cooking} onClick={confirmCook}>
              {cooking ? '處理中…' : '確認扣庫存並紀錄'}
            </button>
            <button type="button" className="cancel-btn" onClick={() => setShowCookPanel(false)}>
              取消
            </button>
          </div>
        </div>
      )}

      {/* 食材清單 */}
      <div className="card">
        <div className="row spread" style={{ marginBottom: 6 }}>
          <strong style={{ fontSize: '1.08rem' }}>食材清單（{scaled.length} 項）</strong>
          {servings !== recipe.servings && (
            <button type="button" onClick={() => setServings(recipe.servings)}>重設為 {recipe.servings} 人</button>
          )}
        </div>
        {scaled.length === 0 ? (
          <p className="muted">還沒有加入食材，切到「編輯」新增。</p>
        ) : (
          <ul className="list recipe-ingredient-list">
            {scaled.map((e, idx) => {
              const it = itemMap.get(e.itemId);
              const unit = it?.fields[`${domain.id}.unit`];
              return (
                <li key={`${e.itemId}-${idx}`} className="recipe-ingredient-row">
                  <span className="row" style={{ flex: 1, fontWeight: 500, gap: 6, flexWrap: 'nowrap', minWidth: 0 }}>
                    {it && <ItemIcon src={iconForItem(it, domain.id)} size={22} />}
                    <span style={{ minWidth: 0 }}>
                      {it?.name ?? '（已刪除的食材）'}
                      {e.pantry && (
                        <span className="chip" style={{ marginLeft: 6, fontSize: '.75rem', padding: '1px 6px' }}>
                          常備
                        </span>
                      )}
                    </span>
                  </span>
                  {!e.pantry && (
                    <span className="recipe-qty">
                      {fmtQty(e.qty)}
                      {typeof unit === 'string' && unit ? ` ${unit}` : ''}
                    </span>
                  )}
                  {e.note && <span className="muted recipe-note">{e.note}</span>}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* 需要的器具 */}
      {hasGear && (
        <div className="card">
          <strong style={{ display: 'block', marginBottom: 8, fontSize: '1.05rem' }}>需要的器具</strong>
          <div className="row" style={{ gap: 6 }}>
            {gearItems.map((g) => (
              <span key={g.id} className="chip">{g.name}</span>
            ))}
            {extraGearNames.map((n) => (
              <span key={n} className="chip muted">{n}（未對應裝備）</span>
            ))}
          </div>
        </div>
      )}

      {/* 做法步驟 */}
      <div className="card">
        <div className="row spread" style={{ marginBottom: 8 }}>
          <strong style={{ fontSize: '1.08rem' }}>做法步驟</strong>
          {doneSteps.size > 0 && (
            <button type="button" onClick={() => setDoneSteps(new Set())}>重設劃記</button>
          )}
        </div>
        {recipe.steps.length === 0 ? (
          <p className="muted">還沒有填寫步驟，切到「編輯」新增。</p>
        ) : (
          <ol className="recipe-steps">
            {recipe.steps.map((step, idx) => {
              const done = doneSteps.has(idx);
              return (
                <li key={idx}>
                  <button
                    type="button"
                    className={`recipe-step-btn ${done ? 'checked' : ''}`}
                    onClick={() => toggleStep(idx)}
                  >
                    <span className="recipe-step-num">{idx + 1}</span>
                    <span style={{ flex: 1, textAlign: 'left' }}>{step}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        )}
      </div>

      {/* 煮後心得紀錄 */}
      <div className="card">
        <div className="row spread" style={{ marginBottom: 8 }}>
          <strong style={{ fontSize: '1.05rem' }}>煮後心得（{sortedLogs.length}）</strong>
          {!showLogForm && (
            <button type="button" className="primary" onClick={openLogForm}>記一筆</button>
          )}
        </div>

        {showLogForm && (
          <div className="form" style={{ marginBottom: 12, paddingBottom: 12, borderBottom: '1px solid var(--line)' }}>
            <div className="row">
              <label style={{ flex: 1, minWidth: 130 }}>
                日期
                <input type="date" value={logDate} onChange={(e) => setLogDate(e.target.value)} />
              </label>
              <label style={{ width: 90 }}>
                幾人份
                <input
                  type="number"
                  min={1}
                  step={1}
                  value={logServings}
                  onChange={(e) => setLogServings(e.target.value)}
                />
              </label>
              <label style={{ width: 120 }}>
                評分（選填）
                <select
                  value={logRating}
                  onChange={(e) => setLogRating(e.target.value ? (Number(e.target.value) as 1 | 2 | 3 | 4 | 5) : '')}
                >
                  <option value="">不評分</option>
                  <option value="5">★★★★★ (5)</option>
                  <option value="4">★★★★ (4)</option>
                  <option value="3">★★★ (3)</option>
                  <option value="2">★★ (2)</option>
                  <option value="1">★ (1)</option>
                </select>
              </label>
            </div>
            <label>
              心得內容
              <textarea
                rows={3}
                placeholder="例如：洋蔥炒久一點更香、咖哩塊 1.5 盒剛好"
                value={logNote}
                onChange={(e) => setLogNote(e.target.value)}
              />
            </label>
            <div className="row">
              <button type="button" className="primary" disabled={!logNote.trim()} onClick={submitLog}>
                儲存心得
              </button>
              <button type="button" className="cancel-btn" onClick={() => setShowLogForm(false)}>
                取消
              </button>
            </div>
          </div>
        )}

        {sortedLogs.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>還沒有煮後心得，煮完可以記一筆下次更好煮。</p>
        ) : (
          <ul className="list">
            {sortedLogs.map((log) => (
              <li key={log.id} style={{ flexDirection: 'column', alignItems: 'stretch', gap: 4 }}>
                <div className="row spread">
                  <div className="row" style={{ gap: 6 }}>
                    <strong>{log.date}</strong>
                    {log.servings !== undefined && <span className="chip">{log.servings} 人份</span>}
                    {log.rating !== undefined && (
                      <span className="chip">{'★'.repeat(log.rating)}{'☆'.repeat(5 - log.rating)}</span>
                    )}
                  </div>
                  <button type="button" onClick={() => removeLog(log.id)}>刪除</button>
                </div>
                <div style={{ whiteSpace: 'pre-wrap' }}>{log.note}</div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
