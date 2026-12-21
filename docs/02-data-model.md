# 02 資料模型

型別定義在 `src/db/types.ts`，此文件說明背後的規則。

## 1. 核心規則

1. **物品只存一份**。領域用 `domains` 陣列當標籤，一件物品可以同時屬於多個領域。
2. **每個領域各自的分類**：`category` 是「領域 → 分類」對應，例如相機在攝影是「機身」，在露營是「電子」。
3. **領域專屬欄位都放在同一份 `fields` 裡**，key 帶領域前綴（`photo.mount`），切換領域時只顯示該領域的欄位。
4. **組合包與出勤只存物品 ID**，不複製物品資料。
5. **所有可同步實體都有 `SyncMeta`**：`id`、`space`、`createdAt`、`updatedAt`、`rev`、`deleted`、`dirty`。

## 2. 實體

### Item 物品（`items/{id}_名稱/item.json`）

```json
{
  "id": "mj1k2c3d4e5f",
  "space": "personal",
  "name": "Sony A7C",
  "brand": "Sony",
  "model": "ILCE-7C",
  "domains": ["photo", "camping"],
  "category": { "photo": "機身", "camping": "電子" },
  "weightG": 509,
  "price": 52000,
  "quantity": 1,
  "status": "ok",
  "fields": { "photo.mount": "E", "photo.battery": "mid", "camping.battery": "mid" },
  "photoIds": ["mj1k2c9x0a1b"],
  "createdAt": "2026-12-20T08:00:00.000Z",
  "updatedAt": "2026-12-20T08:00:00.000Z",
  "rev": 1
}
```

- `weightG`、`price` 是跨領域共用的值，放在最外層，不放 `fields`。
- `status`：`ok` 正常、`needs_repair` 待修、`lent` 借出、`retired` 退役。
- `photoIds` 的順序就是顯示順序，第一張是封面。

### Photo 照片

| 欄位 | 說明 | 同步？ |
|---|---|---|
| `id`、`ownerType`(item/trip)、`ownerId` | 所屬物品或出勤 | ✅ |
| `thumb` | webp，長邊 480px，品質 0.75 | ✅ 上傳為 `thumb_{id}.webp` |
| `original` | 原圖 Blob | ❌ 只存本機 |
| `width`、`height`、`createdAt` | | ✅（寫在縮圖檔的 appProperties） |

換新手機時只會拿到縮圖；要保留原圖請用「匯出 zip（含原圖）」。

### Suggestion 建議物品（`suggestions/{id}.json`）

範本帶進來的待確認物品：`{ domain, name, category, qty, weightG?, fields?, status: pending|confirmed|dismissed, itemId? }`。
不算進裝備庫、總資產、負重。確認後建立真正的 Item，並記下 `itemId`。

### Loadout 組合包（`loadouts/{id}.json`）

```json
{
  "id": "...",
  "name": "外拍輕裝",
  "domain": "photo",
  "isTemplate": true,
  "entries": [
    { "itemId": "mj1k2c3d4e5f", "qty": 1 },
    { "suggestionId": "mj1k9z8y7x6w", "qty": 2 }
  ]
}
```

entry 指向物品（`itemId`）或尚未確認的建議物品（`suggestionId`），二擇一。建議物品確認後會自動換成 `itemId`。

### Trip 出勤（`logs/{id}_名稱/trip.json`）

出勤核對與覆盤是同一筆資料的不同階段。

- `phase`：`planning` → `packing` → `out` → `unpacking` → `done`
- `checks[]`：`{ itemId, qty, packed, returned, level }`，`level` 是狀態燈（full/mid/low/empty/unknown）
- `review`：`{ redundantItemIds[], missingNotes[], notes }`
- `photoIds[]`：現場照片

### DomainConfig 領域設定（`domains/{id}.json`）

領域是使用者資料（有 SyncMeta、會同步），從範本包建立後可任意修改。範本包與建議物品見 [06-domains-and-templates.md](06-domains-and-templates.md)。

```json
{
  "id": "photo",
  "templateId": "photo",
  "name": "攝影",
  "icon": "📷",
  "color": "#3b5b92",
  "order": 2,
  "enabled": true,
  "categories": ["機身", "鏡頭", "收音", "..."],
  "fields": [
    { "key": "photo.mount", "label": "接環", "type": "select", "options": ["E", "RF"], "categories": ["機身", "鏡頭"] },
    { "key": "photo.battery", "label": "電量", "type": "level", "showInChecklist": true }
  ]
}
```

欄位類型：`text`、`number`、`select`、`boolean`、`level`（狀態燈）、`date`。
`categories` 不填表示該領域所有分類都顯示這個欄位。

## 3. 本機資料庫（Dexie / IndexedDB）

```ts
items:       'id, name, *domains, status, space, updatedAt, dirty'
photos:      'id, [ownerType+ownerId], dirty'
loadouts:    'id, domain, isTemplate, space, updatedAt, dirty'
trips:       'id, domain, phase, startDate, space, updatedAt, dirty'
domains:     'id, order, dirty'          // v2 起有 SyncMeta
suggestions: 'id, domain, status, dirty'  // v2 新增
syncRecords: 'key'   // 本機 ↔ Drive fileId 對應、已同步 rev
settings:    'key'
```

- `*domains` 是 multi-entry 索引，`db.items.where('domains').equals('photo')` 直接取攝影的物品。
- `dirty` 用 0/1（IndexedDB 不能索引 boolean），同步引擎用它找待上傳的資料。
- 所有寫入都經過 `src/db/repo.ts`，自動更新 `updatedAt`、`rev +1`、`dirty = 1`。
- 刪除是軟刪除（`deleted: true`），同步到雲端後才真正移除，避免其他裝置把它同步回來。
- 第一次開啟時不自動寫入任何領域，由歡迎頁讓使用者從範本選擇。
- v1 → v2 升級：既有的 domains 補上 SyncMeta 欄位（`space: personal`、`rev: 1`、`dirty: 1`、`templateId` = 原 id）。

## 4. 重複提示

`src/features/locker/duplicate.ts`：名稱或型號去掉空白與符號、轉小寫後互相包含，就視為可能重複。
使用者可選「加到目前領域」（在既有物品的 `domains` 加上目前領域）或繼續新增。

## 5. ID

`newId()`：時間戳 base36 + 4 碼亂數，約 12 字元，可依建立時間排序，適合放進資料夾名稱。
