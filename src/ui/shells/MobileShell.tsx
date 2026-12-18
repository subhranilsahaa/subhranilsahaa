import React, { useEffect, useRef, useState } from 'react';
import {
  Crop,
  Download,
  FolderOpen,
  Gauge,
  HelpCircle,
  Home,
  Image as ImageIcon,
  Keyboard,
  MoreHorizontal,
  MoreVertical,
  Music,
  Redo2,
  Save,
  Scissors,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Type,
  Undo2,
  Upload,
  Volume2,
} from 'lucide-react';
import {
  can,
  dispatch,
  useExport,
  useHistory,
  useMediaLibrary,
  useProcessing,
  useProject,
  useSettings,
  type EditorMode,
} from '@api';
import { MediaLibrary } from '../components/MediaLibrary';
import { MediaDragGhost } from '../components/mediaDrag';
import { PreviewStage } from '../components/PreviewStage';
import { PropertiesInspector, type InspectorTab } from '../components/PropertiesInspector';
import { Timeline } from '../components/Timeline';
import { Button } from '../components/ui/Button';
import { ProgressBar } from '../components/ui/Controls';
import { Sheet } from '../components/ui/Sheet';
import { nextThemePreference, type ShellCommonProps } from './DesktopShell';

export interface MobileShellProps extends ShellCommonProps {
  isVeryNarrow: boolean;
  isLandscapeCompact: boolean;
  activeSheet: 'media' | 'inspector' | 'overflow' | 'more' | null;
  onSetActiveSheet: (sheet: 'media' | 'inspector' | 'overflow' | 'more' | null) => void;
}

