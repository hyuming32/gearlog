import type { SyncMeta } from '@/db/types';

export type Resolution<T> =
  | { kind: 'keep_local' }
  | { kind: 'take_remote'; value: T }
  | { kind: 'conflict'; local: T; remote: T };

/**
 * 衝突處理策略（v1）：
 * - 只有一邊改過 → 直接採用改過的那邊
 * - 兩邊都改過（本機 dirty 且遠端 rev 比上次同步的新）→
 *   以 updatedAt 較新者為準（Last-Write-Wins），被蓋掉的版本存成衝突紀錄讓使用者檢視
 * 因為一個物品一個檔案，衝突範圍只限單一物品，不會整包覆蓋。
 *
 * TODO: 欄位層級合併（例如 A 改名稱、B 改狀態時兩者都保留）
 */
export function resolve<T extends SyncMeta>(local: T | undefined, remote: T, syncedRev: number | undefined): Resolution<T> {
  if (!local) return { kind: 'take_remote', value: remote };
  const localChanged = local.dirty === 1;
  const remoteChanged = syncedRev === undefined || remote.rev > syncedRev;

  if (!remoteChanged) return { kind: 'keep_local' };
  if (!localChanged) return { kind: 'take_remote', value: remote };
  return { kind: 'conflict', local, remote };
}
