import { liveQuery } from 'dexie';
import { db, type SyncRecord } from '@/db/db';
import type { Photo, SyncMeta } from '@/db/types';
import { AuthRequiredError, getAccessToken, getAuthState, subscribeAuth, type AuthState } from './auth';
import { resolve } from './conflict';
import { DriveApiError, DriveClient } from './driveClient';
import { thumbFileName } from './paths';
import {
  FILE_TYPE_TO_TABLE,
  SYNC_TABLES,
  TABLE_TO_FILE_TYPE,
  appendConflictRecord,
  drivePathInfo,
  isPersonalSpace,
  resolveConflict,
  shouldSkipRemote,
  stripDirty,
  syncRecordKey,
  type ConflictRecord,
  type SyncTableName,
} from './plan';
import type { RemoteFile, RemoteStore, SyncStatus } from './types';

type Listener = (s: SyncStatus) => void;

const START_PAGE_TOKEN_KEY = 'sync.startPageToken';
const LAST_SYNCED_AT_KEY = 'sync.lastSyncedAt';
export const CONFLICTS_SETTING_KEY = 'sync.conflicts';
const DEBOUNCE_MS = 5000;

/**
 * 同步引擎（per-file sync，目前僅同步個人空間）：
 * 1. 先 Pull：第一次用 listAllAppFiles() 全量拉取，之後用 changes.list 增量更新；
 *    逐檔以 conflict.resolve() 判定，雙方都改過時採 LWW（updatedAt 較新者贏），
 *    輸掉的版本存入 db.settings['sync.conflicts']（最多 50 筆）。
 * 2. 再 Push：找出 dirty=1 的個人空間資料上傳；deleted=true 時 trash 遠端後刪除本機紀錄。
 *    寫回 dirty=0 前會在 transaction 裡確認 rev 沒變，避免覆蓋上傳期間的新修改。
 * 3. 觸發時機：App 開啟、登入成功、回到前景、恢復連線、本機寫入後 debounce 5 秒、手動點同步燈號。
 */
export class SyncEngine {
  private status: SyncStatus = 'signed_out';
  private listeners = new Set<Listener>();
  private running = false;
  private queued = false;
  private started = false;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingSub?: { unsubscribe(): void };
  private remote?: RemoteStore;
  private customRemote: boolean;

  constructor(remote?: RemoteStore) {
    this.remote = remote;
    this.customRemote = Boolean(remote);
    const online = typeof navigator === 'undefined' ? true : navigator.onLine;
    this.status = online ? (remote ? 'idle' : 'signed_out') : 'offline';
  }

  getStatus(): SyncStatus {
    return this.status;
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private set(s: SyncStatus): void {
    this.status = s;
    this.listeners.forEach((l) => l(s));
  }

  /** 啟動自動同步監聽（在 App 啟動時呼叫一次即可） */
  start(): void {
    if (this.started || typeof window === 'undefined') return;
    this.started = true;

    this.applyAuthState(getAuthState(), true);

    subscribeAuth((next) => {
      this.applyAuthState(next, false);
    });

    window.addEventListener('online', () => {
      if (this.remote) {
        void this.syncNow();
      } else {
        const auth = getAuthState();
        this.set(auth.needsAuth ? 'needs_auth' : 'signed_out');
      }
    });

    window.addEventListener('offline', () => {
      this.set('offline');
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.remote && navigator.onLine) {
        void this.syncNow();
      }
    });

    // 監看待上傳筆數，> 0 時 debounce 5 秒自動同步
    this.pendingSub = liveQuery(() => this.pendingCount()).subscribe({
      next: (count) => {
        if (count > 0 && this.remote && navigator.onLine && !this.running) {
          this.scheduleDebouncedSync();
        }
      },
      error: (err) => console.error('監看待同步筆數失敗', err),
    });
  }

  stop(): void {
    this.pendingSub?.unsubscribe();
    this.pendingSub = undefined;
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.started = false;
  }

