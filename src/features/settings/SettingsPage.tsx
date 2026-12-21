import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/db';
import { domainsRepo } from '@/db/repo';
import { getAuthState, signIn, signOut, subscribeAuth, type AuthState } from '@/sync/auth';
import { CONFLICTS_SETTING_KEY, dismissConflict, syncEngine } from '@/sync/syncEngine';
import type { ConflictRecord } from '@/sync/plan';
import { exportJson, importJson } from './exportImport';

function formatDateTime(iso: string | undefined): string {
  if (!iso) return '尚未同步';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('zh-TW', { hour12: false });
}

/** 5 設定：領域與欄位、個人/團隊空間、Google 帳號、匯出匯入 */
export function SettingsPage() {
  const nav = useNavigate();
  const domains = useLiveQuery(() => db.domains.orderBy('order').filter((d) => !d.deleted).toArray(), []) ?? [];
  const items = useLiveQuery(() => db.items.filter((i) => !i.deleted).toArray(), []) ?? [];
  const pendingCount = useLiveQuery(() => syncEngine.pendingCount(), [], 0);
  const lastSyncedSetting = useLiveQuery(() => db.settings.get('sync.lastSyncedAt'), []);
  const conflictsSetting = useLiveQuery(() => db.settings.get(CONFLICTS_SETTING_KEY), []);
  const [auth, setAuth] = useState<AuthState>(() => getAuthState());
  const [authError, setAuthError] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => subscribeAuth(setAuth), []);

  const lastSyncedAt = typeof lastSyncedSetting?.value === 'string' ? lastSyncedSetting.value : undefined;
  const conflicts = Array.isArray(conflictsSetting?.value)
    ? (conflictsSetting.value as ConflictRecord[])
    : [];

  const handleSignIn = async () => {
    setAuthError('');
    setAuthBusy(true);
    try {
      await signIn();
    } catch (e) {
      setAuthError((e as Error).message);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    setAuthError('');
    setAuthBusy(true);
    try {
      await signOut();
    } catch (e) {
      setAuthError((e as Error).message);
    } finally {
      setAuthBusy(false);
    }
  };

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
        {!auth.signedIn ? (
          <>
            <p className="muted">
              目前資料只存在這台裝置。登入後會同步到你的 Google Drive（只上傳縮圖）。詳情請見{' '}
              <a href="/privacy.html">隱私權政策</a>。
            </p>
            <button className="primary" disabled={authBusy} onClick={handleSignIn}>
              {authBusy ? '登入中…' : '使用 Google 登入'}
            </button>
          </>
        ) : (
          <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
            <div className="muted">
              帳號：<strong>{auth.email || '已連結 Google 帳號'}</strong>
            </div>
            <div className="muted">
              上次同步：{formatDateTime(lastSyncedAt)} · 待上傳：{pendingCount} 筆
            </div>
            {auth.needsAuth && (
              <p className="warn" style={{ margin: 0 }}>
                Google 登入已過期，請重新登入以繼續同步。
              </p>
            )}
            <div className="row">
              {auth.needsAuth ? (
                <button className="primary" disabled={authBusy} onClick={handleSignIn}>
                  {authBusy ? '重新登入中…' : '重新登入'}
                </button>
              ) : (
                <button className="primary" onClick={() => void syncEngine.syncNow()}>
                  立即同步
                </button>
              )}
              <button disabled={authBusy} onClick={handleSignOut}>
                登出
              </button>
            </div>
          </div>
        )}
        {authError && (
          <p className="warn" style={{ marginTop: 8, marginBottom: 0 }}>
            {authError}
          </p>
        )}

        {conflicts.length > 0 && (
          <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--line)' }}>
            <strong>同步衝突紀錄（{conflicts.length}）</strong>
            <p className="muted" style={{ margin: '4px 0 8px' }}>
              兩台裝置同時修改同一筆資料時，已自動保留較新的版本；可展開檢視被蓋掉的內容。
            </p>
            <ul className="list">
              {conflicts.map((c, idx) => (
                <li key={`${c.table}-${c.id}-${c.at}-${idx}`} style={{ display: 'grid', gap: 6 }}>
                  <div className="row spread">
                    <div>
                      <strong>{c.name}</strong>
                      <div className="muted">
                        保留：{c.keptSide === 'local' ? '本機版本' : '雲端版本'} · {formatDateTime(c.at)}
                      </div>
                    </div>
                    <button onClick={() => void dismissConflict(idx)}>知道了</button>
                  </div>
                  <details>
                    <summary className="muted" style={{ cursor: 'pointer' }}>
                      檢視被蓋掉的版本（JSON）
                    </summary>
                    <pre
                      style={{
                        margin: '6px 0 0',
                        padding: 8,
                        background: 'var(--bg)',
                        border: '1px solid var(--line)',
                        borderRadius: 8,
                        overflowX: 'auto',
                        fontSize: '.8rem',
                      }}
                    >
                      {JSON.stringify(c.lost, null, 2)}
                    </pre>
                  </details>
                </li>
              ))}
            </ul>
          </div>
        )}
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
      <div className="card">
        <strong>關於</strong>
        <div className="row" style={{ marginTop: 8, gap: 16 }}>
          <a href="/privacy.html">隱私權政策</a>
          <a href="/terms.html">服務條款</a>
        </div>
      </div>

      {msg && <p className="warn">{msg}</p>}
    </>
  );
}
