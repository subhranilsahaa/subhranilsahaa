import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FolderOpen,
  HelpCircle,
  History,
  Image as ImageIcon,
  Keyboard,
  Layers,
  Monitor,
  Moon,
  PanelRightClose,
  PanelRightOpen,
  Redo2,
  Save,
  Settings,
  Sparkles,
  Sun,
  Undo2,
  Upload,
} from 'lucide-react';
import {
  can,
  dispatch,
  FILTER_PRESETS_INFO,
  formatTimecode,
  getPlayheadSnapshot,
  getPresetThumbnails,
  subscribePlayhead,
  useCapabilities,
  useExport,
  useHistory,
  useMediaLibrary,
  useProcessing,
  useProject,
  useSelection,
  useSettings,
  type EditorMode,
  type ThemeSetting,
} from '@api';
import { FrameLogoMark } from '../components/home/FrameLogoMark';
import { MediaLibrary } from '../components/MediaLibrary';
import { PreviewStage } from '../components/PreviewStage';
import { PropertiesInspector } from '../components/PropertiesInspector';
import { Timeline } from '../components/Timeline';
import { Button } from '../components/ui/Button';
import { SliderControl } from '../components/ui/Controls';

export interface ShellCommonProps {
  isTablet: boolean;
  cropMode: boolean;
  onSetCropMode: (open: boolean) => void;
  onTriggerImport: () => void;
  onOpenExport: () => void;
  onOpenSettings: () => void;
  onOpenProject: () => void;
  onOpenPalette: () => void;
  onOpenShortcutsHelp?: () => void;
  onOpenHome?: () => void;
  pulseImport?: boolean;
  onNotify?: (kind: 'success' | 'error' | 'info', msg: string) => void;
  stageContainerRef?: React.RefObject<HTMLElement | null>;
  clipboardClipIds?: string[];
  onCopyClips?: (ids: string[]) => void;
}

export function nextThemePreference(current: ThemeSetting): ThemeSetting {
  if (current === 'system') return 'light';
  if (current === 'light') return 'dark';
  return 'system';
}

type LeftTab = 'media' | 'effects' | 'overlays' | 'history';

function StatusPlayheadTimecode({ fps }: { fps: number }): React.ReactElement {
  const [tc, setTc] = useState(() => formatTimecode(getPlayheadSnapshot().currentTimeSec, fps));
  useEffect(() => {
    return subscribePlayhead((s) => setTc(formatTimecode(s.currentTimeSec, fps)));
  }, [fps]);
  return <span className="tabular-tc">{tc}</span>;
}

