import { db } from '@/db/db';
import type { RemoteStore, SyncStatus } from './types';

type Listener = (s: SyncStatus) => void;

/**
 * 同步引擎（per-file sync）。
 *
 * 流程（TODO）：
 * 1. push：找出 dirty=1 的 items / loadouts / trips / photos
 *    - item → items/{id}_{名稱}/item.json；照片只上傳 thumb，不上傳 original
 *    - 名稱改變時 rename 資料夾
 *    - deleted=true → trash 遠端檔案，成功後刪除本機 tombstone
 *    - 成功後 dirty=0、記錄 syncRecords.syncedRev
 * 2. pull：用 Drive changes API 取得變更，逐檔 resolve()（見 conflict.ts）
 * 3. 個人空間與 shared/ 各自跑一次
 * 4. 觸發時機：App 開啟、回到前景、本機寫入後 debounce 5 秒、手動按同步燈號
 */
export class SyncEngine {
  private status: SyncStatus = navigator.onLine ? 'signed_out' : 'offline';
  private listeners = new Set<Listener>();

  constructor(private remote?: RemoteStore) {
    window.addEventListener('online', () => this.set(this.remote ? 'idle' : 'signed_out'));
    window.addEventListener('offline', () => this.set('offline'));
  }

  getStatus() {
    return this.status;
  }

  subscribe(fn: Listener) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private set(s: SyncStatus) {
    this.status = s;
    this.listeners.forEach((l) => l(s));
  }

  async pendingCount(): Promise<number> {
    const [a, b, c, d] = await Promise.all([
      db.items.where('dirty').equals(1).count(),
      db.loadouts.where('dirty').equals(1).count(),
      db.trips.where('dirty').equals(1).count(),
      db.photos.where('dirty').equals(1).count(),
    ]);
    return a + b + c + d;
  }

  async syncNow(): Promise<void> {
    if (!this.remote) {
      this.set(navigator.onLine ? 'signed_out' : 'offline');
      return;
    }
    this.set('syncing');
    try {
      // TODO: push() → pull()
      this.set('idle');
    } catch (e) {
      console.error(e);
      this.set('error');
    }
  }
}

export const syncEngine = new SyncEngine();
