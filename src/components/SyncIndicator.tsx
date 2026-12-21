import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/db';
import { signIn } from '@/sync/auth';
import {
  BACKUP_LAST_AT_KEY,
  backupNow,
  getBackupState,
  subscribeBackup,
  type BackupState,
} from '@/sync/backupService';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatBackupTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${pad2(d.getMonth() + 1)}/${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function SyncIndicator() {
  const nav = useNavigate();
  const [state, setState] = useState<BackupState>(() => getBackupState());
  const lastAtSetting = useLiveQuery(() => db.settings.get(BACKUP_LAST_AT_KEY), []);

  useEffect(() => subscribeBackup(setState), []);

  const lastAt =
    state.lastAt ?? (typeof lastAtSetting?.value === 'string' ? lastAtSetting.value : undefined);

  let text = '僅本機';
  let color = '#999';
  let title = '點一下前往設定登入 Google';

  switch (state.status) {
    case 'offline':
      text = '離線';
      color = '#999';
      title = '目前離線，恢復連線後可備份';
      break;
    case 'signed_out':
      text = '僅本機';
      color = '#999';
      title = '點一下前往設定登入 Google 並備份';
      break;
    case 'needs_auth':
      text = '請重新登入';
      color = 'var(--low)';
      title = '點一下重新登入 Google';
      break;
    case 'running':
      text = '備份中';
      color = 'var(--mid)';
      title = '正在打包並上傳雲端備份…';
      break;
    case 'error':
      text = '備份失敗';
      color = 'var(--empty)';
      title = state.error ? `備份失敗：${state.error}（點一下重試）` : '備份失敗（點一下重試）';
      break;
    case 'idle':
      if (lastAt) {
        text = `已備份 · ${formatBackupTime(lastAt)}`;
        color = 'var(--ok)';
      } else {
        text = '尚未備份';
        color = 'var(--mid)';
      }
      title = '點一下立即備份到 Google 雲端硬碟';
      break;
  }

  const handleClick = () => {
    if (state.status === 'needs_auth') {
      // 需在使用者點擊事件內觸發，瀏覽器才允許彈出授權視窗
      signIn().catch((err) => console.error('重新登入失敗', err));
      return;
    }
    if (state.status === 'signed_out') {
      nav('/settings');
      return;
    }
    void backupNow().catch(() => {
      // 錯誤狀態已由 backupService 寫入並顯示在燈號上
    });
  };

  return (
    <button onClick={handleClick} title={title} className="row" style={{ gap: 6 }}>
      <span className="dot" style={{ background: color }} />
      <span className="muted">{text}</span>
    </button>
  );
}
