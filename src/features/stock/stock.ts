import type { ID, Item, Loadout, StockLot, StockMove, StockReason, TripCheck } from '@/db/types';
import { newId } from '@/lib/id';
import { packsNeeded, selectedPackOf } from '@/features/recipes/pack';
import { scaleEntries } from '@/features/recipes/recipe';

type StockCarrier = Pick<Item, 'stockLots' | 'stockMoves'>;

export interface ConsumePlanItem {
  lotId: ID;
  qty: number;
}

export interface ConsumePlan {
  plan: ConsumePlanItem[];
  shortage: number;
}

export interface StockMoveMeta {
  date: string;
  reason: StockReason;
  refId?: ID;
  note?: string;
}

export interface MissingIngredient {
  itemId: ID;
  need: number;
  have: number;
  shortage: number;
}

export interface RecipeCoverage {
  total: number;
  have: number;
  /** 庫存足夠的非 pantry 食材比例（0~1；無非 pantry 食材時為 0） */
  ratio: number;
  missing: MissingIngredient[];
  expiringCount: number;
  expiringItemIds: ID[];
}

export const STOCK_REASON_LABEL: Record<StockReason, string> = {
  buy: '新買',
  existing: '盤點',
  cook: '出餐',
  use: '使用',
  discard: '丟棄',
  adjust: '修正',
};

/** 四捨五入避免浮點誤差（最多保留 3 位小數） */
export function roundQty(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 1000) / 1000;
}

