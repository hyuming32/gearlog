import type { DomainConfig, Item } from '@/db/types';

/** 是否為採買類領域（食材採購等） */
export function isShopping(d: Pick<DomainConfig, 'kind' | 'templateId'> | undefined | null): boolean {
  if (!d) return false;
  return d.kind === 'shopping' || (d.kind === undefined && d.templateId === 'grocery');
}

/** 是否為「想買還沒買」領域 */
export function isWishlistDomain(d: Pick<DomainConfig, 'kind' | 'templateId'> | undefined | null): boolean {
  if (!d) return false;
  return d.kind === 'wishlist' || (d.kind === undefined && d.templateId === 'wishlist');
}

/** 是否為「考慮購入」的物品 */
export function isWishlist(i: Pick<Item, 'ownership'> | undefined | null): boolean {
  return i?.ownership === 'wishlist';
}

/** 依領域類型給各頁面用的名稱 */
export function labelsFor(d: Pick<DomainConfig, 'kind' | 'templateId'> | undefined | null) {
  return isShopping(d)
    ? {
        locker: '食材庫',
        lockerIcon: '🥬',
        item: '食材',
        loadout: '食譜',
        loadoutIcon: '📖',
        checklist: '採買',
        checklistIcon: '🛒',
        logs: '紀錄',
      }
    : {
        locker: '裝備庫',
        lockerIcon: '🎒',
        item: '裝備',
        loadout: '組合包',
        loadoutIcon: '🧩',
        checklist: '出勤',
        checklistIcon: '✅',
        logs: '覆盤',
      };
}

export const todayStr = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
