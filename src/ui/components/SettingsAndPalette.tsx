import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Copy,
  Film,
  Image as ImageIcon,
  Keyboard,
  Music,
  Trash2,
  AlertTriangle,
} from 'lucide-react';
import {
  COMMAND_REGISTRY,
  can,
  dispatch,
  formatTimecode,
  useCapabilities,
  useMediaLibrary,
  useProject,
  useSavedProjects,
  useSettings,
  type CommandMetadata,
  type PreviewQuality,
  type ThemeSetting,
  type TierOverride,
} from '@api';
import { Button } from './ui/Button';
import { Card, Kbd } from './ui/Card';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { SwitchControl } from './ui/Controls';
import { Dialog } from './ui/Dialog';
import { Select } from './ui/Select';
import { Sheet } from './ui/Sheet';
import { TextInput } from './ui/TextInput';

function formatRelativeTime(ts: number): string {
  const diffSec = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'just now';
  const mins = Math.round(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return new Date(ts).toLocaleDateString();
}

function fuzzyMatch(query: string, target: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const hay = target.toLowerCase();
  if (hay.includes(q)) return true;
  let qi = 0;
  for (let i = 0; i < hay.length && qi < q.length; i++) {
    if (hay[i] === q[qi]) qi++;
  }
  return qi === q.length;
}

export function SettingsModal({
  open,
  onClose,
  isMobile,
  onOpenShortcutsHelp,
  onNotify,
}: {
  open: boolean;
  onClose: () => void;
  isMobile: boolean;
  onOpenShortcutsHelp?: () => void;
  onNotify?: (kind: 'success' | 'error' | 'info', msg: string) => void;
}): React.ReactElement {
  const settings = useSettings();
  const capabilities = useCapabilities();
  const media = useMediaLibrary();
  const saved = useSavedProjects();
  const [showTechnical, setShowTechnical] = useState(false);
  const [clearDataStep, setClearDataStep] = useState<0 | 1 | 2>(0);

  const fmtSize = (bytes: number) =>
    bytes >= 1024 * 1024
      ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
      : `${Math.max(1, Math.round(bytes / 1024))} KB`;

  const content = (
    <div data-testid="settings-content" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {!capabilities.crossOriginIsolated ? (
        <div
          role="status"
          style={{
            padding: '10px',
            borderRadius: 'var(--radius-panel)',
            border: '1px solid var(--status-warning)',
            backgroundColor: 'color-mix(in oklab, var(--status-warning) 14%, transparent)',
            fontSize: '0.75rem',
            display: 'flex',
            gap: '8px',
            alignItems: 'flex-start',
          }}
        >
          <AlertTriangle size={15} color="var(--status-warning)" aria-hidden="true" style={{ flexShrink: 0, marginTop: '2px' }} />
          <div>
            <strong>Single-thread export fallback active:</strong> Export will be slower because cross-origin isolation headers (COOP/COEP) are absent on this host.
          </div>
        </div>
      ) : null}

      <Select
        label="Theme"
        aria-label="Theme"
        value={settings.theme}
        onChange={(e) => void dispatch({ id: 'setTheme', args: { theme: e.target.value as ThemeSetting } })}
        options={[
          { value: 'system', label: 'System Preference' },
          { value: 'dark', label: 'Dark' },
          { value: 'light', label: 'Light' },
        ]}
      />

      <Select
        label="Preview Quality"
        aria-label="Preview quality"
        value={settings.previewQuality}
        onChange={(e) =>
          void dispatch({ id: 'setPreviewQuality', args: { quality: e.target.value as PreviewQuality } })
        }
        options={[
          { value: 'auto', label: 'Auto (Adaptive Budget)' },
          { value: 'draft', label: 'Draft (Low Memory / Fast)' },
          { value: 'full', label: 'Full Resolution' },
        ]}
      />

      <Select
        label="Performance Mode"
        aria-label="Performance mode"
        value={settings.tierOverride}
        onChange={(e) =>
          void dispatch({ id: 'setTierOverride', args: { tier: e.target.value as TierOverride } })
        }
        options={[
          { value: 'auto', label: `Auto (Detected: Tier ${capabilities.tier})` },
          { value: 'A', label: 'Maximum (4 Workers, Full Preview)' },
          { value: 'B', label: 'Balanced (2 Workers, 720p Cap)' },
          { value: 'C', label: 'Battery Saver (1 Worker, 540p Cap)' },
        ]}
      />

      <SwitchControl
        label="Timeline Snapping"
        checked={settings.snapping}
        onChange={(v) => void dispatch({ id: 'setSnapping', args: { enabled: v } })}
      />
      <SwitchControl
        label="Ripple Edit Mode"
        checked={settings.rippleMode}
        onChange={(v) => void dispatch({ id: 'setRippleMode', args: { enabled: v } })}
      />
      <SwitchControl
        label="Reduce Motion (Disable Animations)"
        checked={Boolean(settings.reduceMotion)}
        onChange={(v) => void dispatch({ id: 'updateSettings', args: { patch: { reduceMotion: v } } })}
      />

      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', padding: '8px', borderRadius: 'var(--radius-panel)', border: '1px solid var(--border-subtle)', backgroundColor: 'var(--surface-sunken)' }}>
        <SwitchControl
          label="Automatic Project Save"
          checked={Boolean(settings.autosaveEnabled)}
          onChange={(v) => void dispatch({ id: 'updateSettings', args: { patch: { autosaveEnabled: v } } })}
        />
        {settings.autosaveEnabled ? (
          <Select
            label="Autosave Interval"
            value={String(settings.autosaveIntervalSec ?? 60)}
            onChange={(e) =>
              void dispatch({
                id: 'updateSettings',
                args: { patch: { autosaveIntervalSec: Number(e.target.value) } },
              })
            }
            options={[
              { value: '30', label: 'Every 30 seconds' },
              { value: '60', label: 'Every 1 minute' },
              { value: '120', label: 'Every 2 minutes' },
              { value: '300', label: 'Every 5 minutes' },
            ]}
          />
        ) : null}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
        <Select
          label="Default Export Preset"
          value={settings.defaultExportPreset ?? '1080p'}
          onChange={(e) =>
            void dispatch({ id: 'updateSettings', args: { patch: { defaultExportPreset: e.target.value } } })
          }
          options={[
            { value: 'original', label: 'Original Size' },
            { value: '1080p', label: '1080p Widescreen' },
            { value: 'reels', label: '9:16 Vertical' },
            { value: 'square', label: '1:1 Square' },
          ]}
        />
        <Select
          label="Interface Language"
          value={settings.language ?? 'en'}
          onChange={(e) =>
            void dispatch({ id: 'updateSettings', args: { patch: { language: e.target.value } } })
          }
          options={[
            { value: 'en', label: 'English' },
          ]}
        />
      </div>

      <Card style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '0.75rem' }}>
        <div className="section-label">Local Storage</div>
        <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-secondary)' }}>
          <span>Media &amp; Derived Cache:</span>
          <strong>{fmtSize(media.totalStorageBytes)} ({fmtSize(media.derivedCacheBytes)} cache)</strong>
        </div>
        {saved.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '100px', overflowY: 'auto' }} className="ui-scroll">
            {saved.map((p) => (
              <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-muted)' }}>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '65%' }}>
                  {p.name}
                </span>
                <span>{p.sizeBytes ? fmtSize(p.sizeBytes) : '—'}</span>
              </div>
            ))}
          </div>
        ) : null}
        <Button
          variant="destructive"
          size="sm"
          onClick={() => setClearDataStep(1)}
        >
          Clear All Local Data
        </Button>
      </Card>

      {onOpenShortcutsHelp ? (
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            onClose();
            onOpenShortcutsHelp();
          }}
        >
          <Keyboard size={14} aria-hidden="true" /> Keyboard Shortcuts Reference
        </Button>
      ) : null}

      <Card style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.75rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span className="section-label">Advanced Capabilities</span>
          <Button variant="ghost" size="sm" onClick={() => setShowTechnical((v) => !v)}>
            {showTechnical ? 'Hide' : 'Details'}
          </Button>
        </div>
        {showTechnical ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', color: 'var(--text-secondary)' }}>
            <div>Detected Tier: {capabilities.tier} • Effective: {capabilities.effectiveTier} ({capabilities.maxWorkers} worker(s))</div>
            <div>WebCodecs: {capabilities.webCodecs ? 'Supported' : 'Canvas Fallback'}</div>
            <div>Cross-Origin Isolation (Threaded WASM): {capabilities.crossOriginIsolated ? 'Active' : 'Inactive'}</div>
            {capabilities.notes.map((n) => (
              <div key={n.id} style={{ color: n.severity === 'warning' ? 'var(--status-warning)' : 'var(--text-muted)' }}>
                • {n.message}
              </div>
            ))}
          </div>
        ) : (
          <div style={{ color: 'var(--text-muted)' }}>
            {capabilities.crossOriginIsolated ? 'Multi-threaded export ready.' : 'Single-threaded export fallback active.'}
          </div>
        )}
      </Card>

      <ConfirmDialog
        open={clearDataStep === 1}
        title="Erase all local data?"
        message="This will permanently delete all saved projects, imported media files, proxy caches, and export history from this browser."
        confirmLabel="Continue"
        confirmVariant="destructive"
        isMobile={isMobile}
        onClose={() => setClearDataStep((s) => (s === 1 ? 0 : s))}
        onConfirm={() => setClearDataStep(2)}
      />

      <ConfirmDialog
        open={clearDataStep === 2}
        title="Confirm final deletion"
        message="Are you completely sure? Locally stored media cannot be recovered once cleared."
        confirmLabel="Yes, erase everything"
        confirmVariant="destructive"
        isMobile={isMobile}
        onClose={() => setClearDataStep(0)}
        onConfirm={() => {
          setClearDataStep(0);
          void dispatch({ id: 'clearAllLocalData' }).then((r) => {
            onNotify?.(r.ok ? 'info' : 'error', r.ok ? 'All local storage data erased' : r.message);
            if (r.ok) onClose();
          });
        }}
      />
    </div>
  );

  if (isMobile) {
    return (
      <Sheet
        open={open}
        onClose={onClose}
        title="Settings & Capabilities"
        initialSnap="half"
        footer={
          <Button variant="secondary" style={{ width: '100%' }} onClick={onClose}>
            Done
          </Button>
        }
      >
        {content}
      </Sheet>
    );
  }
  return (
    <Dialog open={open} onClose={onClose} title="Settings & Capabilities" maxWidth="480px">
      {content}
    </Dialog>
  );
}

