import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { DataProvider } from './contexts/DataContext';
import './index.css';

if (typeof window !== 'undefined') {
  const origConsoleError = console.error;
  console.error = (...args: any[]) => {
    const str = args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ');
    if (str.includes('INTERNAL ASSERTION FAILED') || str.includes('FIRESTORE (12.11.0)') || str.includes('INTERNAL UNHANDLED ERROR')) {
      console.warn('[Firestore SDK Internal Assertion]', ...args);
      return;
    }
    origConsoleError.apply(console, args);
  };

  window.addEventListener('error', (event) => {
    const msg = event.message || event.error?.message || '';
    if (msg.includes('FIRESTORE') || msg.includes('INTERNAL ASSERTION FAILED') || msg.includes('Quota limit exceeded')) {
      event.preventDefault();
      event.stopPropagation();
      return true;
    }
  }, true);

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const msg = typeof reason === 'string' ? reason : reason?.message || '';
    if (msg.includes('FIRESTORE') || msg.includes('INTERNAL ASSERTION FAILED') || msg.includes('Quota limit exceeded')) {
      event.preventDefault();
      event.stopPropagation();
    }
  }, true);
}

import { MobileSignaturePage } from './components/MobileSignaturePage';
import { extractSignatureToken } from './services/pdfSignatureService';

function Root() {
  const token = extractSignatureToken();

  // If a valid signature token is found in the route, render ONLY the isolated Electronic Signature Page.
  // Bypass DataContext, Google Staff Auth guard, Sidebar/Header/Dashboard, and full App shell.
  if (token) {
    return <MobileSignaturePage token={token} />;
  }

  // If accessed on a dedicated signature domain (e.g. sign-*.vercel.app) or signature route without token,
  // render the isolated invalid signature screen instead of exposing the NAMU staff login shell.
  if (typeof window !== 'undefined') {
    const hostname = window.location.hostname || '';
    const pathname = window.location.pathname || '';
    if (
      (hostname.includes('sign-') && hostname.includes('vercel.app')) ||
      pathname.startsWith('/s/') ||
      pathname === '/s' ||
      pathname.startsWith('/sign/') ||
      pathname === '/sign'
    ) {
      return <MobileSignaturePage token="" />;
    }
  }

  // All other NAMU internal routes require full Google Staff Auth and DataContext protection.
  return (
    <ErrorBoundary>
      <DataProvider>
        <App />
      </DataProvider>
    </ErrorBoundary>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
