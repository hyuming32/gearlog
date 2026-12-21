import type { DomainConfig, Item, Trip } from '@/db/types';
import { groupByCategory, priorityOf } from '@/lib/grouping';
import { isShopping } from '@/lib/domainKind';
import { fmtQty } from '@/features/recipes/recipe';
import { fmtPackLabel, packsNeeded, selectedPackOf, unitOf } from '@/features/recipes/pack';

const LEVEL_TEXT = { full: '滿', mid: '中', low: '低', empty: '空', unknown: '?' } as const;

/** 產生可直接貼到 LINE 的純文字清單（依分類分組，同組內依重要性→名稱排序） */
export function tripToText(trip: Trip, items: Map<string, Item>, domain?: DomainConfig): string {
  const phase = trip.phase === 'unpacking' ? 'returned' : 'packed';
  const rows = trip.checks.flatMap((c) => {
    const it = items.get(c.itemId);
    return it ? [{ c, it }] : [];
  });
  const groups = groupByCategory(
    rows,
    domain,
    (r) => r.it.category[trip.domain] || '其他',
    (r) => priorityOf(r.it, trip.domain),
    (r) => r.it.name,
  );
  const shopping = isShopping(domain);
  const header = `【${trip.name}】${trip.startDate ?? ''} ${shopping ? '採買清單' : phase === 'packed' ? '出發打包' : '回程撤收'}`;
  return [
    header,
    ...groups.flatMap((g) => [
      '',
      `▍${g.category}`,
      ...g.rows.map(({ c, it }) => {
        const mark = c[phase] ? '☑' : '☐';
        const star = !shopping && priorityOf(it, trip.domain) === 'must' ? '★' : '';
        if (shopping) {
          const pack = selectedPackOf(it, c.packId);
          if (pack) {
            const packs = packsNeeded(c.qty, pack);
            const unit = unitOf(it, trip.domain);
            const needText = unit ? `${fmtQty(c.qty)} ${unit}` : fmtQty(c.qty);
            const label = fmtPackLabel(pack, unit);
            return `${mark} ${it.name} ${packs} ${pack.unit} ${label}（需 ${needText}）`;
          }
        }
        const qty = c.qty !== 1 ? ` ×${fmtQty(c.qty)}` : '';
        const lvl = c.level && c.level !== 'unknown' ? `（${LEVEL_TEXT[c.level]}）` : '';
        return `${mark} ${star}${it.name}${qty}${lvl}`;
      }),
    ]),
  ].join('\n');
}
