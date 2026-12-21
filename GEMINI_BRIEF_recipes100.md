# Brief: 內建 100 道基本食譜包 + 常備調味料

Goal: 產出 100 道台灣家常／露營常見、簡單好做的食譜（gearlog-recipes JSON 格式），放成 App 內建食譜包，使用者在食譜頁按一個按鈕就能匯入。同時加上「常備調味料」概念，讓醬油、鹽、油這類家裡本來就有的東西不會每道菜都被加進採買清單。

Workdir: /Users/corn/AI-Project/GearLog — 只改這個資料夾。不是 git repo；不要 git init、不要 npm install、不要啟動或關閉 dev server（5280 埠）。

## 背景
- 食譜格式說明：docs/07-recipe-format.md（請先讀）。
- 程式：src/features/recipes/（recipe.ts、recipeIO.ts、RecipeIOPanel.tsx、RecipeView.tsx、RecipeEditor.tsx）、src/features/checklist/ShoppingList.tsx、src/db/types.ts。
- 現有範例：data/recipes/sample-camping-recipes.json。

## Part 1：程式（小改）
1. 常備調味料：
   - types.ts 的 `LoadoutEntry` 加選填 `pantry?: boolean`（true = 常備品，家裡通常有）。
   - JSON 食材物件支援選填 `"pantry": true`；recipeIO 匯入時寫進 entry，匯出時帶出。
   - `recipeAdds` 跳過 pantry 的 entry（不自動加入採買清單）。
   - 採買清單（NewShoppingList 建立後的 ShoppingTripView）在有食譜時，顯示一行小字「常備調味料請確認家裡還有：醬油、鹽、沙拉油…」（彙整這次食譜的 pantry 食材名稱，去重）。
   - RecipeView 食材清單中 pantry 項目標一個小 chip「常備」，不顯示換算數量、只顯示用量說明（note）。RecipeEditor 每個已勾選食材加一個「常備」勾選框。
   - 更新 docs/07-recipe-format.md 加上 pantry 欄位說明與給 AI 的規則。
2. 內建食譜包按鈕：RecipeIOPanel 加按鈕「匯入內建食譜包（100 道）」，用 fetch(`${import.meta.env.BASE_URL}recipes/basic-100.json`) 讀取後走同一套 parseRecipeBundle → importRecipesToDomain，完成後顯示新增/更新/新食材數量。匯入前用 confirm 提醒「會新增約 100 道食譜與相關食材到食材庫，同名食譜會被更新（保留心得）」。

## Part 2：資料 public/recipes/basic-100.json（同時複製一份到 data/recipes/basic-100.json）
- 剛好 100 道，名稱不重複，台灣慣用繁體中文。
- 組成建議：家常熱炒/肉類主菜約 30、蔬菜/蛋/豆腐約 20、湯品約 10、麵飯主食約 15、早餐約 10、露營料理（烤肉、鑄鐵鍋、鍋物、荷蘭鍋、焚火料理）約 10、點心飲品約 5。都要簡單、家庭或露營做得出來（例：番茄炒蛋、三杯雞、蒜炒高麗菜、麻婆豆腐、蛋花湯、蛋炒飯、滷肉飯、紅燒肉、咖哩飯、鍋貼、法式吐司、烤玉米、鋁箔紙烤魚、壽喜燒、熱可可…）。
- 每道：servings（多數 2 或 4）、timeMin、scenes（從 露營/日常/早餐/午晚餐/點心/飲品 中選，可多選；適合露營的要標「露營」）、gear（需要的器具，用一般名稱：炒鍋、平底鍋、湯鍋、電鍋、鑄鐵鍋、荷蘭鍋、卡式爐、焚火台、烤肉架、烤網、夾子、砧板、菜刀…，只列真正需要的 1–4 樣）、ingredients、steps（3–8 步，每步一句、簡短具體，含火候與時間）、notes 可選。
- 食材規則（很重要，100 道會共用食材庫，名稱要一致）：
  - 同一種食材在所有食譜用「完全相同」的名稱與單位與分類。先自己定一份標準食材表再寫食譜。能用現有名稱就用：高麗菜、洋蔥、青蔥、玉米、菇類綜合包、馬鈴薯、紅蘿蔔、香蕉、火鍋肉片、烤肉醃肉片、香腸、培根、白蝦、雞蛋、鮮奶、豆腐、吐司、白米、烏龍麵、烤肉醬、火鍋湯底、咖哩塊、鹽與胡椒、濾掛咖啡、礦泉水、棉花糖、火鍋料綜合包。
  - 分類只能用：蔬菜、水果、肉類、海鮮、蛋奶豆製品、主食、調味料、飲品、零食點心、冷凍食品、日用消耗品、其他。
  - 單位只能用：個、顆、包、盒、袋、瓶、罐、條、把、片、斤、公斤、公克、公升、打、箱。
  - qty 是「基準人數下要買的量」，用購買單位表示（例：雞蛋 3 顆、高麗菜 0.5 顆、豬絞肉 300 公克、雞腿 2 片）；note 寫料理用法（例：「切塊」「打散」）。
  - 調味料與家中常備品（鹽與胡椒、醬油、沙拉油、糖、米酒、香油、烏醋、白醋、太白粉、蒜頭、薑、辣椒、番茄醬、味醂…）一律加 `"pantry": true`，qty 填 1，note 寫用量（例：「2 大匙」「少許」「3 瓣，切末」）。
- 每道食譜的食材 3–10 項。

## Done when（Claude 會自己重跑）
- `npx tsc -b` 無錯誤、`npm run build` 成功、`node scripts/validate-templates.mjs` 通過。
- 寫一個檢查腳本 scripts/validate-recipes.mjs 並執行通過：讀 public/recipes/basic-100.json，檢查 format/version、recipes.length === 100、名稱不重複、每道 servings>0、steps 3–8、ingredients 3–10、單位與分類都在允許清單、同名食材在所有食譜的 unit/category/pantry 一致，最後印出 OK、食譜數、不重複食材數、各場景數量。
- data/recipes/basic-100.json 與 public/recipes/basic-100.json 內容相同。

Do not touch: src/sync/*、Dexie version、gear 領域畫面、範本 JSON、不新增套件。
Reply with: 改了哪些檔案、指令與結果、不重複食材總數、疑慮。
