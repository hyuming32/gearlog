import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/db';
import { tripsRepo } from '@/db/repo';
import { useDomain } from '@/app/DomainContext';
import { ALL_DOMAINS } from '@/domains';
import { isShopping } from '@/lib/domainKind';

/** 4 紀錄與覆盤：冗餘裝備、缺漏筆記、現場照片 */
export function LogsPage() {
  const { current, domainById } = useDomain();
  const rawTrips =
    useLiveQuery(
      () =>
        db.trips
          .orderBy('updatedAt')
          .reverse()
          .filter((t) => !t.deleted && (current === ALL_DOMAINS || t.domain === current))
          .toArray(),
      [current],
    ) ?? [];
  // 「全部」模式下排除採買類領域的紀錄
  const trips = useMemo(
    () => (current === ALL_DOMAINS ? rawTrips.filter((t) => !isShopping(domainById(t.domain))) : rawTrips),
    [rawTrips, current, domainById],
  );
  const [openId, setOpenId] = useState<string>();
  const trip = trips.find((t) => t.id === openId);
  const items = useLiveQuery(() => (trip ? db.items.bulkGet(trip.checks.map((c) => c.itemId)) : []), [trip]) ?? [];
  const itemMap = useMemo(() => new Map(items.filter(Boolean).map((i) => [i!.id, i!])), [items]);
  const [note, setNote] = useState('');

  if (!trip) {
    return (
      <div className="card">
        <strong>出勤紀錄</strong>
        {trips.length === 0 && <p className="muted">完成一次出勤後會出現在這裡。</p>}
        <ul className="list">
          {trips.map((t) => (
            <li key={t.id} onClick={() => setOpenId(t.id)} style={{ cursor: 'pointer' }}>
              <span>{domainById(t.domain)?.icon}</span>
              <span style={{ flex: 1 }}>{t.name}</span>
              <span className="muted">{t.startDate}</span>
              <span className="chip">{t.phase === 'done' ? '已完成' : '進行中'}</span>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  const toggleRedundant = (itemId: string) => {
    const s = new Set(trip.review.redundantItemIds);
    if (s.has(itemId)) s.delete(itemId); else s.add(itemId);
    tripsRepo.update(trip.id, { review: { ...trip.review, redundantItemIds: [...s] } });
  };
  const addMissing = () => {
    if (!note.trim()) return;
    tripsRepo.update(trip.id, { review: { ...trip.review, missingNotes: [...trip.review.missingNotes, note.trim()] } });
    setNote('');
  };

  return (
    <>
      <button onClick={() => setOpenId(undefined)} style={{ marginBottom: 12 }}>← 返回</button>
      <div className="card">
        <strong>{trip.name}</strong>
        <div className="muted">{trip.startDate} {trip.location}</div>
      </div>
      <div className="card">
        <strong>冗餘裝備</strong>
        <p className="muted">勾選這次帶了但沒用到的裝備，下次組合包可以考慮拿掉。</p>
        <ul className="list">
          {trip.checks.map((c) => (
            <li key={c.itemId}>
              <input type="checkbox" checked={trip.review.redundantItemIds.includes(c.itemId)} onChange={() => toggleRedundant(c.itemId)} />
              <span>{itemMap.get(c.itemId)?.name ?? '（已刪除）'}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="card">
        <strong>缺漏筆記</strong>
        <ul>{trip.review.missingNotes.map((n, i) => <li key={i}>{n}</li>)}</ul>
        <div className="row">
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="例如：少帶延長線" style={{ flex: 1 }} />
          <button onClick={addMissing}>加入</button>
        </div>
      </div>
      <div className="card">
        <strong>現場照片</strong>
        <p className="muted">TODO：上傳照片（同裝備照片流程：原圖存本機、縮圖同步到 logs/{'{id}'}_名稱/）。</p>
      </div>
      {/* TODO: 一鍵把冗餘/缺漏套用回組合包範本 */}
    </>
  );
}
