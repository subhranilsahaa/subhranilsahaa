import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  dispatch,
  useExport,
  useLastError,
  useMediaLibrary,
  useProject,
  useSelection,
  useSettings,
  type EditorMode,
} from '@api';
import { HomeScreen } from './components/home/HomeScreen';
import { ExportSheetDialog } from './components/ExportSheetDialog';
import {
  CommandPaletteModal,
  ProjectDialog,
  SettingsModal,
  ShortcutsHelpModal,
} from './components/SettingsAndPalette';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { ModalOpenProvider, useModalOpen } from './components/ui/ModalContext';
import { ToastRegion, type ToastItem } from './components/ui/Toast';
import { useEditorShortcuts } from './hooks/useEditorShortcuts';
import { useResponsiveShell } from './hooks/useResponsiveShell';
import { DesktopShell } from './shells/DesktopShell';
import { MobileShell } from './shells/MobileShell';
import './styles/tokens.css';

const SKIP_HERO_STORAGE_KEY = 'frame-skip-hero';

function readInitialSkipHero(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(SKIP_HERO_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeSkipHero(value: boolean): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (value) {
      localStorage.setItem(SKIP_HERO_STORAGE_KEY, '1');
    } else {
      localStorage.removeItem(SKIP_HERO_STORAGE_KEY);
    }
  } catch {
    // ignore storage quota/privacy mode failures
  }
}

function readHomeQueryState(): 'force' | 'suppress' | 'auto' {
  if (typeof window === 'undefined') return 'auto';
  try {
    const params = new URLSearchParams(window.location.search);
    const home = params.get('home');
    if (home === '1') return 'force';
    if (home === '0') return 'suppress';
    if (params.has('fixture')) return 'suppress';
  } catch {
    // ignore
  }
  return 'auto';
}

function inferBestModeFromFiles(files: File[]): EditorMode {
  let hasVideo = false;
  let hasImage = false;
  let hasAudio = false;
  for (const f of files) {
    const type = f.type.toLowerCase();
    const name = f.name.toLowerCase();
    if (/\.(avi|wmv|flv|rmvb|heic|heif)$/i.test(name)) continue;
    if (type.startsWith('video/') || /\.(mp4|mov|m4v|webm)$/i.test(name)) hasVideo = true;
    else if (type.startsWith('audio/') || /\.(mp3|wav|aac|m4a|ogg|flac)$/i.test(name)) hasAudio = true;
    else if (type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|svg|avif)$/i.test(name)) hasImage = true;
  }
  if (hasVideo) return 'video';
  if (hasImage) return 'photo';
  if (hasAudio) return 'audio';
  return 'video';
}

