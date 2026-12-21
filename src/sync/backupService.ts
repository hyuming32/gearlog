import { db } from '@/db/db';
import type { Photo, SyncMeta } from '@/db/types';
import { AuthRequiredError, getAccessToken, getAuthState, subscribeAuth, type AuthState } from './auth';
import {
  backupFileName,
  buildBackupZip,
  hasChangesSince,
  isDue,
  parseBackupZip,
  pickBackupsToTrash,
  type BackupBundle,
  type BackupFileInfo,
  type BackupPhotoPayload,
  type PhotoMeta,
} from './backupPlan';
import { DriveClient } from './driveClient';
import { syncEngine } from './syncEngine';

export const BACKUP_AUTO_KEY = 'backup.auto';
export const BACKUP_INCLUDE_ORIGINALS_KEY = 'backup.includeOriginals';
export const BACKUP_LAST_AT_KEY = 'backup.lastAt';
export const SYNC_MODE_KEY = 'sync.mode';
export const SYNC_LAST_CHECK_AT_KEY = 'sync.lastCheckAt';

export type BackupAutoMode = 'daily' | 'off';
export type SyncMode = 'manual' | 'daily';

export type BackupStatus = 'idle' | 'running' | 'error' | 'needs_auth' | 'signed_out' | 'offline';

export interface BackupState {
  status: BackupStatus;
  lastAt?: string;
  error?: string;
}

type BackupListener = (state: BackupState) => void;

const CHECK_INTERVAL_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const listeners = new Set<BackupListener>();
let currentState: BackupState = {
  status: computeBaseStatus(getAuthState()),
};
let activeBackupPromise: Promise<BackupFileInfo> | null = null;
let schedulerStarted = false;
let schedulerTimer: ReturnType<typeof setInterval> | null = null;

function isOnline(): boolean {
  return typeof navigator === 'undefined' ? true : navigator.onLine;
}

function computeBaseStatus(auth: AuthState): BackupStatus {
  if (!isOnline()) return 'offline';
  if (!auth.signedIn) return 'signed_out';
  if (auth.needsAuth) return 'needs_auth';
  return 'idle';
}

function setState(patch: Partial<BackupState>): void {
  currentState = { ...currentState, ...patch };
  listeners.forEach((fn) => fn(currentState));
}

export function getBackupState(): BackupState {
  return currentState;
}

