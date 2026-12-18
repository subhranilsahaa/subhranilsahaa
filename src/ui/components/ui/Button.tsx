import React from 'react';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'destructive';
  size?: 'sm' | 'md' | 'icon';
  disabledReason?: string;
}

export function Button({
  variant = 'secondary',
  size = 'md',
  disabledReason,
  disabled,
  className = '',
  title,
  style,
  children,
  ...rest
}: ButtonProps): React.ReactElement {
  const isDisabled = Boolean(disabled);
  const resolvedTitle = isDisabled && disabledReason ? disabledReason : title;

  const variantStyles: Record<NonNullable<ButtonProps['variant']>, React.CSSProperties> = {
    primary: {
      backgroundColor: 'var(--accent)',
      color: 'var(--accent-fg)',
      border: '1px solid var(--accent)',
    },
    secondary: {
      backgroundColor: 'var(--surface-elevated)',
      color: 'var(--text-primary)',
      border: '1px solid var(--border-subtle)',
    },
    ghost: {
      backgroundColor: 'transparent',
      color: 'var(--text-secondary)',
      border: '1px solid transparent',
    },
    destructive: {
      backgroundColor: 'var(--status-destructive)',
      color: 'var(--status-destructive-fg)',
      border: '1px solid var(--status-destructive)',
    },
  };

  const sizeStyles: Record<NonNullable<ButtonProps['size']>, React.CSSProperties> = {
    sm: {
      minHeight: 'var(--target-size)',
      minWidth: 'var(--target-size)',
      padding: '4px 8px',
      fontSize: 'var(--text-sm, 0.75rem)',
    },
    md: {
      minHeight: 'max(32px, var(--target-size))',
      minWidth: 'var(--target-size)',
      padding: '6px 12px',
      fontSize: 'var(--text-md, 0.8125rem)',
    },
    icon: {
      minHeight: 'var(--target-size)',
      minWidth: 'var(--target-size)',
      padding: '4px',
    },
  };

  return (
    <button
      type="button"
      disabled={isDisabled}
      title={resolvedTitle}
      className={`touch-btn ui-transition inline-flex items-center justify-center gap-1.5 font-medium select-none ${className}`}
      style={{
        borderRadius: 'var(--radius-control)',
        cursor: isDisabled ? 'not-allowed' : 'pointer',
        opacity: isDisabled ? 0.48 : 1,
        lineHeight: 1.2,
        ...variantStyles[variant],
        ...sizeStyles[size],
        ...style,
      }}
      {...rest}
    >
      {children}
    </button>
  );
}
