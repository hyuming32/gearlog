import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/db';
import { loadoutsRepo } from '@/db/repo';
import type { DomainConfig, Item } from '@/db/types';
import { useDomain } from '@/app/DomainContext';
import { useItems } from '@/features/locker/useItems';
import { isShopping, isWishlist } from '@/lib/domainKind';
import { recipeOf } from './recipe';
import { RecipeView } from './RecipeView';
import { RecipeEditor } from './RecipeEditor';
import { RecipeIOPanel } from './RecipeIOPanel';
import { TodayCravingPanel } from './TodayCravingPanel';
import { WeekPlanPanel } from './WeekPlanPanel';

/** 採買類領域的食譜頁：卡片列表、檢視模式、編輯模式、JSON 匯入匯出 */
export function RecipePage({ domain }: { domain: DomainConfig }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const { domains } = useDomain();

  const foods = useItems(domain.id);
  const foodMap = useMemo(() => new Map(foods.map((i) => [i.id, i])), [foods]);

  const loadouts =
    useLiveQuery(
      () => db.loadouts.where('domain').equals(domain.id).filter((l) => !l.deleted).toArray(),
      [domain.id],
    ) ?? [];

  // 非 shopping 領域、未刪除、非 wishlist 的所有裝備（供器具選擇與名稱解析）
  const nonShoppingIds = useMemo(
    () => new Set(domains.filter((d) => !isShopping(d)).map((d) => d.id)),
    [domains],
  );
  const allDbItems = useLiveQuery(() => db.items.filter((i) => !i.deleted).toArray(), []) ?? [];
  const allGear = useMemo(
    () =>
      allDbItems.filter(
        (i) => !isWishlist(i) && i.domains.some((dId) => nonShoppingIds.has(dId)),
      ),
    [allDbItems, nonShoppingIds],
  );
  const gearMap = useMemo(() => new Map<string, Item>(allGear.map((i) => [i.id, i])), [allGear]);
  const allItemsMap = useMemo(() => new Map<string, Item>(allDbItems.map((i) => [i.id, i])), [allDbItems]);

  const [selectedId, setSelectedId] = useState<string | undefined>(() => searchParams.get('recipe') ?? undefined);
  const [mode, setMode] = useState<'view' | 'edit'>('view');
  const [activeTab, setActiveTab] = useState<'recipes' | 'craving' | 'weekplan'>('recipes');
  const [search, setSearch] = useState('');
  const [sceneFilter, setSceneFilter] = useState<string>('');
  const [showIO, setShowIO] = useState(false);

  // 讀取 URL query ?recipe=<id>，從採買清單點 chip 跳轉時自動開啟該食譜
  useEffect(() => {
    const qId = searchParams.get('recipe');
    if (qId) {
      setSelectedId(qId);
      setMode('view');
    }
  }, [searchParams]);

  const selected = loadouts.find((l) => l.id === selectedId);

  const allScenes = useMemo(() => {
    const s = new Set<string>();
    for (const l of loadouts) {
      for (const sc of recipeOf(l).scenes ?? []) s.add(sc);
    }
    return [...s];
  }, [loadouts]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return loadouts.filter((l) => {
      if (q && !l.name.toLowerCase().includes(q)) return false;
      if (sceneFilter && !(recipeOf(l).scenes ?? []).includes(sceneFilter)) return false;
      return true;
    });
  }, [loadouts, search, sceneFilter]);

  const openRecipe = (id: string, nextMode: 'view' | 'edit' = 'view') => {
    setSelectedId(id);
    setMode(nextMode);
    setSearchParams({ recipe: id }, { replace: true });
  };

  const backToList = () => {
    setSelectedId(undefined);
    setSearchParams({}, { replace: true });
  };

  const createRecipe = async () => {
    const name = prompt('食譜名稱', '新食譜');
    if (!name || !name.trim()) return;
    const l = await loadoutsRepo.add({
      name: name.trim(),
      domain: domain.id,
      isTemplate: true,
      entries: [],
      recipe: { servings: 2, steps: [], gearItemIds: [], cookLogs: [] },
    });
    openRecipe(l.id, 'edit');
  };

  const renameSelected = () => {
    if (!selected) return;
    const name = prompt('食譜名稱', selected.name);
    if (name && name.trim()) loadoutsRepo.update(selected.id, { name: name.trim() });
  };

  const duplicateSelected = async () => {
    if (!selected) return;
    const r = recipeOf(selected);
    const copy = await loadoutsRepo.add({
      name: `${selected.name}（複製）`,
      domain: domain.id,
      isTemplate: true,
      entries: selected.entries.map((e) => ({ ...e })),
      ...(selected.notes ? { notes: selected.notes } : {}),
      recipe: {
        ...r,
        scenes: r.scenes ? [...r.scenes] : undefined,
        steps: [...r.steps],
        gearItemIds: [...r.gearItemIds],
        gearNames: r.gearNames ? [...r.gearNames] : undefined,
        cookLogs: [],
      },
    });
    openRecipe(copy.id, 'edit');
  };

  const removeSelected = async () => {
    if (!selected) return;
    if (!confirm(`確定要刪除食譜「${selected.name}」？已經建立的採買清單不受影響。`)) return;
    await loadoutsRepo.remove(selected.id);
    backToList();
  };

  if (selected) {
    return (
      <>
        <div className="card row spread">
          <div className="row" style={{ gap: 6 }}>
            <button type="button" onClick={backToList}>← 列表</button>
            <button
              type="button"
              className={mode === 'view' ? 'primary' : ''}
              onClick={() => setMode('view')}
            >
              檢視
            </button>
            <button
              type="button"
              className={mode === 'edit' ? 'primary' : ''}
              onClick={() => setMode('edit')}
            >
              編輯
            </button>
          </div>
          <div className="row" style={{ gap: 6 }}>
            <button type="button" onClick={renameSelected}>改名</button>
            <button type="button" onClick={duplicateSelected}>複製一份</button>
            <button type="button" onClick={removeSelected}>刪除</button>
          </div>
        </div>

        {mode === 'view' ? (
          <RecipeView loadout={selected} domain={domain} itemMap={foodMap} gearMap={gearMap} />
        ) : (
          <RecipeEditor
            loadout={selected}
            domain={domain}
            foods={foods}
            allGear={allGear}
            gearMap={gearMap}
          />
        )}
      </>
    );
  }

  const openIOFromTab = () => {
    setActiveTab('recipes');
    setShowIO(true);
  };

  return (
    <>
      <div className="card" style={{ padding: 8 }}>
        <div className="segmented">
          <button
            type="button"
            className={activeTab === 'recipes' ? 'on' : ''}
            style={{ flex: 1 }}
            onClick={() => setActiveTab('recipes')}
          >
            📖 食譜
          </button>
          <button
            type="button"
            className={activeTab === 'craving' ? 'on' : ''}
            style={{ flex: 1 }}
            onClick={() => setActiveTab('craving')}
          >
            🍽 今天想吃
          </button>
          <button
            type="button"
            className={activeTab === 'weekplan' ? 'on' : ''}
            style={{ flex: 1 }}
            onClick={() => setActiveTab('weekplan')}
          >
            📅 一週菜單
          </button>
        </div>
      </div>

      {activeTab === 'craving' ? (
        <TodayCravingPanel
          domain={domain}
          loadouts={loadouts}
          foodMap={foodMap}
          onOpenRecipe={(id) => openRecipe(id, 'view')}
          onOpenIO={openIOFromTab}
        />
      ) : activeTab === 'weekplan' ? (
        <WeekPlanPanel
          domain={domain}
          loadouts={loadouts}
          foods={foods}
          foodMap={foodMap}
          onOpenRecipe={(id) => openRecipe(id, 'view')}
          onOpenIO={openIOFromTab}
        />
      ) : (
        <>
          <div className="card form">
            <div className="row spread">
              <strong style={{ fontSize: '1.1rem' }}>📖 食譜（{loadouts.length}）</strong>
              <div className="row" style={{ gap: 6 }}>
                <button type="button" onClick={() => setShowIO((v) => !v)}>
                  匯入 / 匯出
                </button>
                <button type="button" className="primary" onClick={createRecipe}>
                  ＋ 新食譜
                </button>
              </div>
            </div>

            <div className="row">
              <input
                style={{ flex: 1, minWidth: 160 }}
                placeholder="搜尋食譜名稱…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {sceneFilter && (
                <button type="button" onClick={() => setSceneFilter('')}>清除場景</button>
              )}
            </div>

            {allScenes.length > 0 && (
              <div className="row" style={{ gap: 6 }}>
                <button
                  type="button"
                  className={`chip ${sceneFilter === '' ? 'chip-active' : ''}`}
                  onClick={() => setSceneFilter('')}
                >
                  全部
                </button>
                {allScenes.map((s) => (
                  <button
                    key={s}
                    type="button"
                    className={`chip ${sceneFilter === s ? 'chip-active' : ''}`}
                    onClick={() => setSceneFilter((prev) => (prev === s ? '' : s))}
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>

          {showIO && (
            <RecipeIOPanel
              domain={domain}
              loadouts={loadouts}
              allItemsMap={allItemsMap}
              onClose={() => setShowIO(false)}
            />
          )}

          {filtered.length === 0 ? (
            <div className="card muted">
              {loadouts.length === 0
                ? '還沒有食譜，點右上角「＋ 新食譜」或用「匯入 / 匯出」匯入 JSON。'
                : '找不到符合條件的食譜。'}
            </div>
          ) : (
            <div className="recipe-grid">
              {filtered.map((l) => {
                const r = recipeOf(l);
                const ingCount = l.entries.filter((e) => e.itemId).length;
                return (
                  <button
                    key={l.id}
                    type="button"
                    className="card recipe-card"
                    onClick={() => openRecipe(l.id, 'view')}
                  >
                    <div className="recipe-card-title">{l.name}</div>
                    <div className="row" style={{ gap: 6, marginTop: 6 }}>
                      <span className="chip">{r.servings} 人份</span>
                      {r.timeMin !== undefined && <span className="chip">約 {r.timeMin} 分鐘</span>}
                      {r.course && <span className="chip">{r.course}</span>}
                      <span className="chip">{ingCount} 項食材</span>
                    </div>
                    {(r.scenes ?? []).length > 0 && (
                      <div className="row" style={{ gap: 4, marginTop: 6 }}>
                        {(r.scenes ?? []).map((s) => (
                          <span key={s} className="muted" style={{ fontSize: '.8rem' }}>#{s}</span>
                        ))}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </>
      )}
    </>
  );
}
