/**
 * Drive 上的檔案結構（一個物品一個資料夾、一張照片一個檔案）：
 *
 * GearLog/                 ← 個人空間根目錄
 * ├─ domains.json          領域、分類、欄位設定
 * ├─ items/{id}_{名稱}/
 * │   ├─ item.json
 * │   └─ thumb_{photoId}.webp
 * ├─ loadouts/{id}.json
 * ├─ logs/{id}_{名稱}/
 * │   ├─ trip.json
 * │   └─ thumb_{photoId}.webp
 * └─ shared/ → 團隊共用資料夾（捷徑，內部結構同上）
 */

export const ROOT_FOLDER = 'GearLog';

/** 資料夾名稱裡的「名稱」只為了人類好讀，同步一律以 id 比對 */
export function slug(name: string): string {
  return (
    name
      .trim()
      .replace(/[\\/:*?"<>|#%\s]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'untitled'
  );
}

export const itemFolderName = (id: string, name: string) => `${id}_${slug(name)}`;
export const tripFolderName = (id: string, name: string) => `${id}_${slug(name)}`;
export const thumbFileName = (photoId: string) => `thumb_${photoId}.webp`;

/** 從資料夾名稱取回 id（改名時資料夾名可能過期，但 id 不會變） */
export const idFromFolderName = (folder: string) => folder.split('_')[0];
