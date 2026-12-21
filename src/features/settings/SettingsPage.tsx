import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/db';
import { domainsRepo } from '@/db/repo';
import { signIn } from '@/sync/auth';
import { exportJson, importJson } from './exportImport';

/** 5 設定：領域與欄位、個人/團隊空間、Google 帳號、匯出匯入 */
export function SettingsPage() {
  const nav = useNavigate();
  const domains = useLiveQuery(() => db.domains.orderBy('order').filter((d) => !d.deleted).toArray(), []) ?? [];
  const items = useLiveQuery(() => db.items.filter((i) => !i.deleted).toArray(), []) ?? [];
  const [msg, setMsg] = useState('');

  const itemCountByDomain = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of items) {
      for (const d of item.domains) {
        map.set(d, (map.get(d) ?? 0) + 1);
      }
    }
    return map;
  }, [items]);

  const moveDomain = async (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= domains.length) return;
    const ids = domains.map((d) => d.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(target, 0, moved);
    await domainsRepo.reorder(ids);
  };

  const doExport = async () => {
    const blob = await exportJson();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `gearlog-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <>
      <div className="card">
        <div className="row spread" style={{ marginBottom: 8 }}>
          <strong>領域</strong>
        </div>
        {domains.length === 0 ? (
          <p className="muted">尚無領域。</p>
        ) : (
          <ul className="list">
            {domains.map((d, idx) => (
              <li key={d.id} className="domain-row">
                <div className="row" style={{ flex: 1, minWidth: 0 }}>
                  <input
                    type="checkbox"
                    aria-label={`啟用 ${d.name}`}
                    checked={d.enabled}
                    onChange={(e) => domainsRepo.update(d.id, { enabled: e.target.checked })}
                  />
                  <div style={{ minWidth: 0 }}>
                    <div>
                      <strong>{d.icon} {d.name}</strong>
                    </div>
                    <div className="muted">
                      {d.categories.length} 分類 · {itemCountByDomain.get(d.id) ?? 0} 物品
                    </div>
                  </div>
                </div>
                <div className="row" style={{ gap: 4 }}>
                  <button
                    aria-label={`上移 ${d.name}`}
                    disabled={idx === 0}
                    onClick={() => moveDomain(idx, -1)}
                  >
                    ↑
                  </button>
                  <button
                    aria-label={`下移 ${d.name}`}
                    disabled={idx === domains.length - 1}
                    onClick={() => moveDomain(idx, 1)}
                  >
                    ↓
                  </button>
                  <button onClick={() => nav(`/settings/domains/${d.id}`)}>編輯</button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <div style={{ marginTop: 12 }}>
          <Link to="/settings/domains/new">
            <button className="primary">＋ 新增領域</button>
          </Link>
        </div>
      </div>

      <div className="card">
        <strong>空間</strong>
        <p className="muted">個人空間：GearLog/（Google Drive）<br />團隊空間：shared/ 資料夾，由擁有者分享給成員。</p>
        <p className="muted">TODO：選擇或建立團隊資料夾（Google Picker），把物品移到團隊空間。</p>
      </div>

      <div className="card">
        <strong>Google 帳號</strong>
        <p className="muted">目前資料只存在這台裝置。登入後會同步到你的 Google Drive（只上傳縮圖）。</p>
        <button onClick={() => signIn().catch((e: Error) => setMsg(e.message))}>使用 Google 登入</button>
      </div>

      <div className="card">
        <strong>匯出 / 匯入</strong>
        <div className="row" style={{ marginTop: 8 }}>
          <button onClick={doExport}>匯出 JSON</button>
          <label className="row">
            匯入
            <input type="file" accept="application/json" onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              try { setMsg(`已匯入 ${await importJson(f)} 筆`); } catch (err) { setMsg((err as Error).message); }
            }} />
          </label>
        </div>
      </div>
      {msg && <p className="warn">{msg}</p>}
    </>
  );
}
