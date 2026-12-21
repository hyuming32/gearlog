import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/db';
import { loadoutsRepo } from '@/db/repo';
import type { DomainConfig, Item } from '@/db/types';
import { useDomain } from '@/app/DomainContext';
import { useItems } from '@/features/locker/useItems';
import { isShopping, isWishlist } from '@/lib/domainKind';
import { stockOf } from '@/features/stock/stock';
import { INGREDIENT_GROUPS, ingredientGroupOf } from './ingredientGroups';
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
  const [groupFilter, setGroupFilter] = useState<string>(() => {
    const qGroup = searchParams.get('group');
    if (qGroup) return qGroup;
    const qIng = searchParams.get('ingredient');
    return qIng ? (ingredientGroupOf(qIng) ?? '') : '';
  });
  const [ingredientFilter, setIngredientFilter] = useState<string>(() => searchParams.get('ingredient') ?? '');
  const [showIO, setShowIO] = useState(false);

  const qRecipe = searchParams.get('recipe');
  const qGroup = searchParams.get('group');
  const qIngredient = searchParams.get('ingredient');

  // 讀取 URL query：?recipe=<id> 自動開啟食譜；?ingredient=<name> 或 ?group=<group> 套用食材篩選
  useEffect(() => {
    if (qRecipe) {
      setSelectedId(qRecipe);
      setMode('view');
      return;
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
  }, [qRecipe, qGroup, qIngredient]);

  const selected = loadouts.find((l) => l.id === selectedId);

  const allScenes = useMemo(() => {
    const s = new Set<string>();
    for (const l of loadouts) {
      for (const sc of recipeOf(l).scenes ?? []) s.add(sc);
    }
    return [...s];
  }, [loadouts]);

  // 統計目前食譜庫各主食材群組與群組內具體食材的食譜數（排除 pantry）
  const groupStats = useMemo(() => {
    const groupRecipeCounts = new Map<string, number>();
    const groupItems = new Map<string, Map<string, number>>();
    for (const g of INGREDIENT_GROUPS) {
      groupRecipeCounts.set(g.name, 0);
      groupItems.set(g.name, new Map());
    }

    for (const l of loadouts) {
      const seenGroups = new Set<string>();
      const seenGroupItems = new Map<string, Set<string>>();
      for (const e of l.entries) {
        if (!e.itemId || e.pantry) continue;
        const item = foodMap.get(e.itemId);
        if (!item) continue;
        const grp = ingredientGroupOf(item.name, item.category[domain.id]);
        if (!grp) continue;
        seenGroups.add(grp);
        let itemSet = seenGroupItems.get(grp);
        if (!itemSet) {
          itemSet = new Set();
          seenGroupItems.set(grp, itemSet);
        }
        itemSet.add(item.name);
      }
      for (const grp of seenGroups) {
        groupRecipeCounts.set(grp, (groupRecipeCounts.get(grp) ?? 0) + 1);
      }
      for (const [grp, names] of seenGroupItems.entries()) {
        const m = groupItems.get(grp);
        if (!m) continue;
        for (const name of names) {
          m.set(name, (m.get(name) ?? 0) + 1);
        }
      }
    }

    const groups = INGREDIENT_GROUPS.map((g) => ({
      ...g,
      count: groupRecipeCounts.get(g.name) ?? 0,
    })).filter((g) => g.count > 0);

    const subItemsByGroup = new Map<string, { name: string; count: number }[]>();
    for (const [grp, m] of groupItems.entries()) {
      const list = [...m.entries()]
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-Hant'));
      subItemsByGroup.set(grp, list);
    }

    return { groups, subItemsByGroup };
  }, [loadouts, foodMap, domain.id]);

  const activeSubItems = groupFilter ? (groupStats.subItemsByGroup.get(groupFilter) ?? []) : [];
  const isIngredientFiltering = Boolean(groupFilter || ingredientFilter);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list: { loadout: typeof loadouts[number]; inStock: boolean }[] = [];

    for (const l of loadouts) {
      if (sceneFilter && !(recipeOf(l).scenes ?? []).includes(sceneFilter)) continue;

      const resolvedEntries = l.entries
        .map((e) => (e.itemId ? { entry: e, item: foodMap.get(e.itemId) } : null))
        .filter((x): x is { entry: typeof l.entries[number]; item: Item } => Boolean(x?.item));

      if (q) {
        const nameMatch = l.name.toLowerCase().includes(q);
        const ingMatch = resolvedEntries.some(({ item }) => item.name.toLowerCase().includes(q));
        if (!nameMatch && !ingMatch) continue;
      }

      let inStock = false;
      if (ingredientFilter) {
        const matched = resolvedEntries.filter(
          ({ item }) => item.name === ingredientFilter,
        );
        if (matched.length === 0) continue;
        inStock = matched.some(({ item }) => stockOf(item) > 0);
      } else if (groupFilter) {
        const matched = resolvedEntries.filter(
          ({ entry, item }) => !entry.pantry && ingredientGroupOf(item.name, item.category[domain.id]) === groupFilter,
        );
        if (matched.length === 0) continue;
        inStock = matched.some(({ item }) => stockOf(item) > 0);
      }

      list.push({ loadout: l, inStock });
    }

    if (isIngredientFiltering) {
      list.sort((a, b) => {
        if (a.inStock !== b.inStock) return a.inStock ? -1 : 1;
        return 0;
      });
    }

    return list;
  }, [loadouts, foodMap, domain.id, search, sceneFilter, groupFilter, ingredientFilter, isIngredientFiltering]);

  const clearIngredientQueryParams = () => {
    if (searchParams.has('ingredient') || searchParams.has('group')) {
      const next = new URLSearchParams(searchParams);
      next.delete('ingredient');
      next.delete('group');
      setSearchParams(next, { replace: true });
    }
  };

  const toggleGroupFilter = (name: string) => {
    setGroupFilter((prev) => (prev === name ? '' : name));
    setIngredientFilter('');
    clearIngredientQueryParams();
  };

  const toggleIngredientFilter = (name: string) => {
    setIngredientFilter((prev) => (prev === name ? '' : name));
    clearIngredientQueryParams();
  };

  const clearIngredientFilters = () => {
    setGroupFilter('');
    setIngredientFilter('');
    clearIngredientQueryParams();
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
                placeholder="搜尋食譜或食材…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {(sceneFilter || isIngredientFiltering) && (
                <button
                  type="button"
                  onClick={() => {
                    setSceneFilter('');
                    clearIngredientFilters();
                  }}
                >
                  清除篩選
                </button>
              )}
            </div>

            {groupStats.groups.length > 0 && (
              <div className="form" style={{ gap: 6 }}>
                <div className="chip-scroll-row" role="group" aria-label="依食材篩選">
                  <span className="muted" style={{ fontSize: '.8rem', whiteSpace: 'nowrap', alignSelf: 'center' }}>
                    依食材
                  </span>
                  {groupStats.groups.map((g) => {
                    const active = groupFilter === g.name;
                    return (
                      <button
                        key={g.name}
                        type="button"
                        className={`chip ${active ? 'chip-active' : ''}`}
                        onClick={() => toggleGroupFilter(g.name)}
                      >
                        {g.emoji} {g.name} {g.count}
                      </button>
                    );
                  })}
                </div>

                {groupFilter && activeSubItems.length > 0 && (
                  <div className="chip-scroll-row" role="group" aria-label={`${groupFilter}細項篩選`}>
                    {activeSubItems.map((sub) => {
                      const active = ingredientFilter === sub.name;
                      return (
                        <button
                          key={sub.name}
                          type="button"
                          className={`chip chip-sub ${active ? 'chip-active' : ''}`}
                          onClick={() => toggleIngredientFilter(sub.name)}
                        >
                          {sub.name} {sub.count}
                        </button>
                      );
                    })}
                  </div>
                )}

                {ingredientFilter && !groupFilter && (
                  <div className="row" style={{ gap: 6 }}>
                    <span className="muted" style={{ fontSize: '.8rem' }}>已選食材：</span>
                    <button
                      type="button"
                      className="chip chip-active chip-sub"
                      onClick={clearIngredientFilters}
                    >
                      {ingredientFilter} ✕
                    </button>
                  </div>
                )}
              </div>
            )}

            {groupStats.groups.length === 0 && ingredientFilter && (
              <div className="row" style={{ gap: 6 }}>
                <span className="muted" style={{ fontSize: '.8rem' }}>已選食材：</span>
                <button
                  type="button"
                  className="chip chip-active chip-sub"
                  onClick={clearIngredientFilters}
                >
                  {ingredientFilter} ✕
                </button>
              </div>
            )}

            {allScenes.length > 0 && (
              <div className="chip-scroll-row" role="group" aria-label="場景篩選">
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
              {filtered.map(({ loadout: l, inStock }) => {
                const r = recipeOf(l);
                const ingCount = l.entries.filter((e) => e.itemId).length;
                return (
                  <button
                    key={l.id}
                    type="button"
                    className="card recipe-card"
                    onClick={() => openRecipe(l.id, 'view')}
                  >
                    <div className="row spread" style={{ gap: 6, alignItems: 'flex-start' }}>
                      <div className="recipe-card-title">{l.name}</div>
                      {isIngredientFiltering && inStock && (
                        <span className="chip stock-enough-chip" style={{ whiteSpace: 'nowrap', flexShrink: 0 }}>
                          冰箱有
                        </span>
                      )}
                    </div>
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
