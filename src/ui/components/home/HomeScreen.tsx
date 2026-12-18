import React, { useId, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Command,
  Download,
  FolderOpen,
  History,
  Keyboard,
  Layers,
  Monitor,
  Moon,
  Settings,
  Shield,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  Upload,
  WifiOff,
  Zap,
} from 'lucide-react';
import {
  dispatch,
  useCapabilities,
  useProject,
  useSettings,
  type EditorMode,
} from '@api';
import { useInstallPrompt } from '../../hooks/useInstallPrompt';
import { useResponsiveShell } from '../../hooks/useResponsiveShell';
import { nextThemePreference } from '../../shells/DesktopShell';
import { Button } from '../ui/Button';
import { FrameLogoMark } from './FrameLogoMark';
import { HeroPreviewVisual } from './HeroPreviewVisual';
import { ModeCards } from './ModeCards';
import { RecentProjectsGrid } from './RecentProjectsGrid';

function detectBestModeForFiles(files: File[]): EditorMode {
  let hasVideo = false;
  let hasImage = false;
  let hasAudio = false;
  for (const f of files) {
    const type = f.type.toLowerCase();
    const name = f.name.toLowerCase();
    if (/\.(avi|wmv|flv|rmvb|heic|heif)$/i.test(name)) continue;
    if (type.startsWith('video/') || /\.(mp4|mov|m4v|webm)$/i.test(name)) {
      hasVideo = true;
    } else if (type.startsWith('audio/') || /\.(mp3|wav|aac|m4a|ogg|flac)$/i.test(name)) {
      hasAudio = true;
    } else if (type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|svg|avif)$/i.test(name)) {
      hasImage = true;
    }
  }
  if (hasVideo) return 'video';
  if (hasImage) return 'photo';
  if (hasAudio) return 'audio';
  return 'video';
}

export interface HomeScreenProps {
  hasWork: boolean;
  dontShowAgain: boolean;
  onChangeDontShowAgain: (next: boolean) => void;
  onDismissToEditor: (options?: { pulseImport?: boolean }) => void;
  onTriggerImport: () => void;
  onOpenProject: () => void;
  onOpenSettings: () => void;
  onOpenShortcutsHelp: () => void;
  onNotify?: (kind: 'success' | 'error' | 'info', msg: string) => void;
}

const STEPS: Array<{ step: string; title: string; text: string }> = [
  {
    step: '1',
    title: 'Import',
    text: 'Drop photos, video clips, or audio directly from your device with zero uploads.',
  },
  {
    step: '2',
    title: 'Edit',
    text: 'Cut on the timeline, grade light and color, crop cleanly, and add overlays.',
  },
  {
    step: '3',
    title: 'Export',
    text: 'Render locally and preview your finished file before downloading or sharing.',
  },
];

const HIGHLIGHTS: Array<{
  title: string;
  description: string;
  Icon: React.FC<{ size?: number; strokeWidth?: number; 'aria-hidden'?: boolean }>;
}> = [
  {
    title: 'Private by design',
    description: 'Every decode, edit, and export runs locally in your browser.',
    Icon: Shield,
  },
  {
    title: 'Fast previews',
    description: 'Automatic proxy scaling keeps playback smooth across devices.',
    Icon: Zap,
  },
  {
    title: 'Non-destructive edits',
    description: 'Full undo and redo history preserves every creative step.',
    Icon: Layers,
  },
  {
    title: 'Works offline (PWA)',
    description: 'Once cached, open Frame anytime without an internet connection.',
    Icon: WifiOff,
  },
  {
    title: 'Mobile friendly',
    description: 'Dedicated portrait layout with touch scrubbing and bottom sheets.',
    Icon: Smartphone,
  },
  {
    title: 'Command palette & shortcuts',
    description: 'Fly through edits with keyboard shortcuts and Cmd/Ctrl+K.',
    Icon: Command,
  },
];

