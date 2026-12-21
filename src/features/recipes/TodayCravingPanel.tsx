import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/db';
import { tripsRepo } from '@/db/repo';
import type { DomainConfig, Item, Loadout, MealTag } from '@/db/types';
import { todayStr } from '@/lib/domainKind';
import { mergeChecks } from '@/features/checklist/ShoppingList';
import { recipeCoverage } from '@/features/stock/stock';
import { formatBig3Summary, MEAL_TAG_META, MEAL_TAGS } from './nutrition';
import { recipeOf } from './recipe';

interface TodayCravingPanelProps {
  domain: DomainConfig;
  loadouts: Loadout[];
  foodMap: Map<string, Item>;
  onOpenRecipe: (id: string) => void;
  onOpenIO: () => void;
}

interface RankedRecipe {
  loadout: Loadout;
  hits: number;
  missingCount: number;
  missingNames: string[];
  missingAdds: { itemId: string; qty: number }[];
  expiringNames: string[];
}

/** 「今天想吃」分頁：依標籤複選篩選、依冰箱庫存分組排序、可一鍵加缺料到採買清單 */
export function TodayCravingPanel({
  domain,
  loadouts,
  foodMap,
  onOpenRecipe,
  onOpenIO,
}: TodayCravingPanelProps) {
  const nav = useNavigate();
  const [selectedTags, setSelectedTags] = useState<MealTag[]>([]);
  const [targetTripId, setTargetTripId] = useState<string>('new');
  const [toast, setToast] = useState<string | null>(null);

  const openTrips =
    useLiveQuery(
      () =>
        db.trips
          .where('domain')
          .equals(domain.id)
          .filter((t) => !t.deleted && t.phase !== 'done')
          .toArray(),
      [domain.id],
    ) ?? [];

  const anyTagged = useMemo(
    () => loadouts.some((l) => (recipeOf(l).tags ?? []).length > 0),
    [loadouts],
  );

  const toggleTag = (tag: MealTag) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
    );
  };

  const ranked = useMemo<RankedRecipe[]>(() => {
    const tagSet = new Set(selectedTags);
    const results: RankedRecipe[] = [];

    for (const l of loadouts) {
      const r = recipeOf(l);
      const rTags = r.tags ?? [];
      let hits = 0;
      if (tagSet.size > 0) {
        for (const t of rTags) {
          if (tagSet.has(t)) hits += 1;
        }
        if (hits === 0) continue;
      }

      const cov = recipeCoverage(l, r.servings, foodMap, 3);
      const missingNames = cov.missing.map((m) => foodMap.get(m.itemId)?.name ?? '未知食材');
      const missingAdds = cov.missing.map((m) => ({
        itemId: m.itemId,
        qty: Math.max(0.5, Math.ceil(m.shortage * 2 - 1e-9) / 2),
      }));
      const expiringNames = cov.expiringItemIds
        .map((id) => foodMap.get(id)?.name)
        .filter((n): n is string => Boolean(n));

      results.push({
        loadout: l,
        hits,
        missingCount: cov.missing.length,
        missingNames,
        missingAdds,
        expiringNames,
      });
    }

    results.sort((a, b) => {
      // 有選標籤時，命中越多越前面
      if (tagSet.size > 0 && a.hits !== b.hits) return b.hits - a.hits;
      // 其次快過期的優先消耗
      if ((a.expiringNames.length > 0) !== (b.expiringNames.length > 0)) {
        return a.expiringNames.length > 0 ? -1 : 1;
      }
      // 缺料越少越前面
      if (a.missingCount !== b.missingCount) return a.missingCount - b.missingCount;
      return a.loadout.name.localeCompare(b.loadout.name, 'zh-Hant');
    });

    return results;
  }, [loadouts, selectedTags, foodMap]);

  const groups = useMemo(() => {
    const ready: RankedRecipe[] = [];
    const almost: RankedRecipe[] = [];
    const needMore: RankedRecipe[] = [];
    for (const r of ranked) {
      if (r.missingCount === 0) ready.push(r);
      else if (r.missingCount <= 2) almost.push(r);
      else needMore.push(r);
    }
    return [
      { key: 'ready', title: '冰箱就有，不用買', items: ready },
      { key: 'almost', title: '只差 1–2 樣', items: almost },
      { key: 'more', title: '要買比較多', items: needMore },
    ].filter((g) => g.items.length > 0);
  }, [ranked]);

  const addMissingToList = async (entry: RankedRecipe) => {
    if (entry.missingAdds.length === 0) {
      setToast(`「${entry.loadout.name}」冰箱食材都齊全，不用買！`);
      return;
    }
    const r = recipeOf(entry.loadout);
    const chosenTrip = targetTripId !== 'new' ? openTrips.find((t) => t.id === targetTripId) : undefined;
    if (chosenTrip) {
      const nextChecks = mergeChecks(chosenTrip.checks, entry.missingAdds);
      const nextRecipes = [...(chosenTrip.recipes ?? []), { loadoutId: entry.loadout.id, servings: r.servings }];
      await tripsRepo.update(chosenTrip.id, { checks: nextChecks, recipes: nextRecipes });
      setToast(`已將「${entry.loadout.name}」缺的 ${entry.missingAdds.length} 樣加入「${chosenTrip.name}」`);
      nav(`/checklist/${chosenTrip.id}`);
    } else {
      const created = await tripsRepo.add({
        name: `${entry.loadout.name} 缺料採買`,
        domain: domain.id,
        loadoutId: entry.loadout.id,
        recipes: [{ loadoutId: entry.loadout.id, servings: r.servings }],
        startDate: todayStr(),
        phase: 'packing',
        checks: mergeChecks([], entry.missingAdds),
        review: { redundantItemIds: [], missingNotes: [] },
        photoIds: [],
      });
      nav(`/checklist/${created.id}`);
    }
  };

  if (!anyTagged) {
    return (
      <div className="card form">
        <strong>還沒有任何食譜標記類型標籤</strong>
        <p className="muted" style={{ margin: 0 }}>
          匯入或補上標籤後，就能依「蛋白質增肌、膳食纖維、碳水補體力、好下飯料理、清爽無負擔」搭配冰箱庫存快速決定今天吃什麼。
        </p>
        <div className="row">
          <button type="button" className="primary" onClick={onOpenIO}>
            前往補上內建食譜的類型與營養
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="card form">
        <div className="row spread">
          <strong style={{ fontSize: '1.05rem' }}>今天想吃什麼？（可複選）</strong>
          {selectedTags.length > 0 && (
            <button type="button" onClick={() => setSelectedTags([])}>清除篩選</button>
          )}
        </div>
        <div className="craving-grid">
          {MEAL_TAGS.map((tag) => {
            const active = selectedTags.includes(tag);
            const meta = MEAL_TAG_META[tag];
            return (
              <button
                key={tag}
                type="button"
                className={`craving-btn ${active ? 'active' : ''}`}
                style={
                  active
                    ? { background: meta.bg, borderColor: meta.border, color: meta.color }
                    : undefined
                }
                onClick={() => toggleTag(tag)}
              >
                <span className="craving-emoji">{meta.emoji}</span>
                <span className="craving-label">{tag}</span>
                <span className="craving-hint">{meta.hint}</span>
              </button>
            );
          })}
        </div>

        <div className="row spread" style={{ borderTop: '1px solid var(--line)', paddingTop: 8 }}>
          <span className="muted" style={{ fontSize: '.85rem' }}>
            共 {ranked.length} 道符合{selectedTags.length > 0 ? '（命中越多越前面）' : '（顯示全部）'}
          </span>
          <label className="row" style={{ gap: 6, fontSize: '.85rem' }}>
            <span className="muted">加到清單：</span>
            <select
              value={targetTripId}
              onChange={(e) => setTargetTripId(e.target.value)}
            >
              <option value="new">建立新採買清單</option>
              {openTrips.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {toast && (
        <div className="card warn" style={{ borderColor: 'var(--ok)', background: '#edf7f0', color: '#215937' }}>
          {toast}
        </div>
      )}

      {groups.length === 0 ? (
        <div className="card muted">沒有符合已選標籤的食譜，試試減少或更換標籤。</div>
      ) : (
        groups.map((g) => (
          <div key={g.key} style={{ marginBottom: 14 }}>
            <div className="row spread" style={{ marginBottom: 8, padding: '0 2px' }}>
              <strong style={{ fontSize: '1.02rem' }}>{g.title}</strong>
              <span className="muted" style={{ fontSize: '.85rem' }}>{g.items.length} 道</span>
            </div>
            <div className="recipe-grid">
              {g.items.map((entry) => {
                const r = recipeOf(entry.loadout);
                return (
                  <div key={entry.loadout.id} className="card form" style={{ marginBottom: 0 }}>
                    <div>
                      <div className="row spread" style={{ alignItems: 'flex-start', gap: 6 }}>
                        <strong style={{ fontSize: '1.02rem' }}>{entry.loadout.name}</strong>
                        {r.course && <span className="chip">{r.course}</span>}
                      </div>
                      <div className="row" style={{ gap: 4, marginTop: 6 }}>
                        {(r.tags ?? []).map((tag) => {
                          const meta = MEAL_TAG_META[tag];
                          return (
                            <span
                              key={tag}
                              className="chip"
                              style={{ background: meta.bg, borderColor: meta.border, color: meta.color }}
                            >
                              {meta.emoji} {tag}
                            </span>
                          );
                        })}
                      </div>
                      {r.nutrition && (
                        <div className="muted" style={{ fontSize: '.8rem', marginTop: 4 }}>
                          {formatBig3Summary(r.nutrition)}
                        </div>
                      )}
                    </div>

                    {entry.expiringNames.length > 0 && (
                      <div className="chip stock-soon-chip" style={{ width: 'fit-content' }}>
                        先用掉：{entry.expiringNames.join('、')}
                      </div>
                    )}

                    {entry.missingCount > 0 ? (
                      <div className="muted" style={{ fontSize: '.84rem' }}>
                        缺 {entry.missingCount} 樣：{entry.missingNames.join('、')}
                      </div>
                    ) : (
                      <div style={{ fontSize: '.84rem', color: 'var(--ok)', fontWeight: 600 }}>
                        冰箱食材齊全
                      </div>
                    )}

                    <div className="row" style={{ gap: 6, marginTop: 'auto' }}>
                      <button type="button" onClick={() => onOpenRecipe(entry.loadout.id)}>
                        看食譜
                      </button>
                      <button
                        type="button"
                        className="primary"
                        onClick={() => void addMissingToList(entry)}
                      >
                        {entry.missingCount > 0 ? '缺料加入清單' : '不用買'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))
      )}
    </>
  );
}
