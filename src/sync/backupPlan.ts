import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import type { DomainConfig, Item, Loadout, Photo, Suggestion, Trip } from '@/db/types';

export const BACKUP_KEEP = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

/** 備份 zip 中 data.json 內的照片中繼資料（不含 Blob，另標記是否包含原圖） */
export type PhotoMeta = Omit<Photo, 'original' | 'thumb'> & {
  hasOriginal: boolean;
};

/** 備份壓縮檔內 data.json 的結構 */
export interface BackupBundle {
  app: 'gearlog';
  kind: 'backup';
  version: 1;
  createdAt: string;
  domains: DomainConfig[];
  items: Item[];
  loadouts: Loadout[];
  trips: Trip[];
  suggestions: Suggestion[];
  photos: PhotoMeta[];
}

/** 雲端備份檔摘要資訊 */
export interface BackupFileInfo {
  id: string;
  name: string;
  createdTime: string;
  size?: number;
}

export interface BackupPhotoPayload {
  id: string;
  thumb: Uint8Array;
  original?: Uint8Array;
}

export interface ParsedBackupZip {
  bundle: BackupBundle;
  thumbs: Map<string, Uint8Array>;
  originals: Map<string, Uint8Array>;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** 產生備份檔名（本地時間）：GearLog-backup-YYYY-MM-DD-HHmm.zip */
export function backupFileName(date: Date): string {
  const y = date.getFullYear();
  const m = pad2(date.getMonth() + 1);
  const d = pad2(date.getDate());
  const hh = pad2(date.getHours());
  const mm = pad2(date.getMinutes());
  return `GearLog-backup-${y}-${m}-${d}-${hh}${mm}.zip`;
}

/** 依 createdTime 由新到舊排序，回傳超過 keep 數量的舊備份 */
export function pickBackupsToTrash<T extends { id: string; createdTime: string }>(
  files: T[],
  keep = BACKUP_KEEP,
): T[] {
  const sorted = [...files].sort((a, b) => {
    const ta = Date.parse(a.createdTime);
    const tb = Date.parse(b.createdTime);
    if (!Number.isNaN(ta) && !Number.isNaN(tb)) return tb - ta;
    return b.createdTime.localeCompare(a.createdTime);
  });
  return sorted.slice(Math.max(0, keep));
}

/** 是否已到期（沒有上次時間或距今已達間隔） */
export function isDue(lastAt: string | undefined, now: Date, intervalMs = DAY_MS): boolean {
  if (!lastAt) return true;
  const lastMs = Date.parse(lastAt);
  if (Number.isNaN(lastMs)) return true;
  return now.getTime() - lastMs >= intervalMs;
}

/** 自上次備份後是否有較新的異動 */
export function hasChangesSince(
  latestUpdatedAt: string | undefined,
  lastBackupAt: string | undefined,
): boolean {
  if (!latestUpdatedAt) return false;
  if (!lastBackupAt) return true;
  const latestMs = Date.parse(latestUpdatedAt);
  const lastMs = Date.parse(lastBackupAt);
  if (Number.isNaN(latestMs) || Number.isNaN(lastMs)) {
    return latestUpdatedAt > lastBackupAt;
  }
  return latestMs > lastMs;
}

/**
 * 將資料與照片打包成 zip Uint8Array。
 * - data.json：使用預設壓縮
 * - photos/thumb_{id}.webp、photos/orig_{id}.bin：圖片本身已壓縮，用 level 0 存放以節省時間
 */
export function buildBackupZip(bundle: BackupBundle, photos: BackupPhotoPayload[]): Uint8Array {
  const entries: Zippable = {
    'data.json': strToU8(JSON.stringify(bundle)),
  };

  for (const photo of photos) {
    entries[`photos/thumb_${photo.id}.webp`] = [photo.thumb, { level: 0 }];
    if (photo.original) {
      entries[`photos/orig_${photo.id}.bin`] = [photo.original, { level: 0 }];
    }
  }

  return zipSync(entries);
}

/** 解析 GearLog 備份壓縮檔；非合法備份會丟出中文錯誤 */
export function parseBackupZip(data: Uint8Array): ParsedBackupZip {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(data);
  } catch {
    throw new Error('無法解壓縮檔案，請確認這是有效的 GearLog 備份壓縮檔');
  }

  const rawJson = files['data.json'];
  if (!rawJson) {
    throw new Error('這不是 GearLog 備份檔（缺少 data.json）');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(strFromU8(rawJson));
  } catch {
    throw new Error('備份檔的 data.json 格式損毀，無法解析');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('這不是有效的 GearLog 備份檔');
  }

  const obj = parsed as Partial<BackupBundle>;
  if (obj.app !== 'gearlog' || obj.kind !== 'backup' || obj.version !== 1) {
    throw new Error('這不是支援的 GearLog 備份檔（格式或版本不符）');
  }

  if (
    !Array.isArray(obj.domains) ||
    !Array.isArray(obj.items) ||
    !Array.isArray(obj.loadouts) ||
    !Array.isArray(obj.trips) ||
    !Array.isArray(obj.suggestions) ||
    !Array.isArray(obj.photos)
  ) {
    throw new Error('備份檔內容不完整，缺少必要的資料表');
  }

  const thumbs = new Map<string, Uint8Array>();
  const originals = new Map<string, Uint8Array>();

  for (const [path, bytes] of Object.entries(files)) {
    const thumbMatch = /^photos\/thumb_(.+)\.webp$/.exec(path);
    if (thumbMatch) {
      thumbs.set(thumbMatch[1], bytes);
      continue;
    }
    const origMatch = /^photos\/orig_(.+)\.bin$/.exec(path);
    if (origMatch) {
      originals.set(origMatch[1], bytes);
    }
  }

  return {
    bundle: obj as BackupBundle,
    thumbs,
    originals,
  };
}
