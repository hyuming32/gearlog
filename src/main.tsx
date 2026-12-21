import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router-dom';
import { router } from './app/routes';
import { DomainProvider } from './app/DomainContext';
import { requestPersistentStorage } from './db/db';
import { groceryTemplate, wishlistTemplate } from './domains';
import { ensureBuiltinDomain } from './domains/install';
import { syncEngine } from './sync/syncEngine';
import { startScheduler } from './sync/backupService';
import './app/styles.css';

requestPersistentStorage();
ensureBuiltinDomain(groceryTemplate).catch((e) => console.error('自動加入食材採購領域失敗', e));
ensureBuiltinDomain(wishlistTemplate).catch((e) => console.error('自動加入想買還沒買領域失敗', e));
syncEngine.start();
startScheduler();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <DomainProvider>
      <RouterProvider router={router} />
    </DomainProvider>
  </StrictMode>,
);
