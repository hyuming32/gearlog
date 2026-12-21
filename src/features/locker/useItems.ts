import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/db';
import { ALL_DOMAINS, type DomainFilter } from '@/domains';
import { isShopping } from '@/lib/domainKind';

/**
 * 依目前領域取物品（利用 *domains multi-entry 索引），排除已刪除。
 * 預設也排除「考慮購入」，只有裝備庫需要一起拿（includeWishlist）。
 * 選擇「全部」時，排除只屬於採買類領域的物品。
 */
export function useItems(domain: DomainFilter, opts: { includeWishlist?: boolean } = {}) {
  const includeWishlist = opts.includeWishlist ?? false;
  return (
    useLiveQuery(async () => {
      if (domain === ALL_DOMAINS) {
        const [list, allDomains] = await Promise.all([db.items.toArray(), db.domains.toArray()]);
        const shoppingIds = new Set(allDomains.filter((d) => isShopping(d)).map((d) => d.id));
        return list
          .filter((i) => {
            if (i.deleted) return false;
            if (!includeWishlist && i.ownership === 'wishlist') return false;
            // 僅屬於採買類領域的物品不在「全部」顯示；跨設備與採買領域的物品則保留
            if (i.domains.length > 0 && i.domains.every((id) => shoppingIds.has(id))) return false;
            return true;
          })
          .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
      }
      const list = await db.items.where('domains').equals(domain).toArray();
      return list
        .filter((i) => !i.deleted && (includeWishlist || i.ownership !== 'wishlist'))
        .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
    }, [domain, includeWishlist]) ?? []
  );
}
