# Brief: 新增預設領域「想買還沒買」

Goal: App 內建一個新的預設領域「想買還沒買」（🛍），用來收集五花八門、還沒買的東西（電動工具、運動器材、3C、家電…），不限於某個嗜好。這個領域裡的物品一律是既有的「考慮購入」（`Item.ownership = 'wishlist'`），不算總資產；買了之後用既有的「已購入」流程轉成正式裝備並移到真正的領域。現有使用者開 App 時自動加入這個領域（只一次），新使用者在歡迎頁預設勾選。

Workdir: /Users/corn/AI-Project/GearLog — 只改這裡。不是 git repo；不要 git init、不要 npm install、不要啟動或關閉 dev server（5280）。

## 可改的檔案
- 新增 `src/domains/templates/wishlist.json`
- `src/domains/index.ts`、`src/domains/install.ts`、`src/domains/templateTypes.ts`
- `src/db/types.ts`（只加型別，不改 Dexie version）、`src/lib/domainKind.ts`
- `src/main.tsx`
- `src/features/locker/LockerPage.tsx`、`ItemForm.tsx`、`WishlistSection.tsx`、`ItemDetailPage.tsx`
- `src/features/onboarding/WelcomePage.tsx`、`src/features/settings/domains/NewDomainPage.tsx`（只在需要時）
- `scripts/validate-templates.mjs`（只為了接受新 kind）
- `docs/06-domains-and-templates.md`（補一段說明）

## Do not touch
- 另一個工作正在同時改：`public/recipes/*`、`data/recipes/*`、`src/domains/templates/grocery.json`、`docs/recipe-ingredient-units.md`、`src/features/recipes/*`。完全不要碰這些檔案。
- `src/sync/*`、Dexie version；不新增套件。
- 食材（shopping）領域的畫面與行為不變。

## 背景
- `DomainKind = 'gear' | 'shopping'`（types.ts），沒有值視為 gear。`src/lib/domainKind.ts` 有 isShopping、isWishlist(item) 等工具。
- 已有「考慮購入」功能：`Item.ownership: 'owned' | 'wishlist'`、`Item.wish`（預估價格 expectedPrice、連結等）；`ItemForm` 的 `wishlist` prop 建新的考慮購入、`convert` prop 是「已購入」轉正式裝備；`WishlistSection` 在裝備庫顯示考慮購入清單；`useItems` 預設排除 wishlist。
- 內建範本在 `src/domains/templates/*.json`，於 `src/domains/index.ts` 的 builtinTemplates 註冊；`parseTemplate` 驗證匯入範本；`ensureBuiltinDomain(t)` 在 main.tsx 對 grocery 做「既有使用者只自動加一次」。

## 要做的事
1. 型別：`DomainKind` 加 `'wishlist'`。`domainKind.ts` 加 `isWishlistDomain(d?: DomainConfig): boolean`。所有檢查 kind 的地方，wishlist 領域在「物品是裝備」這點上視同 gear（考慮購入只排除 shopping 領域，wishlist 領域要能選）。
2. 範本 `wishlist.json`：id `wishlist`、name「想買還沒買」、icon「🛍」、挑一個和其他範本不同的顏色、kind `wishlist`、description「還沒買、正在考慮的東西都丟這裡：電動工具、運動器材、3C、家電…買了再轉成正式裝備」。categories：`3C 電子`、`電動工具`、`運動健身`、`戶外露營`、`攝影影音`、`家電`、`居家生活`、`交通單車`、`其他`。fields 可為空或放 1～2 個通用欄位（例如「想買程度」level 不需要，因為已有優先度；可以不放）。suggestedItems、loadouts 都為空陣列。若驗證腳本要求非空，就修改腳本讓 wishlist kind 允許空。註冊到 builtinTemplates，並 export `wishlistTemplate`。
3. 安裝：`parseTemplate` 接受 kind `wishlist`；installTemplate 對 wishlist kind 若有 suggestedItems，直接建立成 ownership='wishlist' 的物品（同 shopping 的 directItems 做法，但加上 ownership）。
4. 自動加入：main.tsx 對 wishlistTemplate 也呼叫 ensureBuiltinDomain（flag key 各自獨立，使用者刪掉不會再加回）。新使用者：WelcomePage 範本清單中「想買還沒買」預設勾選（若歡迎頁是單選或流程不同，採最簡單合理做法：建立使用者選的領域後，再自動安裝 wishlist 並寫入同一個 flag）。
5. 裝備庫（LockerPage）當目前領域是 wishlist 領域：
   - 主按鈕改為「＋ 新增想買的東西」，直接開 `ItemForm wishlist`；不顯示「新增裝備」和另外的「🛍 考慮購入」按鈕。
   - 統計列改成：件數、預估總花費（wish.expectedPrice × quantity 加總）、很想買（優先度最高的件數）；不顯示總資產、總重、待修。
   - 物品清單用既有的 WishlistSection 或依分類分組顯示（依分類分組較好，每列顯示預估價格與連結），一般裝備區塊為空時不要顯示「沒有裝備」之類誤導文字。
   - 這個領域若剛好有 ownership='owned' 的物品（例如使用者手動選了此領域），照一般裝備列在下方即可。
6. ItemForm：
   - 新增時若目前領域是 wishlist 領域，預設就是考慮購入（等同 wishlist prop），且預設勾選該領域。
   - 「已購入」(convert) 時：如果物品屬於 wishlist 領域，預設把 wishlist 領域從勾選中拿掉，並提示「買了！選它要放到哪個領域」，至少要勾一個其他非 shopping 領域才能存檔（沒有其他領域時允許保留）。
   - 在任何領域把物品存成正式裝備（ownership owned）時不會自動加到 wishlist 領域。
7. ItemDetailPage：wishlist 領域的物品顯示正常（既有的考慮購入樣式即可），確認沒有壞掉。
8. docs/06-domains-and-templates.md 補一段「想買還沒買」領域說明。

## Done when（Claude 會重跑）
- `npx tsc -b`、`npm run build`、`node scripts/validate-templates.mjs` 通過（`node scripts/validate-recipes.mjs` 也要仍通過，但不要為它改任何檔案）。
- `grep -rn "wishlist" src/domains/index.ts src/main.tsx` 看得到註冊與 ensureBuiltinDomain。

Style: 跟現有程式一致，UI 文字繁體中文。不新增套件。
Reply with: 改了哪些檔案、指令與結果、疑慮。
