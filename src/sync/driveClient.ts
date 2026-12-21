import { db } from '@/db/db';
import type { SpaceId } from '@/db/types';
import { forceRefreshToken } from './auth';
import { ROOT_FOLDER } from './paths';
import type { BackupFileInfo } from './backupPlan';
import type { RemoteFile, RemoteStore } from './types';

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const FILE_FIELDS = 'id,name,mimeType,parents,modifiedTime,appProperties,trashed';
const MAX_RETRY = 4;

/** Google Drive API HTTP 錯誤，附帶狀態碼供上層判斷（例如 404 自動重建） */
export class DriveApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = 'DriveApiError';
  }
}

interface DriveListResponse {
  files?: RemoteFile[];
  nextPageToken?: string;
}

interface DriveChangeEntry {
  fileId: string;
  removed?: boolean;
  file?: RemoteFile;
}

interface DriveChangesResponse {
  changes?: DriveChangeEntry[];
  nextPageToken?: string;
  newStartPageToken?: string;
}

function escapeDriveQuery(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function makeMultipartBody(
  metadata: Record<string, unknown>,
  content: Blob | string,
  contentType: string,
): { body: Blob; boundary: string } {
  const boundary = `gearlog_${Date.now()}_${Math.random().toString(16).slice(2)}`;
  const metaPart =
    `--${boundary}\r\n` +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    `${JSON.stringify(metadata)}\r\n`;
  const dataHeader = `--${boundary}\r\nContent-Type: ${contentType}\r\n\r\n`;
  const closing = `\r\n--${boundary}--`;
  return {
    body: new Blob([metaPart, dataHeader, content, closing]),
    boundary,
  };
}

/**
 * Google Drive v3 REST 客戶端。
 * - 所有請求自動帶 Authorization: Bearer
 * - 401 → 重取 token 再試一次
 * - 429 / 5xx → 指數退避最多 4 次
 * - 所有由本 App 建立的檔案與資料夾皆標記 appProperties.gearlogApp = '1'
 */
export class DriveClient implements RemoteStore {
  private folderCache = new Map<string, string>();

  constructor(
    private getToken: () => Promise<string>,
    private refreshToken: () => Promise<string> = forceRefreshToken,
  ) {}

  private async request(url: string, init: RequestInit = {}): Promise<Response> {
    let token = await this.getToken();
    let retried401 = false;

    for (let attempt = 0; attempt <= MAX_RETRY; attempt += 1) {
      const headers = new Headers(init.headers);
      headers.set('Authorization', `Bearer ${token}`);
      const res = await fetch(url, { ...init, headers });

      if (res.status === 401 && !retried401) {
        retried401 = true;
        token = await this.refreshToken();
        continue;
      }

      if ((res.status === 429 || res.status >= 500) && attempt < MAX_RETRY) {
        const delayMs = 400 * 2 ** attempt + Math.floor(Math.random() * 200);
        await sleep(delayMs);
        continue;
      }

      if (!res.ok) {
        let detail = '';
        try {
          detail = await res.text();
        } catch {
          // 忽略讀取錯誤訊息失敗
        }
        throw new DriveApiError(
          res.status,
          `Google Drive API 錯誤 (${res.status})${detail ? `：${detail.slice(0, 200)}` : ''}`,
        );
      }

      return res;
    }

    throw new Error('Google Drive API 重試次數已達上限');
  }

  private async requestJson<T>(url: string, init: RequestInit = {}): Promise<T> {
    const res = await this.request(url, init);
    return (await res.json()) as T;
  }

  private async createFolder(
    parentId: string | undefined,
    name: string,
    appProperties: Record<string, string>,
  ): Promise<RemoteFile> {
    const body: Record<string, unknown> = {
      name,
      mimeType: FOLDER_MIME,
      appProperties: {
        gearlogApp: '1',
        ...appProperties,
      },
    };
    if (parentId) body.parents = [parentId];

    return this.requestJson<RemoteFile>(
      `${DRIVE_API}/files?fields=${encodeURIComponent(FILE_FIELDS)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=UTF-8' },
        body: JSON.stringify(body),
      },
    );
  }

  async ensureRoot(space: SpaceId): Promise<string> {
    if (space !== 'personal') {
      throw new Error('團隊空間尚未支援');
    }

    // 1. 先查本機紀錄
    const cached = await db.syncRecords.get('root/personal');
    if (cached?.driveFolderId) {
      try {
        const meta = await this.requestJson<RemoteFile>(
          `${DRIVE_API}/files/${encodeURIComponent(cached.driveFolderId)}?fields=${encodeURIComponent(FILE_FIELDS)}`,
        );
        if (meta.id && !meta.trashed) return meta.id;
      } catch {
        // 遠端可能已被刪除或移至垃圾桶，往下重新查詢或建立
      }
    }

    // 2. 用 appProperties 搜尋現有根資料夾
    const q = "appProperties has { key='gearlogType' and value='root' } and trashed=false";
    const found = await this.requestJson<DriveListResponse>(
      `${DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=${encodeURIComponent(`files(${FILE_FIELDS})`)}&pageSize=10`,
    );
    const rootFile = found.files?.find((f) => f.mimeType === FOLDER_MIME && !f.trashed);
    if (rootFile) {
      await db.syncRecords.put({ key: 'root/personal', driveFolderId: rootFile.id, folderName: rootFile.name });
      return rootFile.id;
    }

    // 3. 在 My Drive 根目錄建立 GearLog 資料夾
    const created = await this.createFolder(undefined, ROOT_FOLDER, {
      gearlogType: 'root',
      gearlogId: 'personal',
    });
    await db.syncRecords.put({ key: 'root/personal', driveFolderId: created.id, folderName: created.name });
    return created.id;
  }

  async ensureFolder(parentId: string, name: string): Promise<string> {
    const cacheKey = `${parentId}/${name}`;
    const cachedId = this.folderCache.get(cacheKey);
    if (cachedId) return cachedId;

    const q = [
      `'${escapeDriveQuery(parentId)}' in parents`,
      `name = '${escapeDriveQuery(name)}'`,
      `mimeType = '${FOLDER_MIME}'`,
      "appProperties has { key='gearlogApp' and value='1' }",
      'trashed = false',
    ].join(' and ');

    const res = await this.requestJson<DriveListResponse>(
      `${DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=${encodeURIComponent(`files(${FILE_FIELDS})`)}&pageSize=5`,
    );
    const existing = res.files?.[0];
    if (existing) {
      this.folderCache.set(cacheKey, existing.id);
      return existing.id;
    }

    const created = await this.createFolder(parentId, name, {
      gearlogType: 'folder',
      gearlogId: name,
    });
    this.folderCache.set(cacheKey, created.id);
    return created.id;
  }

  async listChildren(folderId: string): Promise<RemoteFile[]> {
    const out: RemoteFile[] = [];
    let pageToken: string | undefined;

    do {
      const q = `'${escapeDriveQuery(folderId)}' in parents and trashed = false`;
      const url =
        `${DRIVE_API}/files?q=${encodeURIComponent(q)}` +
        `&fields=${encodeURIComponent(`nextPageToken,files(${FILE_FIELDS})`)}` +
        '&pageSize=100' +
        (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '');
      const res = await this.requestJson<DriveListResponse>(url);
      if (res.files) out.push(...res.files);
      pageToken = res.nextPageToken;
    } while (pageToken);

    return out;
  }

  async listAllAppFiles(): Promise<RemoteFile[]> {
    const out: RemoteFile[] = [];
    let pageToken: string | undefined;

    do {
      const q = "appProperties has { key='gearlogApp' and value='1' } and trashed = false";
      const url =
        `${DRIVE_API}/files?q=${encodeURIComponent(q)}` +
        `&fields=${encodeURIComponent(`nextPageToken,files(${FILE_FIELDS})`)}` +
        '&pageSize=100' +
        (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '');
      const res = await this.requestJson<DriveListResponse>(url);
      if (res.files) out.push(...res.files);
      pageToken = res.nextPageToken;
    } while (pageToken);

    return out;
  }

  async listChanges(pageToken?: string): Promise<{ changes: RemoteFile[]; nextPageToken: string }> {
    if (!pageToken) {
      const start = await this.requestJson<{ startPageToken: string }>(
        `${DRIVE_API}/changes/startPageToken`,
      );
      return { changes: [], nextPageToken: start.startPageToken };
    }

    const changes: RemoteFile[] = [];
    let cursor: string | undefined = pageToken;
    let newStartPageToken = pageToken;

    while (cursor) {
      const fields = `nextPageToken,newStartPageToken,changes(fileId,removed,file(${FILE_FIELDS}))`;
      const url: string =
        `${DRIVE_API}/changes?pageToken=${encodeURIComponent(cursor)}` +
        `&fields=${encodeURIComponent(fields)}` +
        '&pageSize=100';
      const res: DriveChangesResponse = await this.requestJson<DriveChangesResponse>(url);

      for (const ch of res.changes ?? []) {
        if (ch.removed) {
          // 被永久移除的檔案 Drive 不會附 file 物件，交由同步引擎用 driveFileId 比對
          changes.push({
            id: ch.fileId,
            name: '',
            mimeType: '',
            modifiedTime: '',
            trashed: true,
          });
          continue;
        }
        if (ch.file && ch.file.appProperties?.gearlogApp === '1') {
          changes.push(ch.file);
        }
      }

      if (res.newStartPageToken) {
        newStartPageToken = res.newStartPageToken;
      }
      cursor = res.nextPageToken;
    }

    return { changes, nextPageToken: newStartPageToken };
  }

  async readJson<T>(fileId: string): Promise<T> {
    return this.requestJson<T>(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media`);
  }

  private async uploadMultipart(
    parentId: string,
    name: string,
    content: Blob | string,
    mimeType: string,
    fileId?: string,
    appProperties?: Record<string, string>,
  ): Promise<RemoteFile> {
    const mergedProps: Record<string, string> = {
      gearlogApp: '1',
      ...appProperties,
    };

    const metadata: Record<string, unknown> = {
      name,
      appProperties: mergedProps,
    };
    if (!fileId) {
      metadata.parents = [parentId];
    }

    const { body, boundary } = makeMultipartBody(metadata, content, mimeType);
    const url = fileId
      ? `${DRIVE_UPLOAD_API}/files/${encodeURIComponent(fileId)}?uploadType=multipart&fields=${encodeURIComponent(FILE_FIELDS)}`
      : `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=${encodeURIComponent(FILE_FIELDS)}`;

    try {
      return await this.requestJson<RemoteFile>(url, {
        method: fileId ? 'PATCH' : 'POST',
        headers: {
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body,
      });
    } catch (err) {
      // 雲端檔案已被永久刪除或帳號已更換時，改用 POST 重新建立
      if (fileId && err instanceof DriveApiError && err.status === 404) {
        return this.uploadMultipart(parentId, name, content, mimeType, undefined, appProperties);
      }
      throw err;
    }
  }

  writeJson(
    parentId: string,
    name: string,
    data: unknown,
    fileId?: string,
    appProperties?: Record<string, string>,
  ): Promise<RemoteFile> {
    return this.uploadMultipart(
      parentId,
      name,
      JSON.stringify(data),
      'application/json; charset=UTF-8',
      fileId,
      appProperties,
    );
  }

  writeBlob(
    parentId: string,
    name: string,
    blob: Blob,
    fileId?: string,
    appProperties?: Record<string, string>,
  ): Promise<RemoteFile> {
    return this.uploadMultipart(
      parentId,
      name,
      blob,
      blob.type || 'application/octet-stream',
      fileId,
      appProperties,
    );
  }

  async readBlob(fileId: string): Promise<Blob> {
    const res = await this.request(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media`);
    return res.blob();
  }

  async rename(fileId: string, name: string): Promise<void> {
    await this.requestJson<RemoteFile>(
      `${DRIVE_API}/files/${encodeURIComponent(fileId)}?fields=id,name`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json; charset=UTF-8' },
        body: JSON.stringify({ name }),
      },
    );
  }

  async trash(fileId: string): Promise<void> {
    try {
      await this.requestJson<RemoteFile>(
        `${DRIVE_API}/files/${encodeURIComponent(fileId)}?fields=id,trashed`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json; charset=UTF-8' },
          body: JSON.stringify({ trashed: true }),
        },
      );
    } catch (err) {
      // 404 代表遠端檔案已不存在，視為刪除成功
      if (err instanceof DriveApiError && err.status === 404) return;
      throw err;
    }
  }

  /* ---------- 雲端備份（壓縮檔） ---------- */

  /** 確保 GearLog/backups 資料夾存在並回傳 folderId */
  async ensureBackupFolder(): Promise<string> {
    const rootId = await this.ensureRoot('personal');
    return this.ensureFolder(rootId, 'backups');
  }

  /**
   * 以 resumable upload 上傳備份壓縮檔（避免 multipart 5MB 上限）。
   * 故意不加 appProperties.gearlogApp='1'，以免逐筆同步引擎把它當成同步資料拉下來。
   */
  async uploadBackup(folderId: string, name: string, blob: Blob): Promise<RemoteFile> {
    const initUrl = `${DRIVE_UPLOAD_API}/files?uploadType=resumable&fields=${encodeURIComponent(FILE_FIELDS)}`;
    const metadata = {
      name,
      parents: [folderId],
      mimeType: 'application/zip',
      appProperties: {
        gearlogType: 'backup',
      },
    };

    const initRes = await this.request(initUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': 'application/zip',
        'X-Upload-Content-Length': String(blob.size),
      },
      body: JSON.stringify(metadata),
    });

    const uploadUrl = initRes.headers.get('Location');
    if (!uploadUrl) {
      throw new Error('建立雲端備份上傳連線失敗（缺少 Location 標頭）');
    }

    const putRes = await this.request(uploadUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/zip',
      },
      body: blob,
    });
    return (await putRes.json()) as RemoteFile;
  }

  /** 列出所有雲端備份檔（依建立時間由新到舊排序） */
  async listBackups(): Promise<BackupFileInfo[]> {
    const q = "appProperties has { key='gearlogType' and value='backup' } and trashed=false";
    const fields = 'files(id,name,createdTime,size)';
    const url =
      `${DRIVE_API}/files?q=${encodeURIComponent(q)}` +
      `&fields=${encodeURIComponent(fields)}` +
      '&orderBy=createdTime%20desc&pageSize=100';
    const res = await this.requestJson<{
      files?: Array<{ id: string; name: string; createdTime: string; size?: string }>;
    }>(url);
    return (res.files ?? []).map((f) => ({
      id: f.id,
      name: f.name,
      createdTime: f.createdTime,
      size: f.size !== undefined ? Number(f.size) : undefined,
    }));
  }
}
