import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/db';
import { suggestionsRepo } from '@/db/repo';
import type { Suggestion } from '@/db/types';
import { useDomain } from '@/app/DomainContext';
import { groupByCategory } from '@/lib/grouping';
import { CategorySection } from '@/components/CategorySection';
import { ItemForm } from './ItemForm';

interface Props {
  domainId: string;
}

/** 裝備庫上方：選定單一領域時顯示待確認的建議物品清單（依分類分組） */
export function SuggestionList({ domainId }: Props) {
  const { domainById } = useDomain();
  const domain = domainById(domainId);
  const suggestions =
    useLiveQuery(
      () =>
        db.suggestions
          .where('domain')
          .equals(domainId)
          .filter((s) => !s.deleted && s.status === 'pending')
          .toArray(),
      [domainId],
    ) ?? [];

  const [expanded, setExpanded] = useState(true);
  const [active, setActive] = useState<Suggestion | null>(null);

  const groups = useMemo(
    () =>
      groupByCategory(
        suggestions,
        domain,
        (s) => s.category || '其他',
        () => 'normal',
        (s) => s.name,
      ),
    [suggestions, domain],
  );

  if (suggestions.length === 0) return null;

  const dismissAll = async () => {
    if (!confirm(`確定要略過全部 ${suggestions.length} 項建議物品？相關組合包中的未確認項目也會一併移除。`)) {
      return;
    }
    setActive(null);
    await suggestionsRepo.dismissAll(domainId);
  };

  return (
    <>
      {active && (
        <ItemForm
          key={active.id}
          initial={{
            name: active.name,
            domains: [domainId],
            category: { [domainId]: active.category },
            quantity: active.qty,
            weightG: active.weightG,
            fields: active.fields,
          }}
          onSaved={async (item) => {
            await suggestionsRepo.confirm(active.id, item.id);
          }}
          onDone={() => setActive(null)}
        />
      )}

      <div className="card">
        <div className="row spread">
          <button
            type="button"
            className="collapse-btn"
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? '▾' : '▸'} <strong>建議清單（{suggestions.length}）</strong>
          </button>
          <button type="button" onClick={dismissAll}>
            全部略過
          </button>
        </div>

        {expanded && (
          <div style={{ marginTop: 6 }}>
            {groups.map((g) => (
              <CategorySection
                key={g.category}
                scope="suggestions"
                domainId={domainId}
                category={g.category}
                summary={`${g.rows.length} 項`}
              >
                <ul className="list">
                  {g.rows.map((s) => (
                    <li key={s.id} className="suggestion-row">
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div>
                          {s.name} {s.qty > 1 && <span className="muted">×{s.qty}</span>}
                        </div>
                      </div>
                      <div className="row" style={{ gap: 4 }}>
                        <button
                          type="button"
                          className="primary"
                          onClick={() => setActive(s)}
                        >
                          我有這個
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (active?.id === s.id) setActive(null);
                            suggestionsRepo.dismiss(s.id);
                          }}
                        >
                          略過
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </CategorySection>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