const CATEGORY_LABELS: Record<CommandMetadata['category'], string> = {
  project: 'Project',
  media: 'Media',
  timeline: 'Timeline',
  edit: 'Adjustments & Transform',
  overlay: 'Overlays',
  playback: 'Playback',
  stage: 'Preview Stage',
  history: 'History',
  export: 'Export',
  settings: 'Settings',
};

export function CommandPaletteModal({
  open,
  onClose,
  isMobile,
  onTriggerImport,
  onOpenExport,
  onOpenProject,
  onOpenSettings,
  onOpenShortcutsHelp,
  onNotify,
}: {
  open: boolean;
  onClose: () => void;
  isMobile: boolean;
  onTriggerImport?: () => void;
  onOpenExport?: () => void;
  onOpenProject?: () => void;
  onOpenSettings?: () => void;
  onOpenShortcutsHelp?: () => void;
  onNotify?: (kind: 'success' | 'error' | 'info', msg: string) => void;
}): React.ReactElement {
  const [queryState, setQueryState] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const listRef = useRef<HTMLDivElement | null>(null);

  const handleClose = () => {
    setQueryState('');
    setActiveIndex(0);
    onClose();
  };

  const entries = useMemo(() => {
    const q = queryState.trim().toLowerCase();
    const visible = (Object.values(COMMAND_REGISTRY) as CommandMetadata[]).filter(
      (c) => c.userFacing !== false
    );
    if (!q) return visible;

    const score = (c: CommandMetadata): number => {
      const label = c.label.toLowerCase();
      if (label === q) return 4;
      if (label.startsWith(q)) return 3;
      if (label.includes(q)) return 2;
      const hay = `${c.label} ${c.id} ${c.category} ${c.effect} ${c.shortcut ?? ''}`.toLowerCase();
      if (hay.includes(q)) return 1;
      return fuzzyMatch(q, hay) ? 0 : -1;
    };

    return visible
      .map((cmd, idx) => ({ cmd, idx, rank: score(cmd) }))
      .filter((x) => x.rank >= 0)
      .sort((a, b) => (b.rank !== a.rank ? b.rank - a.rank : a.idx - b.idx))
      .map((x) => x.cmd);
  }, [queryState]);

  const clampedIndex = Math.min(activeIndex, Math.max(0, entries.length - 1));

  useEffect(() => {
    if (!open || !listRef.current) return;
    const activeEl = listRef.current.querySelector<HTMLElement>(`[data-cmd-index="${clampedIndex}"]`);
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [open, clampedIndex]);

  const executeCommand = (cmd: CommandMetadata) => {
    const availability = can(cmd.id);
    if (!availability.enabled) {
      onNotify?.('info', availability.reason ?? 'Command is unavailable right now.');
      return;
    }

    handleClose();

    switch (cmd.id) {
      case 'importFiles':
      case 'relinkMedia':
        onTriggerImport?.();
        return;
      case 'startExport':
        onOpenExport?.();
        return;
      case 'newProject':
      case 'openProject':
      case 'renameProject':
      case 'duplicateProject':
      case 'deleteProject':
        onOpenProject?.();
        return;
      case 'setTheme':
      case 'setPreviewQuality':
      case 'setTierOverride':
        onOpenSettings?.();
        return;
      case 'addTextOverlay':
        void dispatch({ id: 'addTextOverlay', args: { text: 'Your text' } });
        return;
      case 'addTrack':
        void dispatch({ id: 'addTrack', args: { kind: 'video' } });
        return;
      case 'setStageZoom':
        void dispatch({ id: 'setStageZoom', args: { zoom: 'fit' } });
        return;
      case 'setCompareMode':
        void dispatch({ id: 'setCompareMode', args: { mode: 'split', splitPosition: 0.5 } });
        return;
      case 'setGuides':
        void dispatch({ id: 'setGuides', args: { ruleOfThirds: true, safeArea: true } });
        return;
      case 'setSnapping':
        void dispatch({ id: 'setSnapping', args: { enabled: true } });
        return;
      case 'setRippleMode':
        void dispatch({ id: 'setRippleMode', args: { enabled: true } });
        return;
      case 'setEditorMode':
        void dispatch({ id: 'setEditorMode', args: { mode: 'video' } });
        return;
      case 'applyPreset':
        void dispatch({ id: 'applyPreset', args: { presetId: 'vivid' } });
        return;
      case 'setCrop':
        void dispatch({ id: 'setCrop', args: { crop: { x: 0.08, y: 0.08, width: 0.84, height: 0.84 } } });
        return;
      case 'rotateClip':
        void dispatch({ id: 'rotateClip', args: { degrees: 90 } });
        return;
      case 'flipClip':
        void dispatch({ id: 'flipClip', args: { axis: 'horizontal' } });
        return;
      case 'stepFrame':
        void dispatch({ id: 'stepFrame', args: { frames: 1 } });
        return;
      case 'setSpeed':
        void dispatch({ id: 'setSpeed', args: { rate: 1 } });
        return;
      default:
        void dispatch({ id: cmd.id, args: {} } as Parameters<typeof dispatch>[0]).then((r) => {
          if (!r.ok) onNotify?.('info', r.message);
        });
    }
  };

  let lastCategory: CommandMetadata['category'] | null = null;

  const body = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
        <TextInput
          type="search"
          aria-label="Search commands or shortcuts"
          placeholder="Search commands or shortcuts..."
          autoFocus
          value={queryState}
          onClear={() => {
            setQueryState('');
            setActiveIndex(0);
          }}
          onChange={(e) => {
            setQueryState(e.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActiveIndex((i) => Math.min(entries.length - 1, i + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActiveIndex((i) => Math.max(0, i - 1));
            } else if (e.key === 'Enter' && entries[clampedIndex]) {
              e.preventDefault();
              executeCommand(entries[clampedIndex]!);
            }
          }}
        />
        {onOpenShortcutsHelp ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              handleClose();
              onOpenShortcutsHelp();
            }}
            title="Keyboard shortcuts reference (?)"
          >
            <Keyboard size={14} aria-hidden="true" /> ?
          </Button>
        ) : null}
      </div>

      <div
        ref={listRef}
        role="listbox"
        aria-label="Commands"
        style={{ display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '360px', overflowY: 'auto' }}
        className="ui-scroll"
      >
        {entries.length === 0 ? (
          <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', padding: '16px', textAlign: 'center' }}>
            No matching commands for "{queryState}".
          </div>
        ) : (
          entries.map((cmd, idx) => {
            const availability = can(cmd.id);
            const active = idx === clampedIndex;
            const showCategoryHeader = cmd.category !== lastCategory;
            lastCategory = cmd.category;
            return (
              <React.Fragment key={cmd.id}>
                {showCategoryHeader ? (
                  <div className="section-label" style={{ padding: '6px 4px 2px' }}>
                    {CATEGORY_LABELS[cmd.category]}
                  </div>
                ) : null}
                <button
                  type="button"
                  role="option"
                  aria-selected={active}
                  aria-disabled={!availability.enabled}
                  data-cmd-index={idx}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => executeCommand(cmd)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px',
                    width: '100%',
                    textAlign: 'left',
                    padding: '8px 10px',
                    borderRadius: 'var(--radius-control)',
                    border: `1px solid ${active ? 'var(--accent-bright)' : 'transparent'}`,
                    backgroundColor: active ? 'var(--surface-hover)' : 'var(--surface-sunken)',
                    color: 'var(--text-primary)',
                    opacity: availability.enabled ? 1 : 0.55,
                    cursor: availability.enabled ? 'pointer' : 'not-allowed',
                    fontSize: '0.8125rem',
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontWeight: 600 }}>{cmd.label}</div>
                    <div style={{ fontSize: '0.75rem', color: availability.enabled ? 'var(--text-muted)' : 'var(--status-warning)' }}>
                      {availability.enabled ? cmd.effect : availability.reason}
                    </div>
                  </div>
                  {cmd.shortcut ? <Kbd shortcut={cmd.shortcut} /> : null}
                </button>
              </React.Fragment>
            );
          })
        )}
      </div>
    </div>
  );

  if (isMobile) {
    return (
      <Sheet open={open} onClose={handleClose} title="Command Palette" initialSnap="full">
        {body}
      </Sheet>
    );
  }
  return (
    <Dialog open={open} onClose={handleClose} title="Command Palette" maxWidth="560px">
      {body}
    </Dialog>
  );
}

