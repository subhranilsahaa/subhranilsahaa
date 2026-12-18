import React from 'react';
import { Button } from './Button';
import { Dialog } from './Dialog';
import { Sheet } from './Sheet';

export interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  isMobile: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  confirmVariant?: 'primary' | 'destructive';
  onConfirm: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
  cancelLabel?: string;
}

export function ConfirmDialog({
  open,
  onClose,
  isMobile,
  title,
  message,
  confirmLabel,
  confirmVariant = 'primary',
  onConfirm,
  secondaryLabel,
  onSecondary,
  cancelLabel = 'Cancel',
}: ConfirmDialogProps): React.ReactElement {
  const body = (
    <div data-testid="confirm-dialog-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-secondary)' }}>{message}</p>
      <div
        style={{
          display: 'flex',
          gap: '8px',
          justifyContent: 'flex-end',
          flexDirection: isMobile ? 'column' : 'row',
        }}
      >
        <Button
          variant={confirmVariant}
          onClick={() => {
            onConfirm();
            onClose();
          }}
        >
          {confirmLabel}
        </Button>
        {secondaryLabel && onSecondary ? (
          <Button
            variant="secondary"
            onClick={() => {
              onSecondary();
              onClose();
            }}
          >
            {secondaryLabel}
          </Button>
        ) : null}
        <Button variant="ghost" onClick={onClose}>
          {cancelLabel}
        </Button>
      </div>
    </div>
  );

  if (isMobile) {
    return (
      <Sheet open={open} onClose={onClose} title={title} initialSnap="peek">
        {body}
      </Sheet>
    );
  }
  return (
    <Dialog open={open} onClose={onClose} title={title} maxWidth="440px">
      {body}
    </Dialog>
  );
}