export function MobileShell({
  isVeryNarrow,
  isLandscapeCompact,
  cropMode,
  onSetCropMode,
  onTriggerImport,
  onOpenExport,
  onOpenSettings,
  onOpenProject,
  onOpenPalette,
  onOpenShortcutsHelp,
  onOpenHome,
  onNotify,
  stageContainerRef,
  clipboardClipIds = [],
  onCopyClips,
  activeSheet,
  onSetActiveSheet,
}: MobileShellProps): React.ReactElement {
  const project = useProject();
  const history = useHistory();
  const exportState = useExport();
  const media = useMediaLibrary();
  const processing = useProcessing();
  const settings = useSettings();
  const [trimModeHint, setTrimModeHint] = useState(false);
  const [inspectorReq, setInspectorReq] = useState<{ key: number; tab: InspectorTab } | null>(null);
  const bottomChromeRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = bottomChromeRef.current;
    if (!el) return;
    const syncOffset = () => {
      const h = el.getBoundingClientRect().height;
      if (h > 0) {
        document.documentElement.style.setProperty('--mobile-bottom-offset', `${Math.ceil(h + 8)}px`);
      }
    };
    syncOffset();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(syncOffset);
      ro.observe(el);
    }
    window.addEventListener('resize', syncOffset);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', syncOffset);
      document.documentElement.style.removeProperty('--mobile-bottom-offset');
    };
  }, [exportState.job?.status, processing.activeJobs.length]);

  const openInspectorAt = (tab: InspectorTab, trimHint = false) => {
    setTrimModeHint(trimHint);
    setInspectorReq((prev) => ({ key: (prev?.key ?? 0) + 1, tab }));
    onSetActiveSheet('inspector');
  };

  const undoCheck = can('undo');
  const redoCheck = can('redo');
  const photoItems = media.items.filter((m) => m.kind === 'photo' && m.status === 'ready');

  const toolItems =
    project.mode === 'photo'
      ? [
          {
            id: 'adjust',
            label: 'Adjust',
            Icon: SlidersHorizontal,
            disabled: false,
            onClick: () => openInspectorAt('light'),
          },
          {
            id: 'filters',
            label: 'Filters',
            Icon: Sparkles,
            disabled: false,
            onClick: () => openInspectorAt('color'),
          },
          {
            id: 'crop',
            label: 'Crop',
            Icon: Crop,
            disabled: !can('setCrop').enabled,
            reason: can('setCrop').reason,
            onClick: () => onSetCropMode(!cropMode),
          },
          {
            id: 'text',
            label: 'Text',
            Icon: Type,
            disabled: false,
            onClick: () => {
              void dispatch({ id: 'addTextOverlay', args: { text: 'Your text' } });
              openInspectorAt('overlays');
            },
          },
          {
            id: 'media',
            label: 'Media',
            Icon: ImageIcon,
            disabled: false,
            onClick: () => onSetActiveSheet('media'),
          },
        ]
      : project.mode === 'audio'
        ? [
            {
              id: 'split',
              label: 'Split',
              Icon: Scissors,
              disabled: !can('splitAtPlayhead').enabled,
              reason: can('splitAtPlayhead').reason,
              onClick: () => void dispatch({ id: 'splitAtPlayhead' }),
            },
            {
              id: 'volume',
              label: 'Volume',
              Icon: Volume2,
              disabled: false,
              onClick: () => openInspectorAt('audio'),
            },
            {
              id: 'speed',
              label: 'Speed',
              Icon: Gauge,
              disabled: false,
              onClick: () => openInspectorAt('speed'),
            },
            {
              id: 'fade',
              label: 'Fade',
              Icon: SlidersHorizontal,
              disabled: false,
              onClick: () => openInspectorAt('clip'),
            },
            {
              id: 'media',
              label: 'Media',
              Icon: Upload,
              disabled: false,
              onClick: () => onSetActiveSheet('media'),
            },
          ]
        : [
            {
              id: 'trim',
              label: 'Trim',
              Icon: SlidersHorizontal,
              disabled: false,
              onClick: () => openInspectorAt('clip', true),
            },
            {
              id: 'split',
              label: 'Split',
              Icon: Scissors,
              disabled: !can('splitAtPlayhead').enabled,
              reason: can('splitAtPlayhead').reason,
              onClick: () => void dispatch({ id: 'splitAtPlayhead' }),
            },
            {
              id: 'text',
              label: 'Text',
              Icon: Type,
              disabled: false,
              onClick: () => {
                void dispatch({ id: 'addTextOverlay', args: { text: 'Your text' } });
                openInspectorAt('overlays');
              },
            },
            {
              id: 'media',
              label: 'Media',
              Icon: ImageIcon,
              disabled: false,
              onClick: () => onSetActiveSheet('media'),
            },
            {
              id: 'more',
              label: 'More',
              Icon: MoreHorizontal,
              disabled: false,
              onClick: () => onSetActiveSheet('more'),
            },
          ];

  return (
    <div
      data-testid="mobile-shell"
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100dvh',
        width: '100%',
        backgroundColor: 'var(--surface-base)',
        overflow: 'hidden',
      }}
    >
      {/* Top Bar (single 52px row + safe-area-inset-top) */}
      <header
        data-testid="mobile-topbar"
        style={{
          minHeight: 'calc(52px + env(safe-area-inset-top, 0px))',
          paddingTop: 'env(safe-area-inset-top, 0px)',
          paddingLeft: 'max(8px, env(safe-area-inset-left, 0px))',
          paddingRight: 'max(8px, env(safe-area-inset-right, 0px))',
          backgroundColor: 'var(--surface-raised)',
          borderBottom: '1px solid var(--border-subtle)',
          display: 'flex',
          flexWrap: 'nowrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '4px',
          flexShrink: 0,
        }}
      >
        <Button
          variant="ghost"
          onClick={onOpenProject}
          aria-label={`Project ${project.name}${project.dirty ? ', unsaved changes' : ''}, tap to rename or open`}
          style={{
            minWidth: '44px',
            flex: '1 1 0%',
            overflow: 'hidden',
            justifyContent: 'flex-start',
            gap: '6px',
            paddingInline: '6px',
          }}
        >
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 600 }}>
            {project.name}
          </span>
          {project.dirty ? (
            <span
              data-testid="mobile-project-dirty-dot"
              aria-label="Unsaved changes"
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

        <div className="mobile-header-actions">
          <Button
            variant="ghost"
            size="icon"
            aria-label={history.undoLabel ? `Undo: ${history.undoLabel}` : 'Undo'}
            disabled={!undoCheck.enabled}
            disabledReason={undoCheck.reason}
            onClick={() => void dispatch({ id: 'undo' })}
          >
            <Undo2 size={20} aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={history.redoLabel ? `Redo: ${history.redoLabel}` : 'Redo'}
            disabled={!redoCheck.enabled}
            disabledReason={redoCheck.reason}
            onClick={() => void dispatch({ id: 'redo' })}
          >
            <Redo2 size={20} aria-hidden="true" />
          </Button>
          <Button
            variant="primary"
            size="sm"
            data-testid="mobile-topbar-export-btn"
            aria-label="Export"
            onClick={onOpenExport}
            style={{ minHeight: 'var(--target-size)', minWidth: 'var(--target-size)', flexShrink: 0 }}
          >
            <Download size={16} aria-hidden="true" />
            <span>Export</span>
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Open menu"
            onClick={() => onSetActiveSheet('overflow')}
          >
            <MoreVertical size={20} aria-hidden="true" />
          </Button>
        </div>
      </header>

      {/* Main Content */}
      <main
        id="main-editing-area"
        tabIndex={-1}
        style={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* Preview Stage (flexible height so stage toolbar never clips in portrait or landscape) */}
        <div
          style={{
            flex: project.mode === 'photo' ? '1 1 0%' : isLandscapeCompact ? '0 1 54%' : '0 1 46%',
            minHeight: isLandscapeCompact ? '130px' : '150px',
            display: 'flex',
            flexDirection: 'column',
            minWidth: 0,
          }}
        >
          <PreviewStage
            isMobile={true}
            isVeryNarrow={isVeryNarrow}
            cropMode={cropMode}
            onSetCropMode={onSetCropMode}
            onTriggerImport={onTriggerImport}
            onNotify={onNotify}
            stageContainerRef={stageContainerRef}
          />
        </div>

        {/* Timeline or Photo Filmstrip */}
        {project.mode === 'photo' ? (
          photoItems.length > 0 ? (
            <div
              aria-label="Photo filmstrip"
              className="ui-scroll"
              style={{
                height: '76px',
                backgroundColor: 'var(--surface-raised)',
                borderTop: '1px solid var(--border-subtle)',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '6px 12px',
                overflowX: 'auto',
                flexShrink: 0,
              }}
            >
              {photoItems.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  aria-label={`Select ${p.name}`}
                  onClick={() => void dispatch({ id: 'setActivePhotoMedia', args: { mediaId: p.id } })}
                  style={{
                    width: '76px',
                    height: '54px',
                    flexShrink: 0,
                    padding: 0,
                    borderRadius: 'var(--radius-control)',
                    overflow: 'hidden',
                    border: project.activePhotoMediaId === p.id ? '2px solid var(--accent)' : '1px solid var(--border-subtle)',
                  }}
                >
                  {p.thumbnailDataUrl ? (
                    <img src={p.thumbnailDataUrl} alt={p.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  ) : null}
                </button>
              ))}
            </div>
          ) : null
        ) : (
          <div style={{ flex: '1 1 0%', minHeight: isLandscapeCompact ? '108px' : '120px', display: 'flex', flexDirection: 'column' }}>
            <Timeline
              isMobile={true}
              isLandscapeCompact={isLandscapeCompact}
              onOpenLibrary={() => onSetActiveSheet('media')}
              onOpenInspector={() => openInspectorAt('clip')}
              onNotify={onNotify}
              clipboardClipIds={clipboardClipIds}
              onCopyClips={onCopyClips}
            />
          </div>
        )}
      </main>

      <div ref={bottomChromeRef} style={{ flexShrink: 0 }}>
        {/* Slim Export / Import Progress Strip Above Tool Bar */}
        {exportState.job?.status === 'running' ? (
          <div
            data-testid="mobile-export-progress-strip"
            style={{
              padding: '4px 12px',
              backgroundColor: 'var(--surface-elevated)',
              borderTop: '1px solid var(--border-subtle)',
              flexShrink: 0,
            }}
          >
            <ProgressBar value={exportState.job.progress} label={exportState.job.stepName} />
          </div>
        ) : processing.activeJobs.length > 0 ? (
          <div
            data-testid="mobile-import-progress-strip"
            style={{
              padding: '4px 12px',
              backgroundColor: 'var(--surface-elevated)',
              borderTop: '1px solid var(--border-subtle)',
              flexShrink: 0,
            }}
          >
            <ProgressBar
              value={processing.activeJobs[0]!.progress}
              label={`${processing.activeJobs[0]!.label}…`}
            />
          </div>
        ) : null}

        {/* Fixed Bottom Tool Bar (56px + safe-area-inset-bottom, <= 5 non-scrolling slots) */}
        <nav
          aria-label="Primary editing tools"
          data-testid="mobile-bottom-toolbar"
          style={{
            minHeight: 'calc(56px + env(safe-area-inset-bottom, 0px))',
            paddingBottom: 'env(safe-area-inset-bottom, 0px)',
            paddingLeft: 'max(4px, env(safe-area-inset-left, 0px))',
            paddingRight: 'max(4px, env(safe-area-inset-right, 0px))',
            backgroundColor: 'var(--surface-raised)',
            borderTop: '1px solid var(--border-subtle)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-around',
            gap: '2px',
            overflowX: 'hidden',
            flexShrink: 0,
          }}
        >
          {toolItems.map(({ id, label, Icon, disabled, reason, onClick }) => (
            <button
              key={id}
              type="button"
              disabled={disabled}
              title={disabled ? reason : label}
              aria-label={label}
              data-testid={`mobile-tool-${id}`}
              onClick={onClick}
              style={{
                minHeight: '48px',
                minWidth: '48px',
                flex: '1 1 0%',
                padding: '4px 2px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '2px',
                background: 'transparent',
                border: 'none',
                color: disabled ? 'var(--text-muted)' : 'var(--text-primary)',
                opacity: disabled ? 0.48 : 1,
                cursor: disabled ? 'not-allowed' : 'pointer',
                overflow: 'hidden',
              }}
            >
              <Icon size={20} aria-hidden="true" />
              <span
                style={{
                  fontSize: 'var(--text-xs, 0.75rem)',
                  lineHeight: 1.1,
                  whiteSpace: 'nowrap',
                  maxWidth: '100%',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {label}
              </span>
            </button>
          ))}
        </nav>
      </div>

      <MediaDragGhost />

      {/* Single Mobile Bottom Sheet Slot (never two at once) */}
      <Sheet
        open={activeSheet === 'media'}
        onClose={() => onSetActiveSheet(null)}
        title="Media Library"
        initialSnap="full"
      >
        <MediaLibrary
          isMobile={true}
          onTriggerImport={onTriggerImport}
          onCloseMobileSheet={() => onSetActiveSheet(null)}
          onNotify={onNotify}
        />
      </Sheet>

      <Sheet
        open={activeSheet === 'inspector'}
        onClose={() => {
          setTrimModeHint(false);
          onSetActiveSheet(null);
        }}
        title={trimModeHint ? 'Clip & Adjustments' : 'Properties'}
        initialSnap="half"
      >
        <PropertiesInspector
          isMobile={true}
          requestedTab={inspectorReq}
          onTriggerImport={onTriggerImport}
          onEnterCropMode={() => {
            onSetActiveSheet(null);
            onSetCropMode(true);
          }}
        />
      </Sheet>

      <Sheet
        open={activeSheet === 'more'}
        onClose={() => onSetActiveSheet(null)}
        title="More Video Tools"
        initialSnap="half"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <Button
              variant="secondary"
              disabled={!can('setCrop').enabled}
              disabledReason={can('setCrop').reason}
              onClick={() => {
                onSetActiveSheet(null);
                onSetCropMode(!cropMode);
              }}
            >
              <Crop size={18} aria-hidden="true" /> Crop Frame
            </Button>
            {!can('setCrop').enabled && can('setCrop').reason ? (
              <span style={{ fontSize: 'var(--text-xs, 0.75rem)', color: 'var(--text-muted)', paddingLeft: '4px' }}>
                {can('setCrop').reason}
              </span>
            ) : null}
          </div>
          <Button
            variant="secondary"
            onClick={() => openInspectorAt('color')}
          >
            <Sparkles size={18} aria-hidden="true" /> Color &amp; Filters
          </Button>
          <Button
            variant="secondary"
            onClick={() => openInspectorAt('audio')}
          >
            <Music size={18} aria-hidden="true" /> Audio &amp; Music
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              onSetActiveSheet(null);
              onOpenExport();
            }}
          >
            <Download size={18} aria-hidden="true" /> Export Video
          </Button>
        </div>
      </Sheet>

      <Sheet
        open={activeSheet === 'overflow'}
        onClose={() => onSetActiveSheet(null)}
        title="Menu"
        initialSnap="half"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div className="section-label">Editor Mode</div>
          <div style={{ display: 'flex', gap: '6px' }}>
            {(['photo', 'video', 'audio'] as EditorMode[]).map((m) => (
              <Button
                key={m}
                data-testid={`mobile-mode-${m}`}
                variant={project.mode === m ? 'primary' : 'secondary'}
                style={{ flex: 1 }}
                onClick={() => {
                  void dispatch({ id: 'setEditorMode', args: { mode: m } });
                  onSetActiveSheet(null);
                }}
              >
                {m[0]!.toUpperCase() + m.slice(1)}
              </Button>
            ))}
          </div>

          {onOpenHome ? (
            <Button
              variant="secondary"
              data-testid="mobile-home-btn"
              onClick={() => {
                onSetActiveSheet(null);
                onOpenHome();
              }}
            >
              <Home size={18} aria-hidden="true" /> Home
            </Button>
          ) : null}
          <Button
            variant="secondary"
            onClick={() => {
              onSetActiveSheet(null);
              onTriggerImport();
            }}
          >
            <Upload size={18} aria-hidden="true" /> Import Media
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              onSetActiveSheet(null);
              void dispatch({ id: 'saveProject' }).then((res) => {
                onNotify?.(res.ok ? 'success' : 'error', res.ok ? 'Project saved locally' : res.message);
              });
            }}
          >
            <Save size={18} aria-hidden="true" /> Save Project
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              onSetActiveSheet(null);
              onOpenProject();
            }}
          >
            <FolderOpen size={18} aria-hidden="true" /> Project Actions
          </Button>
          <Button
            variant="secondary"
            onClick={() =>
              void dispatch({
                id: 'setTheme',
                args: { theme: nextThemePreference(settings.theme) },
              })
            }
          >
            <Sun size={18} aria-hidden="true" /> Theme: {settings.theme === 'system' ? `System (${settings.resolvedTheme})` : settings.theme === 'dark' ? 'Dark' : 'Light'}
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              onSetActiveSheet(null);
              onOpenSettings();
            }}
          >
            <Settings size={18} aria-hidden="true" /> Settings &amp; Capabilities
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              onSetActiveSheet(null);
              onOpenPalette();
            }}
          >
            <Keyboard size={18} aria-hidden="true" /> Command Palette
          </Button>
          {onOpenShortcutsHelp ? (
            <Button
              variant="secondary"
              onClick={() => {
                onSetActiveSheet(null);
                onOpenShortcutsHelp();
              }}
            >
              <HelpCircle size={18} aria-hidden="true" /> Keyboard Shortcuts
            </Button>
          ) : null}
        </div>
      </Sheet>
    </div>
  );
}