const STATIC_SHORTCUTS: Array<{ keys: string; label: string; category: string }> = [
  { keys: 'Mod+K', label: 'Open Command Palette', category: 'General' },
  { keys: '?', label: 'Open Keyboard Shortcuts Cheat Sheet', category: 'General' },
  { keys: 'Mod+I', label: 'Import local media files', category: 'Media' },
  { keys: 'Mod+S', label: 'Save project to browser storage', category: 'Project' },
  { keys: 'Mod+E', label: 'Open Export dialog', category: 'Export' },
  { keys: 'Mod+Z / Mod+Shift+Z', label: 'Undo / Redo edit', category: 'History' },
  { keys: 'Space', label: 'Play / Pause timeline', category: 'Playback' },
  { keys: 'J / K / L', label: 'Shuttle reverse / pause / forward', category: 'Playback' },
  { keys: 'ArrowLeft / ArrowRight', label: 'Step 1 frame (hold Shift for 10)', category: 'Playback' },
  { keys: 'Home / End', label: 'Jump to project start / end', category: 'Playback' },
  { keys: 'I / O or [ / ]', label: 'Set range In / Out points', category: 'Playback' },
  { keys: 'S', label: 'Split clip at playhead', category: 'Timeline' },
  { keys: 'M', label: 'Add marker at playhead', category: 'Timeline' },
  { keys: 'Mod+D', label: 'Duplicate selected clip', category: 'Timeline' },
  { keys: 'Mod+A', label: 'Select all timeline clips', category: 'Timeline' },
  { keys: 'Mod+C / Mod+V', label: 'Copy / Paste selected clip', category: 'Timeline' },
  { keys: 'Delete / Backspace', label: 'Delete selected clips or overlays', category: 'Timeline' },
  { keys: '+ / - or \\', label: 'Zoom timeline in/out or Fit view', category: 'Timeline' },
  { keys: 'F', label: 'Toggle fullscreen stage preview', category: 'Stage' },
  { keys: 'Escape', label: 'Exit crop mode or clear selection', category: 'General' },
];

