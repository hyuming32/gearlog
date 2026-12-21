import { createHashRouter, Navigate } from 'react-router-dom';
import { Layout } from './Layout';
import { WelcomePage } from '@/features/onboarding/WelcomePage';
import { LockerPage } from '@/features/locker/LockerPage';
import { UnitsPage } from '@/features/locker/UnitsPage';
import { ItemDetailPage } from '@/features/locker/ItemDetailPage';
import { LoadoutsPage } from '@/features/loadouts/LoadoutsPage';
import { ChecklistPage } from '@/features/checklist/ChecklistPage';
import { StockPage } from '@/features/stock/StockPage';
import { LogsPage } from '@/features/logs/LogsPage';
import { SettingsPage } from '@/features/settings/SettingsPage';
import { NewDomainPage } from '@/features/settings/domains/NewDomainPage';
import { EditDomainPage } from '@/features/settings/domains/EditDomainPage';

// 用 hash 路由：部署到 GitHub Pages 等靜態主機不需另外設定 rewrite
export const router = createHashRouter([
  {
    path: '/',
    element: <Layout />,
    children: [
      { index: true, element: <Navigate to="/locker" replace /> },
      { path: 'welcome', element: <WelcomePage /> },
      { path: 'locker', element: <LockerPage /> },
      { path: 'locker/units', element: <UnitsPage /> },
      { path: 'locker/item/:id', element: <ItemDetailPage /> },
      { path: 'loadouts', element: <LoadoutsPage /> },
      { path: 'checklist', element: <ChecklistPage /> },
      { path: 'checklist/:tripId', element: <ChecklistPage /> },
      { path: 'stock', element: <StockPage /> },
      { path: 'logs', element: <LogsPage /> },
      { path: 'settings', element: <SettingsPage /> },
      { path: 'settings/domains/new', element: <NewDomainPage /> },
      { path: 'settings/domains/:id', element: <EditDomainPage /> },
    ],
  },
]);
