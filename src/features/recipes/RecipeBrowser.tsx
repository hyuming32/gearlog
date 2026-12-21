import { useMemo, useState } from 'react';
import { loadoutsRepo } from '@/db/repo';
import type { DietaryTag, DomainConfig, Item, Loadout, TripCheck } from '@/db/types';
import { stockOf } from '@/features/stock/stock';
import { DIETARY_TAGS } from './nutrition';
import { fmtQty, recipeAdds, recipeOf } from './recipe';
import { unitOf } from './pack';
import {
  computeChineseStyleCounts,
  computeIngredientGroupStats,
  computeMedStyleCounts,
  computeSeaStyleCounts,
  computeWesternStyleCounts,
  CUISINE_FILTER_CHIPS,
  displayCuisineLabel,
  filterRecipes,
  getFavoriteRecipes,
  getReadyInFridgeRecipes,
  getRecentCookedRecipes,
  groupBreakfastByStyle,
  groupRecipesByCourse,
  hasActiveBrowseFilter,
  type BrowseCourseKey,
  type ChineseStyleFilter,
  type CuisineFilter,
  type MedStyleFilter,
  type SeaStyleFilter,
  type WesternStyleFilter,
} from './recipeBrowse';

const COURSE_OPEN_STORAGE_KEY = 'gearlog.recipeBrowse.openCourses';