export function subscribeBackup(fn: BackupListener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function getDriveClientOrThrow(): DriveClient {
  if (!isOnline()) {
    setState({ status: 'offline', error: undefined });
    throw new Error('目前處於離線狀態，無法存取雲端備份');
  }
  const auth = getAuthState();
  if (!auth.signedIn) {
    setState({ status: 'signed_out', error: undefined });
    throw new Error('尚未登入 Google 帳號');
  }
  if (auth.needsAuth) {
    setState({ status: 'needs_auth', error: undefined });
    throw new AuthRequiredError();
  }
  return new DriveClient(getAccessToken);
}

async function getBackupAutoMode(): Promise<BackupAutoMode> {
  const row = await db.settings.get(BACKUP_AUTO_KEY);
  return row?.value === 'off' ? 'off' : 'daily';
}

async function getIncludeOriginals(): Promise<boolean> {
  const row = await db.settings.get(BACKUP_INCLUDE_ORIGINALS_KEY);
  return row?.value === true;
}

async function getLastBackupAt(): Promise<string | undefined> {
  const row = await db.settings.get(BACKUP_LAST_AT_KEY);
  return typeof row?.value === 'string' ? row.value : undefined;
}

async function getSyncMode(): Promise<SyncMode> {
  const row = await db.settings.get(SYNC_MODE_KEY);
  return row?.value === 'daily' ? 'daily' : 'manual';
}

async function getSyncLastCheckAt(): Promise<string | undefined> {
  const row = await db.settings.get(SYNC_LAST_CHECK_AT_KEY);
  return typeof row?.value === 'string' ? row.value : undefined;
}

async function getLatestUpdatedAt(): Promise<string | undefined> {
  const [domains, items, loadouts, trips, suggestions, photos] = await Promise.all([
    db.domains.toArray(),
    db.items.toArray(),
    db.loadouts.toArray(),
    db.trips.toArray(),
    db.suggestions.toArray(),
    db.photos.toArray(),
  ]);

  let latest: string | undefined;
  let latestMs = -Infinity;

  const consider = (iso: string | undefined) => {
    if (!iso) return;
    const ms = Date.parse(iso);
    if (!Number.isNaN(ms) && ms > latestMs) {
      latestMs = ms;
      latest = iso;
    } else if (Number.isNaN(ms) && (!latest || iso > latest)) {
      latest = iso;
    }
  };

  for (const row of domains) consider(row.updatedAt);
  for (const row of items) consider(row.updatedAt);
  for (const row of loadouts) consider(row.updatedAt);
  for (const row of trips) consider(row.updatedAt);
  for (const row of suggestions) consider(row.updatedAt);
  for (const row of photos) consider(row.createdAt);

  return latest;
}

/** 立即打包所有資料成 zip 並上傳到 Google 雲端硬碟（同一時間只執行一個） */
export async function backupNow(): Promise<BackupFileInfo> {
  if (activeBackupPromise) {
    return activeBackupPromise;
  }

  const client = getDriveClientOrThrow();

  const run = (async (): Promise<BackupFileInfo> => {
    setState({ status: 'running', error: undefined });
    try {
      const includeOriginals = await getIncludeOriginals();
      const [domains, items, loadouts, trips, suggestions, photos] = await Promise.all([
        db.domains.filter((d) => !d.deleted).toArray(),
        db.items.filter((i) => !i.deleted).toArray(),
        db.loadouts.filter((l) => !l.deleted).toArray(),
        db.trips.filter((t) => !t.deleted).toArray(),
        db.suggestions.filter((s) => !s.deleted).toArray(),
        db.photos.filter((p) => !p.deleted).toArray(),
      ]);

      const photoMetas: PhotoMeta[] = [];
      const photoPayloads: BackupPhotoPayload[] = [];

      for (const p of photos) {
        const thumbBytes = new Uint8Array(await p.thumb.arrayBuffer());
        const origBytes =
          includeOriginals && p.original ? new Uint8Array(await p.original.arrayBuffer()) : undefined;
        const { original: _orig, thumb: _thumb, ...rest } = p;
        photoMetas.push({
          ...rest,
          hasOriginal: Boolean(origBytes),
        });
        photoPayloads.push({
          id: p.id,
          thumb: thumbBytes,
          original: origBytes,
        });
      }

      const now = new Date();
      const createdAt = now.toISOString();
      const bundle: BackupBundle = {
        app: 'gearlog',
        kind: 'backup',
        version: 1,
        createdAt,
        domains,
        items,
        loadouts,
        trips,
        suggestions,
        photos: photoMetas,
      };

      const zipBytes = buildBackupZip(bundle, photoPayloads);
      const zipBlob = new Blob([zipBytes.slice()], { type: 'application/zip' });
      const fileName = backupFileName(now);

      const folderId = await client.ensureBackupFolder();
      const uploaded = await client.uploadBackup(folderId, fileName, zipBlob);

      // 清理超過保留份數的舊備份（移至垃圾桶，不永久刪除）
      try {
        const allBackups = await client.listBackups();
        const toTrash = pickBackupsToTrash(allBackups);
        for (const old of toTrash) {
          await client.trash(old.id);
        }
      } catch (cleanupErr) {
        console.warn('清理舊雲端備份失敗', cleanupErr);
      }

      await db.settings.put({ key: BACKUP_LAST_AT_KEY, value: createdAt });
      setState({ status: 'idle', lastAt: createdAt, error: undefined });

      return {
        id: uploaded.id,
        name: uploaded.name || fileName,
        createdTime: createdAt,
        size: zipBlob.size,
      };
    } catch (err) {
      if (err instanceof AuthRequiredError) {
        setState({ status: 'needs_auth', error: undefined });
      } else {
        const message = err instanceof Error ? err.message : '雲端備份失敗';
        console.error('雲端備份失敗', err);
        setState({ status: 'error', error: message });
      }
      throw err;
    } finally {
      activeBackupPromise = null;
    }
  })();

  activeBackupPromise = run;
  return run;
}

/** 讀取雲端硬碟中的所有備份檔 */
export async function listCloudBackups(): Promise<BackupFileInfo[]> {
  const client = getDriveClientOrThrow();
  try {
    return await client.listBackups();
  } catch (err) {
    if (err instanceof AuthRequiredError) {
      setState({ status: 'needs_auth', error: undefined });
    }
    throw err;
  }
}

/**
 * 從雲端備份還原：
 * 1. 先自動備份目前資料（若失敗則中止還原並拋出錯誤）
 * 2. 下載並解析壓縮檔
 * 3. 在單一 transaction 中覆蓋還原；本機多出的紀錄改為軟刪除（deleted: true, dirty: 1）
 */
export async function restoreBackup(fileId: string): Promise<number> {
  const client = getDriveClientOrThrow();

  // 安全保護：還原前先自動備份目前資料
  await backupNow();

  let parsed;
  try {
    const blob = await client.readBlob(fileId);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    parsed = parseBackupZip(bytes);
  } catch (err) {
    if (err instanceof AuthRequiredError) {
      setState({ status: 'needs_auth', error: undefined });
    }
    throw err;
  }

  const { bundle, thumbs, originals } = parsed;
  const nowIso = new Date().toISOString();
  let restoredCount = 0;

  await db.transaction(
    'rw',
    [db.domains, db.items, db.loadouts, db.trips, db.suggestions, db.photos],
    async () => {
      const replaceTable = async <T extends SyncMeta>(
        tableName: 'domains' | 'items' | 'loadouts' | 'trips' | 'suggestions',
        incoming: T[],
      ) => {
        const table = db.table<T, string>(tableName);
        const existing = await table.toArray();
        const existingMap = new Map(existing.map((r) => [r.id, r]));
        const incomingIds = new Set(incoming.map((r) => r.id));
        const toPut: T[] = [];

        for (const row of incoming) {
          const prev = existingMap.get(row.id);
          toPut.push({
            ...row,
            rev: prev ? prev.rev + 1 : 1,
            updatedAt: nowIso,
            dirty: 1,
            deleted: false,
          });
          restoredCount += 1;
        }

        for (const prev of existing) {
          if (!incomingIds.has(prev.id) && !prev.deleted) {
            toPut.push({
              ...prev,
              rev: prev.rev + 1,
              updatedAt: nowIso,
              dirty: 1,
              deleted: true,
            });
          }
        }

        if (toPut.length > 0) {
          await table.bulkPut(toPut);
        }
      };

      await replaceTable('domains', bundle.domains);
      await replaceTable('items', bundle.items);
      await replaceTable('loadouts', bundle.loadouts);
      await replaceTable('trips', bundle.trips);
      await replaceTable('suggestions', bundle.suggestions);

      // 照片：從 Uint8Array 還原成 Blob；若備份中無原圖則保留本機原有原圖
      const existingPhotos = await db.photos.toArray();
      const existingPhotoMap = new Map(existingPhotos.map((p) => [p.id, p]));
      const incomingPhotoIds = new Set(bundle.photos.map((p) => p.id));
      const photosToPut: Photo[] = [];

      for (const meta of bundle.photos) {
        const thumbBytes = thumbs.get(meta.id);
        if (!thumbBytes) continue;
        const prev = existingPhotoMap.get(meta.id);
        const origBytes = originals.get(meta.id);
        const { hasOriginal: _hasOriginal, ...photoRest } = meta;

        const restoredPhoto: Photo = {
          ...photoRest,
          thumb: new Blob([thumbBytes.slice()], { type: 'image/webp' }),
          original: origBytes ? new Blob([origBytes.slice()]) : prev?.original,
          dirty: 1,
          deleted: false,
        };
        photosToPut.push(restoredPhoto);
        restoredCount += 1;
      }

      for (const prev of existingPhotos) {
        if (!incomingPhotoIds.has(prev.id) && !prev.deleted) {
          photosToPut.push({
            ...prev,
            dirty: 1,
            deleted: true,
          });
        }
      }

      if (photosToPut.length > 0) {
        await db.photos.bulkPut(photosToPut);
      }
    },
  );

  return restoredCount;
}

async function runScheduledChecks(): Promise<void> {
  if (!isOnline()) return;
  const auth = getAuthState();
  if (!auth.signedIn || auth.needsAuth) return;

  const now = new Date();

  try {
    const [autoMode, lastAt] = await Promise.all([getBackupAutoMode(), getLastBackupAt()]);
    if (autoMode === 'daily' && isDue(lastAt, now, DAY_MS)) {
      const latestUpdatedAt = await getLatestUpdatedAt();
      if (hasChangesSince(latestUpdatedAt, lastAt)) {
        try {
          await backupNow();
        } catch {
          // 排程備份失敗只記錄於狀態中，不中斷介面
        }
      }
    }
  } catch (err) {
    console.error('檢查自動備份排程失敗', err);
  }

  try {
    const [syncMode, lastCheckAt] = await Promise.all([getSyncMode(), getSyncLastCheckAt()]);
    if (syncMode === 'daily' && isDue(lastCheckAt, now, DAY_MS)) {
      await db.settings.put({ key: SYNC_LAST_CHECK_AT_KEY, value: now.toISOString() });
      await syncEngine.syncNow();
    }
  } catch (err) {
    console.error('檢查每日逐筆同步排程失敗', err);
  }
}

/** 啟動每日備份與每日逐筆同步排程器（在 App 啟動時呼叫一次） */
export function startScheduler(): void {
  if (schedulerStarted || typeof window === 'undefined') return;
  schedulerStarted = true;

  void getLastBackupAt().then((lastAt) => {
    setState({ lastAt, status: activeBackupPromise ? 'running' : computeBaseStatus(getAuthState()) });
  });

  subscribeAuth((auth) => {
    if (activeBackupPromise) return;
    setState({ status: computeBaseStatus(auth), error: undefined });
  });

  window.addEventListener('online', () => {
    if (activeBackupPromise) return;
    setState({ status: computeBaseStatus(getAuthState()), error: undefined });
  });

  window.addEventListener('offline', () => {
    if (activeBackupPromise) return;
    setState({ status: 'offline' });
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      void runScheduledChecks();
    }
  });

  schedulerTimer = setInterval(() => {
    void runScheduledChecks();
  }, CHECK_INTERVAL_MS);

  void runScheduledChecks();
}

export function stopScheduler(): void {
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
  schedulerStarted = false;
}