  private scheduleDebouncedSync(): void {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      if (this.remote && navigator.onLine) {
        void this.syncNow();
      }
    }, DEBOUNCE_MS);
  }

  private applyAuthState(auth: AuthState, isInitial: boolean): void {
    if (this.customRemote) return;

    if (!auth.signedIn) {
      this.remote = undefined;
      if (this.debounceTimer) {
        clearTimeout(this.debounceTimer);
        this.debounceTimer = null;
      }
      this.set(navigator.onLine ? 'signed_out' : 'offline');
      return;
    }

    if (auth.needsAuth) {
      this.remote = undefined;
      this.set('needs_auth');
      return;
    }

    const hadRemote = Boolean(this.remote);
    if (!this.remote) {
      this.remote = new DriveClient(getAccessToken);
    }

    if (navigator.onLine && (isInitial || !hadRemote)) {
      void this.syncNow();
    }
  }

  async pendingCount(): Promise<number> {
    const [domains, suggestions, items, loadouts, trips, photos] = await Promise.all([
      db.domains.where('dirty').equals(1).count(),
      db.suggestions.where('dirty').equals(1).count(),
      db.items.where('dirty').equals(1).count(),
      db.loadouts.where('dirty').equals(1).count(),
      db.trips.where('dirty').equals(1).count(),
      db.photos.where('dirty').equals(1).count(),
    ]);
    return domains + suggestions + items + loadouts + trips + photos;
  }

  async syncNow(): Promise<void> {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      this.set('offline');
      return;
    }

    if (!this.remote) {
      const auth = getAuthState();
      if (auth.signedIn && auth.needsAuth) {
        this.set('needs_auth');
      } else {
        this.set('signed_out');
      }
      return;
    }

    if (this.running) {
      this.queued = true;
      return;
    }

    this.running = true;
    this.set('syncing');

    try {
      const rootId = await this.remote.ensureRoot('personal');
      const collectionIds = new Map<string, string>();
      const getCollectionId = async (folderName: string) => {
        const cached = collectionIds.get(folderName);
        if (cached) return cached;
        const id = await this.remote!.ensureFolder(rootId, folderName);
        collectionIds.set(folderName, id);
        return id;
      };

      const { nextPageToken, hadConflict } = await this.pull(this.remote);
      await this.push(this.remote, getCollectionId);

      if (nextPageToken) {
        await db.settings.put({ key: START_PAGE_TOKEN_KEY, value: nextPageToken });
      }
      await db.settings.put({ key: LAST_SYNCED_AT_KEY, value: new Date().toISOString() });

      this.set(hadConflict ? 'conflict' : 'idle');
    } catch (err) {
      if (err instanceof AuthRequiredError) {
        this.set('needs_auth');
      } else {
        console.error('同步失敗', err);
        this.set('error');
      }
    } finally {
      this.running = false;
      if (this.queued && this.remote && (typeof navigator === 'undefined' || navigator.onLine)) {
        this.queued = false;
        void this.syncNow();
      } else {
        this.queued = false;
      }
    }
  }

  /* ---------- Pull ---------- */

  private async pull(
    remote: RemoteStore,
  ): Promise<{ nextPageToken?: string; hadConflict: boolean }> {
    const tokenSetting = await db.settings.get(START_PAGE_TOKEN_KEY);
    const savedToken = typeof tokenSetting?.value === 'string' ? tokenSetting.value : undefined;

    let files: RemoteFile[];
    let nextPageToken: string | undefined;

    if (!savedToken) {
      // 第一次全量拉取：先取 startPageToken，避免拉取期間的新變更遺失
      const start = await remote.listChanges(undefined);
      nextPageToken = start.nextPageToken;
      files = await remote.listAllAppFiles();
    } else {
      const diff = await remote.listChanges(savedToken);
      nextPageToken = diff.nextPageToken;
      files = diff.changes;
    }

    if (files.length === 0) {
      return { nextPageToken, hadConflict: false };
    }

    const allRecords = await db.syncRecords.toArray();
    const recordByFileId = new Map<string, SyncRecord>();
    const recordByFolderId = new Map<string, SyncRecord>();
    for (const r of allRecords) {
      if (r.driveFileId) recordByFileId.set(r.driveFileId, r);
      if (r.driveFolderId && (r.key.startsWith('items/') || r.key.startsWith('logs/') || r.key.startsWith('trips/'))) {
        recordByFolderId.set(r.driveFolderId, r);
      }
    }

    // 依序處理 JSON 實體，最後才處理照片
    const entityFilesByTable = new Map<SyncTableName, RemoteFile[]>();
    for (const t of SYNC_TABLES) entityFilesByTable.set(t, []);
    const photoFiles: RemoteFile[] = [];
    const trashedUnknownFiles: RemoteFile[] = [];

    for (const file of files) {
      const type = file.appProperties?.gearlogType;
      if (type === 'photo') {
        photoFiles.push(file);
        continue;
      }
      const table = type ? FILE_TYPE_TO_TABLE[type] : undefined;
      if (table) {
        entityFilesByTable.get(table)!.push(file);
        continue;
      }
      if (file.trashed) {
        trashedUnknownFiles.push(file);
      }
    }

    let hadConflict = false;

    // 處理 removed/trashed 但未附 appProperties 的檔案
    for (const file of trashedUnknownFiles) {
      const rec = recordByFileId.get(file.id) ?? recordByFolderId.get(file.id);
      if (!rec) continue;
      if (rec.key.startsWith('photos/')) {
        await this.handleRemoteTrashedPhoto(rec.key.slice('photos/'.length));
      } else {
        const [tableStr, id] = rec.key.split('/');
        if (id && (SYNC_TABLES as string[]).includes(tableStr)) {
          await this.handleRemoteTrashedEntity(tableStr as SyncTableName, id);
        }
      }
    }

    for (const table of SYNC_TABLES) {
      for (const file of entityFilesByTable.get(table)!) {
        const conflicted = await this.pullEntityFile(remote, table, file);
        if (conflicted) hadConflict = true;
      }
    }

    for (const file of photoFiles) {
      await this.pullPhotoFile(remote, file);
    }

    return { nextPageToken, hadConflict };
  }

  private async pullEntityFile(
    remote: RemoteStore,
    table: SyncTableName,
    file: RemoteFile,
  ): Promise<boolean> {
    const id = file.appProperties?.gearlogId;
    if (!id) return false;

    if (file.trashed) {
      await this.handleRemoteTrashedEntity(table, id);
      return false;
    }

    const tableRef = db.table<SyncMeta, string>(table);
    const recKey = syncRecordKey(table, id);
    const existingRec = await db.syncRecords.get(recKey);

    // 檔案 ID 與修改時間都與本機紀錄一致時（例如自己剛上傳完），直接跳過 readJson
    if (shouldSkipRemote(existingRec, file)) {
      return false;
    }

    const remoteData = await remote.readJson<SyncMeta>(file.id);
    if (!remoteData || !remoteData.id || !isPersonalSpace(remoteData)) {
      return false;
    }

    const local = await tableRef.get(id);

    const resolution = resolve(local, remoteData, existingRec?.syncedRev);
    const parentFolderId =
      table === 'items' || table === 'trips' ? file.parents?.[0] ?? existingRec?.driveFolderId : undefined;

    if (resolution.kind === 'take_remote') {
      await tableRef.put({ ...resolution.value, dirty: 0 });
      await db.syncRecords.put({
        key: recKey,
        driveFileId: file.id,
        driveFolderId: parentFolderId,
        folderName: existingRec?.folderName,
        remoteModifiedTime: file.modifiedTime,
        syncedRev: resolution.value.rev,
      });
      return false;
    }

    if (resolution.kind === 'keep_local') {
      if (!existingRec?.driveFileId) {
        await db.syncRecords.put({
          ...existingRec,
          key: recKey,
          driveFileId: file.id,
          driveFolderId: parentFolderId,
        });
      }
      return false;
    }

    // conflict：LWW（updatedAt 較新者贏），輸掉的那版存到 sync.conflicts
    const lww = resolveConflict(table, resolution.local, resolution.remote);
    await this.recordConflict(lww.record);

    if (lww.winner === 'remote') {
      await tableRef.put({ ...lww.kept, dirty: 0 });
      await db.syncRecords.put({
        key: recKey,
        driveFileId: file.id,
        driveFolderId: parentFolderId,
        folderName: existingRec?.folderName,
        remoteModifiedTime: file.modifiedTime,
        syncedRev: lww.kept.rev,
      });
    } else {
      // 本機贏：保持 dirty=1，更新 syncedRev 為遠端 rev 以便接下來的 push 覆蓋遠端
      await db.syncRecords.put({
        key: recKey,
        driveFileId: file.id,
        driveFolderId: parentFolderId,
        folderName: existingRec?.folderName,
        remoteModifiedTime: file.modifiedTime,
        syncedRev: resolution.remote.rev,
      });
    }

    return true;
  }

  private async handleRemoteTrashedEntity(table: SyncTableName, id: string): Promise<void> {
    const tableRef = db.table<SyncMeta, string>(table);
    const recKey = syncRecordKey(table, id);
    const local = await tableRef.get(id);

    if (!local) {
      await db.syncRecords.delete(recKey);
      return;
    }

    if (local.dirty === 1) {
      // 本機有未同步修改，保留本機並清除遠端 ID，讓接下來的 push 重新建立
      await db.syncRecords.put({ key: recKey });
      return;
    }

    await db.transaction('rw', tableRef, db.photos, db.syncRecords, async () => {
      await tableRef.delete(id);
      await db.syncRecords.delete(recKey);
      if (table === 'items' || table === 'trips') {
        const ownerType = table === 'items' ? 'item' : 'trip';
        const photos = await db.photos
          .where('[ownerType+ownerId]')
          .equals([ownerType, id])
          .toArray();
        if (photos.length > 0) {
          await db.photos.bulkDelete(photos.map((p) => p.id));
          await db.syncRecords.bulkDelete(photos.map((p) => syncRecordKey('photos', p.id)));
        }
      }
    });
  }

  private async pullPhotoFile(remote: RemoteStore, file: RemoteFile): Promise<void> {
    const props = file.appProperties;
    const id = props?.gearlogId;
    if (!id) return;

    if (file.trashed) {
      await this.handleRemoteTrashedPhoto(id);
      return;
    }

    const recKey = syncRecordKey('photos', id);
    const local = await db.photos.get(id);
    if (local) {
      const rec = await db.syncRecords.get(recKey);
      if (!rec?.driveFileId) {
        await db.syncRecords.put({
          key: recKey,
          driveFileId: file.id,
          remoteModifiedTime: file.modifiedTime,
        });
      }
      return;
    }

    const ownerType = props?.ownerType === 'trip' ? 'trip' : props?.ownerType === 'item' ? 'item' : null;
    const ownerId = props?.ownerId;
    if (!ownerType || !ownerId) return;

    const thumb = await remote.readBlob(file.id);
    const photo: Photo = {
      id,
      ownerType,
      ownerId,
      thumb,
      width: Number(props.width) || 0,
      height: Number(props.height) || 0,
      createdAt: props.createdAt || file.modifiedTime || new Date().toISOString(),
      dirty: 0,
    };

    await db.photos.put(photo);
    await db.syncRecords.put({
      key: recKey,
      driveFileId: file.id,
      remoteModifiedTime: file.modifiedTime,
    });
  }

  private async handleRemoteTrashedPhoto(id: string): Promise<void> {
    const recKey = syncRecordKey('photos', id);
    const local = await db.photos.get(id);
    if (!local) {
      await db.syncRecords.delete(recKey);
      return;
    }
    if (local.dirty === 1) {
      await db.syncRecords.put({ key: recKey });
      return;
    }
    await db.photos.delete(id);
    await db.syncRecords.delete(recKey);
  }

  private async recordConflict(record: ConflictRecord): Promise<void> {
    const existing = await db.settings.get(CONFLICTS_SETTING_KEY);
    const list = Array.isArray(existing?.value) ? (existing.value as ConflictRecord[]) : [];
    const next = appendConflictRecord(list, record);
    await db.settings.put({ key: CONFLICTS_SETTING_KEY, value: next });
  }

  /* ---------- Push ---------- */

  private async push(
    remote: RemoteStore,
    getCollectionId: (folderName: string) => Promise<string>,
  ): Promise<void> {
    for (const table of SYNC_TABLES) {
      const tableRef = db.table<SyncMeta & { name?: string }, string>(table);
      const dirtyRows = await tableRef.where('dirty').equals(1).toArray();

      for (const entity of dirtyRows) {
        if (!isPersonalSpace(entity)) continue;
        await this.pushEntity(remote, getCollectionId, table, entity);
      }
    }

    const dirtyPhotos = await db.photos.where('dirty').equals(1).toArray();
    for (const photo of dirtyPhotos) {
      await this.pushPhoto(remote, photo);
    }
  }

  private async pushEntity(
    remote: RemoteStore,
    getCollectionId: (folderName: string) => Promise<string>,
    table: SyncTableName,
    entity: SyncMeta & { name?: string },
  ): Promise<void> {
    const tableRef = db.table<SyncMeta, string>(table);
    const recKey = syncRecordKey(table, entity.id);
    const rec = await db.syncRecords.get(recKey);

    // 軟刪除：trash 遠端檔案（item/trip 直接 trash 整個資料夾），成功後刪除本機紀錄
    if (entity.deleted) {
      const targetId =
        table === 'items' || table === 'trips'
          ? rec?.driveFolderId || rec?.driveFileId
          : rec?.driveFileId;

      if (targetId) {
        try {
          await remote.trash(targetId);
        } catch (e) {
          // 遠端已不存在時也允許清掉本機 tombstone
          console.warn(`刪除遠端檔案失敗（${recKey}）`, e);
        }
      }

      await db.transaction('rw', tableRef, db.syncRecords, async () => {
        await tableRef.delete(entity.id);
        await db.syncRecords.delete(recKey);
      });
      return;
    }

    const pathInfo = drivePathInfo(table, entity);
    const collectionFolderId = await getCollectionId(pathInfo.collectionFolder);

    let parentId = collectionFolderId;
    let driveFolderId = rec?.driveFolderId;
    let folderName = rec?.folderName;
    let existingFileId = rec?.driveFileId;

    if (pathInfo.itemFolder) {
      if (driveFolderId) {
        if (folderName && folderName !== pathInfo.itemFolder) {
          try {
            await remote.rename(driveFolderId, pathInfo.itemFolder);
          } catch (err) {
            if (err instanceof DriveApiError && err.status === 404) {
              // 遠端資料夾已被刪除或帳號已更換，重新建立資料夾並作廢舊的 fileId
              driveFolderId = await remote.ensureFolder(collectionFolderId, pathInfo.itemFolder);
              existingFileId = undefined;
            } else {
              throw err;
            }
          }
        }
        folderName = pathInfo.itemFolder;
      } else {
        driveFolderId = await remote.ensureFolder(collectionFolderId, pathInfo.itemFolder);
        folderName = pathInfo.itemFolder;
      }
      parentId = driveFolderId;
    }

    const payload = stripDirty(entity);
    const appProperties: Record<string, string> = {
      gearlogType: TABLE_TO_FILE_TYPE[table],
      gearlogId: entity.id,
      rev: String(entity.rev),
    };

    let written: RemoteFile;
    try {
      written = await remote.writeJson(parentId, pathInfo.fileName, payload, existingFileId, appProperties);
    } catch (err) {
      // 物品/出勤資料夾已不存在（例如換了 Google 帳號）：重建資料夾後再建立一次
      if (!(pathInfo.itemFolder && err instanceof DriveApiError && err.status === 404)) throw err;
      driveFolderId = await remote.ensureFolder(collectionFolderId, pathInfo.itemFolder);
      folderName = pathInfo.itemFolder;
      written = await remote.writeJson(driveFolderId, pathInfo.fileName, payload, undefined, appProperties);
    }

    // 寫回 dirty=0 前確認本機 rev 沒有在上傳期間被修改
    await db.transaction('rw', tableRef, db.syncRecords, async () => {
      const latest = await tableRef.get(entity.id);
      if (latest && latest.rev === entity.rev) {
        await tableRef.put({ ...latest, dirty: 0 });
      }
      await db.syncRecords.put({
        key: recKey,
        driveFileId: written.id,
        driveFolderId,
        folderName,
        remoteModifiedTime: written.modifiedTime,
        syncedRev: entity.rev,
      });
    });
  }

  private async pushPhoto(remote: RemoteStore, photo: Photo): Promise<void> {
    const recKey = syncRecordKey('photos', photo.id);
    const rec = await db.syncRecords.get(recKey);

    if (photo.deleted) {
      if (rec?.driveFileId) {
        try {
          await remote.trash(rec.driveFileId);
        } catch (e) {
          console.warn(`刪除遠端照片失敗（${recKey}）`, e);
        }
      }
      await db.transaction('rw', db.photos, db.syncRecords, async () => {
        await db.photos.delete(photo.id);
        await db.syncRecords.delete(recKey);
      });
      return;
    }

    // 找到擁有者（item 或 trip）的資料夾；擁有者還沒上傳就跳過等下一輪
    const ownerTable = photo.ownerType === 'item' ? 'items' : 'trips';
    const ownerRec = await db.syncRecords.get(syncRecordKey(ownerTable, photo.ownerId));
    if (!ownerRec?.driveFolderId) return;

    const appProperties: Record<string, string> = {
      gearlogType: 'photo',
      gearlogId: photo.id,
      ownerType: photo.ownerType,
      ownerId: photo.ownerId,
      width: String(photo.width),
      height: String(photo.height),
      createdAt: photo.createdAt,
    };

    const written = await remote.writeBlob(
      ownerRec.driveFolderId,
      thumbFileName(photo.id),
      photo.thumb,
      rec?.driveFileId,
      appProperties,
    );

    await db.transaction('rw', db.photos, db.syncRecords, async () => {
      const latest = await db.photos.get(photo.id);
      if (latest && !latest.deleted) {
        await db.photos.put({ ...latest, dirty: 0 });
      }
      await db.syncRecords.put({
        key: recKey,
        driveFileId: written.id,
        remoteModifiedTime: written.modifiedTime,
      });
    });
  }
}

/** 刪除指定索引的衝突紀錄 */
export async function dismissConflict(index: number): Promise<void> {
  const existing = await db.settings.get(CONFLICTS_SETTING_KEY);
  const list = Array.isArray(existing?.value) ? (existing.value as ConflictRecord[]) : [];
  const next = list.filter((_, i) => i !== index);
  await db.settings.put({ key: CONFLICTS_SETTING_KEY, value: next });
}

export const syncEngine = new SyncEngine();
