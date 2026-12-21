import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/db';
import { domainsRepo, removeDomainFromItems } from '@/db/repo';
import type { FieldDef, FieldType } from '@/db/types';
import { useDomain } from '@/app/DomainContext';
import { ALL_DOMAINS } from '@/domains';
import { exportDomainAsTemplate } from '@/domains/install';
import { newId } from '@/lib/id';

const FIELD_TYPES: { value: FieldType; label: string }[] = [
  { value: 'text', label: '文字' },
  { value: 'number', label: '數字' },
  { value: 'select', label: '選項' },
  { value: 'boolean', label: '是/否' },
  { value: 'level', label: '狀態燈' },
  { value: 'date', label: '日期' },
];

/** 設定頁子頁：編輯單一領域（基本資料、分類、專屬欄位、匯出範本、刪除領域） */
export function EditDomainPage() {
  const { id } = useParams<{ id: string }>();
  const nav = useNavigate();
  const { current, setCurrent } = useDomain();

  const domain = useLiveQuery(() => (id ? db.domains.get(id) : undefined), [id]);
  const allDomains = useLiveQuery(() => db.domains.orderBy('order').filter((d) => !d.deleted).toArray(), []) ?? [];
  const domainItems = useLiveQuery(
    () => (id ? db.items.where('domains').equals(id).filter((i) => !i.deleted).toArray() : []),
    [id],
  ) ?? [];

  // 基本資料狀態
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('');
  const [color, setColor] = useState('#4a5568');
  const [description, setDescription] = useState('');
  const [loadedId, setLoadedId] = useState<string>();
  const [msg, setMsg] = useState('');

  // 分類管理狀態
  const [newCat, setNewCat] = useState('');
  const [renamingCat, setRenamingCat] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');

  // 欄位表單狀態（新增/編輯共用）
  const [fieldFormOpen, setFieldFormOpen] = useState(false);
  const [editingFieldKey, setEditingFieldKey] = useState<string | null>(null);
  const [fLabel, setFLabel] = useState('');
  const [fType, setFType] = useState<FieldType>('text');
  const [fUnit, setFUnit] = useState('');
  const [fOptions, setFOptions] = useState('');
  const [fCategories, setFCategories] = useState<string[]>([]);
  const [fShowInChecklist, setFShowInChecklist] = useState(false);

  // 刪除領域狀態
  const [orphanAction, setOrphanAction] = useState<'delete' | 'move'>('delete');
  const [targetDomainId, setTargetDomainId] = useState('');

  useEffect(() => {
    if (domain && domain.id !== loadedId) {
      setName(domain.name);
      setIcon(domain.icon);
      setColor(domain.color);
      setDescription(domain.description ?? '');
      setLoadedId(domain.id);
    }
  }, [domain, loadedId]);

  const otherDomains = useMemo(
    () => allDomains.filter((d) => d.id !== id),
    [allDomains, id],
  );

  useEffect(() => {
    if (otherDomains.length > 0 && !otherDomains.some((d) => d.id === targetDomainId)) {
      setTargetDomainId(otherDomains[0].id);
    }
  }, [otherDomains, targetDomainId]);

  const orphanCount = useMemo(
    () => domainItems.filter((i) => i.domains.length === 1 && i.domains[0] === id).length,
    [domainItems, id],
  );

  if (!id) return null;
  if (domain === undefined) return <p className="muted">載入中…</p>;
  if (!domain || domain.deleted) {
    return (
      <div className="card">
        <p className="muted">找不到這個領域。</p>
        <button onClick={() => nav('/settings')}>返回設定</button>
      </div>
    );
  }

  const saveBasic = async () => {
    if (!name.trim()) return;
    await domainsRepo.update(domain.id, {
      name: name.trim(),
      icon: icon.trim() || '📦',
      color,
      description: description.trim(),
    });
    setMsg('基本資料已儲存');
  };

  const addCategory = async () => {
    const trimmed = newCat.trim();
    if (!trimmed) return;
    if (domain.categories.includes(trimmed)) {
      setMsg(`分類「${trimmed}」已存在`);
      return;
    }
    await domainsRepo.update(domain.id, { categories: [...domain.categories, trimmed] });
    setNewCat('');
    setMsg('');
  };

  const moveCategory = async (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= domain.categories.length) return;
    const next = [...domain.categories];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    await domainsRepo.update(domain.id, { categories: next });
  };

  const confirmRenameCategory = async () => {
    if (!renamingCat) return;
    await domainsRepo.renameCategory(domain.id, renamingCat, renameText);
    setRenamingCat(null);
    setRenameText('');
  };

  const removeCategory = async (cat: string) => {
    if (!confirm(`確定要刪除分類「${cat}」？此分類下的物品會改為「其他」。`)) return;
    await domainsRepo.deleteCategory(domain.id, cat);
  };

  const openAddField = () => {
    setEditingFieldKey(null);
    setFLabel('');
    setFType('text');
    setFUnit('');
    setFOptions('');
    setFCategories([]);
    setFShowInChecklist(false);
    setFieldFormOpen(true);
  };

  const openEditField = (f: FieldDef) => {
    setEditingFieldKey(f.key);
    setFLabel(f.label);
    setFType(f.type);
    setFUnit(f.unit ?? '');
    setFOptions((f.options ?? []).join(', '));
    setFCategories(f.categories ?? []);
    setFShowInChecklist(!!f.showInChecklist);
    setFieldFormOpen(true);
  };

  const saveField = async () => {
    if (!fLabel.trim()) return;
    const parsedOptions = fOptions
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const patch: Omit<FieldDef, 'key'> = {
      label: fLabel.trim(),
      type: fType,
      unit: fUnit.trim() || undefined,
      options: fType === 'select' && parsedOptions.length > 0 ? parsedOptions : undefined,
      categories: fCategories.length > 0 ? fCategories : undefined,
      showInChecklist: fShowInChecklist || undefined,
    };

    if (editingFieldKey) {
      await domainsRepo.updateField(domain.id, editingFieldKey, patch);
    } else {
      await domainsRepo.addField(domain.id, {
        key: `${domain.id}.${newId()}`,
        ...patch,
      });
    }
    setFieldFormOpen(false);
    setEditingFieldKey(null);
  };

  const removeField = async (f: FieldDef) => {
    if (!confirm(`確定要刪除欄位「${f.label}」？已填寫的物品資料會保留但不再顯示。`)) return;
    await domainsRepo.removeField(domain.id, f.key);
    if (editingFieldKey === f.key) {
      setFieldFormOpen(false);
      setEditingFieldKey(null);
    }
  };

  const toggleFieldCategory = (cat: string) => {
    setFCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat],
    );
  };

  const doExportTemplate = async () => {
    const tpl = await exportDomainAsTemplate(domain.id);
    const blob = new Blob([JSON.stringify(tpl, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `gearlog-template-${domain.id}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const doDeleteDomain = async () => {
    const msgConfirm =
      orphanCount > 0
        ? `確定要刪除領域「${domain.name}」？共有 ${orphanCount} 件僅屬於此領域的物品將會${
            orphanAction === 'delete' ? '一併刪除' : '移轉到其他領域'
          }。`
        : `確定要刪除領域「${domain.name}」？`;
    if (!confirm(msgConfirm)) return;

    const mode =
      orphanAction === 'move' && targetDomainId
        ? ({ orphanAction: 'move', toDomain: targetDomainId } as const)
        : ({ orphanAction: 'delete' } as const);

    await removeDomainFromItems(domain.id, mode);
    await domainsRepo.remove(domain.id);
    if (current === domain.id) {
      setCurrent(ALL_DOMAINS);
    }
    nav('/settings');
  };

  return (
    <>
      <div className="card row spread">
        <strong>編輯領域：{domain.icon} {domain.name}</strong>
        <button onClick={() => nav('/settings')}>← 返回設定</button>
      </div>

      {/* 基本資料 */}
      <div className="card form">
        <strong>基本資料</strong>
        <div className="row">
          <label style={{ width: 72 }}>
            圖示
            <input value={icon} onChange={(e) => setIcon(e.target.value)} maxLength={4} />
          </label>
          <label style={{ flex: 1 }}>
            名稱
            <input value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label style={{ width: 72 }}>
            顏色
            <input
              type="color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              style={{ width: '100%', height: 34, padding: 2 }}
            />
          </label>
        </div>
        <label>
          說明
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="簡短說明這個領域的用途"
          />
        </label>
        <div className="row spread">
          <button className="primary" disabled={!name.trim()} onClick={saveBasic}>
            儲存基本資料
          </button>
          {msg && <span className="muted">{msg}</span>}
        </div>
      </div>

      {/* 分類清單 */}
      <div className="card">
        <strong>分類清單</strong>
        <ul className="list" style={{ marginTop: 6 }}>
          {domain.categories.map((cat, idx) => (
            <li key={cat}>
              {renamingCat === cat ? (
                <div className="row" style={{ flex: 1 }}>
                  <input
                    value={renameText}
                    onChange={(e) => setRenameText(e.target.value)}
                    style={{ flex: 1, minWidth: 100 }}
                  />
                  <button className="primary" onClick={confirmRenameCategory}>確定</button>
                  <button className="cancel-btn" onClick={() => setRenamingCat(null)}>取消</button>
                </div>
              ) : (
                <>
                  <span style={{ flex: 1 }}>{cat}</span>
                  <div className="row" style={{ gap: 4 }}>
                    <button disabled={idx === 0} onClick={() => moveCategory(idx, -1)}>↑</button>
                    <button disabled={idx === domain.categories.length - 1} onClick={() => moveCategory(idx, 1)}>↓</button>
                    <button onClick={() => { setRenamingCat(cat); setRenameText(cat); }}>改名</button>
                    <button onClick={() => removeCategory(cat)}>刪除</button>
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
        <div className="row" style={{ marginTop: 10 }}>
          <input
            value={newCat}
            onChange={(e) => setNewCat(e.target.value)}
            placeholder="新分類名稱"
            style={{ flex: 1 }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') addCategory();
            }}
          />
          <button onClick={addCategory} disabled={!newCat.trim()}>＋ 新增分類</button>
        </div>
      </div>

      {/* 專屬欄位清單 */}
      <div className="card">
        <div className="row spread" style={{ marginBottom: 6 }}>
          <strong>專屬欄位</strong>
          {!fieldFormOpen && <button onClick={openAddField}>＋ 新增欄位</button>}
        </div>

        {domain.fields.length === 0 ? (
          <p className="muted">尚無專屬欄位。</p>
        ) : (
          <ul className="list">
            {domain.fields.map((f) => (
              <li key={f.key}>
                <div style={{ flex: 1 }}>
                  <div>
                    {f.label} <span className="muted">({FIELD_TYPES.find((t) => t.value === f.type)?.label ?? f.type}{f.unit ? ` · ${f.unit}` : ''})</span>
                  </div>
                  <div className="muted">
                    {f.categories && f.categories.length > 0 ? `適用：${f.categories.join('、')}` : '全部分類適用'}
                    {f.showInChecklist ? ' · 顯示於出勤狀態燈' : ''}
                  </div>
                </div>
                <div className="row" style={{ gap: 4 }}>
                  <button onClick={() => openEditField(f)}>編輯</button>
                  <button onClick={() => removeField(f)}>刪除</button>
                </div>
              </li>
            ))}
          </ul>
        )}

        {fieldFormOpen && (
          <div className="card form" style={{ marginTop: 10, background: 'var(--bg)' }}>
            <div className="row spread">
              <strong>{editingFieldKey ? '編輯欄位' : '新增欄位'}</strong>
              <button className="cancel-btn" onClick={() => { setFieldFormOpen(false); setEditingFieldKey(null); }}>取消</button>
            </div>
            <div className="row">
              <label style={{ flex: 1 }}>
                欄位名稱
                <input value={fLabel} onChange={(e) => setFLabel(e.target.value)} placeholder="例如：重量、焦距" />
              </label>
              <label style={{ width: 110 }}>
                類型
                <select value={fType} onChange={(e) => setFType(e.target.value as FieldType)}>
                  {FIELD_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>{t.label}</option>
                  ))}
                </select>
              </label>
              <label style={{ width: 80 }}>
                單位
                <input value={fUnit} onChange={(e) => setFUnit(e.target.value)} placeholder="mm" />
              </label>
            </div>
            {fType === 'select' && (
              <label>
                選項（以逗號分隔）
                <input
                  value={fOptions}
                  onChange={(e) => setFOptions(e.target.value)}
                  placeholder="例如：TS, TRS, XLR"
                />
              </label>
            )}
            <div>
              <div className="muted" style={{ marginBottom: 4 }}>適用分類（都不勾表示全部分類皆顯示）</div>
              <div className="row">
                {domain.categories.map((cat) => (
                  <label key={cat} className="row check-chip">
                    <input
                      type="checkbox"
                      checked={fCategories.includes(cat)}
                      onChange={() => toggleFieldCategory(cat)}
                    />
                    {cat}
                  </label>
                ))}
              </div>
            </div>
            <label className="row" style={{ display: 'flex' }}>
              <input
                type="checkbox"
                checked={fShowInChecklist}
                onChange={(e) => setFShowInChecklist(e.target.checked)}
              />
              顯示在出勤核對的狀態燈
            </label>
            <button className="primary" disabled={!fLabel.trim()} onClick={saveField}>
              {editingFieldKey ? '儲存欄位' : '加入欄位'}
            </button>
          </div>
        )}
      </div>

      {/* 匯出範本 */}
      <div className="card">
        <strong>匯出成範本</strong>
        <p className="muted" style={{ margin: '6px 0 8px' }}>
          將此領域的分類、欄位、裝備（作為建議物品，不含價格與照片）與組合包匯出為 JSON 範本檔。
        </p>
        <button onClick={doExportTemplate}>匯出範本 JSON</button>
      </div>

      {/* 刪除領域 */}
      <div className="card danger-zone">
        <strong>刪除領域</strong>
        {orphanCount > 0 ? (
          <div className="form" style={{ marginTop: 8 }}>
            <p className="muted" style={{ margin: 0 }}>
              有 {orphanCount} 件裝備只屬於這個領域，請選擇處理方式：
            </p>
            <label className="row" style={{ display: 'flex' }}>
              <input
                type="radio"
                name="orphanAction"
                checked={orphanAction === 'delete'}
                onChange={() => setOrphanAction('delete')}
              />
              與領域一起刪除這些裝備
            </label>
            <label className="row" style={{ display: 'flex' }}>
              <input
                type="radio"
                name="orphanAction"
                checked={orphanAction === 'move'}
                disabled={otherDomains.length === 0}
                onChange={() => setOrphanAction('move')}
              />
              移轉到其他領域
              {otherDomains.length > 0 && (
                <select
                  value={targetDomainId}
                  disabled={orphanAction !== 'move'}
                  onChange={(e) => setTargetDomainId(e.target.value)}
                >
                  {otherDomains.map((d) => (
                    <option key={d.id} value={d.id}>{d.icon} {d.name}</option>
                  ))}
                </select>
              )}
            </label>
          </div>
        ) : (
          <p className="muted" style={{ margin: '6px 0 8px' }}>
            此領域沒有專屬的孤立裝備，刪除不會影響其他領域的裝備。
          </p>
        )}
        <button className="danger" style={{ marginTop: 8 }} onClick={doDeleteDomain}>
          刪除這個領域
        </button>
      </div>
    </>
  );
}
