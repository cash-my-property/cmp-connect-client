import React from 'react';
import { BrowserRouter } from 'react-router-dom';
import { AppProvider } from './context/AppContext';
import AppShell from './components/layout/AppShell';
import AppRoutes from './routes/AppRoutes';
import ErrorBoundary from './components/common/ErrorBoundary';
import { FeedbackHost } from './components/common/Feedback';
import RealtimeToasts from './components/layout/RealtimeToasts';
import ConnectionStatus from './components/layout/ConnectionStatus';
import KeyboardShortcuts from './components/layout/KeyboardShortcuts';

export default function App() {
  return (
    <BrowserRouter>
      <AppProvider>
        {/* Keyboard: pehle Tab par seedha page ke content par */}
        <a href="#main-content" className="skip-link">Skip to main content</a>
        <ErrorBoundary>
          <AppShell>
            <AppRoutes />
          </AppShell>
        </ErrorBoundary>
        {/* Toasts + confirm dialog (poori app), aur real-time notifications ke toasts */}
        <FeedbackHost />
        <RealtimeToasts />
        <ConnectionStatus />
        <KeyboardShortcuts />
      </AppProvider>
    </BrowserRouter>
  );
}
