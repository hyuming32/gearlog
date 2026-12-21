import { useEffect, useState, type ChangeEvent } from 'react';
import type { DomainConfig, Item, Loadout } from '@/db/types';
import {
  backfillRecipeMetaToDomain,
  exportRecipesToJSON,
  importRecipesToDomain,
  parseRecipeBundle,
} from './recipeIO';

interface RecipeIOPanelProps {
  domain: DomainConfig;
  loadouts: Loadout[];
  allItemsMap: Map<string, Item>;
  onClose: () => void;
}

/** 食譜 JSON 匯入 / 匯出面板 */
export function RecipeIOPanel({ domain, loadouts, allItemsMap, onClose }: RecipeIOPanelProps) {
  const [tab, setTab] = useState<'import' | 'export'>('import');
  const [jsonText, setJsonText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // 匯出選取（預設全選）
  const [pickedIds, setPickedIds] = useState<Set<string>>(() => new Set(loadouts.map((l) => l.id)));
  const [builtinCount, setBuiltinCount] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    fetch(`${import.meta.env.BASE_URL}recipes/basic-100.json`)
      .then((resp) => (resp.ok ? resp.json() : null))
      .then((data: { recipes?: unknown[] } | null) => {
        if (!alive || !data || !Array.isArray(data.recipes)) return;
        setBuiltinCount(data.recipes.length);
      })
      .catch(() => {
        // 靜默失敗，按鈕顯示「全部」
      });
    return () => {
      alive = false;
    };
  }, []);

  const handleFile = async (e: ChangeEvent<HTMLInputElement>) => {
    setError(null);
    setMessage(null);
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setJsonText(text);
    } catch {
      setError('讀取檔案失敗，請確認檔案可正常開啟。');
    } finally {
      e.target.value = '';
    }
  };

  const formatImportMessage = (
    prefix: string,
    res: Awaited<ReturnType<typeof importRecipesToDomain>>,
  ) => {
    const parts = [
      `${prefix}：新增 ${res.added} 道食譜、更新 ${res.updated} 道食譜` +
        (res.newIngredients > 0 ? `，並自動新增 ${res.newIngredients} 項食材到食材庫。` : '。'),
    ];
    if (res.adjustedUnits.length > 0) {
      parts.push(`已將下列食材調整為計量單位＋包裝：${res.adjustedUnits.join('、')}。`);
    }
    if (res.unitConflicts.length > 0) {
      parts.push(`單位不一致，請手動確認：${res.unitConflicts.join('、')}。`);
    }
    return parts.join('\n');
  };

  const handleImport = async () => {
    setError(null);
    setMessage(null);
    let bundle;
    try {
      bundle = parseRecipeBundle(jsonText);
    } catch (err) {
      setError(err instanceof Error ? err.message : '解析失敗。');
      return;
    }

    setBusy(true);
    try {
      const res = await importRecipesToDomain(domain, bundle);
      setMessage(formatImportMessage('匯入完成', res));
      setJsonText('');
    } catch (err) {
      setError(err instanceof Error ? `匯入失敗：${err.message}` : '匯入時發生未知錯誤。');
    } finally {
      setBusy(false);
    }
  };

  const handleImportBuiltin = async () => {
    setError(null);
    setMessage(null);
    const labelCount = builtinCount !== null ? `${builtinCount} 道` : '全部';
    if (!confirm(`會新增內建食譜包（${labelCount}）與相關食材到食材庫，同名食譜會被更新（保留心得）`)) return;

    setBusy(true);
    try {
      const resp = await fetch(`${import.meta.env.BASE_URL}recipes/basic-100.json`);
      if (!resp.ok) {
        throw new Error(`讀取內建食譜包失敗（HTTP ${resp.status}）。`);
      }
      const text = await resp.text();
      const bundle = parseRecipeBundle(text);
      setBuiltinCount(bundle.recipes.length);
      const res = await importRecipesToDomain(domain, bundle);
      setMessage(formatImportMessage('內建食譜包匯入完成', res));
    } catch (err) {
      setError(err instanceof Error ? `匯入失敗：${err.message}` : '匯入時發生未知錯誤。');
    } finally {
      setBusy(false);
    }
  };

  const handleBackfillMeta = async () => {
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const resp = await fetch(`${import.meta.env.BASE_URL}recipes/basic-100.json`);
      if (!resp.ok) {
        throw new Error(`讀取內建食譜包失敗（HTTP ${resp.status}）。`);
      }
      const text = await resp.text();
      const bundle = parseRecipeBundle(text);
      setBuiltinCount(bundle.recipes.length);
      const res = await backfillRecipeMetaToDomain(domain.id, bundle);
      if (res.updated > 0) {
        setMessage(`已補上 ${res.updated} 道食譜的類型標籤、菜色類別與營養份數（比對到 ${res.matched} 道同名食譜，未修改食材、步驟與心得）。`);
      } else {
        setMessage(`比對到 ${res.matched} 道同名食譜，沒有需要補上的缺少欄位。`);
      }
    } catch (err) {
      setError(err instanceof Error ? `補標籤失敗：${err.message}` : '補標籤時發生未知錯誤。');
    } finally {
      setBusy(false);
    }
  };

  const togglePick = (id: string) => {
    setPickedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAll = () => {
    if (pickedIds.size === loadouts.length) setPickedIds(new Set());
    else setPickedIds(new Set(loadouts.map((l) => l.id)));
  };

  const buildExport = () => {
    const selected = loadouts.filter((l) => pickedIds.has(l.id));
    if (selected.length === 0) {
      setError('請至少選擇一道食譜。');
      return null;
    }
    return exportRecipesToJSON(selected, domain.id, allItemsMap);
  };

  const handleDownload = () => {
    setError(null);
    setMessage(null);
    const content = buildExport();
    if (!content) return;
    const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `gearlog-recipes-${domain.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setMessage(`已下載 ${pickedIds.size} 道食譜的 JSON 檔案。`);
  };

  const handleCopy = async () => {
    setError(null);
    setMessage(null);
    const content = buildExport();
    if (!content) return;
    try {
      await navigator.clipboard.writeText(content);
      setMessage(`已複製 ${pickedIds.size} 道食譜的 JSON 到剪貼簿。`);
    } catch {
      setError('無法存取剪貼簿，請改用「下載 JSON 檔」。');
    }
  };

  return (
    <div className="card form">
      <div className="row spread">
        <div className="row" style={{ gap: 6 }}>
          <button
            type="button"
            className={tab === 'import' ? 'primary' : ''}
            onClick={() => { setTab('import'); setError(null); setMessage(null); }}
          >
            匯入 JSON
          </button>
          <button
            type="button"
            className={tab === 'export' ? 'primary' : ''}
            onClick={() => { setTab('export'); setError(null); setMessage(null); }}
          >
            匯出 JSON
          </button>
        </div>
        <button type="button" onClick={onClose}>關閉</button>
      </div>

      {error && <div className="warn" style={{ borderColor: 'var(--empty)', background: '#fdecec', color: '#8c2323' }}>{error}</div>}
      {message && <div className="warn" style={{ borderColor: 'var(--ok)', background: '#edf7f0', color: '#215937', whiteSpace: 'pre-line' }}>{message}</div>}

      {tab === 'import' ? (
        <>
          <div className="muted">
            匯入格式為 <code>gearlog-recipes</code>（version 1），詳細說明見 <code>docs/07-recipe-format.md</code>。
            同名食譜會更新內容並保留煮後心得。
          </div>
          <div className="row">
            <label className="btn-like">
              選擇 JSON 檔案
              <input type="file" accept=".json,application/json" style={{ display: 'none' }} onChange={handleFile} />
            </label>
            <button type="button" className="primary" disabled={busy || !jsonText.trim()} onClick={handleImport}>
              {busy ? '匯入中…' : '開始匯入'}
            </button>
            <button type="button" disabled={busy} onClick={handleImportBuiltin}>
              匯入內建食譜包（{builtinCount !== null ? `${builtinCount} 道` : '全部'}）
            </button>
            <button type="button" disabled={busy} onClick={handleBackfillMeta}>
              補上內建食譜的類型與營養
            </button>
          </div>
          <textarea
            rows={7}
            placeholder={'貼上食譜 JSON 內容…'}
            value={jsonText}
            onChange={(e) => setJsonText(e.target.value)}
            style={{ fontFamily: 'ui-monospace, SFMono-Regular, monospace', fontSize: '.85rem' }}
          />
        </>
      ) : (
        <>
          {loadouts.length === 0 ? (
            <div className="muted">目前沒有食譜可以匯出。</div>
          ) : (
            <>
              <div className="row spread">
                <span className="muted">已選 {pickedIds.size}／{loadouts.length} 道</span>
                <button type="button" onClick={toggleAll}>
                  {pickedIds.size === loadouts.length ? '取消全選' : '全選'}
                </button>
              </div>
              <div className="row" style={{ gap: 6, maxHeight: 160, overflowY: 'auto' }}>
                {loadouts.map((l) => (
                  <label key={l.id} className="check-chip">
                    <input
                      type="checkbox"
                      checked={pickedIds.has(l.id)}
                      onChange={() => togglePick(l.id)}
                    />
                    {l.name}
                  </label>
                ))}
              </div>
              <div className="row">
                <button type="button" className="primary" disabled={pickedIds.size === 0} onClick={handleDownload}>
                  下載 JSON 檔
                </button>
                <button type="button" disabled={pickedIds.size === 0} onClick={handleCopy}>
                  複製到剪貼簿
                </button>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
