# Brief: 菜單升級為食譜卡（recipes）

Goal: 在「食材採購」類領域（isShopping(domain) 為 true）中，把現有的「菜單」(Loadout) 升級成「食譜卡」：除了食材清單，還有份量/人數、時間、適合場景、需要的器具（連到裝備）、做法步驟、煮後心得紀錄；開採買清單時可選食譜並調整人數，食材自動換算合併；出勤核對時提醒帶食譜需要的鍋具；可匯入/匯出固定格式的食譜 JSON，讓 AI（Gemini）可以照格式寫食譜檔再匯入。

Workdir: /Users/corn/AI-Project/GearLog — 只改這個資料夾裡的檔案。
這個資料夾「不是 git repo」，原始碼已備份到 /Users/corn/AI-Project/GearLog_backups/src-20261221-recipes。不要執行 git init、不要動 node_modules、不要 npm install 新套件。

## 技術背景
- Vite + React 19 + TypeScript + Dexie（IndexedDB）。路徑別名 `@/` = `src/`。
- 資料型別：src/db/types.ts；資料庫：src/db/db.ts；寫入一律透過 src/db/repo.ts（stamp / withTouch / touch，確保 updatedAt/rev/dirty）。
- 「菜單」就是 Loadout（domain 為 shopping 類），頁面在 src/features/loadouts/LoadoutsPage.tsx，用 labelsFor() 切換文字。
- 採買清單：src/features/checklist/ShoppingList.tsx（NewShoppingList、ShoppingTripView、mergeChecks、menuAdds）。出勤核對（裝備）：src/features/checklist/ChecklistPage.tsx。
- 食材的單位存在 item.fields[`${domain.id}.unit`]（例如 grocery.unit）。
- 匯入匯出：src/features/settings/exportImport.ts、SettingsPage.tsx。
- 判斷領域類型：src/lib/domainKind.ts（isShopping、labelsFor）。

## 要做的事

### 1. 資料模型（不要新增 Dexie 表、不要改 version，新欄位都是選填、不需索引）
在 types.ts：
- `Loadout` 新增選填 `recipe?: RecipeInfo`：
  ```ts
  export interface RecipeInfo {
    servings: number;          // 這份食譜的基準人數，預設 2
    timeMin?: number;          // 大約時間（分鐘）
    scenes?: string[];         // 適合場景，例如 ['露營','日常']
    steps: string[];           // 做法，一步一行
    gearItemIds: ID[];         // 需要的器具，指向非 shopping 領域的 Item
    gearNames?: string[];      // 找不到對應裝備的器具名稱（純文字，例如匯入時沒對上的）
    cookLogs: CookLog[];       // 煮後心得
  }
  export interface CookLog { id: ID; date: string; servings?: number; rating?: 1|2|3|4|5; note: string; }
  ```
- `LoadoutEntry.note` 已存在：食譜裡當「用量說明」（例如「2 大匙」「適量」）。`qty` 允許小數。
- `Trip` 新增選填 `recipes?: { loadoutId: ID; servings: number }[]`（採買清單記住用了哪些食譜、幾人份）。
- 舊資料沒有 recipe 欄位時一律當作 `{ servings: 2, steps: [], gearItemIds: [], cookLogs: [] }` 處理（寫一個 helper `recipeOf(l)` 放 src/features/recipes/recipe.ts）。

### 2. 人數換算（src/features/recipes/recipe.ts，純函式）
- `scaleEntries(loadout, servings)`：每個有 itemId 的 entry，qty × (servings / recipe.servings)。
- 給採買清單用的數量：無條件進位到 0.5 的倍數，最小 0.5（例如 1.2→1.5、2.01→2.5）。給食譜畫面顯示用：四捨五入到 1 位小數。
- 匯出 `recipeAdds(loadout, servings)` 取代 ShoppingList.tsx 裡的 `menuAdds`。

### 3. 食譜頁（shopping 領域時的 LoadoutsPage）
shopping 領域時，LoadoutsPage 改為渲染新的 `RecipePage`（放在 src/features/recipes/），gear 領域維持原本畫面不變。labelsFor 的 shopping 文字：loadout 改為「食譜」，loadoutIcon 改為「📖」。
RecipePage：
- 上方：食譜清單（卡片列表，顯示名稱、場景、幾人份、時間、食材數），可搜尋名稱、依場景篩選；「＋ 新食譜」按鈕。
- 點一張食譜進入詳細，有「檢視」與「編輯」兩種模式：
  - 檢視（現場照做用，大字）：基本資訊、人數調整器（−/＋，即時換算下方食材量，不改存檔的基準人數）、食材清單（名稱 + 換算後數量 + 單位 + 用量說明）、需要的器具、做法步驟（編號，可點一下把該步劃掉，只存在畫面狀態）、心得紀錄列表（新到舊）＋「記一筆」（日期預設今天、這次幾人份、1–5 星選填、文字）。
  - 編輯：名稱、基準人數、時間、場景（chip 多選，預設選項 露營/日常/早餐/午晚餐/點心/飲品，可自行輸入）、食材（沿用原本勾選食材 + 數量的方式，再加上數量可輸入小數、每項一個用量說明輸入框；保留 QuickAddFood 快速新增）、器具（從所有「非 shopping 領域」且未刪除、非 wishlist 的 Item 中搜尋挑選；也顯示 gearNames 純文字並可刪除）、做法（textarea，一行一步，存成 steps 陣列，忽略空行）。
  - 改名、刪除、「複製一份」按鈕。