export function DesktopShell({
  isTablet,
  cropMode,
  onSetCropMode,
  onTriggerImport,
  onOpenExport,
  onOpenSettings,
  onOpenProject,
  onOpenPalette,
  onOpenShortcutsHelp,
  onOpenHome,
  pulseImport,
  onNotify,
  stageContainerRef,
  clipboardClipIds = [],
  onCopyClips,
}: ShellCommonProps): React.ReactElement {
  const project = useProject();
  const selection = useSelection();
  const history = useHistory();
  const settings = useSettings();
  const processing = useProcessing();
  const exportState = useExport();
  const media = useMediaLibrary();
  const capabilities = useCapabilities();

  const [leftTab, setLeftTab] = useState<LeftTab>('media');
  const [leftCollapsedOverride, setLeftCollapsedOverride] = useState<boolean | null>(null);
  const [rightCollapsedOverride, setRightCollapsedOverride] = useState<boolean | null>(null);
  const [leftWidthPx, setLeftWidthPx] = useState<number>(() => {
    try {
      const n = Number(localStorage.getItem('frame-left-width'));
      if (Number.isFinite(n) && n >= 200 && n <= 420) return n;
    } catch {
      // ignore
    }
    return 260;
  });
  const [rightWidthPx, setRightWidthPx] = useState<number>(() => {
    try {
      const n = Number(localStorage.getItem('frame-right-width'));
      if (Number.isFinite(n) && n >= 240 && n <= 460) return n;
    } catch {
      // ignore
    }
    return 300;
  });
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const drawerRef = useRef<HTMLElement | null>(null);

  const leftCollapsed = leftCollapsedOverride ?? isTablet;
  const rightCollapsed = rightCollapsedOverride ?? isTablet;
  const setLeftCollapsed = (val: boolean | ((prev: boolean) => boolean)) =>
    setLeftCollapsedOverride((prev) =>
      typeof val === 'function' ? val(prev ?? isTablet) : val
    );
  const setRightCollapsed = (val: boolean | ((prev: boolean) => boolean)) =>
    setRightCollapsedOverride((prev) =>
      typeof val === 'function' ? val(prev ?? isTablet) : val
    );

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
    };
  }, []);

  useEffect(() => {
    if (!isTablet || rightCollapsed) return;
    drawerRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setRightCollapsedOverride(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isTablet, rightCollapsed]);

  const updateLeftWidth = (w: number) => {
    const clamped = Math.max(200, Math.min(420, Math.round(w)));
    setLeftWidthPx(clamped);
    try {
      localStorage.setItem('frame-left-width', String(clamped));
    } catch {
      // ignore
    }
  };

  const updateRightWidth = (w: number) => {
    const clamped = Math.max(240, Math.min(460, Math.round(w)));
    setRightWidthPx(clamped);
    try {
      localStorage.setItem('frame-right-width', String(clamped));
    } catch {
      // ignore
    }
  };

  const activeVisualTarget =
    project.mode === 'photo'
      ? project.activePhotoMediaId
      : selection.itemType === 'clip'
        ? selection.primaryId
        : null;
  const activeAdj =
    project.mode === 'photo' && project.activePhotoMediaId
      ? project.photoConfigsByMediaId[project.activePhotoMediaId]?.adjustments
      : activeVisualTarget
        ? project.clipsById[activeVisualTarget]?.adjustments
        : undefined;
  const presetThumbs = useMemo(() => {
    if (!activeVisualTarget) return {};
    return getPresetThumbnails();
  }, [activeVisualTarget]);
  const [splitPctByMode, setSplitPctByMode] = useState<Record<EditorMode, number>>(() => {
    try {
      const raw = localStorage.getItem('frame-split-by-mode');
      if (raw) return JSON.parse(raw) as Record<EditorMode, number>;
    } catch {
      // ignore
    }
    return { photo: 75, video: 56, audio: 46 };
  });

  const splitPct = splitPctByMode[project.mode] ?? 56;
  const updateSplit = (nextPct: number) => {
    const clamped = Math.max(25, Math.min(82, nextPct));
    const updated = { ...splitPctByMode, [project.mode]: clamped };
    setSplitPctByMode(updated);
    try {
      localStorage.setItem('frame-split-by-mode', JSON.stringify(updated));
    } catch {
      // ignore
    }
  };

  const undoCheck = can('undo');
  const redoCheck = can('redo');
  const photoItems = media.items.filter((m) => m.kind === 'photo' && m.status === 'ready');

  return (
    <div className="desktop-shell-grid" data-testid="desktop-shell">
      {/* Top Toolbar (48px) */}
      <header
        style={{
          gridArea: 'top',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 12px',
          backgroundColor: 'var(--surface-raised)',
          borderBottom: '1px solid var(--border-subtle)',
          gap: '12px',
        }}
      >
        {/* Left Project Controls */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          {onOpenHome ? (
            <Button
              variant="ghost"
              size="icon"
              data-testid="topbar-home-btn"
              aria-label="Home screen"
              title="Frame Home"
              onClick={onOpenHome}
            >
              <FrameLogoMark size={20} />
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="sm"
            onClick={onOpenProject}
            title={project.dirty ? `${project.name} (unsaved changes)` : `${project.name} (saved)`}
          >
            <FolderOpen size={16} aria-hidden="true" />
            <span style={{ fontWeight: 600 }}>{project.name}</span>
            {project.dirty ? (
              <span
                data-testid="project-dirty-dot"
                aria-label="Unsaved changes"
                title="Unsaved changes"
                style={{
                  width: '7px',
                  height: '7px',
                  borderRadius: '9999px',
                  backgroundColor: 'var(--status-warning)',
                  flexShrink: 0,
                }}
              />
            ) : null}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Save project"
            title="Save project (Cmd/Ctrl+S)"
            onClick={() => {
              void dispatch({ id: 'saveProject' }).then((res) => {
                onNotify?.(res.ok ? 'success' : 'error', res.ok ? 'Project saved locally' : res.message);
              });
            }}
          >
            <Save size={16} aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={history.undoLabel ? `Undo: ${history.undoLabel}` : 'Undo'}
            title={undoCheck.enabled ? `Undo: ${history.undoLabel}` : undoCheck.reason}
            disabled={!undoCheck.enabled}
            disabledReason={undoCheck.reason}
            onClick={() => void dispatch({ id: 'undo' })}
          >
            <Undo2 size={16} aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={history.redoLabel ? `Redo: ${history.redoLabel}` : 'Redo'}
            title={redoCheck.enabled ? `Redo: ${history.redoLabel}` : redoCheck.reason}
            disabled={!redoCheck.enabled}
            disabledReason={redoCheck.reason}
            onClick={() => void dispatch({ id: 'redo' })}
          >
            <Redo2 size={16} aria-hidden="true" />
          </Button>
          <Button
            variant="secondary"
            size="sm"
            data-testid="topbar-import-btn"
            className={pulseImport ? 'ui-pulse-once' : undefined}
            onClick={onTriggerImport}
            title="Import local media (Cmd/Ctrl+I)"
          >
            <Upload size={14} aria-hidden="true" /> Import
          </Button>
        </div>

        {/* Center Editor Mode Switch */}
        <nav aria-label="Editor modes" style={{ display: 'flex', alignItems: 'center', gap: '4px', backgroundColor: 'var(--surface-sunken)', padding: '3px', borderRadius: 'var(--radius-control)', border: '1px solid var(--border-subtle)' }}>
          {(['photo', 'video', 'audio'] as EditorMode[]).map((m) => (
            <Button
              key={m}
              size="sm"
              variant={project.mode === m ? 'primary' : 'ghost'}
              aria-pressed={project.mode === m}
              data-testid={`mode-${m}`}
              onClick={() => void dispatch({ id: 'setEditorMode', args: { mode: m } })}
            >
              {m[0]!.toUpperCase() + m.slice(1)}
            </Button>
          ))}
        </nav>

        {/* Right Export & Settings Controls */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Cycle theme (currently ${settings.theme})`}
            title={`Theme: ${settings.theme === 'system' ? `System (${settings.resolvedTheme})` : settings.theme} — click to cycle`}
            onClick={() =>
              void dispatch({
                id: 'setTheme',
                args: { theme: nextThemePreference(settings.theme) },
              })
            }
          >
            {settings.theme === 'system' ? (
              <Monitor size={16} aria-hidden="true" />
            ) : settings.resolvedTheme === 'dark' ? (
              <Sun size={16} aria-hidden="true" />
            ) : (
              <Moon size={16} aria-hidden="true" />
            )}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Command palette"
            title="Command Palette (Cmd/Ctrl+K)"
            onClick={onOpenPalette}
          >
            <Keyboard size={16} aria-hidden="true" />
          </Button>
          {onOpenShortcutsHelp ? (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Keyboard shortcuts reference"
              title="Keyboard shortcuts (?)"
              onClick={onOpenShortcutsHelp}
            >
              <HelpCircle size={16} aria-hidden="true" />
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="icon"
            aria-label="Settings"
            title="Settings & Capabilities"
            onClick={onOpenSettings}
          >
            <Settings size={16} aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={rightCollapsed ? 'Show properties panel' : 'Hide properties panel'}
            title="Toggle properties panel"
            onClick={() => setRightCollapsed((c) => !c)}
          >
            {rightCollapsed ? <PanelRightOpen size={16} aria-hidden="true" /> : <PanelRightClose size={16} aria-hidden="true" />}
          </Button>
          {exportState.job?.status === 'running' ? (
            <Button
              variant="secondary"
              size="sm"
              data-testid="topbar-export-progress"
              onClick={onOpenExport}
              title={`Exporting: ${exportState.job.stepName}`}
            >
              Exporting {exportState.job.progress}%
            </Button>
          ) : null}
          <Button variant="primary" size="sm" data-testid="topbar-export-btn" onClick={onOpenExport} title="Export (Cmd/Ctrl+E)">
            <Download size={14} aria-hidden="true" /> Export
          </Button>
        </div>
      </header>

      {/* Main Middle Area */}
      <div
        style={{
          gridArea: 'body',
          display: 'flex',
          minHeight: 0,
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        {/* Left Media Sidebar (resizable width or 48px collapsed rail) */}
        <aside
          aria-label="Media & Tools Sidebar"
          style={{
            width: leftCollapsed ? '48px' : `${leftWidthPx}px`,
            flexShrink: 0,
            backgroundColor: 'var(--surface-raised)',
            borderRight: '1px solid var(--border-subtle)',
            display: 'flex',
            minHeight: 0,
            position: 'relative',
          }}
        >
          {/* Icon Rail */}
          <div
            style={{
              width: '48px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              padding: '8px 4px',
              gap: '6px',
              borderRight: leftCollapsed ? 'none' : '1px solid var(--border-subtle)',
            }}
          >
            {(
              [
                { id: 'media', label: 'Media library', Icon: ImageIcon },
                { id: 'effects', label: 'Effects & presets', Icon: Sparkles },
                { id: 'overlays', label: 'Overlays', Icon: Layers },
                { id: 'history', label: 'Export history', Icon: History },
              ] as const
            ).map(({ id, label, Icon }) => (
              <Button
                key={id}
                variant={leftTab === id && !leftCollapsed ? 'primary' : 'ghost'}
                size="icon"
                aria-label={label}
                title={label}
                onClick={() => {
                  setLeftTab(id);
                  setLeftCollapsed(false);
                }}
              >
                <Icon size={16} aria-hidden="true" />
              </Button>
            ))}
            <div style={{ flex: 1 }} />
            <Button
              variant="ghost"
              size="icon"
              aria-label={leftCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              onClick={() => setLeftCollapsed((c) => !c)}
            >
              {leftCollapsed ? <ChevronRight size={16} aria-hidden="true" /> : <ChevronLeft size={16} aria-hidden="true" />}
            </Button>
          </div>

          {/* Sidebar Panel Content */}
          {!leftCollapsed ? (
            <div style={{ flex: 1, minWidth: 0, padding: '10px', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
              {leftTab === 'media' ? (
                <MediaLibrary isMobile={false} onTriggerImport={onTriggerImport} onNotify={onNotify} />
              ) : null}

              {leftTab === 'effects' ? (
                <div className="ui-scroll" style={{ display: 'flex', flexDirection: 'column', gap: '8px', overflowY: 'auto' }}>
                  <div className="section-label">Presets</div>
                  {activeAdj?.presetId ? (
                    <SliderControl
                      label="Intensity"
                      min={0}
                      max={100}
                      defaultValue={100}
                      unit="%"
                      value={activeAdj.presetIntensity ?? 100}
                      disabled={!activeVisualTarget}
                      onChange={(v, coalesce) =>
                        void dispatch({
                          id: 'applyPreset',
                          args: {
                            targetId: activeVisualTarget ?? undefined,
                            presetId: activeAdj.presetId!,
                            intensity: v,
                            coalesce,
                          },
                        })
                      }
                    />
                  ) : null}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '6px' }}>
                    {FILTER_PRESETS_INFO.map((p) => {
                      const active = (activeAdj?.presetId ?? 'none') === p.id;
                      const thumb = presetThumbs[p.id];
                      return (
                        <Button
                          key={p.id}
                          variant={active ? 'primary' : 'secondary'}
                          size="sm"
                          disabled={!can('applyPreset').enabled}
                          disabledReason={can('applyPreset').reason}
                          aria-pressed={active}
                          onClick={() => void dispatch({ id: 'applyPreset', args: { presetId: p.id } })}
                          style={{ flexDirection: 'column', height: 'auto', padding: '6px' }}
                        >
                          {thumb ? (
                            <img src={thumb} alt="" style={{ width: '100%', height: '32px', objectFit: 'cover', borderRadius: '4px' }} />
                          ) : null}
                          <span>{p.label}</span>
                        </Button>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {leftTab === 'overlays' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div className="section-label">Overlays ({Object.keys(project.overlaysById).length})</div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      void dispatch({ id: 'addTextOverlay', args: { text: 'Your text' } });
                      setRightCollapsed(false);
                    }}
                  >
                    Add Text Overlay
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={!can('addImageOverlay').enabled}
                    disabledReason={can('addImageOverlay').reason}
                    onClick={() => {
                      void dispatch({ id: 'addImageOverlay', args: {} });
                      setRightCollapsed(false);
                    }}
                  >
                    Add Image Overlay
                  </Button>
                </div>
              ) : null}

              {leftTab === 'history' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div className="section-label">Export History ({exportState.history.length})</div>
                  {exportState.history.length === 0 ? (
                    <p style={{ fontSize: '12px', color: 'var(--text-muted)' }}>No exports yet.</p>
                  ) : (
                    exportState.history.map((j) => (
                      <Button
                        key={j.id}
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          void dispatch({ id: 'openExportHistoryItem', args: { jobId: j.id } });
                          onOpenExport();
                        }}
                      >
                        {j.resultFile?.filename ?? j.config.filename} ({j.status[0]!.toUpperCase() + j.status.slice(1)})
                      </Button>
                    ))
                  )}
                </div>
              ) : null}
            </div>
          ) : null}
          {!leftCollapsed && !isTablet ? (
            <div
              role="separator"
              tabIndex={0}
              aria-orientation="vertical"
              aria-label="Resize left sidebar"
              aria-valuenow={leftWidthPx}
              aria-valuemin={200}
              aria-valuemax={420}
              onDoubleClick={() => updateLeftWidth(260)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowRight') { e.preventDefault(); updateLeftWidth(leftWidthPx + (e.shiftKey ? 24 : 10)); }
                if (e.key === 'ArrowLeft') { e.preventDefault(); updateLeftWidth(leftWidthPx - (e.shiftKey ? 24 : 10)); }
              }}
              onPointerDown={(e) => {
                const startX = e.clientX;
                const startW = leftWidthPx;
                (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                const onMove = (mv: PointerEvent) => updateLeftWidth(startW + (mv.clientX - startX));
                const cleanup = () => {
                  window.removeEventListener('pointermove', onMove);
                  window.removeEventListener('pointerup', cleanup);
                  dragCleanupRef.current = null;
                };
                dragCleanupRef.current = cleanup;
                window.addEventListener('pointermove', onMove);
                window.addEventListener('pointerup', cleanup);
              }}
              style={{
                width: '5px',
                cursor: 'col-resize',
                touchAction: 'none',
                backgroundColor: 'transparent',
                flexShrink: 0,
              }}
            />
          ) : null}
        </aside>

        {/* Center Workspace (Stage + Resizer + Timeline/Filmstrip) */}
        <main
          id="main-editing-area"
          tabIndex={-1}
          style={{
            flex: 1,
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
            minHeight: 0,
          }}
        >
          <div style={{ height: project.mode === 'photo' ? 'calc(100% - 88px)' : `${splitPct}%`, minHeight: '160px' }}>
            <PreviewStage
              isMobile={false}
              isVeryNarrow={false}
              cropMode={cropMode}
              onSetCropMode={onSetCropMode}
              onTriggerImport={onTriggerImport}
              onNotify={onNotify}
              stageContainerRef={stageContainerRef}
            />
          </div>

          {project.mode === 'photo' ? (
            <div
              aria-label="Open photos filmstrip"
              className="ui-scroll"
              style={{
                height: '88px',
                backgroundColor: 'var(--surface-raised)',
                borderTop: '1px solid var(--border-subtle)',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '8px 12px',
                overflowX: 'auto',
              }}
            >
              {photoItems.length === 0 ? (
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                  Import photos to see the filmstrip.
                </span>
              ) : (
                photoItems.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    aria-label={`Edit photo ${p.name}`}
                    onClick={() => void dispatch({ id: 'setActivePhotoMedia', args: { mediaId: p.id } })}
                    style={{
                      width: '96px',
                      height: '64px',
                      flexShrink: 0,
                      padding: 0,
                      borderRadius: 'var(--radius-control)',
                      overflow: 'hidden',
                      border: project.activePhotoMediaId === p.id ? '2px solid var(--accent)' : '1px solid var(--border-subtle)',
                      cursor: 'pointer',
                      backgroundColor: 'var(--surface-sunken)',
                    }}
                  >
                    {p.thumbnailDataUrl ? (
                      <img src={p.thumbnailDataUrl} alt={p.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    ) : null}
                  </button>
                ))
              )}
            </div>
          ) : (
            <>
              {/* Draggable & Keyboard-accessible Vertical Splitter */}
              <div
                role="separator"
                tabIndex={0}
                aria-orientation="horizontal"
                aria-label="Resize preview stage and timeline"
                aria-valuenow={Math.round(splitPct)}
                aria-valuemin={25}
                aria-valuemax={82}
                title="Drag or press ArrowUp/Down to resize; double-click to reset"
                onDoubleClick={() => {
                  const def: Record<EditorMode, number> = { photo: 75, video: 56, audio: 46 };
                  updateSplit(def[project.mode] ?? 56);
                }}
                onKeyDown={(e) => {
                  const step = e.shiftKey ? 5 : 2;
                  if (e.key === 'ArrowUp') { e.preventDefault(); updateSplit(splitPct - step); }
                  if (e.key === 'ArrowDown') { e.preventDefault(); updateSplit(splitPct + step); }
                }}
                onPointerDown={(e) => {
                  const parent = e.currentTarget.parentElement;
                  if (!parent) return;
                  const parentRect = parent.getBoundingClientRect();
                  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                  const onMove = (mv: PointerEvent) => {
                    const pct = ((mv.clientY - parentRect.top) / Math.max(100, parentRect.height)) * 100;
                    updateSplit(pct);
                  };
                  const onUp = () => {
                    window.removeEventListener('pointermove', onMove);
                    window.removeEventListener('pointerup', onUp);
                    dragCleanupRef.current = null;
                  };
                  dragCleanupRef.current = onUp;
                  window.addEventListener('pointermove', onMove);
                  window.addEventListener('pointerup', onUp);
                }}
                style={{
                  height: '6px',
                  cursor: 'row-resize',
                  touchAction: 'none',
                  backgroundColor: 'var(--border-subtle)',
                  flexShrink: 0,
                }}
              />
              <div style={{ flex: 1, minHeight: '140px' }}>
                <Timeline
                  isMobile={false}
                  isLandscapeCompact={false}
                  onOpenLibrary={() => {
                    setLeftTab('media');
                    setLeftCollapsed(false);
                  }}
                  onOpenInspector={() => setRightCollapsed(false)}
                  onNotify={onNotify}
                  clipboardClipIds={clipboardClipIds}
                  onCopyClips={onCopyClips}
                />
              </div>
            </>
          )}
        </main>

        {/* Tablet Drawer Backdrop */}
        {isTablet && !rightCollapsed ? (
          <div
            aria-hidden="true"
            data-testid="tablet-inspector-backdrop"
            onClick={() => setRightCollapsed(true)}
            style={{
              position: 'absolute',
              inset: 0,
              backgroundColor: 'rgba(0,0,0,0.45)',
              zIndex: 35,
            }}
          />
        ) : null}

        {/* Right Properties Panel (resizable, drawer on tablet) */}
        {!rightCollapsed ? (
          <aside
            ref={drawerRef}
            tabIndex={isTablet ? -1 : undefined}
            aria-label="Properties Inspector"
            style={{
              width: `${rightWidthPx}px`,
              maxWidth: isTablet ? '90vw' : undefined,
              flexShrink: 0,
              backgroundColor: 'var(--surface-raised)',
              borderLeft: '1px solid var(--border-subtle)',
              position: isTablet ? 'absolute' : 'relative',
              right: 0,
              top: 0,
              bottom: 0,
              zIndex: isTablet ? 40 : 1,
              boxShadow: isTablet ? 'var(--shadow-overlay)' : 'none',
              display: 'flex',
            }}
          >
            {!isTablet ? (
              <div
                role="separator"
                tabIndex={0}
                aria-orientation="vertical"
                aria-label="Resize inspector panel"
                aria-valuenow={rightWidthPx}
                aria-valuemin={240}
                aria-valuemax={460}
                onDoubleClick={() => updateRightWidth(300)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowLeft') { e.preventDefault(); updateRightWidth(rightWidthPx + (e.shiftKey ? 24 : 10)); }
                  if (e.key === 'ArrowRight') { e.preventDefault(); updateRightWidth(rightWidthPx - (e.shiftKey ? 24 : 10)); }
                }}
                onPointerDown={(e) => {
                  const startX = e.clientX;
                  const startW = rightWidthPx;
                  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                  const onMove = (mv: PointerEvent) => updateRightWidth(startW - (mv.clientX - startX));
                  const cleanup = () => {
                    window.removeEventListener('pointermove', onMove);
                    window.removeEventListener('pointerup', cleanup);
                    dragCleanupRef.current = null;
                  };
                  dragCleanupRef.current = cleanup;
                  window.addEventListener('pointermove', onMove);
                  window.addEventListener('pointerup', cleanup);
                }}
                style={{
                  width: '5px',
                  cursor: 'col-resize',
                  touchAction: 'none',
                  backgroundColor: 'transparent',
                  flexShrink: 0,
                }}
              />
            ) : null}
            <div style={{ flex: 1, minWidth: 0 }}>
              <PropertiesInspector
                isMobile={false}
                onEnterCropMode={() => onSetCropMode(true)}
                onTriggerImport={onTriggerImport}
                onCloseDrawer={isTablet ? () => setRightCollapsed(true) : undefined}
              />
            </div>
          </aside>
        ) : null}
      </div>

      {/* Bottom Status Bar (24px) */}
      <footer
        data-testid="desktop-status-bar"
        style={{
          gridArea: 'status',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          padding: '2px 12px',
          backgroundColor: 'var(--surface-raised)',
          borderTop: '1px solid var(--border-subtle)',
          fontSize: '0.6875rem',
          color: 'var(--text-muted)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <span>
            Performance:{' '}
            {capabilities.effectiveTier === 'A'
              ? 'Full'
              : capabilities.effectiveTier === 'B'
                ? 'Balanced'
                : 'Battery Saver'}
          </span>
          {processing.activeJobs.length > 0 ? (
            <span style={{ color: 'var(--accent)' }}>
              {processing.activeJobs[0]!.label} ({processing.overallProgress}%)
            </span>
          ) : exportState.job?.status === 'running' ? (
            <span style={{ color: 'var(--accent)' }}>
              Exporting: {exportState.job.progress}% — {exportState.job.stepName}
            </span>
          ) : (
            <span>Ready (Local-first)</span>
          )}
          {processing.qualitySteppedDown ? (
            <span style={{ color: 'var(--status-warning)' }}>
              Preview stepped down ({processing.currentEffectivePreviewScale}x)
            </span>
          ) : null}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <span
            className="tabular-tc"
            title="Estimated in-browser cache and derived thumbnails/proxies stored locally"
          >
            Local storage {(processing.memoryUsedBytes / (1024 * 1024)).toFixed(1)} MB
          </span>
          <span className="tabular-tc">
            Zoom {Math.round((settings.timelinePixelsPerSecond / 60) * 100)}%
          </span>
          <StatusPlayheadTimecode fps={project.fps} />
        </div>
      </footer>
    </div>
  );
}
