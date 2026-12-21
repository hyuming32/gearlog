# GearLog 裝備誌

露營、攝錄影（之後可加音樂、擺攤）多領域裝備管理。離線優先的 PWA，資料存在本機 IndexedDB，可選擇同步到 Google Drive。

## 啟動

需要 Node.js 20.19 以上（建議 22 LTS）。

```bash
npm install
npm run dev        # 開發模式，打開 http://localhost:5280
npm run build      # 型別檢查 + 打包到 dist/
npm run preview    # 預覽打包結果，http://localhost:5281（可測試 PWA 安裝）
node scripts/validate-templates.mjs  # 檢查範本 JSON
```

手機測試：`npm run dev -- --host`，用手機開電腦的區網 IP。

## 文件

規格文件在 [`docs/`](docs/README.md)。

## 目前狀態（v0.2）

- ✅ 五個頁面與路由、頂部領域切換、同步燈號
- ✅ Dexie 資料庫 schema（v2）
- ✅ 領域範本包：露營、攝影、音樂出勤、3D 列印擺攤；首次開啟歡迎頁
- ✅ 設定頁領域編輯器：新增（範本預覽勾選）、分類與欄位編輯、排序、刪除、匯出/匯入範本
- ✅ 建議清單：我有這個 / 略過
- ✅ 新增裝備（多領域、各領域分類與專屬欄位、照片縮圖、重複提示）
- ✅ 組合包即時負重、出勤打包/撤收、複製到 LINE、覆盤冗餘/缺漏
- ✅ JSON 匯出匯入
- ⏳ Google 登入與 Drive 同步（介面已定，實作為 TODO）
- ⏳ 物品編輯頁、圓餅圖、團隊空間

## 素材授權

本專案使用的開放授權圖示來源與授權聲明請見 [`docs/CREDITS.md`](docs/CREDITS.md)。
