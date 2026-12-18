import React, { useEffect, useState } from 'react';

export function HeroPreviewVisual(): React.ReactElement {
  const [isHidden, setIsHidden] = useState<boolean>(
    () => typeof document !== 'undefined' && document.hidden
  );

  useEffect(() => {
    const onVisibility = () => {
      setIsHidden(document.hidden);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  return (
    <div
      aria-hidden="true"
      data-hero-paused={isHidden ? 'true' : 'false'}
      data-testid="hero-preview-visual"
      style={{
        position: 'relative',
        borderRadius: 'var(--radius-overlay)',
        border: '1px solid var(--border-strong)',
        backgroundColor: 'var(--surface-raised)',
        boxShadow: 'var(--shadow-overlay)',
        padding: '12px',
        overflow: 'hidden',
      }}
    >
      {/* Subtle accent glow behind visual */}
      <div
        style={{
          position: 'absolute',
          inset: '-20%',
          background: 'radial-gradient(circle at 60% 30%, var(--hero-glow), transparent 65%)',
          pointerEvents: 'none',
        }}
      />

      <svg
        viewBox="0 0 360 220"
        width="100%"
        style={{ display: 'block', position: 'relative', zIndex: 1, height: 'auto', maxHeight: '260px' }}
        role="presentation"
      >
        {/* Stage frame */}
        <rect
          x="8"
          y="6"
          width="344"
          height="118"
          rx="8"
          fill="var(--surface-sunken)"
          stroke="var(--border-subtle)"
          strokeWidth="1"
        />

        {/* Mock geometric horizon & subject inside preview */}
        <defs>
          <linearGradient id="hero-stage-grad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="var(--clip-video)" stopOpacity="0.9" />
            <stop offset="55%" stopColor="var(--accent)" stopOpacity="0.45" />
            <stop offset="100%" stopColor="var(--clip-audio)" stopOpacity="0.85" />
          </linearGradient>
        </defs>
        <rect x="34" y="16" width="292" height="98" rx="4" fill="url(#hero-stage-grad)" />
        <circle cx="256" cy="44" r="16" fill="var(--accent-bright)" fillOpacity="0.55" />
        <path d="M34 94 L112 58 L178 86 L234 62 L326 102 L326 114 L34 114 Z" fill="var(--surface-base)" fillOpacity="0.55" />

        {/* Rule of thirds guide hairlines */}
        <line x1="131" y1="16" x2="131" y2="114" stroke="var(--text-primary)" strokeOpacity="0.18" strokeDasharray="3 3" />
        <line x1="229" y1="16" x2="229" y2="114" stroke="var(--text-primary)" strokeOpacity="0.18" strokeDasharray="3 3" />
        <line x1="34" y1="49" x2="326" y2="49" stroke="var(--text-primary)" strokeOpacity="0.18" strokeDasharray="3 3" />
        <line x1="34" y1="81" x2="326" y2="81" stroke="var(--text-primary)" strokeOpacity="0.18" strokeDasharray="3 3" />

        {/* Crop corner brackets */}
        <path d="M40 28 V22 H48 M312 22 H320 V28 M40 102 V108 H48 M312 108 H320 V102" fill="none" stroke="var(--accent-bright)" strokeWidth="1.75" />

        {/* Timeline area */}
        <rect
          x="8"
          y="132"
          width="344"
          height="82"
          rx="8"
          fill="var(--surface-sunken)"
          stroke="var(--border-subtle)"
          strokeWidth="1"
        />

        {/* Track rows V1, V2, A1 */}
        <line x1="40" y1="158" x2="348" y2="158" stroke="var(--border-subtle)" strokeWidth="1" />
        <line x1="40" y1="184" x2="348" y2="184" stroke="var(--border-subtle)" strokeWidth="1" />
        <text x="16" y="150" fill="var(--text-muted)" fontSize="9" fontFamily="var(--font-mono)">
          V2
        </text>
        <text x="16" y="175" fill="var(--text-muted)" fontSize="9" fontFamily="var(--font-mono)">
          V1
        </text>
        <text x="16" y="201" fill="var(--text-muted)" fontSize="9" fontFamily="var(--font-mono)">
          A1
        </text>

        {/* Clips */}
        <g className="hero-mock-clip-a">
          <rect x="64" y="138" width="94" height="16" rx="4" fill="var(--clip-overlay)" stroke="var(--border-strong)" strokeWidth="1" />
          <rect x="190" y="138" width="84" height="16" rx="4" fill="var(--clip-photo)" stroke="var(--border-strong)" strokeWidth="1" />
        </g>

        <rect x="46" y="163" width="136" height="17" rx="4" fill="var(--clip-video)" stroke="var(--accent-bright)" strokeWidth="1.2" />
        <rect x="188" y="163" width="124" height="17" rx="4" fill="var(--clip-video)" stroke="var(--border-strong)" strokeWidth="1" />

        <g className="hero-mock-clip-b">
          <rect x="52" y="189" width="214" height="18" rx="4" fill="var(--clip-audio)" stroke="var(--border-strong)" strokeWidth="1" />
          {/* Waveform ticks */}
          <path
            d="M64 198 H74 M78 193 V203 M84 195 V201 M90 192 V204 M96 196 V200 M102 193 V203 M108 195 V201 M114 191 V205 M120 195 V201 M126 194 V202 M132 196 V200 M138 192 V204 M144 195 V201 M150 193 V203 M156 195 V201 M162 194 V202"
            stroke="var(--text-primary)"
            strokeOpacity="0.65"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </g>

        {/* Animated Playhead */}
        <g className="hero-mock-playhead">
          <line x1="60" y1="132" x2="60" y2="214" stroke="var(--accent-bright)" strokeWidth="2" />
          <polygon points="55,132 65,132 60,139" fill="var(--accent-bright)" />
        </g>
      </svg>
    </div>
  );
}
