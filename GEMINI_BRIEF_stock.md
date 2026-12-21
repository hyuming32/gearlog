# Brief: 冰箱批次庫存（新買與既有庫存分開、出餐扣量、盤點、清冰箱推薦）

Goal: 食材採購領域可以記「冰箱裡還有多少」，用批次（lot）記錄：每次新買是一筆新批次，原本的庫存是另外的批次，不混在一起。採買清單每項可標「已買（新買）」或「家裡有（從庫存拿）」；採買完成時新買的自動入庫；食譜按「煮了這道」自動扣量並留紀錄；可手動盤點／丟棄；有冰箱頁和清冰箱推薦。

Workdir: /Users/corn/AI-Project/GearLog — 只改這裡。不是 git repo；不要 git init、不要 npm install、不要啟動或關閉 dev server。

## 背景
- 食材 = Item（shopping 類領域，isShopping in src/lib/domainKind.ts）。計量單位 item.fields[`${domainId}.unit`]；包裝 packsOf/defaultPackOf/selectedPackOf/packsNeeded（src/features/recipes/pack.ts）。
- 食譜 = Loadout + recipe（src/features/recipes/recipe.ts 的 recipeOf/scaleEntries；RecipeView.tsx；CookLog 型別在 types.ts）。pantry（常備）食材不扣庫存。
- 採買清單 = Trip（shopping 領域），src/features/checklist/ShoppingList.tsx（ShoppingTripView、finish()），TripCheck 有 qty（計量單位）、packed、packId。
- 路由 src/app/routes.tsx、導覽 src/app/Layout.tsx，標籤文字 labelsFor()。
- 寫入一律透過 src/db/repo.ts（itemsRepo.update 等）以維持同步欄位。

## 資料（不改 Dexie version，不新增表；都存在 Item 上，隨 Item 同步）
```ts
export interface StockLot {
  id: ID;
  qty: number;          // 剩餘量（計量單位）
  initialQty: number;
  source: 'bought' | 'existing';   // 新買 / 盤點時既有
  boughtAt: string;     // YYYY-MM-DD（既有庫存用盤點日）
  expiresAt?: string;   // 到期日
  packId?: ID; brand?: string;     // 來自哪個包裝
  tripId?: ID;          // 哪張採買清單買的
  note?: string;
}
export type StockReason = 'buy' | 'existing' | 'cook' | 'use' | 'discard' | 'adjust';
export interface StockMove {
  id: ID; date: string; lotId: ID; delta: number;   // 正=入、負=出（計量單位）
  reason: StockReason; refId?: ID;   // 食譜 id 或採買清單 id
  note?: string;
}
// Item 新增：stockLots?: StockLot[]; stockMoves?: StockMove[];
// TripCheck 新增：source?: 'buy' | 'stock'   // 已買（新買）/ 家裡有（從庫存拿）
// CookLog 新增：consumed?: { itemId: ID; lotId: ID; qty: number }[]
```
qty 為 0 的批次保留在陣列中但在 UI 預設隱藏（可展開「已用完」）。

## 邏輯（src/features/stock/stock.ts，純函式，好測）
- `stockOf(item)`：未用完批次總量。
- `planConsume(item, qty)`：依「有到期日者到期日早的先 → 再依 boughtAt 早的先」(FIFO) 分配到各批次，回傳 [{lotId, qty}] 與不足量 shortage。
- `applyConsume / addLot / adjustLot`：回傳新的 stockLots / stockMoves（不可變更新）。
- `expiringSoon(item, days=3, today)`。
- `recipeCoverage(loadout, servings, itemMap)`：非 pantry 食材中，庫存足夠的比例、缺少的清單、用到快到期食材的數量。

## 畫面
1. 採買清單 ShoppingTripView：
   - 每列顯示「冰箱有 N 單位」（stockOf>0 時）。
   - 勾選改成兩個按鈕：「已買」→ packed=true, source='buy'；「家裡有」→ packed=true, source='stock'；再點一次取消。舊資料 packed=true 沒 source 視為 'buy'。
   - 建立清單時（NewShoppingList）若某食材冰箱庫存 ≥ 需要量，預設不自動標記，但在該列顯示提示「冰箱夠用」。
   - 「採買完成」：source='buy' 的每項入庫一筆新批次：量 = 有選用包裝時 packsNeeded×size，否則 qty；source 'bought'、boughtAt 今天、packId/brand、tripId；記一筆 move reason 'buy'。完成前 confirm 摘要「將入庫 N 項新買食材」。source='stock' 的不入庫也不扣（扣量發生在出餐）。
2. 食譜 RecipeView：「🍳 煮了這道」按鈕 → 對話區塊（頁面內，不要 alert）：人數（預設目前檢視人數）、列出每個非 pantry 食材預計從哪些批次扣多少（planConsume 結果，可改每項扣量；顯示不足量），確認後扣庫存（moves reason 'cook', refId=食譜 id）並新增一筆 CookLog（date 今天、servings、consumed），使用者可順便填心得。
3. 冰箱頁：新路由 `/stock`，Layout 導覽在 shopping 領域時顯示「🧊 冰箱」。內容：
   - 依分類列出有庫存的食材：名稱、總量+單位、批次數；快到期（3 天內）標紅、已過期標灰。點開看各批次（來源 新買/既有、購買日、到期日、品牌、剩餘量），每批可「用掉…」「丟棄…」「修正數量」「設定到期日」。
   - 「＋ 盤點既有庫存」：選食材（搜尋）、量、到期日（選填）→ 新增 source 'existing' 批次。
   - 「最近進出」列表（全部食材 moves 依日期新到舊，前 50 筆）：日期、食材、+/- 量、原因（新買/盤點/出餐/使用/丟棄/修正）、關聯食譜或清單名稱。
   - 「清冰箱推薦」：所有食譜以基準人數計算 recipeCoverage，排序：用到快到期食材多者優先 → 覆蓋率高者優先；顯示前 10 道：名稱、覆蓋率（例如 4/5 樣食材已有）、用到哪些快到期食材、還缺什麼；點擊開食譜檢視（沿用 `/loadouts?recipe=<id>`）。
4. 食材詳細頁 ItemDetailPage（食材時）：顯示目前庫存與批次摘要、連到冰箱頁。

## Done when（Claude 會重跑）
- `npx tsc -b`、`npm run build`、`node scripts/validate-templates.mjs`、`node scripts/validate-recipes.mjs`、`node scripts/test-packs.mjs` 通過。
- 新增 scripts/test-stock.mjs（可參考 test-packs.mjs 載入 .ts 的方式）測：FIFO 依到期日優先、不足量、新買與既有分批、入庫量用包裝換算（700 公克需求、1500 公克包裝 → 入庫 1500）、recipeCoverage。執行通過。

Do not touch: src/sync/*、Dexie version、gear 領域畫面；不新增套件。
Reply with: 改的檔案、指令與結果、疑慮。
