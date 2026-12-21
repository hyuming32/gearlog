import type { SpaceId } from '@/db/types';

export type SyncStatus =
  | 'offline'
  | 'signed_out'
  | 'needs_auth'
  | 'idle'
  | 'syncing'
  | 'error'
  | 'conflict';

/** 雲端儲存抽象層：目前只實作 Google Drive，之後可換別的後端 */
export interface RemoteStore {
  /** 確保空間根目錄存在，回傳 folderId */
  ensureRoot(space: SpaceId): Promise<string>;
  ensureFolder(parentId: string, name: string): Promise<string>;
  listChildren(folderId: string): Promise<RemoteFile[]>;
  /** 列出所有屬於本 App 且未刪除的檔案（用於第一次全量同步） */
  listAllAppFiles(): Promise<RemoteFile[]>;
  /** 自上次 token 之後的變更（Drive changes API） */
  listChanges(pageToken?: string): Promise<{ changes: RemoteFile[]; nextPageToken: string }>;
  readJson<T>(fileId: string): Promise<T>;
  writeJson(
    parentId: string,
    name: string,
    data: unknown,
    fileId?: string,
    appProperties?: Record<string, string>,
  ): Promise<RemoteFile>;
  writeBlob(
    parentId: string,
    name: string,
    blob: Blob,
    fileId?: string,
    appProperties?: Record<string, string>,
  ): Promise<RemoteFile>;
  readBlob(fileId: string): Promise<Blob>;
  rename(fileId: string, name: string): Promise<void>;
  trash(fileId: string): Promise<void>;
}

export interface RemoteFile {
  id: string;
  name: string;
  mimeType: string;
  parents?: string[];
  modifiedTime: string;
  appProperties?: Record<string, string>; // 存 gearlogId、rev，避免靠檔名判斷
  trashed?: boolean;
}
