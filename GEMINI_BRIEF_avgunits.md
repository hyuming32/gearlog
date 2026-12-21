# Brief: 100 道食譜的食材改用「常用平均值」單位與包裝

Goal: 使用者檢查了食材單位對照表（docs/recipe-ingredient-units.md），要求所有食材都用台灣家庭與超市「常用平均值」作為單位與包裝。改完後每種要買的食材都有合理的計量單位與預設包裝，食譜用量也跟著換算正確。

Workdir: /Users/corn/AI-Project/GearLog — 只改這裡。不是 git repo；不要 git init、不要 npm install、不要啟動或關閉 dev server。

## 只改資料，不改程式
- 要改：public/recipes/basic-100.json（改完複製一份到 data/recipes/basic-100.json，必須相同）、src/domains/templates/grocery.json 的 suggestedItems（同名食材要與食譜一致）、docs/recipe-ingredient-units.md（重新產生）。
- 不要改 src/ 下任何 .ts/.tsx、不要改 scripts/validate-*.mjs 的檢查規則（可以讀它了解規則）。
- 食材包裝寫法：用 `packs` 陣列（見 docs/07-recipe-format.md 最新說明；每個元素 { size, unit, label?, default? }，不需 id）。如果 docs 尚未說明 packs，就用單一 `pack` 物件。品牌一律不填（這是通用平均值）。

## 規則
1. 計量單位（ingredient.unit）用「煮菜時最自然、可量的單位」：
   - 肉、海鮮、菇類、多數切塊蔬菜、米麵乾貨 → 公克。
   - 天然一顆一條一片計數的 → 顆／條／片（雞蛋、番茄、洋蔥、馬鈴薯、雞腿排、魚片、吐司片、香腸、玉米、茄子…）。
   - 液體 → 公升（單位清單只有公升；毫升以小數表示，例如 0.2 公升）。
   - 只允許單位清單：個、顆、包、盒、袋、瓶、罐、條、把、片、斤、公斤、公克、公升、打、箱。
2. 每種「非常備」食材都要有 1 個預設包裝 = 台灣超市／傳統市場常見平均規格，例如（請依常識校正）：青蔥 1 把 ≈ 100 公克、九層塔 1 把 ≈ 50 公克、空心菜／地瓜葉／青江菜／菠菜 1 把 ≈ 300 公克、高麗菜 1 顆 ≈ 1200 公克、大白菜 1 顆 ≈ 1500 公克、火鍋肉片 1 盒 ≈ 200 公克、牛五花肉片 1 盒 ≈ 200 公克、豆腐 1 盒 ≈ 300 公克、金針菇 1 包 ≈ 200 公克、杏鮑菇 1 包 ≈ 300 公克、香菇 1 包 ≈ 150 公克、四季豆 1 袋 ≈ 300 公克、豆干 1 包 ≈ 300 公克、烏龍麵 1 包 = 1 份 200 公克…。若食材本身就是一次用整包（咖哩塊、火鍋湯底、玉米濃湯粉、鍋貼、泡麵、壽喜燒醬…），計量單位可維持「包／盒／瓶」且包裝 size 1。
3. 食譜用量 qty 依新單位換算成「該基準人數實際用量」，取好量的整數（公克取 10 的倍數）。例如原本 青蔥 0.5 把 → 50 公克；高麗菜 0.5 顆 → 600 公克；火鍋肉片 1 盒 → 200 公克。原本 note 裡的料理說明保留，若 note 裡有和新 qty 重複的數量文字就刪掉。
4. 常備（pantry: true）食材不加包裝、不改。
5. 同名食材在所有食譜的 unit 與包裝必須一致；grocery.json 範本中的同名食材也要一致（範本 qty 改為建議購買量的計量單位數，例如雞蛋 10）。

## Done when（Claude 會重跑）
- `node scripts/validate-recipes.mjs`、`node scripts/validate-templates.mjs`、`npx tsc -b` 通過；`cmp public/recipes/basic-100.json data/recipes/basic-100.json` 相同。
- 自己寫一次性 node 指令確認：每個非 pantry 食材都有包裝（印出沒有包裝的數量必須為 0）。
- 重新產生 docs/recipe-ingredient-units.md：表格欄位「分類 | 食材 | 食譜用單位 | 預設包裝（1 X = N 單位）| 食譜用量範圍 | 用到幾道」，依分類排序；最後一段列常備調味料（食材、用到幾道、用量說明範例）。

Reply with: 改了哪些檔案、驗證結果、和上一版相比改了單位的食材清單（舊 → 新）。