export function HomeScreen({
  hasWork,
  dontShowAgain,
  onChangeDontShowAgain,
  onDismissToEditor,
  onTriggerImport,
  onOpenProject,
  onOpenSettings,
  onOpenShortcutsHelp,
  onNotify,
}: HomeScreenProps): React.ReactElement {
  const project = useProject();
  const settings = useSettings();
  const capabilities = useCapabilities();
  const { canInstall, promptInstall } = useInstallPrompt();
  const { isTouch, shell } = useResponsiveShell();
  const isTouchMobile = isTouch || shell === 'mobile';

  const [dragHover, setDragHover] = useState(false);
  const [liveStatus, setLiveStatus] = useState('');
  const dropDescId = useId();
  const modesSectionId = useId();

  const maxExportLabel =
    capabilities.maxCanvasDimension >= 3840
      ? 'Export up to 4K'
      : capabilities.maxCanvasDimension >= 1920
        ? 'Export up to 1080p'
        : capabilities.maxCanvasDimension > 0
          ? 'Export up to 720p'
          : null;

  const capabilityNotice =
    capabilities.singleThreadedFfmpeg || !capabilities.crossOriginIsolated
      ? 'Your browser will export in single-thread mode, which is slower.'
      : !capabilities.webCodecsVideoEncode
        ? 'WebCodecs unavailable, using compatibility mode.'
        : null;

  const handleDropFiles = async (e: React.DragEvent<HTMLButtonElement>) => {
    e.preventDefault();
    setDragHover(false);
    const files = Array.from(e.dataTransfer.files ?? []);
    if (files.length === 0) return;

    const bestMode = detectBestModeForFiles(files);
    await dispatch({ id: 'setEditorMode', args: { mode: bestMode } });
    const res = await dispatch({ id: 'importFiles', args: { files } });
    const msg = res.ok ? (res.message ?? `Imported ${files.length} file(s)`) : res.message;
    setLiveStatus(msg);
    onNotify?.(res.ok ? 'success' : 'error', msg);
    if (res.ok) {
      onDismissToEditor();
    }
  };

  const handleSelectMode = async (mode: EditorMode) => {
    await dispatch({ id: 'setEditorMode', args: { mode } });
    onDismissToEditor({ pulseImport: true });
  };

  return (
    <div className="home-shell ui-scroll" data-testid="home-screen">
      <a href="#home-primary-cta" className="skip-link">
        Skip to editor actions
      </a>

      {/* Slim Top Bar */}
      <header
        style={{
          borderBottom: '1px solid var(--border-subtle)',
          backgroundColor: 'color-mix(in oklab, var(--surface-base) 86%, transparent)',
          backdropFilter: 'blur(8px)',
          position: 'sticky',
          top: 0,
          zIndex: 20,
          paddingTop: 'env(safe-area-inset-top, 0px)',
        }}
      >
        <div
          className="home-container"
          style={{
            minHeight: '52px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            flexWrap: 'wrap',
            paddingBlock: '6px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <FrameLogoMark size={24} />
            <span style={{ fontWeight: 700, fontSize: '1rem', letterSpacing: '-0.02em' }}>Frame</span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
            <Button variant="ghost" size="sm" onClick={onOpenProject}>
              <FolderOpen size={16} strokeWidth={1.75} aria-hidden="true" /> Open project
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Cycle theme (currently ${settings.theme})`}
              title={`Theme: ${settings.theme === 'system' ? `System (${settings.resolvedTheme})` : settings.theme}`}
              onClick={() =>
                void dispatch({ id: 'setTheme', args: { theme: nextThemePreference(settings.theme) } })
              }
            >
              {settings.theme === 'system' ? (
                <Monitor size={16} strokeWidth={1.75} aria-hidden="true" />
              ) : settings.resolvedTheme === 'dark' ? (
                <Sun size={16} strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <Moon size={16} strokeWidth={1.75} aria-hidden="true" />
              )}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Settings"
              title="Settings"
              onClick={onOpenSettings}
            >
              <Settings size={16} strokeWidth={1.75} aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Keyboard shortcuts"
              title="Keyboard shortcuts (?)"
              onClick={onOpenShortcutsHelp}
            >
              <Keyboard size={16} strokeWidth={1.75} aria-hidden="true" />
            </Button>
            <Button
              variant={hasWork ? 'primary' : 'secondary'}
              size="sm"
              data-testid="home-skip-btn"
              onClick={() => onDismissToEditor()}
            >
              {hasWork ? 'Back to editor' : 'Skip'}
            </Button>
          </div>
        </div>
      </header>

      <main
        id="home-main"
        className="home-container"
        style={{
          paddingBlock: 'clamp(24px, 4vw, 48px)',
          display: 'flex',
          flexDirection: 'column',
          gap: '40px',
        }}
      >
        {/* Non-blocking Capability Notice Banner */}
        {capabilityNotice ? (
          <div
            role="status"
            data-testid="home-capability-banner"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '8px',
              padding: '10px 14px',
              borderRadius: 'var(--radius-panel)',
              backgroundColor: 'color-mix(in oklab, var(--status-warning) 12%, var(--surface-raised))',
              border: '1px solid color-mix(in oklab, var(--status-warning) 45%, var(--border-subtle))',
              fontSize: '0.8125rem',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
              <AlertTriangle size={16} strokeWidth={1.75} style={{ color: 'var(--status-warning)', flexShrink: 0 }} aria-hidden="true" />
              <span>{capabilityNotice}</span>
            </span>
            <Button variant="ghost" size="sm" onClick={onOpenSettings}>
              Learn more
            </Button>
          </div>
        ) : null}

        {/* Hero Section */}
        <section aria-labelledby="home-hero-heading" className="home-hero-grid">
          <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
            <h1
              id="home-hero-heading"
              style={{
                margin: 0,
                fontSize: 'clamp(2rem, 5vw, 3.75rem)',
                fontWeight: 700,
                letterSpacing: '-0.03em',
                lineHeight: 1.06,
              }}
            >
              Edit photos, video and audio. Right in your browser.
            </h1>

            <p
              style={{
                margin: 0,
                fontSize: 'clamp(1rem, 1.8vw, 1.125rem)',
                color: 'var(--text-secondary)',
                maxWidth: '58ch',
                lineHeight: 1.45,
              }}
            >
              Frame runs entirely on your device. No uploads, no accounts, no watermarks.
            </p>

            {/* Primary & Secondary CTAs */}
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}>
              {hasWork ? (
                <>
                  <Button
                    id="home-primary-cta"
                    variant="primary"
                    size="md"
                    onClick={() => onDismissToEditor()}
                  >
                    Back to editor <ArrowRight size={16} strokeWidth={1.75} aria-hidden="true" />
                  </Button>
                  <Button
                    variant="secondary"
                    size="md"
                    onClick={onTriggerImport}
                  >
                    <Upload size={16} strokeWidth={1.75} aria-hidden="true" /> Import media
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    id="home-primary-cta"
                    variant="primary"
                    size="md"
                    data-testid="home-import-btn"
                    onClick={onTriggerImport}
                  >
                    <Upload size={16} strokeWidth={1.75} aria-hidden="true" /> Import media
                  </Button>
                  <Button
                    variant="secondary"
                    size="md"
                    data-testid="home-blank-project-btn"
                    onClick={() => {
                      const el = document.getElementById(modesSectionId);
                      if (el) {
                        el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                      } else {
                        onDismissToEditor();
                      }
                    }}
                  >
                    Start with a blank project
                  </Button>
                </>
              )}
            </div>

            {/* Trust Chips */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '4px 10px',
                  borderRadius: '9999px',
                  backgroundColor: 'var(--surface-raised)',
                  border: '1px solid var(--border-subtle)',
                  fontSize: '0.75rem',
                  color: 'var(--text-secondary)',
                }}
              >
                <ShieldCheck size={14} strokeWidth={1.75} style={{ color: 'var(--status-success)' }} aria-hidden="true" />
                Files stay on your device
              </span>
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '4px 10px',
                  borderRadius: '9999px',
                  backgroundColor: 'var(--surface-raised)',
                  border: '1px solid var(--border-subtle)',
                  fontSize: '0.75rem',
                  color: 'var(--text-secondary)',
                }}
              >
                <WifiOff size={14} strokeWidth={1.75} style={{ color: 'var(--accent-bright)' }} aria-hidden="true" />
                Works offline once loaded
              </span>
              {maxExportLabel ? (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '4px 10px',
                    borderRadius: '9999px',
                    backgroundColor: 'var(--surface-raised)',
                    border: '1px solid var(--border-subtle)',
                    fontSize: '0.75rem',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <Sparkles size={14} strokeWidth={1.75} style={{ color: 'var(--accent-bright)' }} aria-hidden="true" />
                  {maxExportLabel}
                </span>
              ) : null}
            </div>

            {/* Interactive Drop Zone / Device Picker Button */}
            <button
              type="button"
              data-testid="home-dropzone"
              aria-describedby={dropDescId}
              onClick={onTriggerImport}
              onDragOver={(e) => {
                e.preventDefault();
                setDragHover(true);
              }}
              onDragLeave={() => setDragHover(false)}
              onDrop={(e) => void handleDropFiles(e)}
              style={{
                width: '100%',
                minHeight: isTouchMobile ? '76px' : '104px',
                padding: '16px',
                borderRadius: 'var(--radius-overlay)',
                border: isTouchMobile
                  ? '1px solid var(--border-strong)'
                  : `2px dashed ${dragHover ? 'var(--accent-bright)' : 'var(--border-strong)'}`,
                backgroundColor: dragHover ? 'var(--accent-soft)' : 'var(--surface-raised)',
                color: 'var(--text-primary)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                cursor: 'pointer',
                textAlign: 'center',
              }}
            >
              <Upload size={22} strokeWidth={1.75} style={{ color: 'var(--accent-bright)' }} aria-hidden="true" />
              <span style={{ fontWeight: 600, fontSize: 'var(--text-md, 0.875rem)' }}>
                {isTouchMobile ? 'Choose from device' : 'Drop media here or click to choose files'}
              </span>
              <span id={dropDescId} style={{ fontSize: 'var(--text-sm, 0.75rem)', color: 'var(--text-muted)' }}>
                {isTouchMobile
                  ? 'Photos, videos or audio stay on your device'
                  : 'Supports photos, video, and audio • Automatically selects Photo, Video, or Audio mode'}
              </span>
            </button>

            <div className="visually-hidden" aria-live="polite">
              {liveStatus}
            </div>

            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                fontSize: '0.8125rem',
                color: 'var(--text-secondary)',
                cursor: 'pointer',
                minHeight: 'var(--target-size)',
              }}
            >
              <input
                type="checkbox"
                checked={dontShowAgain}
                onChange={(e) => onChangeDontShowAgain(e.target.checked)}
              />
              <span>Don&apos;t show this welcome screen again on startup</span>
            </label>
          </div>

          <div className="home-visual-col">
            <HeroPreviewVisual />
          </div>
        </section>

        {/* Choose a Mode */}
        <section id={modesSectionId} aria-labelledby="home-modes-heading" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <h2 id="home-modes-heading" style={{ margin: 0, fontSize: '1.125rem', fontWeight: 600 }}>
            Start editing by mode
          </h2>
          <ModeCards activeMode={project.mode} onSelectMode={(m) => void handleSelectMode(m)} />
        </section>

        {/* Recent Projects */}
        <RecentProjectsGrid
          onEnterEditor={() => onDismissToEditor()}
          onSeeAllProjects={onOpenProject}
          onNotify={onNotify}
        />

        {/* How It Works */}
        <section aria-labelledby="home-steps-heading" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <h2 id="home-steps-heading" style={{ margin: 0, fontSize: '1.125rem', fontWeight: 600 }}>
            How it works
          </h2>
          <div className="home-steps-grid">
            {STEPS.map((s) => (
              <div key={s.step} className="home-card" style={{ padding: '16px', display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
                <span
                  style={{
                    width: '28px',
                    height: '28px',
                    borderRadius: '9999px',
                    backgroundColor: 'var(--accent)',
                    color: 'var(--accent-fg)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: 700,
                    fontSize: '0.8125rem',
                    flexShrink: 0,
                  }}
                >
                  {s.step}
                </span>
                <div>
                  <div style={{ fontWeight: 600, fontSize: '0.9375rem', marginBottom: '2px' }}>{s.title}</div>
                  <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--text-secondary)', lineHeight: 1.4 }}>{s.text}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Feature Highlights */}
        <section aria-labelledby="home-features-heading" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <h2 id="home-features-heading" style={{ margin: 0, fontSize: '1.125rem', fontWeight: 600 }}>
            Built for speed and privacy
          </h2>
          <div className="home-features-grid">
            {HIGHLIGHTS.map(({ title, description, Icon }) => (
              <div key={title} className="home-card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--accent-bright)' }}>
                  <Icon size={18} strokeWidth={1.75} aria-hidden={true} />
                  <h3 style={{ margin: 0, fontSize: '0.9375rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                    {title}
                  </h3>
                </div>
                <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                  {description}
                </p>
              </div>
            ))}
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer
        style={{
          borderTop: '1px solid var(--border-subtle)',
          backgroundColor: 'var(--surface-raised)',
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        }}
      >
        <div
          className="home-container"
          style={{
            paddingBlock: '18px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '12px',
            fontSize: '0.75rem',
            color: 'var(--text-muted)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <FrameLogoMark size={16} />
            <span>Frame v0.1.0</span>
            <span>&bull;</span>
            <span>Local-first creative suite</span>
            {capabilities.isIosSafari ? (
              <>
                <span>&bull;</span>
                <span>Install on iOS: tap Share then Add to Home Screen</span>
              </>
            ) : null}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            {canInstall ? (
              <Button variant="secondary" size="sm" onClick={() => void promptInstall()}>
                <Download size={14} strokeWidth={1.75} aria-hidden="true" /> Install app
              </Button>
            ) : null}
            <Button variant="ghost" size="sm" onClick={onOpenShortcutsHelp}>
              <Keyboard size={14} strokeWidth={1.75} aria-hidden="true" /> Keyboard shortcuts
            </Button>
            <Button variant="ghost" size="sm" onClick={onOpenSettings}>
              <History size={14} strokeWidth={1.75} aria-hidden="true" /> Settings
            </Button>
          </div>
        </div>
      </footer>
    </div>
  );
}
