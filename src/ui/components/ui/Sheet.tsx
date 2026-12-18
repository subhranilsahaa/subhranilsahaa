import React, { useEffect, useId, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { Button } from './Button';
import { useRegisterModalOpen } from './ModalContext';

export type SheetSnap = 'peek' | 'half' | 'full';

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  initialSnap?: SheetSnap;
  children: React.ReactNode;
  footer?: React.ReactNode;
  allowHalf?: boolean;
}

const SNAP_VH: Record<SheetSnap, string> = {
  peek: '32dvh',
  half: '54dvh',
  full: '92dvh',
};

const SNAP_RATIO: Record<SheetSnap, number> = {
  peek: 0.32,
  half: 0.54,
  full: 0.92,
};

export function Sheet({
  open,
  onClose,
  title,
  initialSnap = 'half',
  children,
  footer,
  allowHalf = true,
}: SheetProps): React.ReactElement | null {
  useRegisterModalOpen(open);
  const [snapOverride, setSnapOverride] = useState<{ key: string; val: SheetSnap } | null>(null);
  const sheetKey = `${title}-${initialSnap}-${String(open)}`;
  const snap = snapOverride && snapOverride.key === sheetKey ? snapOverride.val : initialSnap;
  const setSnap = (val: SheetSnap) => setSnapOverride({ key: sheetKey, val });
  const titleId = useId();
  const dragStartY = useRef<number | null>(null);
  const didDragRef = useRef(false);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  const [vvHeight, setVvHeight] = useState<number | null>(null);
  const [vvKeyboardOffset, setVvKeyboardOffset] = useState(0);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    previousFocus.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!panelRef.current?.contains(document.activeElement)) {
      panelRef.current?.focus();
    }
    const prevOverflow = document.body.style.overflow;
    const prevOverscroll = document.body.style.overscrollBehavior;
    document.body.style.overflow = 'hidden';
    document.body.style.overscrollBehavior = 'contain';

    const syncViewport = () => {
      const vv = window.visualViewport;
      if (!vv) return;
      setVvHeight(Math.round(vv.height));
      setVvKeyboardOffset(Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)));
      const active = document.activeElement;
      if (
        active instanceof HTMLElement &&
        panelRef.current?.contains(active) &&
        active.matches('input, select, textarea')
      ) {
        active.scrollIntoView?.({ block: 'nearest' });
      }
    };
    const vv = window.visualViewport;
    if (vv) {
      vv.addEventListener('resize', syncViewport);
      vv.addEventListener('scroll', syncViewport);
      requestAnimationFrame(syncViewport);
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
      } else if (e.key === 'Tab' && panelRef.current) {
        const focusables = panelRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (focusables.length > 0) {
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last?.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first?.focus();
          }
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      if (vv) {
        vv.removeEventListener('resize', syncViewport);
        vv.removeEventListener('scroll', syncViewport);
      }
      document.body.style.overflow = prevOverflow;
      document.body.style.overscrollBehavior = prevOverscroll;
      setVvHeight(null);
      setVvKeyboardOffset(0);
      previousFocus.current?.focus();
    };
  }, [open]);

  if (!open) return null;

  const cycleSnap = () => {
    if (!allowHalf) {
      setSnap(snap === 'full' ? 'peek' : 'full');
      return;
    }
    setSnap(snap === 'half' ? 'full' : snap === 'full' ? 'peek' : 'half');
  };

  return (
    <div
      data-testid="mobile-sheet-backdrop"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 55,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'flex-end',
        paddingBottom: vvKeyboardOffset > 0 ? `${vvKeyboardOffset}px` : undefined,
        backgroundColor: snap === 'half' || snap === 'peek' ? 'rgba(0, 0, 0, 0.25)' : 'rgba(0, 0, 0, 0.52)',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onCloseRef.current();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-testid="mobile-sheet-panel"
        data-snap={snap}
        className="ui-sheet-panel"
        style={{
          height: vvHeight ? `${Math.round(vvHeight * SNAP_RATIO[snap])}px` : SNAP_VH[snap],
          maxHeight: vvHeight ? `${Math.round(vvHeight * 0.94)}px` : '94dvh',
          backgroundColor: 'var(--surface-elevated)',
          color: 'var(--text-primary)',
          borderTop: '1px solid var(--border-strong)',
          borderTopLeftRadius: 'var(--radius-overlay)',
          borderTopRightRadius: 'var(--radius-overlay)',
          boxShadow: 'var(--shadow-overlay)',
          display: 'flex',
          flexDirection: 'column',
          paddingBottom: footer ? 0 : 'env(safe-area-inset-bottom, 0px)',
        }}
      >
        <div
          data-testid="mobile-sheet-handle"
          onPointerDown={(e) => {
            if ((e.target as HTMLElement).closest('button[aria-label="Close sheet"]')) return;
            dragStartY.current = e.clientY;
            didDragRef.current = false;
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          }}
          onPointerUp={(e) => {
            if ((e.target as HTMLElement).closest('button[aria-label="Close sheet"]')) {
              dragStartY.current = null;
              return;
            }
            if (dragStartY.current === null) return;
            const dy = e.clientY - dragStartY.current;
            dragStartY.current = null;
            if (dy > 70) {
              didDragRef.current = true;
              if (snap === 'full' && allowHalf) setSnap('half');
              else if (snap === 'half') setSnap('peek');
              else onCloseRef.current();
            } else if (dy < -50) {
              didDragRef.current = true;
              if (snap === 'peek' && allowHalf) setSnap('half');
              else setSnap('full');
            }
          }}
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            padding: '0 16px 6px',
            cursor: 'grab',
            touchAction: 'none',
          }}
        >
          <button
            type="button"
            data-testid="mobile-sheet-snap-btn"
            aria-label="Change sheet height"
            onClick={() => {
              if (didDragRef.current) {
                didDragRef.current = false;
                return;
              }
              cycleSnap();
            }}
            style={{
              width: '100%',
              minHeight: '44px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'transparent',
              border: 'none',
              padding: 0,
              cursor: 'pointer',
            }}
          >
            <span
              aria-hidden="true"
              style={{
                width: '36px',
                height: '4px',
                borderRadius: '999px',
                backgroundColor: 'var(--border-strong)',
              }}
            />
          </button>
          <div
            style={{
              display: 'flex',
              width: '100%',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
            }}
          >
            <h2 id={titleId} style={{ fontSize: '1rem', fontWeight: 600, margin: 0, lineHeight: 1.2 }}>
              {title}
            </h2>
            <Button variant="ghost" size="icon" onClick={() => onCloseRef.current()} aria-label="Close sheet">
              <X size={20} aria-hidden="true" />
            </Button>
          </div>
        </div>
        <div
          className="ui-scroll"
          onFocusCapture={(e) => {
            const target = e.target;
            if (target instanceof HTMLElement && target.matches('input, select, textarea')) {
              requestAnimationFrame(() => target.scrollIntoView?.({ block: 'nearest' }));
            }
          }}
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            overscrollBehavior: 'contain',
            padding: '12px 16px 16px',
          }}
        >
          {children}
        </div>
        {footer ? (
          <div
            data-testid="mobile-sheet-footer"
            style={{
              flexShrink: 0,
              borderTop: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--surface-elevated)',
              padding: '10px 16px max(10px, env(safe-area-inset-bottom, 0px))',
            }}
          >
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  );
}
