import React, { useId, useRef } from 'react';

export interface TabItem<T extends string> {
  id: T;
  label: string;
}

export function Tabs<T extends string>({
  tabs,
  activeTab,
  onChange,
  ariaLabel = 'Tabs',
  children,
}: {
  tabs: Array<TabItem<T>>;
  activeTab: T;
  onChange: (next: T) => void;
  ariaLabel?: string;
  children: React.ReactNode;
}): React.ReactElement {
  const baseId = useId();
  const listRef = useRef<HTMLDivElement | null>(null);

  const focusTab = (idx: number) => {
    const next = tabs[idx];
    if (!next) return;
    onChange(next.id);
    const el = listRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[idx];
    el?.focus();
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', minHeight: 0 }}>
      <div
        ref={listRef}
        role="tablist"
        aria-label={ariaLabel}
        className="ui-scroll"
        style={{
          display: 'flex',
          gap: '4px',
          overflowX: 'auto',
          paddingBottom: '6px',
          borderBottom: '1px solid var(--border-subtle)',
        }}
      >
        {tabs.map((t, idx) => {
          const selected = t.id === activeTab;
          return (
            <button
              key={t.id}
              id={`${baseId}-tab-${t.id}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`${baseId}-panel-${t.id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => onChange(t.id)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowRight') {
                  e.preventDefault();
                  focusTab((idx + 1) % tabs.length);
                } else if (e.key === 'ArrowLeft') {
                  e.preventDefault();
                  focusTab((idx - 1 + tabs.length) % tabs.length);
                } else if (e.key === 'Home') {
                  e.preventDefault();
                  focusTab(0);
                } else if (e.key === 'End') {
                  e.preventDefault();
                  focusTab(tabs.length - 1);
                }
              }}
              style={{
                minHeight: 'var(--target-size)',
                padding: '6px 10px',
                borderRadius: 'var(--radius-control)',
                border: 'none',
                backgroundColor: selected ? 'var(--accent)' : 'transparent',
                color: selected ? 'var(--accent-fg)' : 'var(--text-secondary)',
                fontSize: '0.75rem',
                fontWeight: 600,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                flexShrink: 0,
              }}
            >
              {t.label}
            </button>
          );
        })}
      </div>
      <div
        role="tabpanel"
        id={`${baseId}-panel-${activeTab}`}
        aria-labelledby={`${baseId}-tab-${activeTab}`}
        tabIndex={0}
      >
        {children}
      </div>
    </div>
  );
}