- 沿用 styles.css 既有 class（card、row、list、chip、primary、big、muted、stats…），必要時少量新增 CSS。手機寬度要能用。

### 4. 採買清單
- NewShoppingList：每個被勾的食譜旁邊出現人數調整器（預設 = 食譜基準人數）；建立清單時用 recipeAdds 換算後合併，並把 `recipes: [{loadoutId, servings}]` 存進 Trip。文字「菜單」改「食譜」。
- ShoppingTripView：「加入一份菜單」改成加入食譜（可選人數，簡單做法：選了之後用 prompt 問人數，預設基準人數），同時追加到 trip.recipes。清單上方顯示「這次的食譜」chips（名稱 ×人數），點 chip 跳到該食譜的檢視頁（路由可以用 `/loadouts?recipe=<id>` 之類的 query，RecipePage 讀取它自動開啟）。顯示「需要的器具」彙整（所有食譜 gear 名稱去重）。
- QtyStepper 要能顯示小數（例如 ×1.5）；在採買清單裡 −/＋ 一次加減 1 但最低 0.5。確認 LoadoutsPage 的 gear 用法不受影響。
- exportText.ts（複製到 LINE）數量若是小數要正確顯示。

### 5. 出勤核對提醒器具
在 ChecklistPage 的裝備出勤畫面（非 shopping trip）加一塊提醒：找出「尚未結束（phase !== 'done'）的採買清單」所用食譜的 gearItemIds，若這些裝備不在本次出勤的 checks 裡，顯示「🍳 食譜需要的器具還沒加入：鑄鐵鍋、焚火台」以及每項「加入」按鈕（加入 checks，qty 1）。只提醒屬於本次出勤 domain 的裝備；沒有就不顯示。gearNames 純文字的也列出來（只顯示，不能加入）。

### 6. 食譜 JSON 格式與匯入匯出（給 AI 整理/新增用）
- 新增 docs/07-recipe-format.md：用繁體中文寫清楚格式、欄位說明、一個完整範例，以及「給 AI 的指示」段落（照這格式輸出、食材名稱盡量用食材庫已有名稱、單位用食材庫的單位選項）。
- 格式（以名稱對應，不用 id，方便 AI 撰寫）：
  ```json
  {
    "format": "gearlog-recipes",
    "version": 1,
    "recipes": [
      {
        "name": "鑄鐵鍋咖哩",
        "servings": 4,
        "timeMin": 40,
        "scenes": ["露營", "午晚餐"],
        "gear": ["鑄鐵鍋", "卡式爐"],
        "ingredients": [
          { "name": "咖哩塊", "qty": 1, "unit": "盒", "category": "調味料", "note": "半盒也可以" },
          { "name": "洋蔥", "qty": 2, "unit": "顆", "category": "蔬菜" }
        ],
        "steps": ["洋蔥切塊炒軟", "加肉炒到變色", "加水煮滾後放咖哩塊"],
        "notes": "選填，整體備註"
      }
    ]
  }
  ```
- 匯入規則（src/features/recipes/recipeIO.ts）：匯入到使用者選的 shopping 領域；食材依名稱（trim、忽略大小寫）找該領域未刪除的 Item，找不到就用 itemsRepo.add 新增（category 用給的，若不在領域分類中則用「其他」並確保領域有「其他」分類；unit 寫進 fields[`${domainId}.unit`]；quantity 1、status 'ok'、photoIds []、fields {}…依 Item 必填欄位）。器具依名稱找非 shopping 領域的 Item，找到放 gearItemIds，找不到放 gearNames。同名食譜已存在時：更新該食譜（覆蓋 entries/recipe 但保留 cookLogs），否則新增。回傳 { added, updated, newIngredients } 給畫面顯示。
- 也要能匯出：選取的食譜或全部 → 同格式 JSON（下載檔案 + 複製到剪貼簿）。
- UI：在 RecipePage 上方加「匯入 / 匯出」：匯入可選檔案或貼上 JSON 文字（textarea），解析錯誤要顯示清楚的中文錯誤訊息。
- 在 data/recipes/ 放一個範例檔 sample-camping-recipes.json，含 3 道露營料理（例如 鑄鐵鍋咖哩、早餐培根蛋吐司、烤肉串），食材名稱盡量使用 src/domains/templates/grocery.json 的 suggestedItems 名稱。

## Do not touch
- 不要改 src/sync/*、Dexie version/表結構、gear 領域（非 shopping）的組合包畫面行為、其他領域範本 JSON。
- 不新增任何 npm 套件。
- 不要執行 npm run dev / 不要殺 5280 埠的程序（Claude 會自己重啟）。

## Done when
- `cd /Users/corn/AI-Project/GearLog && npx tsc -b` 無錯誤
- `npm run build` 成功
- `node scripts/validate-templates.mjs` 仍然通過（如果它原本就通過）

Style: 跟隨既有程式風格，註解與 UI 文字用繁體中文；小元件拆檔放 src/features/recipes/。
Reply with: 改了/新增了哪些檔案、跑了哪些指令與結果、還有疑慮的地方。
