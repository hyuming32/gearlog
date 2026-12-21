import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/db';
import type { DomainConfig } from '@/db/types';
import { ALL_DOMAINS, type DomainFilter } from '@/domains';

interface Ctx {
  current: DomainFilter;
  setCurrent: (d: DomainFilter) => void;
  domains: DomainConfig[];
  domainById: (id: string) => DomainConfig | undefined;
}

const DomainContext = createContext<Ctx | null>(null);
// 只存「上次選的領域」這種 UI 偏好；資料一律在 IndexedDB
const PREF_KEY = 'gearlog.currentDomain';

export function DomainProvider({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<DomainFilter>(() => localStorage.getItem(PREF_KEY) ?? ALL_DOMAINS);
  const domains = useLiveQuery(() => db.domains.orderBy('order').filter((d) => d.enabled && !d.deleted).toArray(), []) ?? [];

  useEffect(() => {
    localStorage.setItem(PREF_KEY, current);
  }, [current]);

  return (
    <DomainContext.Provider value={{ current, setCurrent, domains, domainById: (id) => domains.find((d) => d.id === id) }}>
      {children}
    </DomainContext.Provider>
  );
}

export function useDomain() {
  const ctx = useContext(DomainContext);
  if (!ctx) throw new Error('useDomain must be used inside DomainProvider');
  return ctx;
}
