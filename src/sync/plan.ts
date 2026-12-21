import type { SyncMeta } from '@/db/types';
import { itemFolderName, tripFolderName } from './paths';

/** 可同步的 JSON 資料表 */
export type SyncTableName = 'domains' | 'suggestions' | 'items' | 'loadouts' | 'trips';

export const SYNC_TABLES: SyncTableName[] = ['domains', 'suggestions', 'items', 'loadouts', 'trips'];

/** Drive appProperties.gearlogType 對應的型別 */
export type GearLogFileType = 'root' | 'folder' | 'domain' | 'suggestion' | 'item' | 'loadout' | 'trip' | 'photo';

export const TABLE_TO_FILE_TYPE: Record<SyncTableName, GearLogFileType> = {
  domains: 'domain',
  suggestions: 'suggestion',
  items: 'item',
  loadouts: 'loadout',
  trips: 'trip',
};

export const FILE_TYPE_TO_TABLE: Partial<Record<string, SyncTableName>> = {
  domain: 'domains',
  suggestion: 'suggestions',
  item: 'items',
  loadout: 'loadouts',
  trip: 'trips',
};

/** 衝突紀錄（存於 db.settings key = 'sync.conflicts'） */
export interface ConflictRecord {
  table: SyncTableName;
  id: string;
  name: string;
  keptSide: 'local' | 'remote';
  lost: unknown;
  at: string;
}

export const MAX_CONFLICT_RECORDS = 50;

/** 產生 syncRecords 主鍵 */
export const syncRecordKey = (table: SyncTableName | 'photos', id: string) => `${table}/${id}`;

/** 只同步個人空間（space 為 'personal' 或缺值）的資料 */
export function isPersonalSpace(entity: Partial<Pick<SyncMeta, 'space'>>): boolean {
  return !entity.space || entity.space === 'personal';
}

/** 序列化上傳前去掉 dirty 欄位（不修改原物件） */
export function stripDirty<T extends { dirty?: unknown }>(entity: T): Omit<T, 'dirty'> {
  const copy = { ...entity };
  delete copy.dirty;
  return copy;
}

/** 取得實體用於顯示或命名的名稱 */
export function entityDisplayName(table: SyncTableName, entity: Record<string, unknown>): string {
  const raw = entity.name;
  if (typeof raw === 'string' && raw.trim()) return raw.trim();
  return `${table}/${String(entity.id ?? '')}`;
}

export interface DrivePathInfo {
  /** 第一層集合資料夾名稱（domains / suggestions / items / loadouts / logs） */
  collectionFolder: string;
  /** 若需獨立資料夾（item / trip），回傳資料夾名稱；否則為 undefined */
  itemFolder?: string;
  /** JSON 檔案名稱 */
  fileName: string;
}

/** 依資料表與實體決定 Google Drive 上的存放位置與檔名 */
export function drivePathInfo(
  table: SyncTableName,
  entity: { id: string; name?: string },
): DrivePathInfo {
  const name = entity.name ?? '';
  switch (table) {
    case 'domains':
      return { collectionFolder: 'domains', fileName: `${entity.id}.json` };
    case 'suggestions':
      return { collectionFolder: 'suggestions', fileName: `${entity.id}.json` };
    case 'items':
      return {
        collectionFolder: 'items',
        itemFolder: itemFolderName(entity.id, name),
        fileName: 'item.json',
      };
    case 'loadouts':
      return { collectionFolder: 'loadouts', fileName: `${entity.id}.json` };
    case 'trips':
      return {
        collectionFolder: 'logs',
        itemFolder: tripFolderName(entity.id, name),
        fileName: 'trip.json',
      };
  }
}

export interface LwwResult<T extends SyncMeta> {
  winner: 'local' | 'remote';
  kept: T;
  lost: T;
  record: ConflictRecord;
}

/**
 * Last-Write-Wins（LWW）衝突判定：
 * 比較 updatedAt 時間戳記，較新的贏；相等時以本機優先（避免不必要的遠端覆蓋）。
 */
export function resolveConflict<T extends SyncMeta>(
  table: SyncTableName,
  local: T,
  remote: T,
  at: string = new Date().toISOString(),
): LwwResult<T> {
  const localTime = Date.parse(local.updatedAt || '');
  const remoteTime = Date.parse(remote.updatedAt || '');
  const remoteWins =
    Number.isFinite(remoteTime) && (!Number.isFinite(localTime) || remoteTime > localTime);

  const winner: 'local' | 'remote' = remoteWins ? 'remote' : 'local';
  const kept = remoteWins ? remote : local;
  const lost = remoteWins ? local : remote;
  const cleanLost = stripDirty(lost);
  const name = entityDisplayName(table, kept as unknown as Record<string, unknown>);

  return {
    winner,
    kept,
    lost,
    record: {
      table,
      id: kept.id,
      name,
      keptSide: winner,
      lost: cleanLost,
      at,
    },
  };
}

/** 將新的衝突紀錄加到最前面，並保留最多 MAX_CONFLICT_RECORDS 筆 */
export function appendConflictRecord(
  existing: ConflictRecord[],
  record: ConflictRecord,
  max: number = MAX_CONFLICT_RECORDS,
): ConflictRecord[] {
  return [record, ...existing].slice(0, max);
}

/** 判斷遠端檔案是否與本機上次同步紀錄完全相同（例如自己剛上傳完的檔案），相同即可略過下載 */
export function shouldSkipRemote(
  rec: { driveFileId?: string; remoteModifiedTime?: string } | undefined,
  file: { id: string; modifiedTime?: string },
): boolean {
  if (!rec?.driveFileId || !rec.remoteModifiedTime || !file.modifiedTime) return false;
  return rec.driveFileId === file.id && rec.remoteModifiedTime === file.modifiedTime;
}
