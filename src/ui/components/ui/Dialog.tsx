import React, { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import { Button } from './Button';
import { useRegisterModalOpen } from './ModalContext';

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  maxWidth?: string;
}

export function Dialog({
  open,
  onClose,
  title,
  children,
  maxWidth = '560px',
}: DialogProps): React.ReactElement {
  useRegisterModalOpen(open);
  const ref = useRef<HTMLDialogElement | null>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      previousFocus.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      if (typeof dialog.showModal === 'function') {
        dialog.showModal();
      } else {
        dialog.setAttribute('open', '');
      }
    } else if (!open && dialog.open) {
      if (typeof dialog.close === 'function') {
        dialog.close();
      } else {
        dialog.removeAttribute('open');
      }
      previousFocus.current?.focus();
    }
  }, [open]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      onClose();
      previousFocus.current?.focus();
    };
    dialog.addEventListener('close', handleClose);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || !dialog.open) return;
      const openDialogs = Array.from(document.querySelectorAll('dialog[open]'));
      if (openDialogs[openDialogs.length - 1] !== dialog) return;
      e.preventDefault();
      if (typeof dialog.close === 'function') {
        dialog.close();
      } else {
        dialog.removeAttribute('open');
        handleClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    // Fallback light dismiss when closedby="any" is unavailable
    let cleanupFallback: (() => void) | undefined;
    if (typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const isOutside = (e: PointerEvent) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      const onDown = (e: PointerEvent) => {
        pressedOutside = isOutside(e);
      };
      const onUp = (e: PointerEvent) => {
        if (pressedOutside && isOutside(e) && dialog.open) {
          if (typeof dialog.close === 'function') {
            dialog.close();
          } else {
            dialog.removeAttribute('open');
            dialog.dispatchEvent(new Event('close'));
          }
        }
        pressedOutside = false;
      };
      dialog.addEventListener('pointerdown', onDown);
      dialog.addEventListener('pointerup', onUp);
      cleanupFallback = () => {
        dialog.removeEventListener('pointerdown', onDown);
        dialog.removeEventListener('pointerup', onUp);
      };
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
      window.removeEventListener('keydown', handleKeyDown);
      cleanupFallback?.();
    };
  }, [onClose]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, string>)}
      style={{ width: `min(94vw, ${maxWidth})`, margin: 'auto' }}
    >
      {open ? (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            maxHeight: '88dvh',
            backgroundColor: 'var(--surface-elevated)',
            color: 'var(--text-primary)',
          }}
        >
          <header
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '12px 16px',
              borderBottom: '1px solid var(--border-subtle)',
              gap: '8px',
            }}
          >
            <h2 id={titleId} style={{ fontSize: '1rem', fontWeight: 600, margin: 0, lineHeight: 1.2 }}>
              {title}
            </h2>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Close dialog"
              onClick={() => ref.current?.close()}
            >
              <X size={16} aria-hidden="true" />
            </Button>
          </header>
          <div className="ui-scroll" style={{ padding: '16px', overflowY: 'auto', flex: 1 }}>
            {children}
          </div>
        </div>
      ) : null}
    </dialog>
  );
}
