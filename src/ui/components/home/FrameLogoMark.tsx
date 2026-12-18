import React from 'react';

export function FrameLogoMark({ size = 22 }: { size?: number }): React.ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      style={{ flexShrink: 0 }}
    >
      <rect x="2.5" y="2.5" width="19" height="19" rx="5" fill="var(--accent)" />
      <rect x="6" y="6.5" width="12" height="7" rx="1.5" fill="var(--accent-fg)" fillOpacity="0.92" />
      <rect x="6" y="15.5" width="6.5" height="2.5" rx="1" fill="var(--accent-fg)" fillOpacity="0.72" />
      <rect x="13.5" y="15.5" width="4.5" height="2.5" rx="1" fill="var(--accent-bright)" />
    </svg>
  );
}
