# Brief: Google 雲端硬碟同步（登入 + 個人空間 push/pull）

Goal: 使用者在設定頁按「使用 Google 登入」→ Google 授權視窗 → 登入後 GearLog 自動把本機資料同步到自己 Google Drive 的 `GearLog/` 資料夾，另一台裝置登入同一帳號能拉回資料。依 docs/03-drive-sync.md 的設計，實作 src/sync/ 目前的 TODO。這一輪只做**個人空間**；團隊空間（shared/、Google Picker）不做。

Workdir: /Users/corn/AI-Project/GearLog — 只改這裡。是 git repo：**不要 git commit / push / checkout / stash**，不要 npm install、不要新增套件、不要啟動或關閉 dev server、**不要讀寫 .env**（已由 Claude 設好 `VITE_GOOGLE_CLIENT_ID`）。

## 背景
- 技術：React 19 + Vite + Dexie（src/db/db.ts，表：items, photos, loadouts, trips, domains, suggestions, syncRecords, settings）。型別在 src/db/types.ts（SyncMeta：id, space, createdAt, updatedAt, rev, deleted?, dirty?）。Photo 沒有 rev/space：{id, ownerType 'item'|'trip', ownerId, original?, thumb, width, height, createdAt, dirty?, deleted?}。
- 所有本機寫入走 src/db/repo.ts（會設 dirty=1、rev+1）。同步引擎從遠端寫回本機時**直接用 db.table.put**（不要經 repo），並設 dirty=0、保留遠端的 rev/updatedAt。
- 現有骨架：src/sync/auth.ts、driveClient.ts（實作 RemoteStore 介面，types.ts）、syncEngine.ts、conflict.ts（resolve()）、paths.ts（slug、itemFolderName 等）、thumbnail.ts。UI：src/components/SyncIndicator.tsx（Layout 頂部燈號）、src/features/settings/SettingsPage.tsx（「Google 帳號」區塊）。
- 純前端，沒有後端。OAuth 網頁用戶端已建好，授權來源 http://localhost:5280，scope 只有 `https://www.googleapis.com/auth/drive.file`。
- 縮圖：Photo.thumb 已是 webp 縮圖；原圖（original）永不上傳。

## 要做的事

### 1. auth.ts（Google Identity Services token model）
- `import.meta.env.VITE_GOOGLE_CLIENT_ID` 讀 client id；沒設定時 signIn() 丟出清楚的中文錯誤。新增 `src/vite-env.d.ts`（若不存在）宣告 `ImportMetaEnv { VITE_GOOGLE_CLIENT_ID?: string }`，並加 `/// <reference types="vite/client" />`。
- 動態載入 `https://accounts.google.com/gsi/client`（只載一次），`google.accounts.oauth2.initTokenClient({ client_id, scope: DRIVE_SCOPE, callback })`。自己寫最小的 `google` 型別宣告（不要裝 @types）。
- `signIn()`：`requestAccessToken({ prompt: 'consent' 第一次 / '' 之後 })`，以 Promise 包裝 callback 與 error_callback（使用者關掉視窗要 reject）。拿到 token 後呼叫 Drive `about.get?fields=user(emailAddress,displayName)` 取得 email（drive.file 足夠，不要加別的 scope）。
- 狀態存 localStorage（key `gearlog.auth`：email, accessToken, expiresAt）；App 開啟時若 token 未過期直接沿用。
- `getAccessToken()`：token 剩不到 5 分鐘時呼叫 `requestAccessToken({ prompt: '' })` 靜默重取（可能因不是使用者手勢被擋；失敗就把狀態設為需要重新登入並丟錯）。
- `signOut()`：`google.accounts.oauth2.revoke(token)`、清 localStorage、清 syncRecords 中 root/startPageToken 這類帳號相關紀錄（物品資料本身不刪）。
- 提供 `subscribeAuth(fn)` 讓 UI 更新。

