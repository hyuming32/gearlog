import type { ID, Item, PackOption, PackSpec } from '@/db/types';
import { fmtQty } from './recipe';

type PackCarrier = Pick<Item, 'pack' | 'packs' | 'defaultPackId'>;

/** 檢查包裝規格是否有效（size > 0 且 unit 為非空字串） */
export function isValidPack(pack: PackSpec | undefined | null): pack is PackSpec {
  return Boolean(
    pack &&
      typeof pack.size === 'number' &&
      Number.isFinite(pack.size) &&
      pack.size > 0 &&
      typeof pack.unit === 'string' &&
      pack.unit.trim().length > 0,
  );
}

/** 取得食材所有有效包裝選項：有 packs 欄位時用 packs，否則將舊版 pack 轉成 id 為 'legacy' 的選項 */
export function packsOf(item: PackCarrier | undefined | null): PackOption[] {
  if (!item) return [];
  if (item.packs !== undefined) {
    return item.packs.filter((p): p is PackOption => isValidPack(p));
  }
  if (isValidPack(item.pack)) {
    return [{ id: 'legacy', size: item.pack.size, unit: item.pack.unit.trim() }];
  }
  return [];
}

/** 取得食材的預設包裝：defaultPackId 對應者，否則第一個 */
export function defaultPackOf(item: PackCarrier | undefined | null): PackOption | undefined {
  const list = packsOf(item);
  if (list.length === 0) return undefined;
  if (item?.defaultPackId) {
    const found = list.find((p) => p.id === item.defaultPackId);
    if (found) return found;
  }
  return list[0];
}

/** 取得這次採買選用的包裝：指定 packId 且存在於 packsOf 時回傳該包裝，否則回傳預設包裝 */
export function selectedPackOf(item: PackCarrier | undefined | null, packId?: ID): PackOption | undefined {
  const list = packsOf(item);
  if (list.length === 0) return undefined;
  if (packId) {
    const found = list.find((p) => p.id === packId);
    if (found) return found;
  }
  return defaultPackOf(item);
}

/** 判斷兩個包裝是否視為同一個（size + unit + brand 相同） */
export function packIdentityKey(pack: Pick<PackOption, 'size' | 'unit' | 'brand'>): string {
  return `${pack.size}|${pack.unit.trim().toLowerCase()}|${(pack.brand ?? '').trim().toLowerCase()}`;
}

/** 取得食材的計量單位字串 */
export function unitOf(item: Pick<Item, 'fields'> | undefined, domainId: string): string {
  const u = item?.fields[`${domainId}.unit`];
  return typeof u === 'string' ? u.trim() : '';
}

/** 計算需要購買的包裝數量：Math.ceil(qty / size - 1e-9)，qty > 0 時最少 1 */
export function packsNeeded(qty: number, pack: PackSpec): number {
  if (!Number.isFinite(qty) || qty <= 0) return 0;
  if (!isValidPack(pack)) return 0;
  return Math.max(1, Math.ceil(qty / pack.size - 1e-9));
}

/** 格式化單一包裝選項文字，例如「黑橋牌 5 條/包」或「300 公克/盒」 */
export function fmtPackLabel(
  pack: Pick<PackOption, 'size' | 'unit' | 'brand' | 'label'>,
  measureUnit?: string,
): string {
  const spec = `${fmtQty(pack.size)}${measureUnit ? ` ${measureUnit}` : ''}/${pack.unit}`;
  return [pack.brand?.trim(), pack.label?.trim(), spec].filter(Boolean).join(' ');
}

/** 格式化每單位價格（若有參考價格），例如「每 100 公克 $45」或「每 條 $30」 */
export function fmtUnitPrice(pack: PackOption, measureUnit?: string): string | undefined {
  if (pack.price === undefined || !Number.isFinite(pack.price) || pack.price <= 0) return undefined;
  if (!isValidPack(pack)) return undefined;
  if (measureUnit === '公克' || measureUnit === '毫升' || measureUnit === 'g' || measureUnit === 'ml') {
    const per100 = (pack.price / pack.size) * 100;
    return `每 100 ${measureUnit} $${fmtQty(per100)}`;
  }
  const perOne = pack.price / pack.size;
  return `每 ${measureUnit || '單位'} $${fmtQty(perOne)}`;
}

/**
 * 格式化需要量顯示：
 * - 有包裝 →「700 公克 → 1 包」
 * - 無包裝 →「×2 顆」（若無單位則「×2」）
 */
export function fmtNeed(
  item: (Pick<Item, 'fields'> & PackCarrier) | undefined,
  qty: number,
  domainId: string,
): string {
  const unit = unitOf(item, domainId);
  const qtyText = fmtQty(qty);
  const pack = defaultPackOf(item);
  if (pack) {
    const packs = packsNeeded(qty, pack);
    const needPart = unit ? `${qtyText} ${unit}` : qtyText;
    return `${needPart} → ${packs} ${pack.unit}`;
  }
  return unit ? `×${qtyText} ${unit}` : `×${qtyText}`;
}
