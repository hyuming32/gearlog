# 04 技術架構

## 1. 技術選型

| 項目 | 選擇 | 理由 |
|---|---|---|
| 框架 | React 19 + TypeScript | 生態系最大，元件與套件多 |
| 建置 | Vite 8 | 開發啟動快 |
| 本機資料庫 | Dexie 4（IndexedDB） | 可存 Blob（照片），容量大；`useLiveQuery` 讓畫面自動跟著資料更新 |
| PWA | vite-plugin-pwa | 自動產生 Service Worker 與 manifest，可離線、可安裝 |
| 路由 | React Router 7（hash 路由） | 部署到 GitHub Pages 等靜態主機不需設定 |
| 雲端 | Google Drive REST API v3 | 使用者自己的空間，免費、可分享、不需後端 |
| 樣式 | 純 CSS（`src/app/styles.css`） | 骨架階段保持簡單，之後可換 Tailwind 等 |

## 2. 程式碼結構（依功能分資料夾）

```
src/
├─ app/                 路由、版面、全域狀態
│   ├─ routes.tsx
│   ├─ Layout.tsx       頂部（領域切換＋同步燈號）＋底部分頁
│   ├─ DomainContext.tsx 目前選擇的領域
│   └─ styles.css
├─ features/            每個功能一個資料夾，頁面＋該功能專用邏輯
│   ├─ locker/          裝備庫：LockerPage、ItemForm、duplicate、useItems
│   ├─ loadouts/        組合包：LoadoutsPage、weight
│   ├─ checklist/       出勤核對：ChecklistPage、exportText（LINE 文字）
│   ├─ logs/            紀錄與覆盤：LogsPage
│   └─ settings/        設定：SettingsPage、exportImport
├─ domains/             範本包：templates/*.json、templateTypes.ts、install.ts、index.ts
├─ db/                  types.ts（型別）、db.ts（Dexie schema）、repo.ts（寫入）
├─ sync/                auth、driveClient、syncEngine、conflict、thumbnail、paths
├─ components/          共用 UI：DomainSwitcher、SyncIndicator、LevelDot、PhotoThumb
└─ lib/                 id、格式化等小工具
```

規則：
- 功能之間不互相 import 頁面元件；共用的東西放 `components/`、`db/` 或 `lib/`。
- 寫入資料一律透過 `db/repo.ts`，不直接 `db.items.put()`，確保同步欄位正確。
- 路徑別名 `@/` 指向 `src/`。

## 3. 新增一個領域

**使用者**：設定頁 →「＋ 新增領域」→ 選範本或空白 → 預覽勾選 → 建立。不需要改程式。

**開發者新增內建範本**（例如「釣魚」）：
1. 在 `src/domains/templates/` 新增 `fishing.json`（格式見 06-domains-and-templates.md）
2. 加進 `src/domains/index.ts` 的範本清單

不需要資料庫升級，也不用改任何頁面。

## 4. 部署

`npm run build` 產生 `dist/`，可放到 GitHub Pages、Cloudflare Pages、Netlify 等任一靜態主機。Google OAuth 需在 Google Cloud Console 把部署網址加入「已授權的 JavaScript 來源」。
