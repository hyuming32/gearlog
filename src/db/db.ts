import Dexie, { type EntityTable } from 'dexie';
import type { DomainConfig, Item, Loadout, Photo, Suggestion, Trip } from './types';
import { nowIso } from '@/lib/id';

/** 本機與雲端檔案的對應關係（Drive fileId、最後同步版本） */
export interface SyncRecord {
  key: string; // 例如 'items/abc123'、'photos/xyz'、'domains'
  driveFileId?: string;
  driveFolderId?: string;
  folderName?: string;
  remoteModifiedTime?: string;
  syncedRev?: number;
}

export interface Setting {
  key: string;
  value: unknown;
}

export class GearLogDB extends Dexie {
  items!: EntityTable<Item, 'id'>;
  photos!: EntityTable<Photo, 'id'>;
  loadouts!: EntityTable<Loadout, 'id'>;
  trips!: EntityTable<Trip, 'id'>;
  domains!: EntityTable<DomainConfig, 'id'>;
  suggestions!: EntityTable<Suggestion, 'id'>;
  syncRecords!: EntityTable<SyncRecord, 'key'>;
  settings!: EntityTable<Setting, 'key'>;

  constructor() {
    super('gearlog');
    // 只列需要查詢的欄位；*domains 是 multi-entry 索引，可直接查「屬於攝影的物品」
    this.version(1).stores({
      items: 'id, name, *domains, status, space, updatedAt, dirty',
      photos: 'id, [ownerType+ownerId], dirty',
      loadouts: 'id, domain, isTemplate, space, updatedAt, dirty',
      trips: 'id, domain, phase, startDate, space, updatedAt, dirty',
      domains: 'id, order',
      syncRecords: 'key',
      settings: 'key',
    });

    // v2：領域改為使用者可同步資料，並新增建議物品表
    this.version(2)
      .stores({
        items: 'id, name, *domains, status, space, updatedAt, dirty',
        photos: 'id, [ownerType+ownerId], dirty',
        loadouts: 'id, domain, isTemplate, space, updatedAt, dirty',
        trips: 'id, domain, phase, startDate, space, updatedAt, dirty',
        domains: 'id, order, dirty',
        suggestions: 'id, domain, status, dirty',
        syncRecords: 'key',
        settings: 'key',
      })
      .upgrade(async (tx) => {
        const now = nowIso();
        await tx
          .table('domains')
          .toCollection()
          .modify((d: Record<string, unknown>) => {
            if (!d.space) d.space = 'personal';
            if (!d.createdAt) d.createdAt = now;
            if (!d.updatedAt) d.updatedAt = now;
            if (typeof d.rev !== 'number') d.rev = 1;
            if (d.dirty !== 0 && d.dirty !== 1) d.dirty = 1;
            if (d.templateId === undefined) d.templateId = d.id;
          });
      });
  }
}

export const db = new GearLogDB();

/** 要求瀏覽器不要自動清掉 IndexedDB（照片原圖只存在這裡） */
export async function requestPersistentStorage(): Promise<boolean> {
  if (navigator.storage?.persist) {
    return navigator.storage.persist();
  }
  return false;
}
