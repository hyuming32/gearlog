# Brief: 一種食材多個包裝（品牌、規格、地點、預設）

Goal: 食材的「購買包裝」從單一 `pack` 升級成多個包裝選項，例如香腸：黑橋牌 5 條/包、台糖 3 條/包；白蝦：300 公克/盒、1 公斤/袋。可設一個預設包裝；採買清單用預設包裝計算要買幾包，也可以在清單上切換這一項要買哪個包裝。

Workdir: /Users/corn/AI-Project/GearLog — 只改這裡。不是 git repo；不要 git init、不要 npm install、不要啟動或關閉 dev server（5280）。

## 背景（上一輪剛做完單一包裝）
- types.ts：`PackSpec { size: number; unit: string }`、`Item.pack?: PackSpec`。
- src/features/recipes/pack.ts：isValidPack、unitOf、packsNeeded、fmtNeed。
- ItemForm.tsx / ItemDetailPage.tsx：單一包裝編輯與顯示。
- ShoppingList.tsx：有 pack 時顯示「買 N 包」、步進器以 size 加減；exportText.ts 同理。
- recipeIO.ts：JSON ingredient 的 `pack` 匯入匯出與單位調整邏輯。
- templateTypes.ts / install.ts / grocery.json：範本支援 pack。
- LockerPage.tsx：食材庫列表。

## 要做的事
1. 型別：
   ```ts
   export interface PackOption {
     id: ID;            // newId()
     size: number;      // 1 包裝 = size 個計量單位
     unit: string;      // 包裝單位：包、盒、袋…
     brand?: string;    // 品牌，例如 黑橋牌
     label?: string;    // 規格說明，例如 原味、家庭號
     store?: string;    // 常買地點，例如 全聯
     price?: number;    // 參考價格（元）
   }
   ```
   `Item.packs?: PackOption[]`、`Item.defaultPackId?: ID`。保留舊的 `Item.pack` 欄位但標註 @deprecated；寫一個 `packsOf(item): PackOption[]`：有 packs 用 packs，否則把舊 pack 轉成一個 id 為 'legacy' 的選項；`defaultPackOf(item)`：defaultPackId 對應者，否則第一個。之後所有程式只透過這兩個函式讀包裝。編輯存檔時寫入 packs 並刪掉舊 pack。不改 Dexie version。
2. `TripCheck` 加選填 `packId?: ID`（這次採買選用的包裝；沒有就用預設）。
3. 食材編輯（ItemForm，isFood 時）：「購買包裝」區塊改成清單，每列：包裝單位 select、數量、計量單位（唯讀顯示）、品牌、規格、地點、價格、「設為預設」單選、刪除；「＋ 新增包裝」。ItemDetailPage 列出所有包裝，預設的標 chip「預設」，顯示每單位價格（若有價格，例如「每 100 公克 $45」）。
4. 食材庫列表（LockerPage，shopping 領域）：每列名稱下方小字顯示預設包裝摘要，例如「黑橋牌 5 條/包 · 另 1 種包裝」。
5. 採買清單 ShoppingTripView：有包裝的項目，在數量旁顯示包裝選擇（select，選項文字如「黑橋牌 5 條/包」），切換後寫入 check.packId，包數即時重算；步進器以目前選用包裝的 size 加減。exportText 用選用包裝並帶出品牌，例如「☐ 香腸 1 包 黑橋牌 5 條/包（需 4 條）」。
6. 食譜 JSON 與範本：ingredient 與 suggestedItems 同時接受舊的 `pack`（單一物件）和新的 `packs`（陣列，元素同 PackOption 但不需 id，可有 `default: true`）。匯入：新建食材寫 packs；既有食材沒有任何包裝時補上；既有食材已有包裝時，若 JSON 的包裝（size+unit+brand 相同視為同一個）不存在就附加，不改預設。上一輪的「計量單位等於包裝單位時自動轉換」邏輯保留並改用 packs。匯出用 `packs`。更新 docs/07-recipe-format.md 與 scripts/validate-recipes.mjs（packs 也要檢查、同名一致）。basic-100.json 不需要改內容（舊 pack 寫法仍相容）。

## Done when（Claude 會重跑）
- `npx tsc -b`、`npm run build`、`node scripts/validate-templates.mjs`、`node scripts/validate-recipes.mjs` 全部通過。
- 新增 scripts/test-packs.mjs 或用 node --experimental-strip-types 跑的測試，驗證 packsOf/defaultPackOf/packsNeeded：舊 pack 轉換、指定預設、無包裝、700 公克配 1500 公克包裝 = 1 包、10 條配 6 條包裝 = 2 包。執行通過。

Do not touch: src/sync/*、Dexie version、gear 領域畫面；不新增套件。
Reply with: 改的檔案、指令與結果、疑慮。
