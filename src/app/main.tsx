import React, { Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { ApiProvider } from '@api';

// Default to the real UI; only explicit VITE_UI=placeholder loads the placeholder harness.
const usePlaceholder = import.meta.env.VITE_UI === 'placeholder';

const EditorUI = lazy(() =>
  usePlaceholder
    ? import('../ui-placeholder/index.tsx')
    : import('../ui/index.tsx')
);

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    (window as unknown as { __frameInstallPrompt?: Event }).__frameInstallPrompt = event;
    window.dispatchEvent(new CustomEvent('frame:install-available'));
  });
}

if (
  import.meta.env.PROD &&
  typeof navigator !== 'undefined' &&
  'serviceWorker' in navigator
) {
  window.addEventListener('load', () => {
    const swUrl = `${import.meta.env.BASE_URL}sw.js`;
    void navigator.serviceWorker
      .register(swUrl)
      .then((reg) => {
        if (reg.waiting) {
          window.dispatchEvent(new CustomEvent('frame:sw-waiting', { detail: reg }));
        }
        reg.addEventListener('updatefound', () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              window.dispatchEvent(new CustomEvent('frame:sw-waiting', { detail: reg }));
            }
          });
        });
      })
      .catch(() => {});

    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!reloading && (window as unknown as { __frameSwReloading?: boolean }).__frameSwReloading) {
        reloading = true;
        window.location.reload();
      }
    });
  });
}

function BrandedLoadingFallback(): React.ReactElement {
  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        minHeight: '100dvh',
        display: 'grid',
        placeItems: 'center',
        backgroundColor: '#0d1016',
        color: '#f1f5f9',
        fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
        padding: '24px',
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px', textAlign: 'center' }}>
        <div
          style={{
            width: '40px',
            height: '40px',
            borderRadius: '10px',
            border: '2px solid #2563eb',
            display: 'grid',
            placeItems: 'center',
            color: '#60a5fa',
            fontWeight: 700,
          }}
        >
          F
        </div>
        <div style={{ fontSize: '15px', fontWeight: 600 }}>Frame Media Editor</div>
        <div style={{ fontSize: '12px', color: '#94a3b8' }}>Loading local workspace…</div>
      </div>
    </div>
  );
}

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <React.StrictMode>
      <ApiProvider>
        <Suspense fallback={<BrandedLoadingFallback />}>
          <EditorUI />
        </Suspense>
      </ApiProvider>
    </React.StrictMode>
  );
}
