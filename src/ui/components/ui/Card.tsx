import React from 'react';

export function Card({
  children,
  className = '',
  style,
}: {
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}): React.ReactElement {
  return (
    <div
      className={className}
      style={{
        padding: '12px',
        borderRadius: 'var(--radius-panel)',
        backgroundColor: 'var(--surface-sunken)',
        border: '1px solid var(--border-subtle)',
        ...style,
      }}
    >
      {children}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  testId,
}: {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  testId?: string;
}): React.ReactElement {
  return (
    <div
      data-testid={testId}
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        textAlign: 'center',
        padding: '20px 16px',
        gap: '8px',
        color: 'var(--text-muted)',
      }}
    >
      {icon ? <div aria-hidden="true">{icon}</div> : null}
      <div style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--text-primary)' }}>{title}</div>
      {description ? <p style={{ margin: 0, fontSize: '0.75rem', maxWidth: '300px' }}>{description}</p> : null}
      {action ? <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '4px' }}>{action}</div> : null}
    </div>
  );
}

export function formatShortcutLabel(shortcut: string): string {
  const isMac =
    typeof navigator !== 'undefined' && /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent);
  return shortcut
    .replace(/\bMod\+/g, isMac ? '⌘' : 'Ctrl+')
    .replace(/\bShift\+/g, isMac ? '⇧' : 'Shift+')
    .replace(/\bAlt\+/g, isMac ? '⌥' : 'Alt+');
}

export function Kbd({ shortcut }: { shortcut: string }): React.ReactElement {
  return (
    <kbd
      style={{
        padding: '2px 6px',
        borderRadius: '4px',
        border: '1px solid var(--border-strong)',
        backgroundColor: 'var(--surface-raised)',
        color: 'var(--text-primary)',
        fontFamily: 'var(--font-mono)',
        fontSize: '0.6875rem',
        lineHeight: 1.2,
        whiteSpace: 'nowrap',
      }}
    >
      {formatShortcutLabel(shortcut)}
    </kbd>
  );
}

export function Tooltip({
  text,
  children,
}: {
  text: string;
  children: React.ReactElement;
}): React.ReactElement {
  return (
    <span title={text} style={{ display: 'inline-flex' }}>
      {children}
    </span>
  );
}
