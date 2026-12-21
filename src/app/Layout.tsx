import { useLiveQuery } from 'dexie-react-hooks';
import { Navigate, NavLink, Outlet, useLocation } from 'react-router-dom';
import { db } from '@/db/db';
import { DomainSwitcher } from '@/components/DomainSwitcher';
import { SyncIndicator } from '@/components/SyncIndicator';
import { useDomain } from './DomainContext';
import { ALL_DOMAINS } from '@/domains';
import { isShopping, labelsFor } from '@/lib/domainKind';

export function Layout() {
  const location = useLocation();
  const isWelcome = location.pathname === '/welcome';
  const domainCount = useLiveQuery(() => db.domains.filter((d) => !d.deleted).count(), []);
  const { current, domainById } = useDomain();
  // 切到採買類領域（食材採購）時，分頁名稱改成 食材庫 / 食譜 / 採買 / 冰箱 / 紀錄
  const currentDomain = current === ALL_DOMAINS ? undefined : domainById(current);
  const L = labelsFor(currentDomain);
  const tabs = [
    { to: '/locker', label: L.locker, icon: L.lockerIcon },
    { to: '/loadouts', label: L.loadout, icon: L.loadoutIcon },
    { to: '/checklist', label: L.checklist, icon: L.checklistIcon },
    ...(isShopping(currentDomain) ? [{ to: '/stock', label: '冰箱', icon: '🧊' }] : []),
    { to: '/logs', label: L.logs, icon: '📝' },
    { to: '/settings', label: '設定', icon: '⚙️' },
  ];

  if (domainCount === 0 && !isWelcome) {
    return <Navigate to="/welcome" replace />;
  }

  return (
    <div className="app">
      <header className="topbar">
        <strong className="brand">GearLog</strong>
        {!isWelcome && <DomainSwitcher />}
        <SyncIndicator />
      </header>
      <main className="content">
        <Outlet />
      </main>
      {!isWelcome && (
        <nav className="tabbar">
          {tabs.map((t) => (
            <NavLink key={t.to} to={t.to} className={({ isActive }) => (isActive ? 'tab active' : 'tab')}>
              <span aria-hidden>{t.icon}</span>
              <span>{t.label}</span>
            </NavLink>
          ))}
        </nav>
      )}
    </div>
  );
}
