import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useRegisterModalOpen } from './ModalContext';

export interface MenuItemDef {
  id: string;
  label: string;
  icon?: React.ReactNode;
  shortcut?: string;
  disabled?: boolean;
  disabledReason?: string;
  destructive?: boolean;
  onSelect: () => void;
}

export interface MenuProps {
  open: boolean;
  onClose: () => void;
  anchorPoint?: { x: number; y: number } | null;
  anchorEl?: HTMLElement | null;
  items: MenuItemDef[];
  ariaLabel?: string;
}

export function Menu({
  open,
  onClose,
  anchorPoint,
  anchorEl,
  items,
  ariaLabel = 'Context menu',
}: MenuProps): React.ReactElement | null {
  useRegisterModalOpen(open);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<{ left: number; top: number }>({ left: 0, top: 0 });
  const menuKey = `${String(open)}-${anchorPoint?.x ?? 0}-${anchorPoint?.y ?? 0}-${items.length}`;
  const [activeOverride, setActiveOverride] = useState<{ key: string; index: number } | null>(null);
  const firstEnabled = Math.max(
    0,
    items.findIndex((it) => !it.disabled)
  );
  const activeIndex =
    activeOverride && activeOverride.key === menuKey ? activeOverride.index : firstEnabled;
  const setActiveIndex = (index: number) => setActiveOverride({ key: menuKey, index });

  useLayoutEffect(() => {
    if (!open || !menuRef.current) return;
    const rect = menuRef.current.getBoundingClientRect();
    let x = anchorPoint?.x ?? 16;
    let y = anchorPoint?.y ?? 16;
    if (!anchorPoint && anchorEl) {
      const ar = anchorEl.getBoundingClientRect();
      x = ar.left;
      y = ar.bottom + 4;
    }
    const maxX = Math.max(8, window.innerWidth - rect.width - 8);
    const maxY = Math.max(8, window.innerHeight - rect.height - 8);
    setCoords({
      left: Math.max(8, Math.min(maxX, x)),
      top: Math.max(8, Math.min(maxY, y)),
    });
  }, [open, anchorPoint, anchorEl, items.length]);

  useEffect(() => {
    if (!open) return;

    const onDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open, onClose, items]);

  useEffect(() => {
    if (!open || !menuRef.current) return;
    const btns = menuRef.current.querySelectorAll<HTMLButtonElement>('[role="menuitem"]');
    btns[activeIndex]?.focus();
  }, [open, activeIndex]);

  if (!open) return null;

  const moveFocus = (dir: 1 | -1) => {
    if (items.length === 0) return;
    let idx = activeIndex;
    for (let i = 0; i < items.length; i++) {
      idx = (idx + dir + items.length) % items.length;
      if (!items[idx]?.disabled) {
        setActiveIndex(idx);
        return;
      }
    }
  };

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label={ariaLabel}
      onKeyDown={(e) => {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          moveFocus(1);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          moveFocus(-1);
        } else if (e.key === 'Home') {
          e.preventDefault();
          const first = items.findIndex((it) => !it.disabled);
          if (first >= 0) setActiveIndex(first);
        } else if (e.key === 'End') {
          e.preventDefault();
          for (let i = items.length - 1; i >= 0; i--) {
            if (!items[i]?.disabled) {
              setActiveIndex(i);
              break;
            }
          }
        }
      }}
      style={{
        position: 'fixed',
        left: `${coords.left}px`,
        top: `${coords.top}px`,
        zIndex: 90,
        minWidth: '188px',
        maxWidth: '280px',
        maxHeight: 'min(75dvh, 420px)',
        overflowY: 'auto',
        backgroundColor: 'var(--surface-elevated)',
        border: '1px solid var(--border-strong)',
        borderRadius: 'var(--radius-overlay)',
        boxShadow: 'var(--shadow-overlay)',
        padding: '6px',
        display: 'flex',
        flexDirection: 'column',
        gap: '2px',
      }}
    >
      {items.map((item, idx) => (
        <button
          key={item.id}
          type="button"
          role="menuitem"
          disabled={item.disabled}
          title={item.disabled ? item.disabledReason : item.label}
          tabIndex={activeIndex === idx ? 0 : -1}
          onClick={() => {
            if (item.disabled) return;
            item.onSelect();
            onClose();
          }}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            minHeight: 'max(32px, var(--target-size))',
            padding: '6px 10px',
            borderRadius: 'var(--radius-control)',
            border: 'none',
            backgroundColor: activeIndex === idx ? 'var(--surface-hover)' : 'transparent',
            color: item.destructive ? 'var(--status-destructive)' : 'var(--text-primary)',
            opacity: item.disabled ? 0.45 : 1,
            cursor: item.disabled ? 'not-allowed' : 'pointer',
            fontSize: '0.8125rem',
            textAlign: 'left',
            width: '100%',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
            {item.icon}
            <span>{item.label}</span>
          </span>
          {item.shortcut ? (
            <span style={{ fontSize: '0.6875rem', fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
              {item.shortcut}
            </span>
          ) : null}
        </button>
      ))}
    </div>
  );
}
