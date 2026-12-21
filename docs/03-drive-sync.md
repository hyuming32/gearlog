# 03 Google Drive 同步

> 目前狀態：**個人空間同步已實作**（登入、全量與增量 Pull、Push、LWW 衝突紀錄、縮圖同步）；**團隊空間**（`shared/`、Google Picker）尚未實作。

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
- Client ID 放在 `.env` 的 `VITE_GOOGLE_CLIENT_ID`，範例：
  ```env
  VITE_GOOGLE_CLIENT_ID=<你的用戶端 ID>.apps.googleusercontent.com
  ```
- 純前端，不需要後端伺服器。access token 約 1 小時過期，剩餘不到 5 分鐘時嘗試靜默重取；若瀏覽器阻擋非手勢彈窗，頂部狀態燈會切換為「請重新登入」。

## 4. 同步流程（per-file sync）

觸發時機：App 開啟、登入成功、回到前景、恢復連線、本機寫入後 debounce 5 秒、手動點同步燈號。

採用**先 Pull 再 Push**，避免本機在尚未得知遠端新版本的情況下盲目上傳、直接覆蓋另一台裝置剛寫入的資料；先 Pull 可以透過 `resolve()` 偵測衝突並先完成 LWW 判定，Push 階段再把本機勝出與新增／修改的內容寫回雲端。

1. **Pull**
   - 第一次同步（沒有 `sync.startPageToken`）：先呼叫 `changes.getStartPageToken` 記錄起點，再以 `listAllAppFiles()` 全量拉取所有 `appProperties.gearlogApp='1'` 的檔案。
   - 後續同步：以 `changes.list` + `startPageToken` 只取變更過的檔案。
   - 先處理 `domains`、`suggestions`、`items`、`loadouts`、`trips`，最後才處理 `photos`（下載縮圖，不含原圖）。
   - 逐檔比對 `resolve(local, remote, syncRecord.syncedRev)`：遠端贏就覆蓋本機（`dirty=0`）；本機贏就維持 `dirty=1` 並更新 `syncedRev` 為遠端版本，等下一步 Push 覆蓋；輸掉的版本存進 `db.settings['sync.conflicts']`（最多 50 筆）。
   - 遠端被刪除或丟到垃圾桶時：若本機非 `dirty` 就刪除本機紀錄（物品／出勤連帶刪除照片）；若本機 `dirty` 就保留本機並清掉遠端 ID，讓 Push 重建。
2. **Push**
   - 找出 `dirty = 1` 且 `space` 為 `'personal'`（或缺值）的實體，去掉 `dirty` 後寫入對應路徑；照片只傳縮圖到擁有者資料夾（擁有者尚未上傳就等下一輪）。
   - 物品／出勤名稱改變時順便 rename 遠端資料夾。
   - `deleted = true` → 把遠端檔案（或整個資料夾）丟到垃圾桶，成功後刪除本機紀錄。
   - 成功後在 transaction 內確認 `rev` 未在上傳期間變動，才設 `dirty = 0` 並更新 `syncRecords`。
3. 目前僅執行個人空間；團隊空間（`shared/`）待後續實作。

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
