import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/db';
import { domainsRepo } from '@/db/repo';
import { getAuthState, signIn, signOut, subscribeAuth, type AuthState } from '@/sync/auth';
import type { BackupFileInfo } from '@/sync/backupPlan';
import {
  BACKUP_AUTO_KEY,
  BACKUP_INCLUDE_ORIGINALS_KEY,
  BACKUP_LAST_AT_KEY,
  SYNC_MODE_KEY,
  backupNow,
  getBackupState,
  listCloudBackups,
  restoreBackup,
  subscribeBackup,
  type BackupAutoMode,
  type BackupState,
  type SyncMode,
} from '@/sync/backupService';
import { CONFLICTS_SETTING_KEY, dismissConflict, syncEngine } from '@/sync/syncEngine';
import type { ConflictRecord } from '@/sync/plan';
import { exportJson, importJson } from './exportImport';

function formatDateTime(iso: string | undefined, emptyText = '尚未同步'): string {
  if (!iso) return emptyText;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('zh-TW', { hour12: false });
}

function formatFileSize(bytes: number | undefined): string {
  if (bytes === undefined || Number.isNaN(bytes)) return '—';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** 5 設定：領域與欄位、個人/團隊空間、Google 帳號、匯出匯入 */
export function SettingsPage() {
  const nav = useNavigate();
  const domains = useLiveQuery(() => db.domains.orderBy('order').filter((d) => !d.deleted).toArray(), []) ?? [];
  const items = useLiveQuery(() => db.items.filter((i) => !i.deleted).toArray(), []) ?? [];
  const pendingCount = useLiveQuery(() => syncEngine.pendingCount(), [], 0);
  const lastSyncedSetting = useLiveQuery(() => db.settings.get('sync.lastSyncedAt'), []);
  const syncModeSetting = useLiveQuery(() => db.settings.get(SYNC_MODE_KEY), []);
  const backupAutoSetting = useLiveQuery(() => db.settings.get(BACKUP_AUTO_KEY), []);
  const backupIncludeOriginalsSetting = useLiveQuery(() => db.settings.get(BACKUP_INCLUDE_ORIGINALS_KEY), []);
  const backupLastAtSetting = useLiveQuery(() => db.settings.get(BACKUP_LAST_AT_KEY), []);
  const conflictsSetting = useLiveQuery(() => db.settings.get(CONFLICTS_SETTING_KEY), []);
  const [auth, setAuth] = useState<AuthState>(() => getAuthState());
  const [backupState, setBackupState] = useState<BackupState>(() => getBackupState());
  const [authError, setAuthError] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [backupList, setBackupList] = useState<BackupFileInfo[] | null>(null);
  const [backupListLoading, setBackupListLoading] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [backupMsg, setBackupMsg] = useState('');
  const [backupErr, setBackupErr] = useState('');
  const [msg, setMsg] = useState('');

  useEffect(() => subscribeAuth(setAuth), []);
  useEffect(() => subscribeBackup(setBackupState), []);

  const lastSyncedAt = typeof lastSyncedSetting?.value === 'string' ? lastSyncedSetting.value : undefined;
  const syncMode: SyncMode = syncModeSetting?.value === 'daily' ? 'daily' : 'manual';
  const backupAuto: BackupAutoMode = backupAutoSetting?.value === 'off' ? 'off' : 'daily';
  const includeOriginals = backupIncludeOriginalsSetting?.value === true;
  const lastBackupAt =
    backupState.lastAt ??
    (typeof backupLastAtSetting?.value === 'string' ? backupLastAtSetting.value : undefined);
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
      setBackupList(null);
      setBackupMsg('');
      setBackupErr('');
    } catch (e) {
      setAuthError((e as Error).message);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleBackupNow = async () => {
    setBackupErr('');
    setBackupMsg('');
    try {
      const info = await backupNow();
      setBackupMsg(`備份完成：${info.name}（${formatFileSize(info.size)}）`);
      if (backupList !== null) {
        const nextList = await listCloudBackups();
        setBackupList(nextList);
      }
    } catch (e) {
      setBackupErr((e as Error).message);
    }
  };

  const handleLoadBackups = async () => {
    setBackupErr('');
    setBackupListLoading(true);
    try {
      const list = await listCloudBackups();
      setBackupList(list);
    } catch (e) {
      setBackupErr((e as Error).message);
    } finally {
      setBackupListLoading(false);
    }
  };

  const handleRestore = async (file: BackupFileInfo) => {
    const ok = window.confirm(
      `確定要還原「${file.name}」嗎？\n會先自動備份目前資料，再用這份備份覆蓋本機資料。`,
    );
    if (!ok) return;

    setBackupErr('');
    setBackupMsg('');
    setRestoringId(file.id);
    try {
      const count = await restoreBackup(file.id);
      setBackupMsg(`已從「${file.name}」還原 ${count} 筆資料`);
    } catch (e) {
      setBackupErr((e as Error).message);
    } finally {
      setRestoringId(null);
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
              目前資料只存在這台裝置。登入後可把資料備份到你的 Google 雲端硬碟（預設只上傳縮圖）。詳情請見{' '}
              <a href="/privacy.html">隱私權政策</a>。
            </p>
            <button className="primary" disabled={authBusy} onClick={handleSignIn}>
              {authBusy ? '登入中…' : '使用 Google 登入'}
            </button>
          </>
        ) : (
          <div style={{ display: 'grid', gap: 12, marginTop: 8 }}>
            <div className="row spread">
              <div className="muted">
                帳號：<strong>{auth.email || '已連結 Google 帳號'}</strong>
              </div>
              <button disabled={authBusy} onClick={handleSignOut}>
                登出
              </button>
            </div>
            {auth.needsAuth && (
              <div className="row" style={{ gap: 8 }}>
                <p className="warn" style={{ margin: 0 }}>
                  Google 登入已過期，請重新登入以繼續備份與同步。
                </p>
                <button className="primary" disabled={authBusy} onClick={handleSignIn}>
                  {authBusy ? '重新登入中…' : '重新登入'}
                </button>
              </div>
            )}

            <div style={{ paddingTop: 12, borderTop: '1px solid var(--line)', display: 'grid', gap: 8 }}>
              <strong>雲端備份（預設）</strong>
              <p className="muted" style={{ margin: 0 }}>
                把全部資料打包成一個壓縮檔存到雲端硬碟的 GearLog/backups，保留最近 10 份。
              </p>
              <div className="muted">
                上次備份：{formatDateTime(lastBackupAt, '尚未備份')}
              </div>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <button
                  className="primary"
                  disabled={auth.needsAuth || backupState.status === 'running' || Boolean(restoringId)}
                  onClick={() => void handleBackupNow()}
                >
                  {backupState.status === 'running' ? '備份中…' : '立即備份'}
                </button>
                <label className="row" style={{ gap: 6 }}>
                  <span className="muted">自動備份</span>
                  <select
                    value={backupAuto}
                    onChange={(e) =>
                      void db.settings.put({
                        key: BACKUP_AUTO_KEY,
                        value: e.target.value === 'off' ? 'off' : 'daily',
                      })
                    }
                  >
                    <option value="daily">每日</option>
                    <option value="off">關閉</option>
                  </select>
                </label>
              </div>
              <label className="row" style={{ gap: 6 }}>
                <input
                  type="checkbox"
                  checked={includeOriginals}
                  onChange={(e) =>
                    void db.settings.put({
                      key: BACKUP_INCLUDE_ORIGINALS_KEY,
                      value: e.target.checked,
                    })
                  }
                />
                <span>包含照片原圖（檔案較大）</span>
              </label>

              <div style={{ marginTop: 4, display: 'grid', gap: 8 }}>
                <div className="row spread">
                  <span className="muted">備份紀錄</span>
                  <button
                    disabled={auth.needsAuth || backupListLoading}
                    onClick={() => void handleLoadBackups()}
                  >
                    {backupListLoading ? '載入中…' : backupList === null ? '載入備份紀錄' : '重新整理'}
                  </button>
                </div>
                {backupList !== null && (
                  backupList.length === 0 ? (
                    <p className="muted" style={{ margin: 0 }}>目前雲端還沒有備份檔。</p>
                  ) : (
                    <ul className="list">
                      {backupList.map((f) => (
                        <li key={f.id} className="row spread" style={{ gap: 8 }}>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ wordBreak: 'break-all' }}>
                              <strong>{f.name}</strong>
                            </div>
                            <div className="muted">
                              {formatDateTime(f.createdTime, '—')} · {formatFileSize(f.size)}
                            </div>
                          </div>
                          <button
                            disabled={
                              auth.needsAuth ||
                              backupState.status === 'running' ||
                              Boolean(restoringId)
                            }
                            onClick={() => void handleRestore(f)}
                          >
                            {restoringId === f.id ? '還原中…' : '還原'}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )
                )}
              </div>

              {backupMsg && <p style={{ margin: 0 }}>{backupMsg}</p>}
              {(backupErr || backupState.status === 'error') && (
                <p className="warn" style={{ margin: 0 }}>
                  {backupErr || backupState.error || '雲端備份失敗'}
                </p>
              )}
            </div>

            <div style={{ paddingTop: 12, borderTop: '1px solid var(--line)', display: 'grid', gap: 8 }}>
              <strong>逐筆同步（進階）</strong>
              <p className="muted" style={{ margin: 0 }}>
                逐筆同步會把每筆資料分別上傳，適合多台裝置共用；不會自動執行。
              </p>
              <div className="muted">
                上次同步：{formatDateTime(lastSyncedAt)} · 待上傳：{pendingCount} 筆
              </div>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <button
                  disabled={auth.needsAuth}
                  onClick={() => void syncEngine.syncNow()}
                >
                  立即同步
                </button>
                <label className="row" style={{ gap: 6 }}>
                  <span className="muted">同步頻率</span>
                  <select
                    value={syncMode}
                    onChange={(e) =>
                      void db.settings.put({
                        key: SYNC_MODE_KEY,
                        value: e.target.value === 'daily' ? 'daily' : 'manual',
                      })
                    }
                  >
                    <option value="manual">只在我按的時候</option>
                    <option value="daily">每日檢查一次</option>
                  </select>
                </label>
              </div>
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
