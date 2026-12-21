# Brief: 食材「包裝換算」（一包米 1500 公克、香腸一包 6 條）

Goal: 食材有「計量單位」（食譜用的，例如 公克、條、顆）和「購買包裝」（例如 1 包 = 1500 公克、1 包 = 6 條、1 盒 = 10 顆）。食譜照計量單位寫，採買清單自動算出要買幾包，並顯示「需要 700 公克 → 買 1 包（1500 公克）」。

Workdir: /Users/corn/AI-Project/GearLog — 只改這裡。不是 git repo；不要 git init、不要 npm install、不要啟動或關閉 dev server（5280）。

## 背景
- 食材 = Item（屬於 shopping 類領域，isShopping 在 src/lib/domainKind.ts）。計量單位存在 item.fields[`${domainId}.unit`]。
- 食譜：src/features/recipes/（recipe.ts 的 recipeAdds/scaleEntries/ceilToHalf/fmtQty、recipeIO.ts 匯入匯出、RecipeView.tsx、RecipeEditor.tsx）。格式文件 docs/07-recipe-format.md。
- 採買清單：src/features/checklist/ShoppingList.tsx（mergeChecks、ShoppingTripView）、exportText.ts（複製到 LINE）。TripCheck.qty 存的是「計量單位」數量。
- 食材編輯：src/features/locker/ItemForm.tsx（isFood 判斷）、ItemDetailPage.tsx、QuickAddFood（src/components/QuickAddFood.tsx）。
- 內建食譜包：public/recipes/basic-100.json（與 data/recipes/basic-100.json 必須保持相同），驗證腳本 scripts/validate-recipes.mjs。

## 要做的事
1. 資料：types.ts 的 Item 加選填 `pack?: { size: number; unit: string }`，意思是「1 {unit} = {size} 個計量單位」。例：白米 unit 公克、pack {size:1500, unit:'包'}。沒有 pack = 直接用計量單位買（維持現狀）。不改 Dexie version。
2. 換算 helper（放 src/features/recipes/pack.ts）：
   - `packsNeeded(qty, pack)` = Math.ceil(qty / size - 1e-9)，最少 1（qty>0 時）。
   - `fmtNeed(item, qty, domainId)` 產生顯示字串：有 pack →「700 公克 → 1 包」；沒有 →「×2 顆」之類。
3. 食材編輯（ItemForm，只在 isFood 時顯示）：在單位旁加一列「購買包裝：1 [包裝單位 select，選項同單位清單] = [數字] [計量單位]」，可留空；ItemDetailPage 顯示「1 包 = 1500 公克」。
4. 採買清單 ShoppingTripView：
   - 每列顯示「名稱」+ 需要量；有 pack 時大字顯示「買 N 包」，旁邊小字「需 700 公克（1 包 1500 公克）」。
   - 有 pack 時 −/＋ 一次加減 1 包的量（size），最低 size；沒有 pack 時維持現狀（min 0.5、step 1）。
   - 採買清單的換算進位：有 pack 時不要先 ceilToHalf，直接加總精確量（recipeAdds 對「有 pack 的食材」用原始換算量，四捨五入到 1 位小數即可），最後只在顯示時算包數；沒有 pack 的維持 ceilToHalf。recipeAdds 需要能拿到 item（傳入 itemMap 或 pack 查表參數），自行設計但保持型別安全。
   - exportText（LINE）：有 pack 輸出「☐ 白米 1 包（需 700 公克）」。
5. 食譜檢視 RecipeView：食材顯示計量單位的量（例「白米 600 公克」），不顯示包數。
6. 食譜 JSON：ingredient 支援選填 `"pack": { "size": 1500, "unit": "包" }`。匯入時：
   - 新建食材 → 寫入 unit 與 pack。
   - 既有食材沒有 pack 且 JSON 有 → 補上 pack。
   - 既有食材的計量單位 ≠ JSON unit，但等於 JSON pack.unit（例：食材庫雞蛋單位是「盒」，JSON 是 顆 + pack {10,盒}）→ 把該食材改成 unit=JSON unit、pack=JSON pack（從「以包計」改成「以計量單位計 + 包裝」），並在匯入結果訊息中列出被調整的食材名稱。
   - 其他單位衝突：不改食材，結果訊息列出「單位不一致，請手動確認：白米（食材庫 包、食譜 公克）」。
   - 匯出時帶出 pack。更新 docs/07-recipe-format.md（欄位說明 + 給 AI 的規則：計量單位用烹飪時自然的單位，購買包裝填台灣超市常見規格）。
7. 更新 basic-100.json（兩份同步）：所有食材改用自然計量單位並補上台灣超市常見包裝，例如：
   - 白米 公克，pack 1500 公克/包；雞蛋 顆，pack 10 顆/盒（把目前 note 裡的「N 顆」轉回 qty N 顆，note 去掉那段）；香腸 條，pack 6 條/包；白蝦 公克，pack 300 公克/盒；礦泉水 瓶，pack 24 瓶/箱；豬絞肉、五花肉等肉類 公克，pack 300 公克/盒；吐司 片，pack 10 片/條；培根 片，pack 8 片/包；起司片 片，pack 12 片/包；鮮奶 公升… 依常識合理給，不確定的可不給 pack。
   - 原本以「包/盒/瓶」為單位且一次用一整包的（例：咖哩塊 1 盒、火鍋湯底 1 包）可維持原樣不給 pack。
   - pantry（常備）食材不用給 pack。
   - 同名食材在所有食譜的 unit 與 pack 必須一致；validate-recipes.mjs 加檢查 pack（size>0、unit 在單位清單、同名一致）。
   - 同時修正 src/domains/templates/grocery.json 中這幾樣的 suggestedItems：雞蛋 unit 顆、白米 公克、白蝦 公克、香腸 條、礦泉水 瓶，若範本格式支援就加 pack；若 scripts/validate-templates.mjs 或範本型別不支援 pack，請在 templateTypes/install 中支援（安裝建議物品時把 pack 帶到 Item）。

## Done when（Claude 會重跑）
- `npx tsc -b`、`npm run build`、`node scripts/validate-templates.mjs`、`node scripts/validate-recipes.mjs` 全部通過。
- `cmp public/recipes/basic-100.json data/recipes/basic-100.json` 相同。
- 在 scripts/validate-recipes.mjs 印出：有 pack 的食材數、無 pack 的食材數。

Do not touch: src/sync/*、Dexie version、gear 領域畫面；不新增套件。
Reply with: 改的檔案、指令與結果、basic-100 中各食材的 unit/pack 對照表（簡短）、疑慮。