### 2. driveClient.ts（實作全部 RemoteStore 方法，用 fetch）
- 一律帶 `Authorization: Bearer`；401 → 重取 token 再試一次；429/5xx 指數退避最多 4 次。
- 每個 App 建立的檔案/資料夾都寫 `appProperties`：`gearlogApp: '1'`、`gearlogType`（root|folder|domain|suggestion|item|loadout|trip|photo）、`gearlogId`、`rev`（JSON 檔），照片另存 `ownerType`、`ownerId`、`width`、`height`、`createdAt`。
- `ensureRoot('personal')`：先看 syncRecords `root/personal`；沒有就 files.list 找 `appProperties has { key='gearlogType' and value='root' } and trashed=false`；再沒有就在 My Drive 根目錄建立 `GearLog` 資料夾。`ensureRoot('team')` 丟「團隊空間尚未支援」。
- `ensureFolder(parent, name)`：在 parent 下找同名資料夾（App 建立的），沒有就建立。可在記憶體快取。
- `writeJson / writeBlob`：無 fileId 用 multipart 建立（`uploadType=multipart`），有 fileId 用 PATCH 更新內容與 appProperties。回傳 RemoteFile（fields 要含 id,name,mimeType,parents,modifiedTime,appProperties,trashed）。
- `listChanges(pageToken?)`：沒有 token 時回傳 `changes.getStartPageToken` 的 token、changes 為空；有 token 時逐頁 `changes.list`（fields 含 `nextPageToken,newStartPageToken,changes(fileId,removed,file(id,name,mimeType,parents,modifiedTime,appProperties,trashed))`），回傳所有變更與 newStartPageToken。removed 的轉成 `{ id: fileId, trashed: true, ... }`。只保留 gearlogApp='1' 的檔案。
- 另外加 `listAllAppFiles()`（不在介面也可，或加進 RemoteStore）：files.list `appProperties has { key='gearlogApp' and value='1' } and trashed=false`，分頁取全部，用於第一次同步。

### 3. syncEngine.ts
Drive 結構（與 docs/03 一致）：
```
GearLog/
├─ domains/{id}.json
├─ suggestions/{id}.json
├─ items/{id}_{slug(名稱)}/item.json + thumb_{photoId}.webp
├─ loadouts/{id}.json
└─ logs/{id}_{slug(名稱)}/trip.json + thumb_{photoId}.webp
```
- syncRecords key：`{table}/{id}`（如 `items/abc`、`photos/xyz`）記 driveFileId、driveFolderId（item/trip 資料夾）、syncedRev、remoteModifiedTime；另存 `root/personal`、`changes/personal`（startPageToken 放在 driveFileId 以外的欄位也可，或存在 db.settings key `sync.startPageToken`）。資料夾名稱存在 SyncRecord（可在 db.ts 的 SyncRecord 介面加 `folderName?: string`，**不改 Dexie version**）。
- 只同步 `space` 為 'personal'（或缺值）的資料；team 的跳過。
- `syncNow()` 流程（防止同時跑兩次；沒登入 → signed_out）：
  1. **Pull**：第一次（沒有 startPageToken）→ 先取 startPageToken，再 listAllAppFiles() 全量；之後 → listChanges(token)。每個 JSON 檔 readJson 後用 `resolve(local, remote, syncRecord.syncedRev)`：
     - take_remote → put 到本機（dirty=0），更新 syncRecord。
     - keep_local → 不動。
     - conflict → `updatedAt` 較新的贏（LWW）；遠端贏就覆蓋本機（dirty=0），本機贏就保持 dirty=1 並把 syncRecord.syncedRev 設為 remote.rev、driveFileId 設好（等等 push 會覆蓋遠端）。輸的那版存到 db.settings key `sync.conflicts`（陣列，每筆：table、id、name、keptSide 'local'|'remote'、lost（完整輸掉的資料）、at）。最多保留 50 筆。
     - 遠端被刪/丟垃圾桶（trashed 或 removed）→ 若本機不是 dirty，刪除本機資料（items/trips 連帶刪其 photos）與 syncRecord；若本機 dirty，保留本機（之後 push 會重新建立：清掉 driveFileId）。
     - 照片（gearlogType photo）：本機沒有就 readBlob 下載縮圖，建立 Photo { thumb, width, height, ownerType, ownerId, createdAt, dirty:0 }（沒有 original）。
     - 先處理 domains、suggestions、items、loadouts、trips，再處理 photos。
  2. **Push**：各表 `where('dirty').equals(1)`：
     - deleted=true → 有 driveFileId 就 trash（item/trip 直接 trash 整個資料夾），成功後**從本機刪除**該紀錄與 syncRecord；照片同理。
     - 其他 → 序列化（去掉 `dirty`；Item/Trip 原樣，其他欄位都保留）寫入對應路徑；item/trip 名稱改變時 rename 資料夾並更新 folderName；成功後 dirty=0、syncedRev=rev。**寫回 dirty=0 時要確認本機 rev 沒在上傳期間變動**（用 transaction 讀最新值，rev 不同就保持 dirty=1）。
     - photos：上傳 thumb 到擁有者（item/trip）的資料夾，擁有者還沒上傳就先跳過等下一輪。
  3. 存新的 startPageToken、`sync.lastSyncedAt`（db.settings）。狀態：有新衝突 → 'conflict'，否則 'idle'；錯誤 → 'error'，token 失效需重新登入 → 新狀態 'needs_auth'（加到 SyncStatus，SyncIndicator 顯示「請重新登入」）。
