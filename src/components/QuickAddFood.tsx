import { useState } from 'react';
import { db } from '@/db/db';
import { domainsRepo, itemsRepo } from '@/db/repo';
import type { DomainConfig, Item } from '@/db/types';

/** 直接打字新增食材：同名的已有食材就直接用，沒有就建一筆新的到食材庫 */
export function QuickAddFood({ domain, onAdd }: { domain: DomainConfig; onAdd: (item: Item) => void | Promise<void> }) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [busy, setBusy] = useState(false);

  const add = async () => {
    const n = name.trim();
    if (!n) return;
    setBusy(true);
    try {
      const existing = await db.items
        .where('domains')
        .equals(domain.id)
        .filter((i) => !i.deleted && i.name.trim() === n)
        .first();
      const item =
        existing ??
        (await itemsRepo.add({
          name: n,
          domains: [domain.id],
          category: { [domain.id]: category || '其他' },
          priority: { [domain.id]: 'normal' },
          quantity: 1,
          status: 'ok',
          fields: {},
          photoIds: [],
        }));
      if (!existing && !category && !domain.categories.includes('其他')) {
        await domainsRepo.update(domain.id, { categories: [...domain.categories, '其他'] });
      }
      await onAdd(item);
      setName('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="row">
      <input
        style={{ flex: 2, minWidth: 120 }}
        placeholder="直接輸入食材名稱，例如 雞腿排"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) add();
        }}
      />
      <select style={{ flex: 1 }} value={category} onChange={(e) => setCategory(e.target.value)}>
        <option value="">分類（預設其他）</option>
        {domain.categories.map((c) => <option key={c}>{c}</option>)}
      </select>
      <button type="button" className="primary" disabled={busy || !name.trim()} onClick={add}>＋ 加入</button>
    </div>
  );
}