function readOpenCourses(): Set<BrowseCourseKey> {
  try {
    const raw = localStorage.getItem(COURSE_OPEN_STORAGE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    if (Array.isArray(arr)) return new Set(arr.filter((x): x is BrowseCourseKey => typeof x === 'string'));
  } catch {
    // 忽略儲存空間讀取失敗
  }
  return new Set();
}

function saveOpenCourses(openSet: Set<BrowseCourseKey>) {
  try {
    localStorage.setItem(COURSE_OPEN_STORAGE_KEY, JSON.stringify([...openSet]));
  } catch {
    // 忽略儲存空間寫入失敗
  }
}

export interface RecipeBrowserSelection {
  loadout: Loadout;
  servings: number;
}

interface RecipeBrowserProps {
  domain: DomainConfig;
  loadouts: Loadout[];
  foodMap: Map<string, Item>;
  mode: 'view' | 'pick';
  /** 看食譜模式：點卡片開啟食譜 */
  onOpenRecipe?: (id: string) => void;
  /** 勾選模式：按下「開清單」 */
  onConfirmPick?: (selections: RecipeBrowserSelection[], listName: string) => void;
  /** 外部傳入的初始食材篩選（例如從食材詳細頁跳轉） */
  initialGroupFilter?: string;
  initialIngredientFilter?: string;
  onClearExternalFilter?: () => void;
}

function mergePreviewChecks(
  selections: RecipeBrowserSelection[],
  itemMap: Map<string, Item>,
): TripCheck[] {
  const next: TripCheck[] = [];
  for (const sel of selections) {
    const adds = recipeAdds(sel.loadout, sel.servings, itemMap);
    for (const a of adds) {
      const hit = next.find((c) => c.itemId === a.itemId);
      if (hit) hit.qty += a.qty;
      else next.push({ itemId: a.itemId, qty: a.qty, packed: false, returned: false });
    }
  }
  return next;
}

/** 共用食譜挑選器：食譜頁（看食譜模式）與採買頁（勾選模式）共用 */
export function RecipeBrowser({
  domain,
  loadouts,
  foodMap,
  mode,
  onOpenRecipe,
  onConfirmPick,
  initialGroupFilter = '',
  initialIngredientFilter = '',
  onClearExternalFilter,
}: RecipeBrowserProps) {
  const [search, setSearch] = useState('');
  const [cuisineFilter, setCuisineFilter] = useState<CuisineFilter>('全部');
  const [chineseStyleFilter, setChineseStyleFilter] = useState<ChineseStyleFilter>('全部中式');
  const [westernStyleFilter, setWesternStyleFilter] = useState<WesternStyleFilter>('全部西式');
  const [medStyleFilter, setMedStyleFilter] = useState<MedStyleFilter>('全部地中海');
  const [seaStyleFilter, setSeaStyleFilter] = useState<SeaStyleFilter>('全部東南亞');
  const [dietaryFilters, setDietaryFilters] = useState<DietaryTag[]>([]);
  const [groupFilter, setGroupFilter] = useState<string>(initialGroupFilter);
  const [ingredientFilter, setIngredientFilter] = useState<string>(initialIngredientFilter);
  const [openCourses, setOpenCourses] = useState<Set<BrowseCourseKey>>(() => readOpenCourses());

  // 勾選模式狀態
  const [pickedIds, setPickedIds] = useState<string[]>([]);
  const [servingsMap, setServingsMap] = useState<Record<string, number>>({});
  const [listName, setListName] = useState('');
  const [barExpanded, setBarExpanded] = useState(false);

  const isIngredientFiltering = Boolean(groupFilter || ingredientFilter);
  const isFiltering = hasActiveBrowseFilter({
    search,
    cuisineFilter,
    dietaryFilters,
    groupFilter,
    ingredientFilter,
  });

  const groupStats = useMemo(
    () => computeIngredientGroupStats(loadouts, foodMap, domain.id),
    [loadouts, foodMap, domain.id],
  );
  const activeSubItems = groupFilter ? (groupStats.subItemsByGroup.get(groupFilter) ?? []) : [];

  const chineseStyleCounts = useMemo(
    () => computeChineseStyleCounts(loadouts),
    [loadouts],
  );
  const westernStyleCounts = useMemo(
    () => computeWesternStyleCounts(loadouts),
    [loadouts],
  );
  const medStyleCounts = useMemo(
    () => computeMedStyleCounts(loadouts),
    [loadouts],
  );
  const seaStyleCounts = useMemo(
    () => computeSeaStyleCounts(loadouts),
    [loadouts],
  );

  const filtered = useMemo(
    () =>
      filterRecipes({
        loadouts,
        foodMap,
        domainId: domain.id,
        search,
        cuisineFilter,
        chineseStyleFilter,
        westernStyleFilter,
        medStyleFilter,
        seaStyleFilter,
        dietaryFilters,
        groupFilter,
        ingredientFilter,
      }),
    [
      loadouts,
      foodMap,
      domain.id,
      search,
      cuisineFilter,
      chineseStyleFilter,
      westernStyleFilter,
      medStyleFilter,
      seaStyleFilter,
      dietaryFilters,
      groupFilter,
      ingredientFilter,
    ],
  );

  const courseSections = useMemo(() => groupRecipesByCourse(filtered), [filtered]);

  // 置頂三區（沒有搜尋、沒有篩選時才顯示）
  const favoriteRecipes = useMemo(
    () => (isFiltering ? [] : getFavoriteRecipes(loadouts)),
    [isFiltering, loadouts],
  );
  const recentRecipes = useMemo(
    () => (isFiltering ? [] : getRecentCookedRecipes(loadouts)),
    [isFiltering, loadouts],
  );
  const readyRecipes = useMemo(
    () => (isFiltering ? [] : getReadyInFridgeRecipes(loadouts, foodMap)),
    [isFiltering, loadouts, foodMap],
  );

  const loadoutMap = useMemo(() => new Map(loadouts.map((l) => [l.id, l])), [loadouts]);
  const pickedSet = useMemo(() => new Set(pickedIds), [pickedIds]);

  const selections = useMemo<RecipeBrowserSelection[]>(
    () =>
      pickedIds
        .map((id) => loadoutMap.get(id))
        .filter((l): l is Loadout => Boolean(l))
        .map((loadout) => ({
          loadout,
          servings: servingsMap[loadout.id] ?? recipeOf(loadout).servings,
        })),
    [pickedIds, loadoutMap, servingsMap],
  );

  const previewChecks = useMemo(
    () => (mode === 'pick' && barExpanded ? mergePreviewChecks(selections, foodMap) : []),
    [mode, barExpanded, selections, foodMap],
  );

  const toggleCourse = (course: BrowseCourseKey) => {
    setOpenCourses((prev) => {
      const next = new Set(prev);
      if (next.has(course)) next.delete(course);
      else next.add(course);
      saveOpenCourses(next);
      return next;
    });
  };

  const toggleFavorite = (e: React.MouseEvent, l: Loadout) => {
    e.stopPropagation();
    const cur = recipeOf(l);
    const nextFavorite = cur.favorite === true ? undefined : true;
    const nextRecipe = { ...cur };
    if (nextFavorite) nextRecipe.favorite = true;
    else delete nextRecipe.favorite;
    void loadoutsRepo.update(l.id, { recipe: nextRecipe });
  };

  const togglePick = (l: Loadout) => {
    setPickedIds((prev) => {
      if (prev.includes(l.id)) return prev.filter((id) => id !== l.id);
      return [...prev, l.id];
    });
    setServingsMap((prev) => {
      if (prev[l.id] !== undefined) return prev;
      return { ...prev, [l.id]: recipeOf(l).servings };
    });
  };

  const setServings = (id: string, n: number) => {
    setServingsMap((prev) => ({ ...prev, [id]: Math.max(1, n) }));
  };

  const toggleDietaryFilter = (tag: DietaryTag) => {
    setDietaryFilters((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
    );
  };

  const clearAllFilters = () => {
    setSearch('');
    setCuisineFilter('全部');
    setChineseStyleFilter('全部中式');
    setWesternStyleFilter('全部西式');
    setMedStyleFilter('全部地中海');
    setSeaStyleFilter('全部東南亞');
    setDietaryFilters([]);
    setGroupFilter('');
    setIngredientFilter('');
    onClearExternalFilter?.();
  };

  const renderCard = (l: Loadout, inStock = false) => {
    const r = recipeOf(l);
    const isFav = r.favorite === true;
    const isPicked = mode === 'pick' && pickedSet.has(l.id);
    const metaParts = [`${r.servings}人`];
    if (r.timeMin !== undefined) metaParts.push(`${r.timeMin}分`);
    const cuisineLabel = displayCuisineLabel(r);

    return (
      <div
        key={l.id}
        role="button"
        tabIndex={0}
        className={`card recipe-card recipe-card-compact ${isPicked ? 'recipe-card-picked' : ''}`}
        onClick={() => {
          if (mode === 'pick') togglePick(l);
          else onOpenRecipe?.(l.id);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            if (mode === 'pick') togglePick(l);
            else onOpenRecipe?.(l.id);
          }
        }}
      >
        <div className="row spread" style={{ gap: 6, alignItems: 'flex-start', flexWrap: 'nowrap' }}>
          <div className="recipe-card-title" style={{ flex: 1, minWidth: 0 }}>
            {mode === 'pick' && (
              <span className="recipe-pick-indicator" aria-hidden="true">
                {isPicked ? '☑ ' : '☐ '}
              </span>
            )}
            {l.name}
          </div>
          <button
            type="button"
            className={`star-btn ${isFav ? 'starred' : ''}`}
            aria-label={isFav ? `取消收藏 ${l.name}` : `收藏 ${l.name}`}
            aria-pressed={isFav}
            onClick={(e) => toggleFavorite(e, l)}
          >
            {isFav ? '★' : '☆'}
          </button>
        </div>
        <div className="row spread" style={{ gap: 6, marginTop: 4 }}>
          <span className="muted" style={{ fontSize: '.8rem' }}>
            {metaParts.join('・')}
            {cuisineLabel ? ` · ${cuisineLabel}` : ''}
          </span>
          {isIngredientFiltering && inStock && (
            <span className="chip stock-enough-chip" style={{ whiteSpace: 'nowrap', flexShrink: 0 }}>
              冰箱有
            </span>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className={mode === 'pick' && pickedIds.length > 0 ? 'recipe-browser-has-bar' : undefined}>
      {/* 搜尋與兩排篩選列 */}
      <div className="card form">
        <div className="row">
          <input
            style={{ flex: 1, minWidth: 160 }}
            placeholder="搜尋食譜或食材…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {isFiltering && (
            <button type="button" onClick={clearAllFilters}>
              清除篩選
            </button>
          )}
        </div>

        {/* 第一排：料理風格 + 露營 */}
        <div className="chip-scroll-row" role="group" aria-label="料理風格篩選">
          {CUISINE_FILTER_CHIPS.map((c) => (
            <button
              key={c}
              type="button"
              className={`chip ${cuisineFilter === c ? 'chip-active' : ''}`}
              onClick={() => {
                const next: CuisineFilter = cuisineFilter === c && c !== '全部' ? '全部' : c;
                setCuisineFilter(next);
                if (next !== '中式') setChineseStyleFilter('全部中式');
                if (next !== '西式') setWesternStyleFilter('全部西式');
                if (next !== '地中海') setMedStyleFilter('全部地中海');
                if (next !== '東南亞') setSeaStyleFilter('全部東南亞');
              }}
            >
              {c}
            </button>
          ))}
        </div>

        {/* 點選「中式」時顯示第二排細分 chip */}
        {cuisineFilter === '中式' && chineseStyleCounts.length > 0 && (
          <div className="chip-scroll-row" role="group" aria-label="中式細分篩選">
            <button
              type="button"
              className={`chip chip-sub ${chineseStyleFilter === '全部中式' ? 'chip-active' : ''}`}
              onClick={() => setChineseStyleFilter('全部中式')}
            >
              全部中式
            </button>
            {chineseStyleCounts.map(({ style, count }) => (
              <button
                key={style}
                type="button"
                className={`chip chip-sub ${chineseStyleFilter === style ? 'chip-active' : ''}`}
                onClick={() =>
                  setChineseStyleFilter((prev) => (prev === style ? '全部中式' : style))
                }
              >
                {style} {count}
              </button>
            ))}
          </div>
        )}

        {/* 點選「西式」時顯示第二排細分 chip */}
        {cuisineFilter === '西式' && westernStyleCounts.length > 0 && (
          <div className="chip-scroll-row" role="group" aria-label="西式細分篩選">
            <button
              type="button"
              className={`chip chip-sub ${westernStyleFilter === '全部西式' ? 'chip-active' : ''}`}
              onClick={() => setWesternStyleFilter('全部西式')}
            >
              全部西式
            </button>
            {westernStyleCounts.map(({ style, count }) => (
              <button
                key={style}
                type="button"
                className={`chip chip-sub ${westernStyleFilter === style ? 'chip-active' : ''}`}
                onClick={() =>
                  setWesternStyleFilter((prev) => (prev === style ? '全部西式' : style))
                }
              >
                {style} {count}
              </button>
            ))}
          </div>
        )}

        {/* 點選「地中海」時顯示第二排細分 chip */}
        {cuisineFilter === '地中海' && medStyleCounts.length > 0 && (
          <div className="chip-scroll-row" role="group" aria-label="地中海細分篩選">
            <button
              type="button"
              className={`chip chip-sub ${medStyleFilter === '全部地中海' ? 'chip-active' : ''}`}
              onClick={() => setMedStyleFilter('全部地中海')}
            >
              全部地中海
            </button>
            {medStyleCounts.map(({ style, count }) => (
              <button
                key={style}
                type="button"
                className={`chip chip-sub ${medStyleFilter === style ? 'chip-active' : ''}`}
                onClick={() =>
                  setMedStyleFilter((prev) => (prev === style ? '全部地中海' : style))
                }
              >
                {style} {count}
              </button>
            ))}
          </div>
        )}

        {/* 點選「東南亞」時顯示第二排細分 chip */}
        {cuisineFilter === '東南亞' && seaStyleCounts.length > 0 && (
          <div className="chip-scroll-row" role="group" aria-label="東南亞細分篩選">
            <button
              type="button"
              className={`chip chip-sub ${seaStyleFilter === '全部東南亞' ? 'chip-active' : ''}`}
              onClick={() => setSeaStyleFilter('全部東南亞')}
            >
              全部東南亞
            </button>
            {seaStyleCounts.map(({ style, count }) => (
              <button
                key={style}
                type="button"
                className={`chip chip-sub ${seaStyleFilter === style ? 'chip-active' : ''}`}
                onClick={() =>
                  setSeaStyleFilter((prev) => (prev === style ? '全部東南亞' : style))
                }
              >
                {style} {count}
              </button>
            ))}
          </div>
        )}

        {/* 用途／飲食：獨立一排可複選 chip（放在「依食材」上方） */}
        <div className="chip-scroll-row" role="group" aria-label="用途／飲食篩選">
          <span className="muted" style={{ fontSize: '.8rem', whiteSpace: 'nowrap', alignSelf: 'center' }}>
            用途／飲食
          </span>
          {DIETARY_TAGS.map((tag) => {
            const active = dietaryFilters.includes(tag);
            return (
              <button
                key={tag}
                type="button"
                className={`chip ${active ? 'chip-active' : ''}`}
                aria-pressed={active}
                onClick={() => toggleDietaryFilter(tag)}
              >
                {tag}
              </button>
            );
          })}
        </div>

        {/* 第二排：依食材（保留既有群組與細分） */}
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
                    onClick={() => {
                      setGroupFilter((prev) => (prev === g.name ? '' : g.name));
                      setIngredientFilter('');
                      onClearExternalFilter?.();
                    }}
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
                      onClick={() => {
                        setIngredientFilter((prev) => (prev === sub.name ? '' : sub.name));
                        onClearExternalFilter?.();
                      }}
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
                  onClick={() => {
                    setIngredientFilter('');
                    onClearExternalFilter?.();
                  }}
                >
                  {ingredientFilter} ✕
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 置頂區：無搜尋、無篩選時才顯示，空區隱藏 */}
      {!isFiltering && (favoriteRecipes.length > 0 || recentRecipes.length > 0 || readyRecipes.length > 0) && (
        <div className="form" style={{ marginBottom: 12 }}>
          {favoriteRecipes.length > 0 && (
            <section className="card" style={{ marginBottom: 0 }}>
              <div className="row spread" style={{ marginBottom: 8 }}>
                <strong>⭐ 我的最愛</strong>
                <span className="muted" style={{ fontSize: '.82rem' }}>{favoriteRecipes.length} 道</span>
              </div>
              <div className="recipe-grid">
                {favoriteRecipes.map((l) => renderCard(l))}
              </div>
            </section>
          )}
          {recentRecipes.length > 0 && (
            <section className="card" style={{ marginBottom: 0 }}>
              <div className="row spread" style={{ marginBottom: 8 }}>
                <strong>🕒 最近煮過</strong>
                <span className="muted" style={{ fontSize: '.82rem' }}>近 30 天</span>
              </div>
              <div className="recipe-grid">
                {recentRecipes.map((l) => renderCard(l))}
              </div>
            </section>
          )}
          {readyRecipes.length > 0 && (
            <section className="card" style={{ marginBottom: 0 }}>
              <div className="row spread" style={{ marginBottom: 8 }}>
                <strong>🧊 冰箱就能做</strong>
                <span className="muted" style={{ fontSize: '.82rem' }}>缺料 0</span>
              </div>
              <div className="recipe-grid">
                {readyRecipes.map((l) => renderCard(l))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* 主體：依 course 分區（預設折疊；有搜尋或篩選時自動展開有結果的區，並隱藏 0 筆的區） */}
      {loadouts.length === 0 ? (
        <div className="card muted">
          還沒有食譜，可點右上角「＋ 新食譜」或用「匯入 / 匯出」匯入 JSON。
        </div>
      ) : courseSections.length === 0 ? (
        <div className="card muted">找不到符合條件的食譜。</div>
      ) : (
        <div className="form">
          {courseSections.map((sec) => {
            const isOpen = isFiltering ? true : openCourses.has(sec.course);
            return (
              <section key={sec.course} className="card" style={{ marginBottom: 0, padding: '8px 12px' }}>
                <button
                  type="button"
                  className="collapse-btn recipe-course-toggle"
                  aria-expanded={isOpen}
                  onClick={() => {
                    if (!isFiltering) toggleCourse(sec.course);
                  }}
                >
                  <span aria-hidden="true">{isOpen ? '▾' : '▸'}</span>
                  <strong>{sec.course}</strong>
                  <span className="muted" style={{ fontSize: '.85rem', marginLeft: 'auto' }}>
                    {sec.entries.length} 道
                  </span>
                </button>
                {isOpen && (
                  sec.course === '早餐' ? (
                    <div className="form" style={{ marginTop: 8, paddingBottom: 4, gap: 12 }}>
                      {groupBreakfastByStyle(sec.entries).map((bg) => (
                        <div key={bg.style}>
                          <div className="row spread" style={{ marginBottom: 6 }}>
                            <strong style={{ fontSize: '.9rem', color: 'var(--muted)' }}>
                              {bg.style}
                            </strong>
                            <span className="muted" style={{ fontSize: '.78rem' }}>
                              {bg.entries.length} 道
                            </span>
                          </div>
                          <div className="recipe-grid">
                            {bg.entries.map(({ loadout: l, inStock }) => renderCard(l, inStock))}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="recipe-grid" style={{ marginTop: 8, paddingBottom: 4 }}>
                      {sec.entries.map(({ loadout: l, inStock }) => renderCard(l, inStock))}
                    </div>
                  )
                )}
              </section>
            );
          })}
        </div>
      )}

      {/* 勾選模式：底部固定小欄（在底部導覽列之上） */}
      {mode === 'pick' && (
        <div className="pick-bottom-bar" role="region" aria-label="已選食譜清單">
          <div className="pick-bottom-inner">
            {barExpanded && selections.length > 0 && (
              <div className="pick-bottom-drawer">
                <div className="form" style={{ gap: 6, maxHeight: '32dvh', overflowY: 'auto' }}>
                  {selections.map(({ loadout: l, servings }) => (
                    <div key={l.id} className="row spread" style={{ gap: 6, flexWrap: 'nowrap' }}>
                      <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: '.9rem' }}>
                        {l.name}
                      </span>
                      <span className="qty-stepper" aria-label={`${l.name} 人數`}>
                        <button type="button" disabled={servings <= 1} onClick={() => setServings(l.id, servings - 1)}>−</button>
                        <span style={{ minWidth: '2.6em' }}>{servings}人</span>
                        <button type="button" onClick={() => setServings(l.id, servings + 1)}>＋</button>
                      </span>
                      <button
                        type="button"
                        className="danger-link-btn"
                        aria-label={`移除 ${l.name}`}
                        onClick={() => togglePick(l)}
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>

                <input
                  style={{ width: '100%', marginTop: 8 }}
                  placeholder="清單名稱（可不填）"
                  value={listName}
                  onChange={(e) => setListName(e.target.value)}
                />

                {previewChecks.length > 0 && (
                  <div style={{ marginTop: 8, paddingTop: 8, borderTop: '1px solid var(--line)' }}>
                    <div className="muted" style={{ fontSize: '.78rem', marginBottom: 4 }}>
                      預計加入食材（{previewChecks.length} 項）
                    </div>
                    <div className="chip-scroll-row">
                      {previewChecks.map((c) => {
                        const it = foodMap.get(c.itemId);
                        const unit = unitOf(it, domain.id);
                        const have = stockOf(it);
                        const enough = have > 0 && have + 1e-9 >= c.qty;
                        return (
                          <span key={c.itemId} className={`chip ${enough ? 'stock-enough-chip' : ''}`}>
                            {it?.name ?? '食材'} {fmtQty(c.qty)}{unit ? ` ${unit}` : ''}
                            {enough ? ' ✓冰箱夠' : ''}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="row spread" style={{ gap: 8, flexWrap: 'nowrap' }}>
              <button
                type="button"
                className="pick-summary-btn"
                disabled={selections.length === 0}
                onClick={() => setBarExpanded((v) => !v)}
              >
                <strong>已選 {selections.length} 道</strong>
                {selections.length > 0 && (
                  <span className="muted" style={{ fontSize: '.82rem', marginLeft: 6 }}>
                    {barExpanded ? '收合 ▾' : '調整人數 ▴'}
                  </span>
                )}
              </button>
              <button
                type="button"
                className="primary"
                disabled={selections.length === 0}
                onClick={() => onConfirmPick?.(selections, listName)}
              >
                開清單
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