/** 取得今天的 YYYY-MM-DD 字串 */
export function localTodayStr(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** 計算兩個 YYYY-MM-DD 日期之間的天數差（target - base） */
export function daysBetween(targetDate: string, baseDate: string): number {
  const [ty, tm, td] = targetDate.split('-').map(Number);
  const [by, bm, bd] = baseDate.split('-').map(Number);
  if (!ty || !tm || !td || !by || !bm || !bd) return Number.NaN;
  const tUtc = Date.UTC(ty, tm - 1, td);
  const bUtc = Date.UTC(by, bm - 1, bd);
  return Math.round((tUtc - bUtc) / 86_400_000);
}

/** 依 FIFO 排序：有到期日者到期日早的先 → 無到期日者排後 → 再依 boughtAt 早的先 */
export function sortLotsFifo(lots: StockLot[]): StockLot[] {
  return [...lots].sort((a, b) => {
    const aHasExp = Boolean(a.expiresAt);
    const bHasExp = Boolean(b.expiresAt);
    if (aHasExp && bHasExp) {
      const cmp = a.expiresAt!.localeCompare(b.expiresAt!);
      if (cmp !== 0) return cmp;
    } else if (aHasExp !== bHasExp) {
      return aHasExp ? -1 : 1;
    }
    const boughtCmp = a.boughtAt.localeCompare(b.boughtAt);
    if (boughtCmp !== 0) return boughtCmp;
    return a.id.localeCompare(b.id);
  });
}

/** 未用完批次的總剩餘量 */
export function stockOf(item: Pick<Item, 'stockLots'> | undefined | null): number {
  if (!item?.stockLots || item.stockLots.length === 0) return 0;
  let total = 0;
  for (const lot of item.stockLots) {
    if (Number.isFinite(lot.qty) && lot.qty > 0) total += lot.qty;
  }
  return roundQty(total);
}

/** 依 FIFO 規劃從各批次扣量的分配，並回傳不足量 */
export function planConsume(item: Pick<Item, 'stockLots'> | undefined | null, qty: number): ConsumePlan {
  const target = roundQty(Math.max(0, qty));
  if (target <= 0) return { plan: [], shortage: 0 };

  const activeLots = sortLotsFifo((item?.stockLots ?? []).filter((l) => l.qty > 0));
  const plan: ConsumePlanItem[] = [];
  let remaining = target;

  for (const lot of activeLots) {
    if (remaining <= 0) break;
    const take = roundQty(Math.min(lot.qty, remaining));
    if (take > 0) {
      plan.push({ lotId: lot.id, qty: take });
      remaining = roundQty(remaining - take);
    }
  }

  return {
    plan,
    shortage: remaining > 0 ? remaining : 0,
  };
}

/** 套用扣量計畫，回傳新的 stockLots / stockMoves（不可變更新） */
export function applyConsume(
  item: StockCarrier,
  plan: ConsumePlanItem[],
  meta: StockMoveMeta,
): { stockLots: StockLot[]; stockMoves: StockMove[] } {
  const nextLots = (item.stockLots ?? []).map((l) => ({ ...l }));
  const nextMoves = [...(item.stockMoves ?? [])];

  for (const p of plan) {
    const qty = roundQty(p.qty);
    if (qty <= 0) continue;
    const lot = nextLots.find((l) => l.id === p.lotId);
    if (!lot) continue;
    const actual = roundQty(Math.min(lot.qty, qty));
    if (actual <= 0) continue;
    lot.qty = roundQty(Math.max(0, lot.qty - actual));
    nextMoves.push({
      id: newId(),
      date: meta.date,
      lotId: lot.id,
      delta: -actual,
      reason: meta.reason,
      ...(meta.refId ? { refId: meta.refId } : {}),
      ...(meta.note ? { note: meta.note } : {}),
    });
  }

  return { stockLots: nextLots, stockMoves: nextMoves };
}

/** 新增一個庫存批次並記錄入庫異動，回傳新的 stockLots / stockMoves（不可變更新） */
export function addLot(
  item: StockCarrier,
  lotInput: Omit<StockLot, 'id'> & { id?: ID },
  meta: StockMoveMeta,
): { stockLots: StockLot[]; stockMoves: StockMove[] } {
  const qty = roundQty(Math.max(0, lotInput.qty));
  const initialQty = roundQty(Math.max(qty, lotInput.initialQty));
  const lot: StockLot = {
    ...lotInput,
    id: lotInput.id ?? newId(),
    qty,
    initialQty,
  };
  const nextLots = [...(item.stockLots ?? []), lot];
  const nextMoves = [...(item.stockMoves ?? [])];
  if (qty > 0) {
    nextMoves.push({
      id: newId(),
      date: meta.date,
      lotId: lot.id,
      delta: qty,
      reason: meta.reason,
      ...(meta.refId ? { refId: meta.refId } : {}),
      ...(meta.note ? { note: meta.note } : {}),
    });
  }
  return { stockLots: nextLots, stockMoves: nextMoves };
}

/** 修正單一批次的剩餘量並記錄差異異動，回傳新的 stockLots / stockMoves（不可變更新） */
export function adjustLot(
  item: StockCarrier,
  lotId: ID,
  newQty: number,
  meta: StockMoveMeta,
): { stockLots: StockLot[]; stockMoves: StockMove[] } {
  const safeQty = roundQty(Math.max(0, newQty));
  const nextLots = (item.stockLots ?? []).map((l) => ({ ...l }));
  const nextMoves = [...(item.stockMoves ?? [])];

  const lot = nextLots.find((l) => l.id === lotId);
  if (!lot) return { stockLots: nextLots, stockMoves: nextMoves };

  const delta = roundQty(safeQty - lot.qty);
  lot.qty = safeQty;
  if (delta !== 0) {
    nextMoves.push({
      id: newId(),
      date: meta.date,
      lotId: lot.id,
      delta,
      reason: meta.reason,
      ...(meta.refId ? { refId: meta.refId } : {}),
      ...(meta.note ? { note: meta.note } : {}),
    });
  }
  return { stockLots: nextLots, stockMoves: nextMoves };
}

/** 更新單一批次的到期日（不可變更新） */
export function updateLotExpiry(
  item: Pick<Item, 'stockLots'>,
  lotId: ID,
  expiresAt?: string,
): StockLot[] {
  const trimmed = expiresAt?.trim() || undefined;
  return (item.stockLots ?? []).map((l) => {
    if (l.id !== lotId) return l;
    const { expiresAt: _old, ...rest } = l;
    return trimmed ? { ...rest, expiresAt: trimmed } : rest;
  });
}

/** 判斷單一批次的到期狀態：expired（已過期）/ soon（days 天內到期）/ ok */
export function lotExpiryStatus(
  lot: Pick<StockLot, 'qty' | 'expiresAt'>,
  days = 3,
  today = localTodayStr(),
): 'expired' | 'soon' | 'ok' {
  if (lot.qty <= 0 || !lot.expiresAt) return 'ok';
  const diff = daysBetween(lot.expiresAt, today);
  if (Number.isNaN(diff)) return 'ok';
  if (diff < 0) return 'expired';
  if (diff <= days) return 'soon';
  return 'ok';
}

/** 取得未用完且在 days 天內即將到期（含今天、不含已過期）的批次 */
export function expiringSoon(
  item: Pick<Item, 'stockLots'> | undefined | null,
  days = 3,
  today = localTodayStr(),
): StockLot[] {
  if (!item?.stockLots) return [];
  return sortLotsFifo(
    item.stockLots.filter((l) => lotExpiryStatus(l, days, today) === 'soon'),
  );
}

/** 取得未用完且已過期的批次 */
export function expiredLots(
  item: Pick<Item, 'stockLots'> | undefined | null,
  today = localTodayStr(),
): StockLot[] {
  if (!item?.stockLots) return [];
  return sortLotsFifo(
    item.stockLots.filter((l) => lotExpiryStatus(l, 0, today) === 'expired'),
  );
}

/** 計算採買項目入庫數量：有選用包裝時 packsNeeded × size，否則 qty */
export function buyInQty(
  check: Pick<TripCheck, 'qty' | 'packId'>,
  item: Pick<Item, 'pack' | 'packs' | 'defaultPackId'> | undefined | null,
): number {
  const pack = selectedPackOf(item, check.packId);
  if (pack) {
    return roundQty(packsNeeded(check.qty, pack) * pack.size);
  }
  return roundQty(Math.max(0, check.qty));
}

/**
 * 計算食譜的冰箱庫存覆蓋率（只計非 pantry 食材）。
 * 同一食材若在食譜中出現多次會合併計算。
 */
export function recipeCoverage(
  loadout: Pick<Loadout, 'entries' | 'recipe'>,
  servings: number,
  itemMap: Map<string, Item>,
  days = 3,
  today = localTodayStr(),
): RecipeCoverage {
  const scaled = scaleEntries(loadout, servings).filter((e) => !e.pantry);
  const needMap = new Map<ID, number>();
  for (const e of scaled) {
    needMap.set(e.itemId, roundQty((needMap.get(e.itemId) ?? 0) + e.qty));
  }

  let total = 0;
  let have = 0;
  const missing: MissingIngredient[] = [];
  const expiringItemIds: ID[] = [];

  for (const [itemId, need] of needMap.entries()) {
    total += 1;
    const item = itemMap.get(itemId);
    const stock = stockOf(item);
    if (stock + 1e-9 >= need) {
      have += 1;
    } else {
      missing.push({
        itemId,
        need,
        have: stock,
        shortage: roundQty(need - stock),
      });
    }
    if (expiringSoon(item, days, today).length > 0) {
      expiringItemIds.push(itemId);
    }
  }

  return {
    total,
    have,
    ratio: total > 0 ? have / total : 0,
    missing,
    expiringCount: expiringItemIds.length,
    expiringItemIds,
  };
}
