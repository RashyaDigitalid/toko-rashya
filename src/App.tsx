/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { StorefrontPage } from './components/StorefrontPage';
import { AdminPage } from './components/AdminPage';

function isAdminLocation(): boolean {
  const path = window.location.pathname.replace(/\/+$/, '');
  const hash = window.location.hash;
  return path === '/admin' || hash.startsWith('#/admin');
}

export default function App() {
  const [adminMode, setAdminMode] = useState<boolean>(() => isAdminLocation());

  useEffect(() => {
    const onNav = () => setAdminMode(isAdminLocation());
    window.addEventListener('popstate', onNav);
    window.addEventListener('hashchange', onNav);
    return () => {
      window.removeEventListener('popstate', onNav);
      window.removeEventListener('hashchange', onNav);
    };
  }, []);

  const openAdmin = () => {
    window.history.pushState({}, '', '/admin');
    setAdminMode(true);
    window.scrollTo(0, 0);
  };

  const openStore = () => {
    window.history.pushState({}, '', '/');
    setAdminMode(false);
    window.scrollTo(0, 0);
  };

  return (
    <ErrorBoundary>
      {adminMode ? (
        <AdminPage onBackToStore={openStore} />
      ) : (
        <StorefrontPage onOpenAdmin={openAdmin} />
      )}
    </ErrorBoundary>
  );
}