function EditorWorkspace(): React.ReactElement {
  const settings = useSettings();
  const exportState = useExport();
  const project = useProject();
  const media = useMediaLibrary();
  const selection = useSelection();
  const lastError = useLastError();
  const shellInfo = useResponsiveShell();
  const { cropMode, setCropModeFlag } = useModalOpen();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const stageContainerRef = useRef<HTMLElement | null>(null);
  const prevExportStatus = useRef<string | undefined>(exportState.job?.status);

  const [clipboardClipIds, setClipboardClipIds] = useState<string[]>([]);
  const [srAnnouncement, setSrAnnouncement] = useState<string>('');
  const [homeQuery] = useState<'force' | 'suppress' | 'auto'>(() => readHomeQueryState());
  const [dontShowAgain, setDontShowAgain] = useState<boolean>(() => readInitialSkipHero());
  const [homeDismissedSession, setHomeDismissedSession] = useState<boolean>(false);
  const [homeRequestedByUser, setHomeRequestedByUser] = useState<boolean>(false);
  const [pulseImport, setPulseImport] = useState<boolean>(false);
  const [enteredFromHome, setEnteredFromHome] = useState<boolean>(false);

  const [modalKind, setModalKind] = useState<'export' | 'settings' | 'project' | 'palette' | 'shortcuts' | null>(null);
  const [mobileSheet, setMobileSheet] = useState<'media' | 'inspector' | 'overflow' | 'more' | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const hasWork = Object.keys(project.clipsById).length > 0 || media.items.length > 0;
  const showHomeScreen = homeRequestedByUser
    ? true
    : homeDismissedSession || hasWork
      ? false
      : homeQuery === 'force'
        ? true
        : homeQuery === 'suppress' || dontShowAgain
          ? false
          : true;

  const dismissHomeToEditor = useCallback((options?: { pulseImport?: boolean }) => {
    setHomeRequestedByUser(false);
    setHomeDismissedSession(true);
    setEnteredFromHome(true);
    if (options?.pulseImport) {
      setPulseImport(true);
    }
  }, []);

  useEffect(() => {
    if (!pulseImport) return;
    const t = setTimeout(() => setPulseImport(false), 1100);
    return () => clearTimeout(t);
  }, [pulseImport]);

  const notify = useCallback(
    (
      kind: 'success' | 'error' | 'info',
      message: string,
      action?: ToastItem['action']
    ) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      setSrAnnouncement(message);
      setToasts((prev) => [...prev.slice(-1), { id, kind, message, action }]);
      const delay = kind === 'error' ? 8000 : action ? null : 4000;
      if (delay !== null) {
        setTimeout(() => {
          setToasts((prev) => prev.filter((t) => t.id !== id));
        }, delay);
      }
    },
    []
  );

  // Apply resolved theme to document root for CSS custom properties & browser scrollbars
  useEffect(() => {
    document.documentElement.dataset.theme = settings.resolvedTheme;
  }, [settings.resolvedTheme]);

  // Listen for waiting service worker updates
  useEffect(() => {
    const handler = (event: Event) => {
      const reg = (event as CustomEvent<ServiceWorkerRegistration>).detail;
      notify('info', 'A new version of Frame is ready.', {
        label: 'Reload',
        onClick: () => {
          (window as unknown as { __frameSwReloading?: boolean }).__frameSwReloading = true;
          if (reg?.waiting) {
            reg.waiting.postMessage({ type: 'SKIP_WAITING' });
          } else {
            window.location.reload();
          }
        },
      });
    };
    window.addEventListener('frame:sw-waiting', handler);
    return () => window.removeEventListener('frame:sw-waiting', handler);
  }, [notify]);

  // Surface export completion & engine errors via non-blocking toasts
  useEffect(() => {
    const cur = exportState.job?.status;
    if (prevExportStatus.current !== cur && cur === 'completed') {
      const msg = `Export complete: ${exportState.resultFile?.filename ?? 'Ready'}`;
      queueMicrotask(() => notify('success', msg));
    } else if (prevExportStatus.current !== cur && cur === 'failed') {
      const msg = exportState.job?.errorMessage ?? 'Export failed';
      queueMicrotask(() => notify('error', msg));
    }
    prevExportStatus.current = cur;
  }, [exportState.job?.status, exportState.job?.errorMessage, exportState.resultFile?.filename, notify]);

  useEffect(() => {
    if (lastError) {
      const msg = lastError.message;
      queueMicrotask(() => notify('error', msg));
    }
  }, [lastError, notify]);

  useEffect(() => {
    if (!project.dirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [project.dirty]);

  const triggerImport = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const openModal = useCallback((kind: 'export' | 'settings' | 'project' | 'palette' | 'shortcuts') => {
    setMobileSheet(null);
    setModalKind(kind);
  }, []);

  useEditorShortcuts({
    onOpenExport: () => openModal('export'),
    onTriggerImport: triggerImport,
    onOpenCommandPalette: () => openModal('palette'),
    onOpenShortcutsHelp: () => openModal('shortcuts'),
    onCloseCropMode: () => setCropModeFlag(false),
    onToggleFullscreen: () => {
      const target = stageContainerRef.current;
      if (!target) return;
      if (document.fullscreenElement) {
        void document.exitFullscreen?.().catch(() => {});
      } else {
        void target.requestFullscreen?.().catch(() => {
          notify('info', 'Fullscreen mode is unavailable in this browser context.');
        });
      }
    },
    onFitTimeline: () => {
      const fitPps = Math.max(15, Math.min(240, Math.round(520 / Math.max(1, project.durationSec))));
      void dispatch({ id: 'setTimelineZoom', args: { pixelsPerSecond: fitPps } });
    },
    onZoomTimeline: (deltaPps) => {
      const next = Math.max(15, Math.min(240, settings.timelinePixelsPerSecond + deltaPps));
      void dispatch({ id: 'setTimelineZoom', args: { pixelsPerSecond: next } });
    },
    onCopyClips: () => {
      if (selection.itemType === 'clip' && selection.selectedIds.length > 0) {
        setClipboardClipIds([...selection.selectedIds]);
        notify('info', `Copied ${selection.selectedIds.length} clip(s)`);
      }
    },
    onPasteClips: () => {
      const ids = clipboardClipIds.filter((id) => Boolean(project.clipsById[id]));
      if (ids.length === 0) {
        notify('info', 'Nothing in clip clipboard');
        return;
      }
      void dispatch({ id: 'selectItems', args: { ids, itemType: 'clip' } }).then(() =>
        dispatch({ id: 'duplicateSelection' })
      );
    },
    onNotify: notify,
  });

  const isMobile = shellInfo.shell === 'mobile';

  return (
    <ErrorBoundary projectSnapshot={project}>
      <div
        className={`ui-root${enteredFromHome && !showHomeScreen ? ' ui-fade-in' : ''}`}
        data-testid="main-editor-ui"
        data-reduce-motion={settings.reduceMotion ? 'true' : 'false'}
      >
        <div className="visually-hidden" aria-live="polite">
          {srAnnouncement}
        </div>
        {!showHomeScreen ? (
          <>
            <a href="#main-editing-area" className="skip-link">
              Skip to editor workspace
            </a>
            {project.mode !== 'photo' ? (
              <a href="#timeline-region" className="skip-link">
                Skip to timeline
              </a>
            ) : null}
          </>
        ) : null}
        <input
          ref={fileInputRef}
          type="file"
          multiple
          tabIndex={-1}
          aria-hidden="true"
          accept="image/*,video/*,audio/*,.mp4,.mov,.m4v,.webm,.mp3,.wav,.m4a,.aac,.ogg,.flac"
          aria-label="Import media files"
          className="ui-file-input-hidden"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = '';
            if (files.length === 0) return;

            notify('info', `Importing ${files.length} file(s)…`);
            const bestMode = !hasWork ? inferBestModeFromFiles(files) : null;
            void (bestMode ? dispatch({ id: 'setEditorMode', args: { mode: bestMode } }) : Promise.resolve())
              .then(() => dispatch({ id: 'importFiles', args: { files } }))
              .then((res) => {
                if (!res.ok) {
                  notify('error', res.message || 'Import failed.');
                  return;
                }
                const items = Array.isArray(res.data) ? (res.data as Array<{ status?: string }>) : [];
                const readyCount = items.filter((m) => m.status === 'ready').length;
                const msg = res.message || `Imported ${files.length} file(s).`;
                notify(readyCount === 0 && items.length > 0 ? 'error' : 'success', msg);
                if (items.length > 0) {
                  dismissHomeToEditor();
                }
              })
              .catch((err) => {
                notify('error', err instanceof Error ? err.message : 'Unable to import selected files.');
              });
          }}
        />

        {showHomeScreen ? (
          <HomeScreen
            hasWork={hasWork}
            dontShowAgain={dontShowAgain}
            onChangeDontShowAgain={(next) => {
              setDontShowAgain(next);
              writeSkipHero(next);
            }}
            onDismissToEditor={dismissHomeToEditor}
            onTriggerImport={triggerImport}
            onOpenProject={() => openModal('project')}
            onOpenSettings={() => openModal('settings')}
            onOpenShortcutsHelp={() => openModal('shortcuts')}
            onNotify={notify}
          />
        ) : isMobile ? (
          <MobileShell
            isTablet={false}
            isVeryNarrow={shellInfo.isVeryNarrow}
            isLandscapeCompact={shellInfo.isLandscapeCompact}
            cropMode={cropMode}
            onSetCropMode={setCropModeFlag}
            onTriggerImport={triggerImport}
            onOpenExport={() => openModal('export')}
            onOpenSettings={() => openModal('settings')}
            onOpenProject={() => openModal('project')}
            onOpenPalette={() => openModal('palette')}
            onOpenShortcutsHelp={() => openModal('shortcuts')}
            onOpenHome={() => setHomeRequestedByUser(true)}
            pulseImport={pulseImport}
            onNotify={notify}
            stageContainerRef={stageContainerRef}
            clipboardClipIds={clipboardClipIds}
            onCopyClips={(ids) => {
              setClipboardClipIds(ids);
              notify('info', `Copied ${ids.length} clip(s)`);
            }}
            activeSheet={modalKind ? null : mobileSheet}
            onSetActiveSheet={(s) => {
              setModalKind(null);
              setMobileSheet(s);
            }}
          />
        ) : (
          <DesktopShell
            isTablet={shellInfo.shell === 'tablet'}
            cropMode={cropMode}
            onSetCropMode={setCropModeFlag}
            onTriggerImport={triggerImport}
            onOpenExport={() => openModal('export')}
            onOpenSettings={() => openModal('settings')}
            onOpenProject={() => openModal('project')}
            onOpenPalette={() => openModal('palette')}
            onOpenShortcutsHelp={() => openModal('shortcuts')}
            onOpenHome={() => setHomeRequestedByUser(true)}
            pulseImport={pulseImport}
            onNotify={notify}
            stageContainerRef={stageContainerRef}
            clipboardClipIds={clipboardClipIds}
            onCopyClips={(ids) => {
              setClipboardClipIds(ids);
              notify('info', `Copied ${ids.length} clip(s)`);
            }}
          />
        )}

        <ExportSheetDialog
          open={modalKind === 'export'}
          onClose={() => setModalKind(null)}
          isMobile={isMobile}
          onNotify={notify}
        />

        <SettingsModal
          open={modalKind === 'settings'}
          onClose={() => setModalKind(null)}
          isMobile={isMobile}
          onOpenShortcutsHelp={() => openModal('shortcuts')}
          onNotify={notify}
        />

        <ProjectDialog
          open={modalKind === 'project'}
          onClose={() => setModalKind(null)}
          isMobile={isMobile}
          onNotify={notify}
          onAfterOpenProject={() => dismissHomeToEditor()}
        />

        <CommandPaletteModal
          open={modalKind === 'palette'}
          onClose={() => setModalKind(null)}
          isMobile={isMobile}
          onTriggerImport={triggerImport}
          onOpenExport={() => openModal('export')}
          onOpenProject={() => openModal('project')}
          onOpenSettings={() => openModal('settings')}
          onOpenShortcutsHelp={() => openModal('shortcuts')}
          onNotify={notify}
        />

        <ShortcutsHelpModal
          open={modalKind === 'shortcuts'}
          onClose={() => setModalKind(null)}
          isMobile={isMobile}
        />

        <ToastRegion
          toasts={toasts}
          isMobile={isMobile}
          onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
          onDismissAll={() => setToasts([])}
        />
      </div>
    </ErrorBoundary>
  );
}

export default function EditorUI(): React.ReactElement {
  return (
    <ModalOpenProvider>
      <EditorWorkspace />
    </ModalOpenProvider>
  );
}
