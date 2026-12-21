# 03 Google Drive 同步

> v0.1 只定義介面（`src/sync/`），實作為 TODO。App 目前完全以本機模式運作。

## 1. 檔案結構

```
GearLog/                          ← 個人空間根目錄
├─ domains/{id}.json              每個領域一個檔：分類、欄位設定
├─ suggestions/{id}.json          範本帶來的建議物品
├─ items/
│   ├─ mj1k2c3d4e5f_Sony-A7C/
│   │   ├─ item.json
│   │   ├─ thumb_mj1k2c9x0a1b.webp
│   │   └─ thumb_mj1k2caa12cd.webp
│   └─ mj1k3f0a9b8c_Snow-Peak-帳篷/
│       └─ item.json
├─ loadouts/
│   └─ {id}.json
├─ logs/
│   └─ {id}_{名稱}/
│       ├─ trip.json
│       └─ thumb_{photoId}.webp
└─ shared/                        ← 團隊共用資料夾（捷徑），內部結構同上
```

- **一個物品一個資料夾、一張照片一個檔案**。所有物品平放在 `items/`，不依領域或分類分資料夾，搬分類不用動檔案。
- 資料夾名稱裡的「名稱」只為了在 Drive 網頁上好認；同步一律以 `id` 和檔案的 `appProperties.gearlogId` 比對。改名時順便 rename 資料夾。
- 檔名中不合法的字元（`\ / : * ? " < > | # %` 與空白）換成 `-`，最長 40 字（`src/sync/paths.ts`）。

## 2. 照片策略

| | 本機 | Drive |
|---|---|---|
| 原圖 | ✅ IndexedDB | ❌ 不上傳 |
| 縮圖（webp 長邊 480px） | ✅ | ✅ `thumb_{id}.webp` |

縮圖在加入照片時就產生（`src/sync/thumbnail.ts`），列表一律顯示縮圖。

## 3. 登入與權限

- Google Identity Services（token model），scope 用 **`drive.file`**：App 只能看到自己建立的檔案或使用者用 Picker 選取的檔案，不會碰到使用者其他 Drive 資料。
- Client ID 放在 `.env` 的 `VITE_GOOGLE_CLIENT_ID`。
- 純前端，不需要後端伺服器。access token 約 1 小時過期，靜默重取。

## 4. 同步流程（per-file sync）

觸發時機：App 開啟、回到前景、本機寫入後 debounce 5 秒、手動點同步燈號。

1. **Push**：找出 `dirty = 1` 的實體
   - 寫入對應 JSON（新檔或更新），照片只傳縮圖
   - `deleted = true` → 把遠端檔案丟到垃圾桶，成功後刪除本機紀錄
   - 成功後 `dirty = 0`，在 `syncRecords` 記下 `driveFileId` 與 `syncedRev`
2. **Pull**：用 Drive Changes API（`changes.list` + `startPageToken`）只取變更過的檔案，逐檔比對
3. 個人空間與團隊空間各跑一次

## 5. 衝突處理

因為一個物品一個檔案，衝突只會發生在「兩台裝置同時改同一件物品」。

| 本機改過 | 遠端改過 | 結果 |
|---|---|---|
| 否 | 否 | 不動 |
| 是 | 否 | 上傳本機 |
| 否 | 是 | 下載遠端 |
| 是 | 是 | 衝突：以 `updatedAt` 較新者為準，另一版保留在衝突清單讓使用者檢視 |

v0.3 再做欄位層級合併（A 改名稱、B 改狀態時兩邊都保留）。邏輯在 `src/sync/conflict.ts`。

## 6. 團隊共用

- 團隊擁有者在自己的 Drive 建立團隊資料夾，用 Google Drive 原生分享給成員（編輯權限）。
- 成員在 App 設定中用 Google Picker 選取該資料夾一次（`drive.file` 需要這步才能存取），App 在個人根目錄建立 `shared/` 捷徑。
- 物品的 `space` 欄位決定存在個人或團隊空間；可在物品頁「移到團隊空間」。
- 團隊空間的組合包可以引用團隊物品；引用個人物品時只在自己的裝置看得到（顯示「個人裝備」）。
- 權限由 Drive 管理，App 不另做帳號系統。
