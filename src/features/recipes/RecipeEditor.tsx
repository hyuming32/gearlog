import { useMemo, useState } from 'react';
import { loadoutsRepo } from '@/db/repo';
import type {
  ChineseStyle,
  Course,
  Cuisine,
  DietaryTag,
  DomainConfig,
  Item,
  Loadout,
  LoadoutEntry,
  MealTag,
  MedStyle,
  NutritionServings,
  SeaStyle,
  WesternStyle,
} from '@/db/types';
import { groupByCategory } from '@/lib/grouping';
import { CategorySection } from '@/components/CategorySection';
import { QuickAddFood } from '@/components/QuickAddFood';
import {
  CHINESE_STYLES,
  COURSES,
  CUISINES,
  DIETARY_TAGS,
  emptyNutrition,
  MEAL_TAG_META,
  MEAL_TAGS,
  MED_STYLES,
  SEA_STYLES,
  SIX_GROUPS,
  WESTERN_STYLES,
} from './nutrition';
import { DEFAULT_SCENES, recipeOf } from './recipe';

interface RecipeEditorProps {
  loadout: Loadout;
  domain: DomainConfig;
  foods: Item[];
  allGear: Item[];
  gearMap: Map<string, Item>;
}

/** 食譜編輯模式：基本資料、場景、食材（含小數數量與用量說明）、器具、做法步驟 */
export function RecipeEditor({ loadout, domain, foods, allGear, gearMap }: RecipeEditorProps) {
  const recipe = recipeOf(loadout);
  const [customScene, setCustomScene] = useState('');
  const [gearQuery, setGearQuery] = useState('');
  const [stepsText, setStepsText] = useState(() => recipe.steps.join('\n'));
  const [stepsDirty, setStepsDirty] = useState(false);
  const [showNutrition, setShowNutrition] = useState(false);

  const updateRecipe = (patch: Partial<typeof recipe>) => {
    loadoutsRepo.update(loadout.id, { recipe: { ...recipe, ...patch } });
  };

  const entryMap = useMemo(() => {
    const m = new Map<string, LoadoutEntry>();
    for (const e of loadout.entries) {
      if (e.itemId) m.set(e.itemId, e);
    }
    return m;
  }, [loadout.entries]);

  const toggleItem = (itemId: string) => {
    const has = entryMap.has(itemId);
    const entries = has
      ? loadout.entries.filter((e) => e.itemId !== itemId)
      : [...loadout.entries, { itemId, qty: 1 }];
    loadoutsRepo.update(loadout.id, { entries });
  };

  const addItem = (itemId: string) => {
    if (entryMap.has(itemId)) return;
    loadoutsRepo.update(loadout.id, { entries: [...loadout.entries, { itemId, qty: 1 }] });
  };

  const updateEntry = (itemId: string, patch: Partial<LoadoutEntry>) => {
    const entries = loadout.entries.map((e) => (e.itemId === itemId ? { ...e, ...patch } : e));
    loadoutsRepo.update(loadout.id, { entries });
  };

  const toggleScene = (scene: string) => {
    const cur = recipe.scenes ?? [];
    const next = cur.includes(scene) ? cur.filter((s) => s !== scene) : [...cur, scene];
    updateRecipe({ scenes: next.length > 0 ? next : undefined });
  };

  const toggleTag = (tag: MealTag) => {
    const cur = recipe.tags ?? [];
    const next = cur.includes(tag) ? cur.filter((t) => t !== tag) : [...cur, tag];
    updateRecipe({ tags: next.length > 0 ? next : undefined });
  };

  const toggleDietary = (tag: DietaryTag) => {
    const cur = recipe.dietary ?? [];
    const next = cur.includes(tag) ? cur.filter((t) => t !== tag) : [...cur, tag];
    updateRecipe({ dietary: next.length > 0 ? next : undefined });
  };

  const updateNutritionField = (key: keyof NutritionServings, rawValue: string) => {
    const base = recipe.nutrition ? { ...recipe.nutrition } : emptyNutrition();
    if (rawValue === '') {
      base[key] = 0;
    } else {
      const n = Number(rawValue);
      if (!Number.isFinite(n) || n < 0) return;
      base[key] = Math.round(n * 10) / 10;
    }
    updateRecipe({ nutrition: base });
  };

  const addCustomScene = () => {
    const s = customScene.trim();
    if (!s) return;
    const cur = recipe.scenes ?? [];
    if (!cur.includes(s)) updateRecipe({ scenes: [...cur, s] });
    setCustomScene('');
  };

  const sceneOptions = useMemo(() => {
    const set = new Set<string>(DEFAULT_SCENES);
    for (const s of recipe.scenes ?? []) set.add(s);
    return [...set];
  }, [recipe.scenes]);

  const toggleGear = (gearId: string) => {
    const cur = recipe.gearItemIds;
    const next = cur.includes(gearId) ? cur.filter((id) => id !== gearId) : [...cur, gearId];
    updateRecipe({ gearItemIds: next });
  };

  const removeGearName = (name: string) => {
    const next = (recipe.gearNames ?? []).filter((n) => n !== name);
    updateRecipe({ gearNames: next.length > 0 ? next : undefined });
  };

  const filteredGear = useMemo(() => {
    const q = gearQuery.trim().toLowerCase();
    const list = allGear.filter((g) => !q || g.name.toLowerCase().includes(q));
    return list.slice(0, 30);
  }, [allGear, gearQuery]);

  const foodGroups = useMemo(
    () =>
      groupByCategory(
        foods,
        domain,
        (i) => i.category[domain.id] || '其他',
        () => 'normal',
        (i) => i.name,
      ),
    [foods, domain],
  );

  const commitSteps = (text: string) => {
    const steps = text
      .split('\n')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    updateRecipe({ steps });
    setStepsDirty(false);
  };

  return (
    <div className="recipe-editor">
      {/* 基本資訊 */}
      <div className="card form">
        <strong>基本資料</strong>
        <label>
          食譜名稱
          <input
            value={loadout.name}
            onChange={(e) => loadoutsRepo.update(loadout.id, { name: e.target.value })}
          />
        </label>
        <div className="row">
          <label style={{ flex: 1, minWidth: 110 }}>
            基準人數
            <input
              type="number"
              min={1}
              step={1}
              value={recipe.servings}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (Number.isFinite(n) && n > 0) updateRecipe({ servings: Math.round(n) });
              }}
            />
          </label>
          <label style={{ flex: 1, minWidth: 110 }}>
            大約時間（分鐘）
            <input
              type="number"
              min={0}
              step={5}
              placeholder="選填"
              value={recipe.timeMin ?? ''}
              onChange={(e) => {
                const v = e.target.value;
                updateRecipe({ timeMin: v === '' ? undefined : Math.max(0, Math.round(Number(v))) });
              }}
            />
          </label>
        </div>

        <div>
          <div className="muted" style={{ marginBottom: 6 }}>適合場景</div>
          <div className="row" style={{ gap: 6, marginBottom: 8 }}>
            {sceneOptions.map((scene) => {
              const active = (recipe.scenes ?? []).includes(scene);
              return (
                <button
                  key={scene}
                  type="button"
                  className={`chip ${active ? 'chip-active' : ''}`}
                  onClick={() => toggleScene(scene)}
                >
                  {scene}
                </button>
              );
            })}
          </div>
          <div className="row">
            <input
              style={{ flex: 1, minWidth: 120 }}
              placeholder="自訂場景，例如 冬天"
              value={customScene}
              onChange={(e) => setCustomScene(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  addCustomScene();
                }
              }}
            />
            <button type="button" onClick={addCustomScene} disabled={!customScene.trim()}>新增場景</button>
          </div>
        </div>

        <label>
          整體備註（選填）
          <textarea
            rows={4}
            placeholder="例如：露營前一天先在家切好料"
            value={loadout.notes ?? ''}
            onChange={(e) => loadoutsRepo.update(loadout.id, { notes: e.target.value || undefined })}
          />
        </label>

        <div className="row" style={{ alignItems: 'flex-end', gap: 12 }}>
          <label style={{ flex: 1, minWidth: 140 }}>
            菜色類別（一週菜單用）
            <select
              value={recipe.course ?? ''}
              onChange={(e) =>
                updateRecipe({ course: e.target.value ? (e.target.value as Course) : undefined })
              }
            >
              <option value="">未指定</option>
              {COURSES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </label>
          <label style={{ flex: 1, minWidth: 120 }}>
            料理風格
            <select
              value={recipe.cuisine ?? ''}
              onChange={(e) => {
                const nextCuisine = e.target.value ? (e.target.value as Cuisine) : undefined;
                updateRecipe({
                  cuisine: nextCuisine,
                  ...(nextCuisine !== '中式' ? { chineseStyle: undefined } : {}),
                  ...(nextCuisine !== '西式' ? { westernStyle: undefined } : {}),
                  ...(nextCuisine !== '地中海' ? { medStyle: undefined } : {}),
                  ...(nextCuisine !== '東南亞' ? { seaStyle: undefined } : {}),
                });
              }}
            >
              <option value="">未指定</option>
              {CUISINES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </label>
          {recipe.cuisine === '中式' && (
            <label style={{ flex: 1, minWidth: 120 }}>
              中式細分
              <select
                value={recipe.chineseStyle ?? ''}
                onChange={(e) =>
                  updateRecipe({
                    chineseStyle: e.target.value ? (e.target.value as ChineseStyle) : undefined,
                  })
                }
              >
                <option value="">未指定</option>
                {CHINESE_STYLES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </label>
          )}
          {recipe.cuisine === '西式' && (
            <label style={{ flex: 1, minWidth: 120 }}>
              西式細分
              <select
                value={recipe.westernStyle ?? ''}
                onChange={(e) =>
                  updateRecipe({
                    westernStyle: e.target.value ? (e.target.value as WesternStyle) : undefined,
                  })
                }
              >
                <option value="">未指定</option>
                {WESTERN_STYLES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </label>
          )}
          {recipe.cuisine === '地中海' && (
            <label style={{ flex: 1, minWidth: 120 }}>
              地中海細分
              <select
                value={recipe.medStyle ?? ''}
                onChange={(e) =>
                  updateRecipe({
                    medStyle: e.target.value ? (e.target.value as MedStyle) : undefined,
                  })
                }
              >
                <option value="">未指定</option>
                {MED_STYLES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </label>
          )}
          {recipe.cuisine === '東南亞' && (
            <label style={{ flex: 1, minWidth: 120 }}>
              東南亞細分
              <select
                value={recipe.seaStyle ?? ''}
                onChange={(e) =>
                  updateRecipe({
                    seaStyle: e.target.value ? (e.target.value as SeaStyle) : undefined,
                  })
                }
              >
                <option value="">未指定</option>
                {SEA_STYLES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </label>
          )}
          {recipe.cuisine !== '地中海' && (
            <label className="row" style={{ gap: 6, paddingBottom: 6, cursor: 'pointer', whiteSpace: 'nowrap' }}>
              <input
                type="checkbox"
                checked={Boolean(recipe.mediterranean)}
                onChange={(e) =>
                  updateRecipe({ mediterranean: e.target.checked ? true : undefined })
                }
              />
              地中海飲食
            </label>
          )}
          <label className="row" style={{ gap: 6, paddingBottom: 6, cursor: 'pointer', whiteSpace: 'nowrap' }}>
            <input
              type="checkbox"
              checked={Boolean(recipe.hotpot)}
              onChange={(e) => updateRecipe({ hotpot: e.target.checked ? true : undefined })}
            />
            鍋物
          </label>
        </div>

        <div>
          <div className="muted" style={{ marginBottom: 6 }}>用途／飲食（可複選）</div>
          <div className="row" style={{ gap: 6 }}>
            {DIETARY_TAGS.map((tag) => {
              const active = (recipe.dietary ?? []).includes(tag);
              return (
                <button
                  key={tag}
                  type="button"
                  className={`chip ${active ? 'chip-active' : ''}`}
                  onClick={() => toggleDietary(tag)}
                >
                  {tag}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <div className="muted" style={{ marginBottom: 6 }}>類型標籤（今天想吃篩選用，可多選）</div>
          <div className="row" style={{ gap: 6 }}>
            {MEAL_TAGS.map((tag) => {
              const active = (recipe.tags ?? []).includes(tag);
              const meta = MEAL_TAG_META[tag];
              return (
                <button
                  key={tag}
                  type="button"
                  className="chip"
                  style={
                    active
                      ? { background: meta.bg, borderColor: meta.border, color: meta.color, fontWeight: 600 }
                      : undefined
                  }
                  onClick={() => toggleTag(tag)}
                >
                  {meta.emoji} {tag}
                </button>
              );
            })}
          </div>
        </div>

        <div style={{ borderTop: '1px solid var(--line)', paddingTop: 8 }}>
          <button
            type="button"
            className="collapse-btn"
            onClick={() => setShowNutrition((v) => !v)}
          >
            <span>{showNutrition ? '▾' : '▸'}</span>
            <strong>營養份數（每 1 人份，台灣每日飲食指南）</strong>
            {recipe.nutrition && (
              <span className="muted" style={{ fontSize: '.82rem' }}>已填寫</span>
            )}
          </button>
          {showNutrition && (
            <div style={{ marginTop: 8 }}>
              <div className="nutrition-grid">
                {SIX_GROUPS.map((g) => (
                  <label key={g.key}>
                    <span>
                      {g.label}（{g.unit}）
                    </span>
                    <input
                      type="number"
                      min={0}
                      step={0.5}
                      value={recipe.nutrition ? recipe.nutrition[g.key] : 0}
                      onChange={(e) => updateNutritionField(g.key, e.target.value)}
                    />
                    <span className="muted" style={{ fontSize: '.78rem' }}>{g.desc}</span>
                  </label>
                ))}
              </div>
              {recipe.nutrition && (
                <div className="row" style={{ marginTop: 8 }}>
                  <button
                    type="button"
                    onClick={() => updateRecipe({ nutrition: undefined })}
                  >
                    清除營養份數
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 快速新增食材 */}
      <div className="card add-food">
        <strong>快速新增食材到這份食譜</strong>
        <QuickAddFood domain={domain} onAdd={(it) => addItem(it.id)} />
      </div>

      {/* 勾選食材 */}
      <div className="card">
        <strong style={{ display: 'block', marginBottom: 6 }}>
          勾選食材（已選 {entryMap.size} 項，數量可輸入小數）
        </strong>
        {foodGroups.map((g) => {
          const selectedCount = g.rows.filter((i) => entryMap.has(i.id)).length;
          return (
            <CategorySection
              key={g.category}
              scope="loadout"
              domainId={domain.id}
              category={g.category}
              summary={`已選 ${selectedCount}／${g.rows.length} 項`}
            >
              <ul className="list">
                {g.rows.map((i) => {
                  const entry = entryMap.get(i.id);
                  const unit = i.fields[`${domain.id}.unit`];
                  return (
                    <li key={i.id} style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
                      <div className="row" style={{ flexWrap: 'nowrap' }}>
                        <input
                          type="checkbox"
                          checked={Boolean(entry)}
                          onChange={() => toggleItem(i.id)}
                        />
                        <span style={{ flex: 1, minWidth: 0 }}>{i.name}</span>
                        {entry && (
                          <div className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
                            <input
                              type="number"
                              min={0.1}
                              step="any"
                              style={{ width: 68, textAlign: 'right' }}
                              aria-label={`${i.name} 數量`}
                              value={entry.qty}
                              onChange={(e) => {
                                const n = Number(e.target.value);
                                if (Number.isFinite(n) && n > 0) updateEntry(i.id, { qty: n });
                              }}
                            />
                            {typeof unit === 'string' && unit && (
                              <span className="muted" style={{ fontSize: '.85rem' }}>{unit}</span>
                            )}
                          </div>
                        )}
                      </div>
                      {entry && (
                        <div className="row" style={{ paddingLeft: 26, gap: 8, flexWrap: 'nowrap' }}>
                          <input
                            style={{ flex: 1, minWidth: 0 }}
                            placeholder="用量說明（選填，例如 2 大匙、適量）"
                            value={entry.note ?? ''}
                            onChange={(e) => updateEntry(i.id, { note: e.target.value || undefined })}
                          />
                          <label className="row" style={{ gap: 4, flexWrap: 'nowrap', whiteSpace: 'nowrap', fontSize: '.85rem' }}>
                            <input
                              type="checkbox"
                              checked={Boolean(entry.pantry)}
                              onChange={(e) => updateEntry(i.id, { pantry: e.target.checked ? true : undefined })}
                            />
                            常備
                          </label>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </CategorySection>
          );
        })}
      </div>

      {/* 需要的器具 */}
      <div className="card form">
        <strong>需要的器具</strong>
        {(recipe.gearItemIds.length > 0 || (recipe.gearNames ?? []).length > 0) && (
          <div className="row" style={{ gap: 6 }}>
            {recipe.gearItemIds.map((id) => {
              const g = gearMap.get(id);
              return (
                <span key={id} className="chip chip-active" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  {g?.name ?? '（已刪除的裝備）'}
                  <button
                    type="button"
                    className="chip-x"
                    aria-label="移除器具"
                    onClick={() => toggleGear(id)}
                  >
                    ✕
                  </button>
                </span>
              );
            })}
            {(recipe.gearNames ?? []).map((n) => (
              <span key={n} className="chip" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                {n}（未對應）
                <button
                  type="button"
                  className="chip-x"
                  aria-label="移除器具名稱"
                  onClick={() => removeGearName(n)}
                >
                  ✕
                </button>
              </span>
            ))}
          </div>
        )}
        <input
          placeholder="搜尋裝備庫中的器具（排除採買領域與願望清單）"
          value={gearQuery}
          onChange={(e) => setGearQuery(e.target.value)}
        />
        {allGear.length === 0 ? (
          <div className="muted">目前其他領域還沒有裝備可以挑選。</div>
        ) : (
          <div className="row" style={{ gap: 6, maxHeight: 160, overflowY: 'auto' }}>
            {filteredGear.map((g) => {
              const selected = recipe.gearItemIds.includes(g.id);
              return (
                <button
                  key={g.id}
                  type="button"
                  className={`chip ${selected ? 'chip-active' : ''}`}
                  onClick={() => toggleGear(g.id)}
                >
                  {selected ? '✓ ' : '+ '}{g.name}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 做法步驟 */}
      <div className="card form">
        <div className="row spread">
          <strong>做法步驟（一行一步）</strong>
          {stepsDirty && (
            <button type="button" className="primary" onClick={() => commitSteps(stepsText)}>
              儲存步驟
            </button>
          )}
        </div>
        <textarea
          rows={6}
          placeholder={'洋蔥切塊炒軟\n加肉炒到變色\n加水煮滾後放咖哩塊'}
          value={stepsText}
          onChange={(e) => {
            setStepsText(e.target.value);
            setStepsDirty(true);
          }}
          onBlur={() => {
            if (stepsDirty) commitSteps(stepsText);
          }}
        />
        <span className="muted">空白行會自動忽略；離開輸入框或按「儲存步驟」時存檔。</span>
      </div>
    </div>
  );
}
