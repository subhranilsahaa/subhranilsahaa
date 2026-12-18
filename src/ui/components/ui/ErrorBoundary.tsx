import React from 'react';
import { AlertTriangle, Copy, RefreshCw, Save } from 'lucide-react';
import { dispatch, type Project } from '@api';
import { Button } from './Button';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  projectSnapshot?: Project;
}

interface ErrorBoundaryState {
  error: Error | null;
  copied: boolean;
  saved: boolean;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { error: null, copied: false, saved: false };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { error };
  }

  override componentDidCatch(_error: Error): void {
    // Error is rendered in recovery UI cleanly without exposing noisy console dumps
  }

  override render(): React.ReactNode {
    if (!this.state.error) {
      return this.props.children;
    }
    const { error, copied, saved } = this.state;

    return (
      <main
        role="alert"
        data-testid="ui-error-boundary"
        style={{
          minHeight: '100dvh',
          display: 'grid',
          placeItems: 'center',
          backgroundColor: 'var(--surface-base)',
          color: 'var(--text-primary)',
          padding: '24px',
        }}
      >
        <div
          style={{
            maxWidth: '520px',
            width: '100%',
            padding: '24px',
            borderRadius: 'var(--radius-overlay)',
            backgroundColor: 'var(--surface-raised)',
            border: '1px solid var(--status-destructive)',
            boxShadow: 'var(--shadow-overlay)',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <AlertTriangle size={22} color="var(--status-destructive)" aria-hidden="true" />
            <h1 style={{ margin: 0, fontSize: '1.125rem', fontWeight: 700 }}>Something went wrong</h1>
          </div>
          <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
            An unexpected interface error occurred. Your local media and project state are safe in browser storage.
          </p>
          <pre
            style={{
              margin: 0,
              padding: '10px',
              borderRadius: 'var(--radius-control)',
              backgroundColor: 'var(--surface-sunken)',
              border: '1px solid var(--border-subtle)',
              fontSize: '0.75rem',
              overflowX: 'auto',
              maxHeight: '140px',
            }}
          >
            {error.message || 'Unknown error'}
          </pre>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            <Button variant="primary" onClick={() => window.location.reload()}>
              <RefreshCw size={14} aria-hidden="true" /> Reload
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                void dispatch({ id: 'saveProject' }).then((r) => {
                  if (r.ok) this.setState({ saved: true });
                });
              }}
            >
              <Save size={14} aria-hidden="true" /> {saved ? 'Backup Saved Locally' : 'Save Project Backup'}
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                const payload = JSON.stringify(
                  {
                    message: error.message,
                    stack: error.stack,
                    project: this.props.projectSnapshot ?? null,
                  },
                  null,
                  2
                );
                void navigator.clipboard?.writeText(payload).then(() => this.setState({ copied: true }));
              }}
            >
              <Copy size={14} aria-hidden="true" /> {copied ? 'Copied Details' : 'Copy Error Details'}
            </Button>
          </div>
        </div>
      </main>
    );
  }
}
