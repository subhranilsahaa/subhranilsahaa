import React, { useId, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, RotateCcw } from 'lucide-react';

export interface SliderControlProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue?: number;
  unit?: string;
  disabled?: boolean;
  onChange: (value: number, coalesce?: boolean) => void;
  testId?: string;
}

export function SliderControl({
  label,
  value,
  min,
  max,
  step = 1,
  defaultValue = 0,
  unit = '',
  disabled = false,
  onChange,
  testId,
}: SliderControlProps): React.ReactElement {
  const id = useId();
  const [dragging, setDragging] = useState(false);
  const pointerDraggingRef = useRef(false);

  const isDefault = Math.abs(value - defaultValue) < 1e-6;

  const nudge = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      if (e.shiftKey) {
        e.preventDefault();
        const dir = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : -1;
        onChange(Math.max(min, Math.min(max, Number((value + dir * step * 10).toFixed(3)))), false);
      }
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
        <label htmlFor={id} style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 500, minWidth: 0 }}>
          {label}
          <span
            className="tabular-tc"
            style={{
              marginLeft: '6px',
              fontSize: '11px',
              color: dragging ? 'var(--accent-bright)' : 'var(--text-muted)',
              fontWeight: dragging ? 600 : 400,
            }}
          >
            {value}
            {unit}
          </span>
        </label>
        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
          <input
            type="number"
            aria-label={`${label} numeric value`}
            value={Number.isFinite(value) ? value : defaultValue}
            min={min}
            max={max}
            step={step}
            disabled={disabled}
            onChange={(e) => {
              const num = Number(e.target.value);
              if (Number.isFinite(num)) {
                onChange(Math.max(min, Math.min(max, num)), false);
              }
            }}
            className="tabular-tc"
            style={{
              width: '62px',
              minHeight: 'var(--target-size)',
              padding: '2px 6px',
              borderRadius: 'var(--radius-control)',
              border: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--surface-sunken)',
              color: 'var(--text-primary)',
              fontSize: '12px',
              textAlign: 'right',
            }}
          />
          <button
            type="button"
            aria-label={`Reset ${label}`}
            title={isDefault ? `${label} is at default` : `Reset ${label} to ${defaultValue}${unit}`}
            disabled={disabled || isDefault}
            onClick={() => onChange(defaultValue, false)}
            style={{
              minWidth: 'var(--target-size)',
              minHeight: 'var(--target-size)',
              padding: '2px',
              borderRadius: 'var(--radius-control)',
              border: '1px solid var(--border-subtle)',
              background: 'transparent',
              color: 'var(--text-muted)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              opacity: disabled || isDefault ? 0.38 : 1,
              cursor: disabled || isDefault ? 'not-allowed' : 'pointer',
            }}
          >
            <RotateCcw size={12} aria-hidden="true" />
          </button>
        </div>
      </div>
      <input
        id={id}
        type="range"
        data-testid={testId}
        className="ui-range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={`${value}${unit}`}
        disabled={disabled}
        onPointerDown={() => {
          pointerDraggingRef.current = true;
          setDragging(true);
        }}
        onPointerUp={() => {
          pointerDraggingRef.current = false;
          setDragging(false);
        }}
        onPointerCancel={() => {
          pointerDraggingRef.current = false;
          setDragging(false);
        }}
        onDoubleClick={() => onChange(defaultValue, false)}
        onKeyDown={nudge}
        onChange={(e) => onChange(Number(e.target.value), pointerDraggingRef.current)}
      />
    </div>
  );
}

export function SwitchControl({
  label,
  checked,
  onChange,
  disabled,
  testId,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  testId?: string;
}): React.ReactElement {
  const id = useId();
  return (
    <label
      htmlFor={id}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '8px',
        minHeight: 'var(--target-size)',
        cursor: disabled ? 'not-allowed' : 'pointer',
        fontSize: '13px',
      }}
    >
      <span style={{ color: 'var(--text-secondary)' }}>{label}</span>
      <input
        id={id}
        type="checkbox"
        role="switch"
        data-testid={testId}
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        style={{ width: '20px', height: '20px', cursor: 'pointer' }}
      />
    </label>
  );
}

export function AccordionSection({
  title,
  modified = false,
  defaultOpen = true,
  onReset,
  resetDisabled = true,
  children,
}: {
  title: string;
  modified?: boolean;
  defaultOpen?: boolean;
  onReset?: () => void;
  resetDisabled?: boolean;
  children: React.ReactNode;
}): React.ReactElement {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section
      style={{
        borderBottom: '1px solid var(--border-subtle)',
        paddingBottom: '8px',
        marginBottom: '8px',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            background: 'transparent',
            border: 'none',
            padding: '4px 0',
            color: 'var(--text-primary)',
            cursor: 'pointer',
            flex: 1,
            textAlign: 'left',
            minHeight: 'var(--target-size)',
          }}
        >
          {open ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
          <span className="section-label">{title}</span>
          {modified ? (
            <span
              title="Modified"
              aria-label="Modified"
              style={{
                width: '6px',
                height: '6px',
                borderRadius: '999px',
                backgroundColor: 'var(--accent)',
                display: 'inline-block',
              }}
            />
          ) : null}
        </button>
        {onReset ? (
          <button
            type="button"
            disabled={resetDisabled}
            onClick={onReset}
            title={resetDisabled ? 'Already at defaults' : `Reset ${title}`}
            style={{
              background: 'transparent',
              border: '1px solid var(--border-subtle)',
              borderRadius: 'var(--radius-control)',
              color: 'var(--text-muted)',
              fontSize: '11px',
              padding: '2px 8px',
              minHeight: 'var(--target-size)',
              opacity: resetDisabled ? 0.45 : 1,
              cursor: resetDisabled ? 'not-allowed' : 'pointer',
            }}
          >
            Reset
          </button>
        ) : null}
      </div>
      {open ? <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', paddingTop: '6px' }}>{children}</div> : null}
    </section>
  );
}

export function ProgressBar({
  value,
  label,
}: {
  value: number;
  label?: string;
}): React.ReactElement {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', width: '100%' }}>
      {label ? (
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: 'var(--text-secondary)' }}>
          <span>{label}</span>
          <span className="tabular-tc">{Math.round(clamped)}%</span>
        </div>
      ) : null}
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(clamped)}
        style={{
          height: '6px',
          width: '100%',
          borderRadius: '999px',
          backgroundColor: 'var(--surface-sunken)',
          overflow: 'hidden',
          border: '1px solid var(--border-subtle)',
        }}
      >
        <div
          style={{
            height: '100%',
            width: `${clamped}%`,
            backgroundColor: 'var(--accent)',
          }}
        />
      </div>
    </div>
  );
}
