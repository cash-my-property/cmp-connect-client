import React, { useState, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import ErrorBoundary from '../common/ErrorBoundary';
import { useApp } from '../../context/AppContext';
import AppRail from './AppRail';
import HubBar from './HubBar';
import CommandPalette from './CommandPalette';
import AskCmpDrawer from './AskCmpDrawer';
import NotificationsDrawer from './NotificationsDrawer';

import BrnComplianceBanner from './BrnComplianceBanner';
import PaymentOverdueBanner from './PaymentOverdueBanner';
import CreditShortfallBanner from './CreditShortfallBanner';
import '../../pages/wallet/billing.css';
import useTableCardLabels from '../../hooks/useTableCardLabels';

export default function AppShell({ children }) {
  const { isAuthenticated } = useApp();
  const location = useLocation();
  useTableCardLabels(); // phone: tables → one card per row (column names on each cell)
  const [isRailExpanded, setIsRailExpanded] = useState(() => {
    try {
      return localStorage.getItem('cmp_connect_rail_expanded') === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('cmp_connect_rail_expanded', String(isRailExpanded));
    } catch {
      // ignore storage errors
    }
  }, [isRailExpanded]);

  const isUploadPortal =
    location.pathname.startsWith('/cmp-connect/upload') ||
    location.pathname.startsWith('/upload/');
  if (isUploadPortal) {
    return <>{children}</>;
  }

  const isPublicAuthOrOnboarding = 
    !isAuthenticated ||
    location.pathname.startsWith('/cmp-connect') ||
    location.pathname.startsWith('/onboarding') ||
    location.pathname === '/signin' ||
    location.pathname === '/login' ||
    location.pathname === '/signup' ||
    location.pathname === '/register' ||
    location.pathname === '/apply' ||
    // Pricing / Terms ka apna brand bar hai — login ho to bhi poora page
    location.pathname === '/pricing' ||
    location.pathname === '/terms' ||
    // Stripe ke baad confirmation — apna brand band, sidebar nahi
    location.pathname === '/billing/success';

  if (isPublicAuthOrOnboarding) {
    return (
      <>
        <ErrorBoundary resetKey={location.pathname}>{children}</ErrorBoundary>
        <CommandPalette />
      </>
    );
  }

  return (
    <div className={`portal-shell ${isRailExpanded ? 'rail-expanded' : 'rail-collapsed'}`}>
      <AppRail
        isExpanded={isRailExpanded}
        onToggleExpand={() => setIsRailExpanded((prev) => !prev)}
      />
      <div className="portal-column">
        <PaymentOverdueBanner />
        <CreditShortfallBanner />
        <BrnComplianceBanner />
        <HubBar />
        <main className="portal-main" id="main-content" tabIndex={-1}>
          <ErrorBoundary resetKey={location.pathname}>{children}</ErrorBoundary>
        </main>
      </div>
      <CommandPalette />
      <AskCmpDrawer />
      <NotificationsDrawer />
    </div>
  );
}
