import React, { useId } from 'react';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'children'> {
  label?: string;
  options: SelectOption[];
  inline?: boolean;
}

export function Select({
  label,
  options,
  inline = false,
  id: explicitId,
  style,
  ...rest
}: SelectProps): React.ReactElement {
  const autoId = useId();
  const selectId = explicitId ?? autoId;

  const selectEl = (
    <select
      id={selectId}
      style={{
        minHeight: 'var(--target-size)',
        backgroundColor: 'var(--surface-sunken)',
        color: 'var(--text-primary)',
        border: '1px solid var(--border-subtle)',
        borderRadius: 'var(--radius-control)',
        fontSize: 'var(--text-input, 0.8125rem)',
        padding: '4px 8px',
        width: inline ? 'auto' : '100%',
        ...style,
      }}
      {...rest}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value} disabled={o.disabled}>
          {o.label}
        </option>
      ))}
    </select>
  );

  if (!label) return selectEl;

  return (
    <label
      htmlFor={selectId}
      style={{
        display: 'flex',
        flexDirection: inline ? 'row' : 'column',
        alignItems: inline ? 'center' : 'stretch',
        gap: '4px',
        fontSize: 'var(--text-sm, 0.75rem)',
        color: 'var(--text-secondary)',
      }}
    >
      <span>{label}</span>
      {selectEl}
    </label>
  );
}