export function ShortcutsHelpModal({
  open,
  onClose,
  isMobile,
}: {
  open: boolean;
  onClose: () => void;
  isMobile: boolean;
}): React.ReactElement {
  const body = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      {STATIC_SHORTCUTS.map((s) => (
        <div
          key={s.keys}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            padding: '6px 10px',
            borderRadius: 'var(--radius-control)',
            backgroundColor: 'var(--surface-sunken)',
            fontSize: '0.8125rem',
          }}
        >
          <div>
            <span style={{ fontSize: 'var(--text-xs, 0.6875rem)', color: 'var(--text-muted)', marginRight: '8px' }}>{s.category}</span>
            <span>{s.label}</span>
          </div>
          <Kbd shortcut={s.keys} />
        </div>
      ))}
    </div>
  );

  if (isMobile) {
    return (
      <Sheet open={open} onClose={onClose} title="Keyboard Shortcuts" initialSnap="full">
        {body}
      </Sheet>
    );
  }
  return (
    <Dialog open={open} onClose={onClose} title="Keyboard Shortcuts" maxWidth="540px">
      {body}
    </Dialog>
  );
}

export function ProjectDialog({
  open,
  onClose,
  isMobile,
  onNotify,
  onAfterOpenProject,
}: {
  open: boolean;
  onClose: () => void;
  isMobile: boolean;
  onNotify: (kind: 'success' | 'error' | 'info', msg: string) => void;
  onAfterOpenProject?: () => void;
}): React.ReactElement {
  const project = useProject();
  const saved = useSavedProjects();
  const [nameDraft, setNameDraft] = useState<{ key: string; value: string } | null>(null);
  const [savedSearch, setSavedSearch] = useState('');
  const [confirmAction, setConfirmAction] = useState<
    | { kind: 'new' }
    | { kind: 'open'; projectId: string; projectName: string }
    | { kind: 'delete'; projectId: string; projectName: string }
    | null
  >(null);

  const projectSyncKey = `${project.id}:${project.name}:${String(open)}`;
  const rawName = nameDraft && nameDraft.key === projectSyncKey ? nameDraft.value : project.name;
  const trimmedName = rawName.trim();
  const renameDisabled = !trimmedName || trimmedName === project.name;

  const filteredSaved = saved.filter(
    (p) => !savedSearch.trim() || p.name.toLowerCase().includes(savedSearch.trim().toLowerCase())
  );

  const runNewProject = () => {
    void dispatch({ id: 'newProject', args: { mode: project.mode } }).then((r) => {
      if (r.ok) onNotify('info', 'Created new empty project');
    });
    onClose();
  };

  const runOpenProject = (projectId: string) => {
    void dispatch({ id: 'openProject', args: { projectId } }).then((r) => {
      onNotify(r.ok ? 'success' : 'error', r.ok ? 'Opened saved project' : r.message);
      if (r.ok) onAfterOpenProject?.();
    });
    onClose();
  };

  const modeIcon = (mode?: string) => {
    if (mode === 'photo') return <ImageIcon size={14} aria-hidden="true" />;
    if (mode === 'audio') return <Music size={14} aria-hidden="true" />;
    return <Film size={14} aria-hidden="true" />;
  };

  const body = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
        <span>
          {project.dirty ? '● Unsaved changes' : 'All changes saved'}
        </span>
        {project.lastSavedAt ? (
          <span>Last saved {formatRelativeTime(project.lastSavedAt)}</span>
        ) : null}
      </div>

      <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 160px', minWidth: 0 }}>
          <TextInput
            aria-label="Project title"
            value={rawName}
            error={!trimmedName ? 'Project name cannot be empty.' : null}
            onChange={(e) => setNameDraft({ key: projectSyncKey, value: e.target.value })}
          />
        </div>
        <Button
          variant="primary"
          disabled={renameDisabled}
          disabledReason={!trimmedName ? 'Enter a project name' : 'Title unchanged'}
          onClick={() => {
            if (!trimmedName) return;
            void dispatch({ id: 'renameProject', args: { name: trimmedName } }).then((r) => {
              onNotify(r.ok ? 'success' : 'error', r.ok ? 'Project renamed' : r.message);
            });
          }}
        >
          Rename
        </Button>
      </div>

      {!isMobile ? (
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <Button
            variant="secondary"
            onClick={() => {
              void dispatch({ id: 'saveProject' }).then((r) =>
                onNotify(r.ok ? 'success' : 'error', r.ok ? 'Saved locally to IndexedDB' : r.message)
              );
              onClose();
            }}
          >
            Save Project
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              if (project.dirty) {
                setConfirmAction({ kind: 'new' });
              } else {
                runNewProject();
              }
            }}
          >
            New Empty Project
          </Button>
        </div>
      ) : null}

      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <div className="section-label">Saved Projects ({saved.length})</div>
        {saved.length > 0 ? (
          <div style={{ position: 'relative' }}>
            <TextInput
              type="search"
              aria-label="Search saved projects"
              placeholder="Search saved projects..."
              value={savedSearch}
              onClear={() => setSavedSearch('')}
              onChange={(e) => setSavedSearch(e.target.value)}
            />
          </div>
        ) : null}
        {filteredSaved.length === 0 ? (
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            {saved.length === 0 ? 'No locally saved projects yet.' : 'No saved projects match your search.'}
          </div>
        ) : (
          filteredSaved.map((p) => (
            <div
              key={p.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                padding: '8px',
                borderRadius: 'var(--radius-control)',
                backgroundColor: 'var(--surface-sunken)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
                <div
                  style={{
                    width: '40px',
                    height: '28px',
                    borderRadius: '4px',
                    backgroundColor: 'var(--surface-raised)',
                    border: '1px solid var(--border-subtle)',
                    display: 'grid',
                    placeItems: 'center',
                    overflow: 'hidden',
                    flexShrink: 0,
                  }}
                >
                  {p.thumbnailDataUrl ? (
                    <img src={p.thumbnailDataUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  ) : (
                    modeIcon(p.mode)
                  )}
                </div>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: '0.8125rem', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {p.name}
                  </div>
                  <div style={{ fontSize: 'var(--text-xs, 0.6875rem)', color: 'var(--text-muted)' }}>
                    {(p.mode ?? 'video').toUpperCase()}
                    {p.durationSec ? ` • ${formatTimecode(p.durationSec, project.fps, false)}` : ''}
                    {` • ${formatRelativeTime(p.updatedAt)}`}
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', gap: '4px', flexShrink: 0 }}>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    if (project.dirty) {
                      setConfirmAction({ kind: 'open', projectId: p.id, projectName: p.name });
                    } else {
                      runOpenProject(p.id);
                    }
                  }}
                >
                  Open
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Duplicate ${p.name}`}
                  title="Duplicate project"
                  onClick={() =>
                    void dispatch({ id: 'duplicateProject', args: { projectId: p.id } }).then((r) => {
                      onNotify(r.ok ? 'success' : 'error', r.ok ? `Duplicated "${p.name}"` : r.message);
                    })
                  }
                >
                  <Copy size={14} aria-hidden="true" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Delete ${p.name}`}
                  title="Delete saved project"
                  onClick={() => setConfirmAction({ kind: 'delete', projectId: p.id, projectName: p.name })}
                >
                  <Trash2 size={14} color="var(--status-destructive)" aria-hidden="true" />
                </Button>
              </div>
            </div>
          ))
        )}
      </div>

      <ConfirmDialog
        open={confirmAction?.kind === 'new'}
        onClose={() => setConfirmAction(null)}
        isMobile={isMobile}
        title="Unsaved Changes"
        message={`Save changes to "${project.name}" before starting a new project?`}
        confirmLabel="Save & Create New"
        onConfirm={() => {
          void dispatch({ id: 'saveProject' }).then(() => runNewProject());
        }}
        secondaryLabel="Discard Changes"
        onSecondary={runNewProject}
      />

      <ConfirmDialog
        open={confirmAction?.kind === 'open'}
        onClose={() => setConfirmAction(null)}
        isMobile={isMobile}
        title="Unsaved Changes"
        message={`Save changes to "${project.name}" before opening "${confirmAction?.kind === 'open' ? confirmAction.projectName : ''}"?`}
        confirmLabel="Save & Open"
        onConfirm={() => {
          const targetId = confirmAction?.kind === 'open' ? confirmAction.projectId : '';
          void dispatch({ id: 'saveProject' }).then(() => {
            if (targetId) runOpenProject(targetId);
          });
        }}
        secondaryLabel="Discard Changes"
        onSecondary={() => {
          if (confirmAction?.kind === 'open') runOpenProject(confirmAction.projectId);
        }}
      />

      <ConfirmDialog
        open={confirmAction?.kind === 'delete'}
        onClose={() => setConfirmAction(null)}
        isMobile={isMobile}
        title="Delete Saved Project"
        message={`Permanently delete "${confirmAction?.kind === 'delete' ? confirmAction.projectName : ''}" from local browser storage?`}
        confirmLabel="Delete Project"
        confirmVariant="destructive"
        onConfirm={() => {
          if (confirmAction?.kind === 'delete') {
            void dispatch({ id: 'deleteProject', args: { projectId: confirmAction.projectId } }).then((r) => {
              onNotify(r.ok ? 'info' : 'error', r.ok ? 'Saved project deleted' : r.message);
            });
          }
        }}
      />
    </div>
  );

  const mobileProjectFooter = (
    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', width: '100%' }}>
      <Button
        variant="secondary"
        style={{ flex: 1 }}
        onClick={() => {
          void dispatch({ id: 'saveProject' }).then((r) =>
            onNotify(r.ok ? 'success' : 'error', r.ok ? 'Saved locally to IndexedDB' : r.message)
          );
          onClose();
        }}
      >
        Save Project
      </Button>
      <Button
        variant="secondary"
        style={{ flex: 1 }}
        onClick={() => {
          if (project.dirty) {
            setConfirmAction({ kind: 'new' });
          } else {
            runNewProject();
          }
        }}
      >
        New Empty Project
      </Button>
    </div>
  );

  if (isMobile) {
    return (
      <Sheet open={open} onClose={onClose} title="Project" initialSnap="full" footer={mobileProjectFooter}>
        {body}
      </Sheet>
    );
  }
  return (
    <Dialog open={open} onClose={onClose} title="Project" maxWidth="500px">
      {body}
    </Dialog>
  );
}
