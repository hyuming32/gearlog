import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { syncEngine } from '@/sync/syncEngine';
import type { SyncStatus } from '@/sync/types';

const LABEL: Record<SyncStatus, { text: string; color: string }> = {
  offline: { text: '離線', color: '#999' },
  signed_out: { text: '僅本機', color: '#999' },
  idle: { text: '已同步', color: 'var(--ok)' },
  syncing: { text: '同步中', color: 'var(--mid)' },
  error: { text: '同步失敗', color: 'var(--empty)' },
  conflict: { text: '有衝突', color: 'var(--low)' },
};

export function SyncIndicator() {
  const [status, setStatus] = useState<SyncStatus>(syncEngine.getStatus());
  useEffect(() => {
    const off = syncEngine.subscribe(setStatus);
    return () => { off(); };
  }, []);
  // useLiveQuery 會在 items/photos 等表變動時自動重算
  const pending = useLiveQuery(() => syncEngine.pendingCount(), [], 0);
  const s = LABEL[status];
  return (
    <button onClick={() => syncEngine.syncNow()} title="點一下立即同步" className="row" style={{ gap: 6 }}>
      <span className="dot" style={{ background: s.color }} />
      <span className="muted">{s.text}{pending ? ` · ${pending} 待傳` : ''}</span>
    </button>
  );
}
