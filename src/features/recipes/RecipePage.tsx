import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/db';
import { loadoutsRepo } from '@/db/repo';
import type { DomainConfig, Item } from '@/db/types';
import { useDomain } from '@/app/DomainContext';
import { useItems } from '@/features/locker/useItems';
import { isShopping, isWishlist } from '@/lib/domainKind';
import { ingredientGroupOf } from './ingredientGroups';
import { recipeOf } from './recipe';
import { RecipeBrowser } from './RecipeBrowser';
import { RecipeView } from './RecipeView';
import { RecipeEditor } from './RecipeEditor';
import { RecipeIOPanel } from './RecipeIOPanel';
import { TodayCravingPanel } from './TodayCravingPanel';
import { WeekPlanPanel } from './WeekPlanPanel';

type RecipeTab = 'recipes' | 'craving' | 'weekplan';

/** 採買類領域的食譜頁：共用 RecipeBrowser 檢視列表、編輯模式、JSON 匯入匯出、今天想吃、一週菜單 */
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

  const qRecipe = searchParams.get('recipe');
  const qGroup = searchParams.get('group');
  const qIngredient = searchParams.get('ingredient');
  const qTab = searchParams.get('tab');

  const [selectedId, setSelectedId] = useState<string | undefined>(() => qRecipe ?? undefined);
  const [mode, setMode] = useState<'view' | 'edit'>('view');
  const [activeTab, setActiveTab] = useState<RecipeTab>(() => {
    if (qTab === 'weekplan' || qTab === 'craving' || qTab === 'recipes') return qTab;
    return 'recipes';
  });
  const [groupFilter, setGroupFilter] = useState<string>(() => {
    if (qGroup) return qGroup;
    return qIngredient ? (ingredientGroupOf(qIngredient) ?? '') : '';
  });
  const [ingredientFilter, setIngredientFilter] = useState<string>(() => qIngredient ?? '');
  const [showIO, setShowIO] = useState(false);

  // 讀取 URL query：?recipe=<id>、?tab=weekplan|craving|recipes、?ingredient=<name> 或 ?group=<group>
  useEffect(() => {
    if (qRecipe) {
      setSelectedId(qRecipe);
      setMode('view');
      return;
    }
    if (qTab === 'weekplan' || qTab === 'craving' || qTab === 'recipes') {
      setSelectedId(undefined);
      setActiveTab(qTab);
    }
    if (qIngredient) {
      setSelectedId(undefined);
      setActiveTab('recipes');
      setIngredientFilter(qIngredient);
      setGroupFilter(ingredientGroupOf(qIngredient) ?? '');
    } else if (qGroup) {
      setSelectedId(undefined);
      setActiveTab('recipes');
      setGroupFilter(qGroup);
      setIngredientFilter('');
    }
  }, [qRecipe, qTab, qGroup, qIngredient]);

  const selected = loadouts.find((l) => l.id === selectedId);

  const clearIngredientQueryParams = () => {
    if (searchParams.has('ingredient') || searchParams.has('group')) {
      const next = new URLSearchParams(searchParams);
      next.delete('ingredient');
      next.delete('group');
      setSearchParams(next, { replace: true });
    }
  };

  const openRecipe = (id: string, nextMode: 'view' | 'edit' = 'view') => {
    setSelectedId(id);
    setMode(nextMode);
    const next = new URLSearchParams(searchParams);
    next.set('recipe', id);
    setSearchParams(next, { replace: true });
  };

  const backToList = () => {
    setSelectedId(undefined);
    const next = new URLSearchParams(searchParams);
    next.delete('recipe');
    setSearchParams(next, { replace: true });
  };

  const switchTab = (tab: RecipeTab) => {
    setActiveTab(tab);
    if (searchParams.has('tab')) {
      const next = new URLSearchParams(searchParams);
      next.delete('tab');
      setSearchParams(next, { replace: true });
    }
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
    switchTab('recipes');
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
            onClick={() => switchTab('recipes')}
          >
            📖 食譜
          </button>
          <button
            type="button"
            className={activeTab === 'craving' ? 'on' : ''}
            style={{ flex: 1 }}
            onClick={() => switchTab('craving')}
          >
            🍽 今天想吃
          </button>
          <button
            type="button"
            className={activeTab === 'weekplan' ? 'on' : ''}
            style={{ flex: 1 }}
            onClick={() => switchTab('weekplan')}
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
          <div className="card row spread">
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

          {showIO && (
            <RecipeIOPanel
              domain={domain}
              loadouts={loadouts}
              allItemsMap={allItemsMap}
              onClose={() => setShowIO(false)}
            />
          )}

          <RecipeBrowser
            key={`${groupFilter}|${ingredientFilter}`}
            domain={domain}
            loadouts={loadouts}
            foodMap={foodMap}
            mode="view"
            onOpenRecipe={(id) => openRecipe(id, 'view')}
            initialGroupFilter={groupFilter}
            initialIngredientFilter={ingredientFilter}
            onClearExternalFilter={() => {
              setGroupFilter('');
              setIngredientFilter('');
              clearIngredientQueryParams();
            }}
          />
        </>
      )}
    </>
  );
}
