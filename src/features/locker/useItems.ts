import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/db';
import { ALL_DOMAINS, type DomainFilter } from '@/domains';

/**
 * 依目前領域取物品（利用 *domains multi-entry 索引），排除已刪除。
 * 預設也排除「考慮購入」，只有裝備庫需要一起拿（includeWishlist）。
 */
export function useItems(domain: DomainFilter, opts: { includeWishlist?: boolean } = {}) {
  const includeWishlist = opts.includeWishlist ?? false;
  return (
    useLiveQuery(async () => {
      const list = domain === ALL_DOMAINS ? await db.items.toArray() : await db.items.where('domains').equals(domain).toArray();
      return list
        .filter((i) => !i.deleted && (includeWishlist || i.ownership !== 'wishlist'))
        .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
    }, [domain, includeWishlist]) ?? []
  );
}
