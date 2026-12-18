import React from 'react';
import { Check, Film, Image as ImageIcon, Music } from 'lucide-react';
import type { EditorMode } from '@api';

export interface ModeCardsProps {
  activeMode: EditorMode;
  onSelectMode: (mode: EditorMode) => void;
}

const MODE_DEFINITIONS: Array<{
  mode: EditorMode;
  title: string;
  description: string;
  Icon: React.FC<{ size?: number; strokeWidth?: number; 'aria-hidden'?: boolean }>;
  bullets: string[];
}> = [
  {
    mode: 'photo',
    title: 'Photo Editor',
    description: 'Fine-tune light, color, framing, and crisp typography.',
    Icon: ImageIcon,
    bullets: [
      'Light, colour and detail adjustments',
      'One-tap filters, crop, rotate and flip',
      'Text and image overlays, export PNG/JPG/WebP',
    ],
  },
  {
    mode: 'video',
    title: 'Video Timeline',
    description: 'Arrange multi-track footage with transitions and effects.',
    Icon: Film,
    bullets: [
      'Multi-track timeline, trim, split and ripple',
      'Speed, fades, transitions and overlays',
      'Export MP4 or WebM locally in browser',
    ],
  },
  {
    mode: 'audio',
    title: 'Audio Studio',
    description: 'Cleanly cut narration, stems, and music tracks.',
    Icon: Music,
    bullets: [
      'Multi-track editing, split and trim',
      'Volume, fades, speed and waveform view',
      'Export WAV, MP3 or AAC locally',
    ],
  },
];

export function ModeCards({ activeMode, onSelectMode }: ModeCardsProps): React.ReactElement {
  return (
    <div className="home-mode-grid">
      {MODE_DEFINITIONS.map(({ mode, title, description, Icon, bullets }) => {
        const isCurrent = activeMode === mode;
        return (
          <button
            key={mode}
            type="button"
            data-testid={`home-mode-card-${mode}`}
            onClick={() => onSelectMode(mode)}
            className="home-card home-card-interactive"
            style={{
              textAlign: 'left',
              padding: '18px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
              cursor: 'pointer',
              color: 'var(--text-primary)',
              borderColor: isCurrent ? 'var(--accent-bright)' : undefined,
              minHeight: 'var(--target-size)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
              <span
                style={{
                  width: '36px',
                  height: '36px',
                  borderRadius: 'var(--radius-panel)',
                  backgroundColor: 'var(--accent-soft)',
                  color: 'var(--accent-bright)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Icon size={20} strokeWidth={1.75} aria-hidden={true} />
              </span>
              <span style={{ fontSize: '0.75rem', color: 'var(--accent-bright)', fontWeight: 600 }}>
                Open {mode[0]!.toUpperCase() + mode.slice(1)} &rarr;
              </span>
            </div>

            <div>
              <h3 style={{ margin: '0 0 4px', fontSize: '1rem', fontWeight: 600 }}>{title}</h3>
              <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                {description}
              </p>
            </div>

            <ul
              style={{
                margin: 0,
                padding: 0,
                listStyle: 'none',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
                fontSize: '0.75rem',
                color: 'var(--text-muted)',
              }}
            >
              {bullets.map((b) => (
                <li key={b} style={{ display: 'flex', alignItems: 'flex-start', gap: '6px' }}>
                  <Check size={14} strokeWidth={1.75} aria-hidden="true" style={{ color: 'var(--accent-bright)', flexShrink: 0, marginTop: '2px' }} />
                  <span>{b}</span>
                </li>
              ))}
            </ul>
          </button>
        );
      })}
    </div>
  );
}
