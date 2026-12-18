import React, { useEffect, useRef, useState } from 'react';
import {
  attachExportPreview,
  attachPreview,
  dispatch,
  downloadExportResult,
  FIXTURE_SCENARIOS,
  formatTimecode,
  shareExportResult,
  subscribePlayhead,
  useActiveFixture,
  useCapabilities,
  useExport,
  useLastError,
  usePlayhead,
  usePreviewStatus,
  useProcessing,
  useProject,
  useScrubState,
  useSelection,
  useSettings,
  useStageGeometry,
  useToolsForMode,
  type ProjectAspect,
} from '@api';
import { CmdButton } from './CmdButton';
import { boxStyle, inputStyle, rowStyle, touchTargetStyle } from './styles';

export function StageAndExportPanel({
  onLog,
}: {
  onLog: (msg: string) => void;
}): React.ReactElement {
  const project = useProject();
  const playhead = usePlayhead();
  const scrub = useScrubState();
  const previewStatus = usePreviewStatus();
  const geometry = useStageGeometry();
  const settings = useSettings();
  const capabilities = useCapabilities();
  const processing = useProcessing();
  const exportState = useExport();
  const selection = useSelection();
  const lastError = useLastError();
  const activeFixture = useActiveFixture();
  const tools = useToolsForMode(project.mode);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const exportPreviewRef = useRef<HTMLDivElement | null>(null);
  const subPlayheadRef = useRef<HTMLDivElement | null>(null);

  const [exportFilename, setExportFilename] = useState(exportState.config.filename);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    return attachPreview(el, { mode: project.mode });
  }, [project.mode]);

  useEffect(() => {
    return subscribePlayhead((state) => {
      if (subPlayheadRef.current) {
        const pct = Math.min(100, (state.currentTimeSec / Math.max(1, project.durationSec)) * 100);
        subPlayheadRef.current.style.transform = `translateX(${pct.toFixed(2)}%)`;
      }
    });
  }, [project.durationSec]);

  useEffect(() => {
    const el = exportPreviewRef.current;
    const jobId = exportState.resultFile?.jobId;
    if (!el || !jobId) return;
    let cleanup: (() => void) | undefined;
    void attachExportPreview(el, jobId).then((fn) => {
      cleanup = fn;
    });
    return () => cleanup?.();
  }, [exportState.resultFile?.jobId]);

  return (
    <div>
      <section data-testid="view-preview-stage" style={boxStyle}>
        <h2>Preview Stage ({previewStatus.status})</h2>
        <div
          ref={stageRef}
          data-testid="preview-container"
          style={{
            width: '100%',
            height: '240px',
            backgroundColor: '#111',
            border: '1px solid #555',
            overflow: 'hidden',
          }}
        />
        <div style={{ fontSize: '12px', marginTop: '4px' }}>
          Status: <strong>{previewStatus.status}</strong> — {previewStatus.stepName} | Frame p50:{' '}
          {previewStatus.p50FrameTimeMs}ms p95: {previewStatus.p95FrameTimeMs}ms | Scale:{' '}
          {previewStatus.effectivePreviewScale}x
          {previewStatus.qualitySteppedDown ? ' (Stepped down for budget)' : ''}
        </div>
        {previewStatus.unsupportedReason ? (
          <div style={{ color: '#b91c1c', fontSize: '13px' }}>
            Unsupported: {previewStatus.unsupportedReason} (
            {previewStatus.suggestedAlternatives.join('; ')})
          </div>
        ) : null}
        {previewStatus.errorMessage ? (
          <div style={{ color: '#b91c1c', fontSize: '13px' }}>
            Preview Error: {previewStatus.errorMessage}
          </div>
        ) : null}

        <div data-testid="view-playhead" style={rowStyle}>
          <strong style={{ fontVariantNumeric: 'tabular-nums' }}>
            {formatTimecode(playhead.currentTimeSec, project.fps)} /{' '}
            {formatTimecode(project.durationSec, project.fps)}
          </strong>
          <CmdButton id="play" args={{}} onResult={onLog} />
          <CmdButton id="pause" args={{}} onResult={onLog} />
          <CmdButton id="togglePlayPause" args={{}} onResult={onLog} />
          <CmdButton id="stepFrame" args={{ frames: -1 }} label="-1f" onResult={onLog} />
          <CmdButton id="stepFrame" args={{ frames: 1 }} label="+1f" onResult={onLog} />
          <select
            data-testid="cmd-setSpeed"
            value={playhead.playbackRate}
            style={inputStyle}
            onChange={(e) =>
              void dispatch({ id: 'setSpeed', args: { rate: Number(e.target.value) } })
            }
          >
            <option value={-1}>-1x</option>
            <option value={0.5}>0.5x</option>
            <option value={1}>1x</option>
            <option value={1.5}>1.5x</option>
            <option value={2}>2x</option>
          </select>
          <CmdButton id="setInPoint" args={{}} onResult={onLog} />
          <CmdButton id="setOutPoint" args={{}} onResult={onLog} />
          <CmdButton id="clearInOut" args={{}} onResult={onLog} />
        </div>

        <div style={rowStyle}>
          <label style={{ flex: 1 }}>
            Seek Playhead:
            <input
              type="range"
              data-testid="cmd-setPlayhead"
              min={0}
              max={Math.max(1, project.durationSec)}
              step={0.05}
              value={playhead.currentTimeSec}
              style={{ width: '100%', minHeight: '44px' }}
              onChange={(e) =>
                void dispatch({ id: 'setPlayhead', args: { timeSec: Number(e.target.value) } })
              }
            />
          </label>
        </div>

        <div data-testid="view-scrub" style={rowStyle}>
          <CmdButton id="beginScrub" args={{ timeSec: playhead.currentTimeSec }} onResult={onLog} />
          <input
            type="range"
            data-testid="cmd-scrubTo"
            aria-label="Scrub slider"
            min={0}
            max={Math.max(1, project.durationSec)}
            step={0.05}
            value={scrub.isScrubbing ? scrub.scrubTimeSec : playhead.currentTimeSec}
            style={inputStyle}
            onChange={(e) =>
              void dispatch({ id: 'scrubTo', args: { timeSec: Number(e.target.value) } })
            }
          />
          <CmdButton id="endScrub" args={{}} onResult={onLog} />
          <span>Scrubbing: {String(scrub.isScrubbing)}</span>
        </div>

        <div
          aria-label="Per-frame playhead subscriber bar"
          style={{ position: 'relative', height: '8px', background: '#e2e8f0', overflow: 'hidden' }}
        >
          <div
            ref={subPlayheadRef}
            style={{ width: '4px', height: '8px', background: '#2563eb' }}
          />
        </div>

        <div data-testid="view-preview-geometry" style={rowStyle}>
          <select
            data-testid="cmd-setProjectAspect"
            style={inputStyle}
            value={project.aspect ?? 'auto'}
            onChange={(e) => {
              void dispatch({ id: 'setProjectAspect', args: { aspect: e.target.value as ProjectAspect } });
            }}
          >
            {['auto', '16:9', '9:16', '1:1', '4:3', '3:4', '4:5', '21:9'].map((a) => (
              <option key={a} value={a}>
                Aspect: {a}
              </option>
            ))}
          </select>
          <select
            data-testid="cmd-setStageZoom"
            style={inputStyle}
            value={typeof geometry.zoom === 'string' ? geometry.zoom : String(geometry.zoom)}
            onChange={(e) => {
              const v = e.target.value;
              void dispatch({
                id: 'setStageZoom',
                args: { zoom: v === 'fit' || v === 'fill' || v === '50%' || v === '100%' ? v : Number(v) },
              });
            }}
          >
            <option value="fit">Zoom: Fit</option>
            <option value="fill">Zoom: Fill</option>
            <option value="50%">Zoom: 50%</option>
            <option value="100%">Zoom: 100%</option>
            <option value="1.5">Zoom: 150%</option>
          </select>
          <CmdButton id="setStagePan" args={{ x: 0, y: 0 }} label="Reset Pan" onResult={onLog} />
          <select
            data-testid="cmd-setCompareMode"
            value={geometry.compareMode}
            style={inputStyle}
            onChange={(e) =>
              void dispatch({
                id: 'setCompareMode',
                args: { mode: e.target.value as 'off' | 'hold' | 'split', splitPosition: 0.5 },
              })
            }
          >
            <option value="off">Compare: Off</option>
            <option value="hold">Compare: Hold Original</option>
            <option value="split">Compare: Split 50%</option>
          </select>
          <CmdButton
            id="setGuides"
            args={{ safeArea: !settings.showSafeAreaGuides, ruleOfThirds: !settings.showRuleOfThirdsGuides }}
            label="Toggle Guides"
            onResult={onLog}
          />
          <CmdButton id="retryPreview" args={{}} onResult={onLog} />
        </div>
        <div style={{ fontSize: '12px' }}>
          MediaRect: {Math.round(geometry.mediaRect.width)}x{Math.round(geometry.mediaRect.height)} | Overlays:{' '}
          {geometry.overlayBoxes.length} | Crop: {geometry.cropRect ? 'Active' : 'None'}
        </div>
      </section>

      <section data-testid="view-export" style={boxStyle}>
        <h2>Export &amp; Audio Extraction</h2>
        <div style={rowStyle}>
          <select
            data-testid="cmd-setExportConfig"
            value={exportState.config.format}
            style={inputStyle}
            onChange={(e) =>
              void dispatch({
                id: 'setExportConfig',
                args: { config: { format: e.target.value as typeof exportState.config.format, filename: exportFilename } },
              })
            }
          >
            <option value="mp4">MP4</option>
            <option value="webm">WebM</option>
            <option value="png">PNG</option>
            <option value="jpg">JPG</option>
            <option value="webp">WebP</option>
            <option value="wav">WAV</option>
            <option value="mp3">MP3</option>
            <option value="aac">AAC</option>
          </select>
          <input
            type="text"
            aria-label="Export filename"
            value={exportFilename}
            onChange={(e) => setExportFilename(e.target.value)}
            style={inputStyle}
          />
          <CmdButton
            id="startExport"
            args={{ config: { filename: exportFilename } }}
            onResult={onLog}
          />
          <CmdButton id="cancelExport" args={{}} onResult={onLog} />
          <CmdButton id="retryExport" args={{ lowerResolution: true }} onResult={onLog} />
          <CmdButton id="clearExportResult" args={{}} onResult={onLog} />
          <CmdButton id="openExportHistoryItem" args={{}} onResult={onLog} />
          <CmdButton id="deleteExportHistoryItem" args={{}} onResult={onLog} />
          <CmdButton id="extractAudio" args={{ format: 'wav' }} onResult={onLog} />
        </div>

        <div style={{ fontSize: '12px' }}>
          Estimated size: {(exportState.estimatedSizeBytes / 1024).toFixed(1)} KB | Mobile battery warning:{' '}
          {String(exportState.mobileBatteryWarning)}
        </div>
        {exportState.limitations.length > 0 ? (
          <ul style={{ fontSize: '12px', margin: '4px 0', paddingLeft: '18px' }}>
            {exportState.limitations.map((lim, i) => (
              <li key={i}>{lim}</li>
            ))}
          </ul>
        ) : null}

        {exportState.job ? (
          <div style={{ border: '1px solid #999', padding: '8px', marginTop: '6px' }}>
            <div>
              Job: <strong>{exportState.job.status}</strong> ({exportState.job.progress}%) —{' '}
              {exportState.job.stepName}
            </div>
            {exportState.job.errorMessage ? (
              <div style={{ color: '#b91c1c' }}>
                Failed ({exportState.job.failingStep}): {exportState.job.errorMessage}
              </div>
            ) : null}
            {exportState.resultFile ? (
              <div style={{ marginTop: '6px' }}>
                <div>
                  File: <strong>{exportState.resultFile.filename}</strong> (
                  {(exportState.resultFile.sizeBytes / 1024).toFixed(1)} KB, verified:{' '}
                  {String(exportState.resultFile.verifiedPlayable)})
                </div>
                <div ref={exportPreviewRef} data-testid="export-inline-preview" style={{ marginTop: '6px' }} />
                <div style={rowStyle}>
                  <button
                    type="button"
                    style={touchTargetStyle}
                    onClick={() =>
                      void downloadExportResult(
                        exportState.resultFile!.jobId,
                        exportState.resultFile!.filename
                      )
                    }
                  >
                    Download Output
                  </button>
                  <button
                    type="button"
                    style={touchTargetStyle}
                    onClick={() =>
                      void shareExportResult(
                        exportState.resultFile!.jobId,
                        exportState.resultFile!.filename
                      ).then((r) => onLog(r.shared ? 'Shared output' : r.reason ?? 'Share unavailable'))
                    }
                  >
                    Share / Save
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
        <div style={{ fontSize: '12px', marginTop: '4px' }}>
          Export History ({exportState.history.length})
        </div>
      </section>

      <section data-testid="view-settings" style={boxStyle}>
        <h2>Settings, Capabilities &amp; Processing</h2>
        <div style={rowStyle}>
          <select
            data-testid="cmd-setPreviewQuality"
            value={settings.previewQuality}
            style={inputStyle}
            onChange={(e) =>
              void dispatch({
                id: 'setPreviewQuality',
                args: { quality: e.target.value as 'auto' | 'draft' | 'full' },
              })
            }
          >
            <option value="auto">Preview: Auto</option>
            <option value="draft">Preview: Draft</option>
            <option value="full">Preview: Full</option>
          </select>
          <select
            data-testid="cmd-setTierOverride"
            value={settings.tierOverride}
            style={inputStyle}
            onChange={(e) =>
              void dispatch({
                id: 'setTierOverride',
                args: { tier: e.target.value as 'auto' | 'A' | 'B' | 'C' },
              })
            }
          >
            <option value="auto">Tier: Auto ({capabilities.tier})</option>
            <option value="A">Tier: Force A</option>
            <option value="B">Tier: Force B</option>
            <option value="C">Tier: Force C</option>
          </select>
          <select
            data-testid="cmd-setTheme"
            value={settings.theme}
            style={inputStyle}
            onChange={(e) =>
              void dispatch({
                id: 'setTheme',
                args: { theme: e.target.value as 'system' | 'dark' | 'light' },
              })
            }
          >
            <option value="dark">Theme: Dark</option>
            <option value="light">Theme: Light</option>
            <option value="system">Theme: System</option>
          </select>
          <label style={rowStyle}>
            <input
              type="checkbox"
              data-testid="cmd-setSnapping"
              checked={settings.snapping}
              style={{ width: '24px', height: '24px' }}
              onChange={(e) =>
                void dispatch({ id: 'setSnapping', args: { enabled: e.target.checked } })
              }
            />
            Snapping
          </label>
          <label style={rowStyle}>
            <input
              type="checkbox"
              data-testid="cmd-setRippleMode"
              checked={settings.rippleMode}
              style={{ width: '24px', height: '24px' }}
              onChange={(e) =>
                void dispatch({ id: 'setRippleMode', args: { enabled: e.target.checked } })
              }
            />
            Ripple Mode
          </label>
          <CmdButton
            id="updateSettings"
            args={{ patch: { loopPlayback: !settings.loopPlayback } }}
            label={settings.loopPlayback ? 'Loop: On' : 'Loop: Off'}
            onResult={onLog}
          />
          <CmdButton id="clearAllLocalData" args={{}} label="Clear All Local Data" onResult={onLog} />
        </div>

        <div data-testid="view-capabilities" style={{ fontSize: '13px', marginTop: '6px' }}>
          Tier: <strong>{capabilities.effectiveTier}</strong> (detected {capabilities.tier}) | WebCodecs:{' '}
          {String(capabilities.webCodecs)} | COOP/COEP: {String(capabilities.crossOriginIsolated)} |
          Workers: {capabilities.maxWorkers} | Single-thread FFmpeg:{' '}
          {String(capabilities.singleThreadedFfmpeg)}
          <div>
            <CmdButton
              id="dismissCapabilityNotice"
              args={{ noticeId: capabilities.notes[0]?.id ?? 'none' }}
              label="Dismiss Notice"
              onResult={onLog}
            />
            {capabilities.notes.map((n) => (
              <div key={n.id} style={{ color: n.severity === 'warning' ? '#b45309' : '#334155' }}>
                [{n.severity}] {n.message}
              </div>
            ))}
          </div>
        </div>

        <div data-testid="view-processing" style={{ fontSize: '13px', marginTop: '6px' }}>
          Jobs: {processing.activeJobs.length} ({processing.overallProgress}%) | Memory:{' '}
          {(processing.memoryUsedBytes / (1024 * 1024)).toFixed(1)} /{' '}
          {(processing.memoryBudgetBytes / (1024 * 1024)).toFixed(0)} MB{' '}
          {processing.memoryWarning ? <strong style={{ color: '#b91c1c' }}>[LOW MEMORY WARNING]</strong> : null}
          {' | '}WakeLock: {String(processing.wakeLockActive)}
        </div>
      </section>

      <section data-testid="view-selection" style={boxStyle}>
        <h3>Selection, Tools &amp; Fixtures</h3>
        <div>
          Selected ({selection.itemType}): {selection.selectedIds.join(', ') || 'none'}
        </div>
        {lastError ? (
          <div data-testid="view-last-result" style={{ color: '#b91c1c', marginTop: '4px' }}>
            Last Error [{lastError.code}]: {lastError.message}
          </div>
        ) : null}
        <details>
          <summary style={{ cursor: 'pointer', minHeight: '44px', display: 'flex', alignItems: 'center' }}>
            Mode Tools ({tools.length})
          </summary>
          <div data-testid="view-tools" style={{ fontSize: '12px' }}>
            {tools.map((t) => (
              <div key={t.commandId}>
                <code>{t.commandId}</code> — {t.label} ({t.can.enabled ? 'enabled' : t.can.reason})
              </div>
            ))}
          </div>
        </details>
        <div style={{ marginTop: '8px', fontSize: '12px' }}>
          Active Fixture: <strong>{activeFixture ?? 'none (real engine)'}</strong> | Jump to fixture:{' '}
          {FIXTURE_SCENARIOS.map((fx) => (
            <a key={fx.name} href={`?fixture=${fx.name}`} style={{ marginRight: '8px' }}>
              {fx.name}
            </a>
          ))}
          <a href="?">real-engine</a>
        </div>
      </section>
    </div>
  );
}
