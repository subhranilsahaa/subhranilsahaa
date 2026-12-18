import React, { useState } from 'react';
import { useActiveFixture, useSettings } from '@api';
import { MediaAndProjectPanel } from './MediaAndProjectPanel';
import { StageAndExportPanel } from './StageAndExportPanel';
import { TimelineAndEditPanel } from './TimelineAndEditPanel';

export default function EditorUI(): React.ReactElement {
  const settings = useSettings();
  const fixture = useActiveFixture();
  const [lastLog, setLastLog] = useState<string>('Ready');

  const isLight = settings.resolvedTheme === 'light';

  return (
    <main
      data-testid="placeholder-editor-ui"
      style={{
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '14px',
        lineHeight: 1.4,
        padding: '12px',
        paddingBottom: 'max(16px, env(safe-area-inset-bottom))',
        paddingTop: 'max(12px, env(safe-area-inset-top))',
        backgroundColor: isLight ? '#ffffff' : '#111827',
        color: isLight ? '#111827' : '#f3f4f6',
        minHeight: '100dvh',
        boxSizing: 'border-box',
      }}
    >
      <header data-testid="view-header" style={{ marginBottom: '12px', borderBottom: '1px solid #666', paddingBottom: '8px' }}>
        <h1 style={{ fontSize: '18px', margin: 0 }}>
          Frame Engine Test Harness {fixture ? `[Fixture: ${fixture}]` : '[Live Engine]'}
        </h1>
        <div data-testid="view-command-log" style={{ fontSize: '12px', marginTop: '4px' }}>
          Last command: {lastLog}
        </div>
      </header>

      <StageAndExportPanel onLog={setLastLog} />
      <MediaAndProjectPanel onLog={setLastLog} />
      <TimelineAndEditPanel onLog={setLastLog} />
    </main>
  );
}
