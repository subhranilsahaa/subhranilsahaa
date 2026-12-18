import React from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { Button } from './Button';

export interface ToastItem {
  id: string;
  kind: 'success' | 'error' | 'info';
  message: string;
  action?: {
    label: string;
    onClick: () => void;
  };
}

export function ToastRegion({
  toasts,
  onDismiss,
  onDismissAll,
  isMobile,
}: {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
  onDismissAll?: () => void;
  isMobile: boolean;
}): React.ReactElement {
  return (
    <>
      <div aria-live="polite" className="visually-hidden">
        {toasts.filter((t) => t.kind !== 'error').map((t) => t.message).join('. ')}
      </div>
      <div aria-live="assertive" className="visually-hidden">
        {toasts.filter((t) => t.kind === 'error').map((t) => t.message).join('. ')}
      </div>
      <div
        data-testid="toast-region"
        style={{
          position: 'fixed',
          right: isMobile ? '12px' : '16px',
          left: isMobile ? '12px' : 'auto',
          bottom: isMobile
            ? 'var(--mobile-bottom-offset, calc(72px + env(safe-area-inset-bottom, 0px)))'
            : '36px',
          zIndex: 80,
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
          maxWidth: isMobile ? 'none' : '400px',
          pointerEvents: 'none',
        }}
      >
        {toasts.length > 1 && onDismissAll ? (
          <div style={{ display: 'flex', justifyContent: 'flex-end', pointerEvents: 'auto' }}>
            <Button variant="secondary" size="sm" onClick={onDismissAll}>
              Dismiss all ({toasts.length})
            </Button>
          </div>
        ) : null}
        {toasts.map((t) => (
          <div
            key={t.id}
            role={t.kind === 'error' ? 'alert' : 'status'}
            style={{
              pointerEvents: 'auto',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: '10px 12px',
              borderRadius: 'var(--radius-panel)',
              backgroundColor: 'var(--surface-elevated)',
              border: `1px solid ${
                t.kind === 'error'
                  ? 'var(--status-destructive)'
                  : t.kind === 'success'
                    ? 'var(--status-success)'
                    : 'var(--border-strong)'
              }`,
              boxShadow: 'var(--shadow-overlay)',
              fontSize: 'var(--text-md, 0.8125rem)',
            }}
          >
            {t.kind === 'error' ? (
              <AlertCircle size={16} color="var(--status-destructive)" aria-hidden="true" />
            ) : t.kind === 'success' ? (
              <CheckCircle2 size={16} color="var(--status-success)" aria-hidden="true" />
            ) : (
              <Info size={16} color="var(--accent-bright)" aria-hidden="true" />
            )}
            <span style={{ flex: 1 }}>{t.message}</span>
            {t.action ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  t.action?.onClick();
                  onDismiss(t.id);
                }}
              >
                {t.action.label}
              </Button>
            ) : null}
            <Button
              variant="ghost"
              size="icon"
              aria-label="Dismiss notification"
              onClick={() => onDismiss(t.id)}
            >
              <X size={14} aria-hidden="true" />
            </Button>
          </div>
        ))}
      </div>
    </>
  );
}
