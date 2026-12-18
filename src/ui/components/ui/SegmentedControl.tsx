import React from 'react';

export interface SegmentedOption<T extends string> {
  id: T;
  label: string;
  icon?: React.ReactNode;
  testId?: string;
}

export function SegmentedControl<T extends string>({
  value,
  onChange,
  options,
  ariaLabel,
  compact = false,
  fullWidth = false,
}: {
  value: T;
  onChange: (next: T) => void;
  options: Array<SegmentedOption<T>>;
  ariaLabel: string;
  compact?: boolean;
  fullWidth?: boolean;
}): React.ReactElement {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      style={{
        display: fullWidth ? 'flex' : 'inline-flex',
        width: fullWidth ? '100%' : undefined,
        alignItems: 'center',
        gap: '2px',
        padding: '3px',
        borderRadius: 'var(--radius-control)',
        backgroundColor: 'var(--surface-sunken)',
        border: '1px solid var(--border-subtle)',
      }}
    >
      {options.map((opt, idx) => {
        const selected = opt.id === value;
        return (
          <button
            key={opt.id}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={opt.label}
            data-testid={opt.testId}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(opt.id)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight') {
                e.preventDefault();
                onChange(options[(idx + 1) % options.length]!.id);
              } else if (e.key === 'ArrowLeft') {
                e.preventDefault();
                onChange(options[(idx - 1 + options.length) % options.length]!.id);
              }
            }}
            style={{
              display: 'inline-flex',
              flex: fullWidth ? 1 : undefined,
              alignItems: 'center',
              justifyContent: 'center',
              gap: '4px',
              minHeight: 'var(--target-size)',
              padding: compact ? '4px 8px' : '4px 10px',
              borderRadius: 'var(--radius-control)',
              border: 'none',
              backgroundColor: selected ? 'var(--accent)' : 'transparent',
              color: selected ? 'var(--accent-fg)' : 'var(--text-secondary)',
              fontSize: compact ? '0.75rem' : '0.8125rem',
              fontWeight: 600,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            {opt.icon}
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
