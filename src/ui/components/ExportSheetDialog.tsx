import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BatteryCharging,
  ChevronDown,
  ChevronRight,
  Download,
  History,
  Lock,
  RotateCcw,
  Share2,
  Trash2,
  Unlock,
  XCircle,
} from 'lucide-react';
import {
  attachExportPreview,
  can,
  dispatch,
  downloadExportResult,
  shareExportResult,
  useCapabilities,
  useExport,
  useMediaLibrary,
  useProcessing,
  useProject,
  useSelection,
  type ExportConfig,
} from '@api';
import { Button } from './ui/Button';
import { Card } from './ui/Card';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { ProgressBar, SliderControl } from './ui/Controls';
import { Dialog } from './ui/Dialog';
import { Select } from './ui/Select';
import { Sheet } from './ui/Sheet';
import { NumberInput, TextInput } from './ui/TextInput';

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  return `${Math.max(0.1, bytes / 1024).toFixed(1)} KB`;
}

function sanitizeFilenameBase(raw: string, ext: string): string {
  let clean = raw.replace(/[<>:"/\\|?*]/g, '').trim();
  const suffixRe = new RegExp(`\\.${ext}$`, 'i');
  clean = clean.replace(suffixRe, '');
  return clean;
}

function formatHistoryStatus(status: string): string {
  if (!status) return '';
  return status[0]!.toUpperCase() + status.slice(1);
}

export function ExportSheetDialog({
  open,
  onClose,
  isMobile,
  onNotify,
}: {
  open: boolean;
  onClose: () => void;
  isMobile: boolean;
  onNotify: (kind: 'success' | 'error' | 'info', msg: string) => void;
}): React.ReactElement {
  const project = useProject();
  const exportState = useExport();
  const capabilities = useCapabilities();
  const processing = useProcessing();
  const media = useMediaLibrary();
  const selection = useSelection();
  const previewRef = useRef<HTMLDivElement | null>(null);

  const [customResOpen, setCustomResOpen] = useState(false);
  const [lockAspect, setLockAspect] = useState(true);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [filenameDraft, setFilenameDraft] = useState<{ base: string; dirty: boolean } | null>(null);

  const cfg = exportState.config;
  const job = exportState.job;
  const startCheck = can('startExport');

  const activePhoto =
    project.mode === 'photo' && project.activePhotoMediaId
      ? media.items.find((m) => m.id === project.activePhotoMediaId)
      : undefined;

  useEffect(() => {
    const el = previewRef.current;
    const jobId = exportState.resultFile?.jobId;
    if (!open || !el || !jobId) return;
    let cleanup: (() => void) | undefined;
    void attachExportPreview(el, jobId).then((fn) => {
      cleanup = fn;
    });
    return () => cleanup?.();
  }, [open, exportState.resultFile?.jobId]);

  const formatsForMode: Array<{ value: ExportConfig['format']; label: string }> =
    project.mode === 'photo'
      ? [
          { value: 'png', label: 'PNG (Lossless)' },
          { value: 'jpg', label: 'JPG (Compact)' },
          { value: 'webp', label: 'WebP' },
        ]
      : project.mode === 'audio'
        ? [
            { value: 'wav', label: 'WAV (Uncompressed PCM)' },
            { value: 'mp3', label: 'MP3' },
            { value: 'aac', label: 'AAC' },
          ]
        : [
            { value: 'mp4', label: 'MP4 (H.264/AAC)' },
            { value: 'webm', label: 'WebM (VP8/VP9)' },
          ];

  const isLossless = cfg.format === 'png' || cfg.format === 'wav';
  const rawNameValue = filenameDraft?.dirty ? filenameDraft.base : cfg.filename;
  const cleanNameBase = sanitizeFilenameBase(rawNameValue, cfg.format);
  const filenameError = !cleanNameBase ? 'Enter a valid output filename.' : null;
  const resolvedFilename = `${cleanNameBase || 'frame-export'}.${cfg.format}`;

  const presets = [
    ...(project.mode === 'photo'
      ? [
          {
            value: 'original',
            label: activePhoto?.width
              ? `Original (${activePhoto.width}×${activePhoto.height})`
              : 'Original Size',
          },
        ]
      : []),
    { value: '3840x2160', label: '4K UHD (3840×2160)' },
    { value: '1920x1080', label: 'YouTube 1080p (1920×1080)' },
    { value: '1280x720', label: 'HD 720p (1280×720)' },
    { value: '1080x1920', label: 'Reels / TikTok 9:16 (1080×1920)' },
    { value: '1080x1080', label: 'Square 1:1 (1080×1080)' },
    { value: '960x540', label: 'Draft 540p (960×540)' },
    { value: 'custom', label: `Custom (${cfg.width}×${cfg.height})...` },
  ];

  const currentResVal =
    project.mode === 'photo' && cfg.useOriginalSize
      ? 'original'
      : customResOpen || !presets.some((p) => p.value === `${cfg.width}x${cfg.height}`)
        ? 'custom'
        : `${cfg.width}x${cfg.height}`;

  const hasValidInOut =
    project.inPointSec !== null &&
    project.outPointSec !== null &&
    project.outPointSec > project.inPointSec;
  const hasClipSelection =
    selection.itemType === 'clip' && selection.selectedIds.length > 0;

  const body = (
    <div data-testid="export-panel-content" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {/* Configuration */}
      <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: '10px' }}>
        <Select
          label="Format"
          aria-label="Export format"
          value={cfg.format}
          options={formatsForMode}
          onChange={(e) =>
            void dispatch({
              id: 'setExportConfig',
              args: { config: { format: e.target.value as ExportConfig['format'] } },
            })
          }
        />

        <div>
          <TextInput
            label={`Filename (${resolvedFilename})`}
            aria-label="Export filename"
            value={rawNameValue}
            error={filenameError}
            onChange={(e) => {
              const raw = e.target.value;
              setFilenameDraft({ base: raw, dirty: true });
              const cleaned = sanitizeFilenameBase(raw, cfg.format);
              if (cleaned) {
                void dispatch({
                  id: 'setExportConfig',
                  args: { config: { filename: cleaned } },
                });
              }
            }}
            onBlur={() => {
              const cleaned = sanitizeFilenameBase(rawNameValue, cfg.format) || 'frame-export';
              setFilenameDraft(null);
              void dispatch({ id: 'setExportConfig', args: { config: { filename: cleaned } } });
            }}
          />
        </div>

        {project.mode !== 'audio' ? (
          <Select
            label="Resolution Preset"
            aria-label="Export resolution"
            value={currentResVal}
            options={presets}
            onChange={(e) => {
              const v = e.target.value;
              if (v === 'original') {
                setCustomResOpen(false);
                void dispatch({
                  id: 'setExportConfig',
                  args: {
                    config: {
                      useOriginalSize: true,
                      width: activePhoto?.width ?? cfg.width,
                      height: activePhoto?.height ?? cfg.height,
                    },
                  },
                });
                return;
              }
              if (v === 'custom') {
                setCustomResOpen(true);
                void dispatch({ id: 'setExportConfig', args: { config: { useOriginalSize: false } } });
                return;
              }
              setCustomResOpen(false);
              const [w, h] = v.split('x').map(Number);
              if (w && h) {
                void dispatch({
                  id: 'setExportConfig',
                  args: { config: { useOriginalSize: false, width: w, height: h } },
                });
              }
            }}
          />
        ) : null}

        {project.mode === 'video' ? (
          <Select
            label="Frame Rate"
            aria-label="Export frame rate"
            value={String(cfg.fps)}
            options={[
              { value: '24', label: '24 fps (Cinema)' },
              { value: '30', label: '30 fps (Standard)' },
              { value: '60', label: '60 fps (Smooth)' },
            ]}
            onChange={(e) =>
              void dispatch({ id: 'setExportConfig', args: { config: { fps: Number(e.target.value) } } })
            }
          />
        ) : null}

        {project.mode !== 'photo' ? (
          <Select
            label="Export Range"
            aria-label="Export range"
            value={cfg.range ?? 'project'}
            options={[
              { value: 'project', label: 'Entire project' },
              {
                value: 'inOut',
                label: hasValidInOut
                  ? `In – Out (${(project.outPointSec! - project.inPointSec!).toFixed(1)}s)`
                  : 'In – Out (set I & O points first)',
                disabled: !hasValidInOut,
              },
              {
                value: 'selection',
                label: hasClipSelection
                  ? `Selected clips (${selection.selectedIds.length})`
                  : 'Selected clips (none selected)',
                disabled: !hasClipSelection,
              },
            ]}
            onChange={(e) =>
              void dispatch({
                id: 'setExportConfig',
                args: { config: { range: e.target.value as 'project' | 'inOut' | 'selection' } },
              })
            }
          />
        ) : null}

        {(cfg.format === 'mp3' || cfg.format === 'aac') ? (
          <Select
            label="Audio Bitrate"
            aria-label="Audio bitrate"
            value={String(cfg.audioBitrateKbps)}
            options={[
              { value: '128', label: '128 kbps (Standard)' },
              { value: '192', label: '192 kbps (High)' },
              { value: '256', label: '256 kbps' },
              { value: '320', label: '320 kbps (Max)' },
            ]}
            onChange={(e) =>
              void dispatch({
                id: 'setExportConfig',
                args: { config: { audioBitrateKbps: Number(e.target.value) } },
              })
            }
          />
        ) : null}
      </div>

      {/* Custom Width × Height */}
      {project.mode !== 'audio' && currentResVal === 'custom' ? (
        <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-end' }}>
          <div style={{ flex: 1 }}>
            <NumberInput
              label="Width"
              min={64}
              max={7680}
              value={cfg.width}
              onChange={(e) => {
                const w = Math.max(64, Math.min(7680, Number(e.target.value) || 64));
                const nextH = lockAspect && cfg.width > 0 ? Math.max(64, Math.round((w * cfg.height) / cfg.width)) : cfg.height;
                void dispatch({
                  id: 'setExportConfig',
                  args: { config: { useOriginalSize: false, width: w, height: nextH } },
                });
              }}
            />
          </div>
          <Button
            variant={lockAspect ? 'primary' : 'ghost'}
            size="icon"
            aria-label={lockAspect ? 'Unlock aspect ratio' : 'Lock aspect ratio'}
            title="Lock aspect ratio"
            onClick={() => setLockAspect((v) => !v)}
          >
            {lockAspect ? <Lock size={14} aria-hidden="true" /> : <Unlock size={14} aria-hidden="true" />}
          </Button>
          <div style={{ flex: 1 }}>
            <NumberInput
              label="Height"
              min={64}
              max={4320}
              value={cfg.height}
              onChange={(e) => {
                const h = Math.max(64, Math.min(4320, Number(e.target.value) || 64));
                const nextW = lockAspect && cfg.height > 0 ? Math.max(64, Math.round((h * cfg.width) / cfg.height)) : cfg.width;
                void dispatch({
                  id: 'setExportConfig',
                  args: { config: { useOriginalSize: false, width: nextW, height: h } },
                });
              }}
            />
          </div>
        </div>
      ) : null}

      {!isLossless ? (
        <SliderControl
          label="Quality"
          min={20}
          max={100}
          defaultValue={85}
          unit="%"
          value={cfg.quality}
          onChange={(v) => void dispatch({ id: 'setExportConfig', args: { config: { quality: v } } })}
        />
      ) : (
        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
          {cfg.format.toUpperCase()} is lossless — output uses full fidelity.
        </div>
      )}

      {project.mode === 'video' ? (
        <div>
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              minHeight: 'var(--target-size)',
              background: 'transparent',
              border: 'none',
              padding: 0,
              color: 'var(--text-secondary)',
              fontSize: 'var(--text-sm, 0.75rem)',
              cursor: 'pointer',
            }}
          >
            {showAdvanced ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
            Advanced bitrate settings
          </button>
          {showAdvanced ? (
            <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: '8px', marginTop: '8px' }}>
              <SliderControl
                label="Video Bitrate"
                min={500}
                max={25000}
                step={500}
                defaultValue={5000}
                unit=" kbps"
                value={cfg.videoBitrateKbps}
                onChange={(v) =>
                  void dispatch({ id: 'setExportConfig', args: { config: { videoBitrateKbps: v } } })
                }
              />
              <Select
                label="Audio Bitrate"
                value={String(cfg.audioBitrateKbps)}
                options={[
                  { value: '128', label: '128 kbps' },
                  { value: '192', label: '192 kbps' },
                  { value: '256', label: '256 kbps' },
                  { value: '320', label: '320 kbps' },
                ]}
                onChange={(e) =>
                  void dispatch({
                    id: 'setExportConfig',
                    args: { config: { audioBitrateKbps: Number(e.target.value) } },
                  })
                }
              />
            </div>
          ) : null}
        </div>
      ) : null}

      <Card style={{ fontSize: '0.75rem', display: 'flex', flexDirection: 'column', gap: '4px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span>Estimated Output Size:</span>
          <strong className="tabular-tc">{formatBytes(exportState.estimatedSizeBytes)}</strong>
        </div>
        {exportState.limitations.map((lim, i) => (
          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--status-warning)' }}>
            <AlertTriangle size={13} aria-hidden="true" />
            <span>{lim}</span>
          </div>
        ))}
        {(isMobile || exportState.mobileBatteryWarning) ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--text-muted)' }}>
            <BatteryCharging size={13} aria-hidden="true" />
            <span>
              Keep this tab open during export.{' '}
              {processing.wakeLockActive
                ? 'Screen wake lock active during encoding.'
                : 'Keep your screen awake manually.'}
            </span>
          </div>
        ) : null}
      </Card>

      {!startCheck.enabled ? (
        <div style={{ fontSize: '0.75rem', color: 'var(--status-warning)' }}>{startCheck.reason}</div>
      ) : null}

      {/* Action Buttons (inline on desktop, sticky footer in mobile sheet) */}
      {!isMobile ? (
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <Button
            variant="primary"
            disabled={!startCheck.enabled || Boolean(filenameError)}
            disabledReason={filenameError ?? startCheck.reason}
            onClick={() => void dispatch({ id: 'startExport', args: {} })}
            style={{ flex: 1 }}
          >
            {job?.status === 'running' ? 'Exporting...' : `Start ${cfg.format.toUpperCase()} Export`}
          </Button>
          {job?.status === 'running' ? (
            <Button variant="destructive" onClick={() => setConfirmCancel(true)}>
              Cancel
            </Button>
          ) : null}
        </div>
      ) : null}

      {/* Job Progress / Result / Failure */}
      {job ? (
        <div
          style={{
            padding: '10px',
            borderRadius: 'var(--radius-panel)',
            border: '1px solid var(--border-strong)',
            backgroundColor: 'var(--surface-sunken)',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          {job.status === 'running' ? (
            <ProgressBar
              value={job.progress}
              label={`${job.stepName}${job.estimatedRemainingSec ? ` (~${job.estimatedRemainingSec}s left)` : ''}`}
            />
          ) : null}

          {job.status === 'cancelled' ? (
            <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
              Export cancelled. No file was created.
            </div>
          ) : null}

          {job.status === 'failed' ? (
            <div role="alert" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--status-destructive)' }}>
                <XCircle size={16} aria-hidden="true" />
                <strong>Failed during: {job.failingStep ?? job.stepName}</strong>
              </div>
              <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                {job.errorMessage}
              </p>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => void dispatch({ id: 'retryExport', args: { lowerResolution: false } })}
                >
                  <RotateCcw size={13} aria-hidden="true" /> Retry
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void dispatch({ id: 'retryExport', args: { lowerResolution: true } })}
                >
                  Retry at Lower Resolution
                </Button>
              </div>
            </div>
          ) : null}

          {job.status === 'completed' && exportState.resultFile ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', gap: '8px', flexWrap: 'wrap' }}>
                <strong>{exportState.resultFile.filename}</strong>
                <span
                  className="tabular-tc"
                  style={{ color: 'var(--status-success)' }}
                  title={
                    exportState.resultFile.verifiedPlayable
                      ? 'File header decoded cleanly after export'
                      : 'Export completed'
                  }
                >
                  {formatBytes(exportState.resultFile.sizeBytes)}
                  {exportState.resultFile.verifiedPlayable ? ' • Playable' : ''}
                </span>
              </div>
              <div
                ref={previewRef}
                data-testid="export-inline-preview"
                style={{
                  borderRadius: 'var(--radius-control)',
                  overflow: 'hidden',
                  backgroundColor: 'var(--surface-base)',
                  display: 'flex',
                  justifyContent: 'center',
                  padding: '6px',
                }}
              />
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() =>
                    void downloadExportResult(
                      exportState.resultFile!.jobId,
                      exportState.resultFile!.filename
                    ).then((ok) => onNotify(ok ? 'success' : 'error', ok ? 'Download started' : 'Download unavailable'))
                  }
                >
                  <Download size={14} aria-hidden="true" /> Download
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    void shareExportResult(
                      exportState.resultFile!.jobId,
                      exportState.resultFile!.filename
                    ).then((r) => onNotify(r.shared ? 'success' : 'info', r.shared ? 'Shared output' : r.reason ?? 'Use Download'))
                  }
                >
                  <Share2 size={14} aria-hidden="true" /> Share / Save
                </Button>
              </div>
              {capabilities.isIosSafari ? (
                <p style={{ margin: 0, fontSize: 'var(--text-xs, 0.6875rem)', color: 'var(--text-muted)' }}>
                  On iOS Safari, Share / Save sends directly to Photos or Files; Download saves to Downloads.
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Export History */}
      {exportState.history.length > 0 ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <div className="section-label" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <History size={12} aria-hidden="true" /> Export History ({exportState.history.length})
          </div>
          {exportState.history.slice(0, 6).map((h) => {
            const fname = h.resultFile?.filename ?? `${h.config.filename}.${h.config.format}`;
            return (
              <div
                key={h.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '6px',
                  padding: '6px 8px',
                  borderRadius: 'var(--radius-control)',
                  backgroundColor: 'var(--surface-sunken)',
                  border: '1px solid var(--border-subtle)',
                  fontSize: 'var(--text-sm, 0.75rem)',
                }}
              >
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 500 }}>
                    {fname}
                  </div>
                  <div style={{ fontSize: 'var(--text-xs, 0.6875rem)', color: 'var(--text-muted)' }}>
                    {formatHistoryStatus(h.status)}
                    {h.resultFile?.sizeBytes ? ` • ${formatBytes(h.resultFile.sizeBytes)}` : ''}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '2px', flexShrink: 0 }}>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void dispatch({ id: 'openExportHistoryItem', args: { jobId: h.id } })}
                  >
                    Preview
                  </Button>
                  {h.resultFile ? (
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Download ${fname}`}
                      onClick={() => void downloadExportResult(h.resultFile!.jobId, fname)}
                    >
                      <Download size={13} aria-hidden="true" />
                    </Button>
                  ) : null}
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Delete ${fname} from history`}
                    onClick={() => void dispatch({ id: 'deleteExportHistoryItem', args: { jobId: h.id } })}
                  >
                    <Trash2 size={13} color="var(--status-destructive)" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      <ConfirmDialog
        open={confirmCancel}
        onClose={() => setConfirmCancel(false)}
        isMobile={isMobile}
        title="Cancel Export"
        message="Stop the export currently in progress? No partial file will be saved."
        confirmLabel="Stop Export"
        confirmVariant="destructive"
        onConfirm={() => void dispatch({ id: 'cancelExport' })}
      />
    </div>
  );

  const mobileExportFooter = (
    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', width: '100%' }}>
      <Button
        variant="primary"
        disabled={!startCheck.enabled || Boolean(filenameError)}
        disabledReason={filenameError ?? startCheck.reason}
        onClick={() => void dispatch({ id: 'startExport', args: {} })}
        style={{ flex: 1 }}
      >
        {job?.status === 'running' ? 'Exporting...' : `Start ${cfg.format.toUpperCase()} Export`}
      </Button>
      {job?.status === 'running' ? (
        <Button variant="destructive" onClick={() => setConfirmCancel(true)}>
          Cancel
        </Button>
      ) : null}
    </div>
  );

  if (isMobile) {
    return (
      <Sheet open={open} onClose={onClose} title="Export Media" initialSnap="full" allowHalf={false} footer={mobileExportFooter}>
        {body}
      </Sheet>
    );
  }

  return (
    <Dialog open={open} onClose={onClose} title="Export Media" maxWidth="640px">
      {body}
    </Dialog>
  );
}
