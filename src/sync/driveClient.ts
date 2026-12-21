import type { RemoteFile, RemoteStore } from './types';
import type { SpaceId } from '@/db/types';

/**
 * Google Drive v3 REST 客戶端。
 *
 * TODO（全部方法）:
 * - 以 fetch 呼叫 https://www.googleapis.com/drive/v3/files
 * - 上傳用 multipart：https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart
 * - 每個檔案寫 appProperties { gearlogId, rev, type }，下載時用它比對而非檔名
 * - 429 / 5xx 指數退避重試
 */
export class DriveClient implements RemoteStore {
  constructor(private getToken: () => Promise<string>) {}

  private todo(name: string): never {
    void this.getToken;
    throw new Error(`DriveClient.${name} 尚未實作`);
  }

  ensureRoot(_space: SpaceId): Promise<string> { return this.todo('ensureRoot'); }
  ensureFolder(_parentId: string, _name: string): Promise<string> { return this.todo('ensureFolder'); }
  listChildren(_folderId: string): Promise<RemoteFile[]> { return this.todo('listChildren'); }
  listChanges(_pageToken?: string): Promise<{ changes: RemoteFile[]; nextPageToken: string }> { return this.todo('listChanges'); }
  readJson<T>(_fileId: string): Promise<T> { return this.todo('readJson'); }
  writeJson(_parentId: string, _name: string, _data: unknown, _fileId?: string): Promise<RemoteFile> { return this.todo('writeJson'); }
  writeBlob(_parentId: string, _name: string, _blob: Blob, _fileId?: string): Promise<RemoteFile> { return this.todo('writeBlob'); }
  readBlob(_fileId: string): Promise<Blob> { return this.todo('readBlob'); }
  rename(_fileId: string, _name: string): Promise<void> { return this.todo('rename'); }
  trash(_fileId: string): Promise<void> { return this.todo('trash'); }
}