- 觸發：`syncEngine.start()`（在 src/main.tsx 或 Layout 呼叫一次）：已登入就馬上同步；`visibilitychange` 變 visible 時同步；用 Dexie `liveQuery(() => pendingCount())` 監看，>0 時 debounce 5 秒同步；online 事件同步。登入成功後也立即同步。
- SyncEngine 不要在建構子裡丟錯；remote 由 auth 狀態決定（登入時建立 DriveClient(getAccessToken)）。
- SyncIndicator：needs_auth 時點擊 → signIn()（使用者手勢內，才能彈出視窗）；其他狀態點擊 → syncNow()。

### 4. 設定頁「Google 帳號」區塊
- 未登入：說明文字 + 「使用 Google 登入」按鈕（錯誤訊息顯示在頁面上）。
- 已登入：顯示 email、上次同步時間、待上傳數、「立即同步」、「登出」。
- 有衝突時列出 `sync.conflicts`：名稱、保留了哪一邊、時間，每筆可「知道了」刪除；可展開看輸掉版本的 JSON。
- 原本「個人／團隊空間」那段保留，團隊 TODO 文字保留。

### 5. 文件
- 更新 docs/03-drive-sync.md：把「v0.1 只定義介面」改成目前狀態（個人空間已實作、團隊空間未做），同步流程寫成實際的「先 pull 再 push」並說明原因（避免盲目覆蓋遠端），補 `.env` 範例一行 `VITE_GOOGLE_CLIENT_ID=<你的用戶端 ID>.apps.googleusercontent.com`（不要寫真正的 ID）。

## Do not touch
- .env、.gitignore、package.json / package-lock.json、Dexie version（db.ts 只能在 SyncRecord 介面加選填欄位）、src/db/repo.ts 的寫入規則、其他功能畫面。

## Done when（Claude 會重跑）
- `npx tsc -b`、`npm run build`、`node scripts/validate-templates.mjs`、`node scripts/validate-recipes.mjs`、`node scripts/test-packs.mjs`、`node scripts/test-stock.mjs` 全部通過。
- 新增 `scripts/test-sync.mjs`（照 test-stock.mjs 的方式載入 .ts）測純函式：conflict.resolve 四種情況、LWW 判定與衝突紀錄內容、Drive 路徑/資料夾名稱（slug、itemFolderName）、序列化去掉 dirty。為了好測，把這些判斷抽成 `src/sync/plan.ts` 之類不依賴 Dexie/瀏覽器的純函式。執行通過。

Style: 照現有程式風格、繁體中文註解與 UI 文字；不新增套件。
Reply with: 改的檔案、指令與結果、疑慮。
