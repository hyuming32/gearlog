import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { db } from '@/db/db';
import { useDomain } from '@/app/DomainContext';
import { ALL_DOMAINS, builtinTemplates } from '@/domains';
import { createBlankDomain, defaultSelection, installTemplate } from '@/domains/install';
import { nowIso } from '@/lib/id';

const DEFAULT_SELECTED = new Set(['camping', 'photo', 'wishlist']);

/** 首次開啟（尚無領域）的歡迎頁 */
export function WelcomePage() {
  const nav = useNavigate();
  const { setCurrent } = useDomain();
  const [selected, setSelected] = useState<Set<string>>(() => new Set(DEFAULT_SELECTED));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const startWithTemplates = async () => {
    if (selected.size === 0 || busy) return;
    setBusy(true);
    setError('');
    try {
      const chosen = builtinTemplates.filter((t) => selected.has(t.id));
      for (const t of chosen) {
        await installTemplate(t, defaultSelection(t));
      }
      // 記錄已處理過內建 wishlist 領域，尊重使用者在歡迎頁的勾選結果
      await db.settings.put({ key: 'autoInstalled.wishlist', value: nowIso() });
      setCurrent(chosen.length === 1 ? chosen[0].id : ALL_DOMAINS);
      nav('/locker', { replace: true });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const startBlank = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const domain = await createBlankDomain('我的裝備', '🎒');
      setCurrent(domain.id);
      nav('/locker', { replace: true });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="welcome">
      <div className="card">
        <h2 style={{ margin: '0 0 6px' }}>選擇你的領域</h2>
        <p className="muted" style={{ margin: 0 }}>
          選擇符合你需求的裝備範本，會自動建立分類、專屬欄位與建議清單。之後隨時都能在設定頁調整或新增。
        </p>
      </div>

      <div className="template-grid">
        {builtinTemplates.map((t) => {
          const checked = selected.has(t.id);
          return (
            <label
              key={t.id}
              className={`card template-card ${checked ? 'selected' : ''}`}
              style={{ borderLeft: `4px solid ${t.color}` }}
            >
              <div className="row spread">
                <div className="row">
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={busy}
                    onChange={() => toggle(t.id)}
                  />
                  <strong style={{ fontSize: '1.05rem' }}>
                    {t.icon} {t.name}
                  </strong>
                </div>
                <span className="chip">
                  {t.categories.length} 分類 · {t.suggestedItems.length} 建議
                </span>
              </div>
              <p className="muted" style={{ margin: '6px 0 0' }}>
                {t.description}
              </p>
            </label>
          );
        })}
      </div>

      {error && <p className="warn">{error}</p>}

      <div className="row" style={{ marginTop: 12 }}>
        <button
          className="primary"
          style={{ flex: 1, padding: '12px 16px' }}
          disabled={busy || selected.size === 0}
          onClick={startWithTemplates}
        >
          {busy ? '建立中…' : `開始使用（已選 ${selected.size} 個）`}
        </button>
        <button
          style={{ padding: '12px 16px' }}
          disabled={busy}
          onClick={startBlank}
        >
          空白開始
        </button>
      </div>

      <p className="muted" style={{ textAlign: 'center', marginTop: 16, fontSize: '0.85rem' }}>
        <a href="/privacy.html">隱私權政策</a> · <a href="/terms.html">服務條款</a>
      </p>
    </div>
  );
}
