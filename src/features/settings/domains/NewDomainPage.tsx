import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDomain } from '@/app/DomainContext';
import { builtinTemplates } from '@/domains';
import { createBlankDomain, defaultSelection, installTemplate, parseTemplate } from '@/domains/install';
import type { DomainTemplate, InstallSelection } from '@/domains/templateTypes';

type Mode =
  | { step: 'pick' }
  | { step: 'blank' }
  | { step: 'preview'; template: DomainTemplate; selection: InstallSelection };

/** 設定頁子頁：新增領域（選範本 / 空白自訂 / 匯入範本檔 → 預覽勾選 → 建立） */
export function NewDomainPage() {
  const nav = useNavigate();
  const { setCurrent } = useDomain();
  const [mode, setMode] = useState<Mode>({ step: 'pick' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // 空白自訂欄位
  const [blankName, setBlankName] = useState('自訂領域');
  const [blankIcon, setBlankIcon] = useState('📦');

  const openTemplate = (t: DomainTemplate) => {
    setError('');
    setMode({ step: 'preview', template: t, selection: defaultSelection(t) });
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    setError('');
    try {
      const text = await file.text();
      const json: unknown = JSON.parse(text);
      const tpl = parseTemplate(json);
      openTemplate(tpl);
    } catch (err) {
      setError(`匯入失敗：${(err as Error).message}`);
    }
  };

  const createBlank = async () => {
    if (busy || !blankName.trim()) return;
    setBusy(true);
    setError('');
    try {
      const domain = await createBlankDomain(blankName, blankIcon);
      setCurrent(domain.id);
      nav('/locker');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const createFromTemplate = async () => {
    if (mode.step !== 'preview' || busy) return;
    setBusy(true);
    setError('');
    try {
      const domain = await installTemplate(mode.template, mode.selection);
      setCurrent(domain.id);
      nav('/locker');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (mode.step === 'pick') {
    return (
      <>
        <div className="card row spread">
          <strong>新增領域</strong>
          <button onClick={() => nav('/settings')}>← 返回設定</button>
        </div>

        <div className="template-grid">
          {builtinTemplates.map((t) => (
            <button
              key={t.id}
              type="button"
              className="card template-card"
              style={{ borderLeft: `4px solid ${t.color}`, textAlign: 'left' }}
              onClick={() => openTemplate(t)}
            >
              <div className="row spread">
                <strong>{t.icon} {t.name}</strong>
                <span className="chip">{t.categories.length} 分類 · {t.suggestedItems.length} 建議</span>
              </div>
              <p className="muted" style={{ margin: '6px 0 0' }}>{t.description}</p>
            </button>
          ))}
        </div>

        <div className="card">
          <strong>其他方式</strong>
          <div className="row" style={{ marginTop: 8 }}>
            <button onClick={() => { setError(''); setMode({ step: 'blank' }); }}>＋ 空白自訂</button>
            <label className="btn-like">
              匯入範本檔
              <input
                type="file"
                accept="application/json,.json"
                style={{ display: 'none' }}
                onChange={(e) => {
                  handleImportFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
          {error && <p className="warn" style={{ marginTop: 8 }}>{error}</p>}
        </div>
      </>
    );
  }

  if (mode.step === 'blank') {
    return (
      <div className="card form">
        <div className="row spread">
          <strong>空白自訂領域</strong>
          <button onClick={() => setMode({ step: 'pick' })}>← 重選</button>
        </div>
        <div className="row">
          <label style={{ width: 80 }}>
            圖示
            <input value={blankIcon} onChange={(e) => setBlankIcon(e.target.value)} maxLength={4} />
          </label>
          <label style={{ flex: 1 }}>
            名稱
            <input value={blankName} onChange={(e) => setBlankName(e.target.value)} placeholder="例如：釣魚、登山" />
          </label>
        </div>
        {error && <p className="warn">{error}</p>}
        <button className="primary" disabled={busy || !blankName.trim()} onClick={createBlank}>
          {busy ? '建立中…' : '建立'}
        </button>
      </div>
    );
  }

  return (
    <TemplatePreview
      template={mode.template}
      selection={mode.selection}
      busy={busy}
      error={error}
      onBack={() => setMode({ step: 'pick' })}
      onChange={(selection) => setMode({ step: 'preview', template: mode.template, selection })}
      onCreate={createFromTemplate}
    />
  );
}

function TemplatePreview(props: {
  template: DomainTemplate;
  selection: InstallSelection;
  busy: boolean;
  error: string;
  onBack: () => void;
  onChange: (sel: InstallSelection) => void;
  onCreate: () => void;
}) {
  const { template, selection, busy, error, onBack, onChange, onCreate } = props;

  const selectedItemsSet = useMemo(() => new Set(selection.itemKeys), [selection.itemKeys]);

  const toggleItem = <T extends string>(list: T[], value: T): T[] =>
    list.includes(value) ? list.filter((x) => x !== value) : [...list, value];

  return (
    <>
      <div className="card form">
        <div className="row spread">
          <strong>預覽：{template.icon} {template.name}</strong>
          <button onClick={onBack} disabled={busy}>← 重選範本</button>
        </div>
        <div className="row">
          <label style={{ width: 80 }}>
            圖示
            <input
              value={selection.icon ?? ''}
              onChange={(e) => onChange({ ...selection, icon: e.target.value })}
              maxLength={4}
            />
          </label>
          <label style={{ flex: 1 }}>
            名稱
            <input
              value={selection.name ?? ''}
              onChange={(e) => onChange({ ...selection, name: e.target.value })}
            />
          </label>
        </div>
      </div>

      {/* 分類 */}
      <CheckSection
        title={`分類（${selection.categories.length}/${template.categories.length}）`}
        allSelected={selection.categories.length === template.categories.length}
        onToggleAll={() =>
          onChange({
            ...selection,
            categories: selection.categories.length === template.categories.length ? [] : [...template.categories],
          })
        }
      >
        <div className="row">
          {template.categories.map((cat) => (
            <label key={cat} className="row check-chip">
              <input
                type="checkbox"
                checked={selection.categories.includes(cat)}
                onChange={() => onChange({ ...selection, categories: toggleItem(selection.categories, cat) })}
              />
              {cat}
            </label>
          ))}
        </div>
      </CheckSection>

      {/* 專屬欄位 */}
      <CheckSection
        title={`專屬欄位（${selection.fieldKeys.length}/${template.fields.length}）`}
        allSelected={selection.fieldKeys.length === template.fields.length}
        onToggleAll={() =>
          onChange({
            ...selection,
            fieldKeys:
              selection.fieldKeys.length === template.fields.length ? [] : template.fields.map((f) => f.key),
          })
        }
      >
        {template.fields.length === 0 ? (
          <p className="muted">此範本無專屬欄位。</p>
        ) : (
          <ul className="list">
            {template.fields.map((f) => (
              <li key={f.key}>
                <label className="row" style={{ flex: 1 }}>
                  <input
                    type="checkbox"
                    checked={selection.fieldKeys.includes(f.key)}
                    onChange={() => onChange({ ...selection, fieldKeys: toggleItem(selection.fieldKeys, f.key) })}
                  />
                  <span>{f.label}</span>
                  <span className="muted">{f.type}{f.unit ? ` (${f.unit})` : ''}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </CheckSection>

      {/* 建議物品 */}
      <CheckSection
        title={`建議物品（${selection.itemKeys.length}/${template.suggestedItems.length}）`}
        allSelected={selection.itemKeys.length === template.suggestedItems.length}
        onToggleAll={() =>
          onChange({
            ...selection,
            itemKeys:
              selection.itemKeys.length === template.suggestedItems.length
                ? []
                : template.suggestedItems.map((i) => i.key),
          })
        }
      >
        {template.suggestedItems.length === 0 ? (
          <p className="muted">此範本無建議物品。</p>
        ) : (
          <ul className="list">
            {template.suggestedItems.map((item) => (
              <li key={item.key}>
                <label className="row" style={{ flex: 1 }}>
                  <input
                    type="checkbox"
                    checked={selection.itemKeys.includes(item.key)}
                    onChange={() => onChange({ ...selection, itemKeys: toggleItem(selection.itemKeys, item.key) })}
                  />
                  <span style={{ flex: 1 }}>
                    {item.name}
                    {(item.qty ?? 1) > 1 && <span className="muted"> ×{item.qty}</span>}
                  </span>
                  <span className="chip">{item.category}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </CheckSection>

      {/* 組合包 */}
      <CheckSection
        title={`組合包（${selection.loadoutNames.length}/${template.loadouts.length}）`}
        allSelected={selection.loadoutNames.length === template.loadouts.length}
        onToggleAll={() =>
          onChange({
            ...selection,
            loadoutNames:
              selection.loadoutNames.length === template.loadouts.length
                ? []
                : template.loadouts.map((l) => l.name),
          })
        }
      >
        {template.loadouts.length === 0 ? (
          <p className="muted">此範本無組合包。</p>
        ) : (
          <ul className="list">
            {template.loadouts.map((l) => {
              const remaining = l.items.filter((e) => selectedItemsSet.has(e.key)).length;
              return (
                <li key={l.name}>
                  <label className="row" style={{ flex: 1 }}>
                    <input
                      type="checkbox"
                      checked={selection.loadoutNames.includes(l.name)}
                      onChange={() =>
                        onChange({ ...selection, loadoutNames: toggleItem(selection.loadoutNames, l.name) })
                      }
                    />
                    <span style={{ flex: 1 }}>{l.name}</span>
                    <span className="muted">剩 {remaining} 項</span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}
      </CheckSection>

      {error && <p className="warn">{error}</p>}

      <button
        className="primary"
        style={{ width: '100%', padding: '12px 16px' }}
        disabled={busy || !(selection.name ?? '').trim()}
        onClick={onCreate}
      >
        {busy ? '建立中…' : '建立'}
      </button>
    </>
  );
}

function CheckSection(props: {
  title: string;
  allSelected: boolean;
  onToggleAll: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="card">
      <div className="row spread" style={{ marginBottom: 8 }}>
        <strong>{props.title}</strong>
        <button type="button" onClick={props.onToggleAll}>
          {props.allSelected ? '全不選' : '全選'}
        </button>
      </div>
      {props.children}
    </div>
  );
}
