import type { Command, CommandId } from '../commands';
import { clampTrim, clipOverlapsAt, formatTimecode, getClipDurationSec } from '../helpers';
import type { EditorApiRuntime } from '../runtime';
import type {
  AdjustmentKey,
  AttachPreviewOptions,
  CanResult,
  CapabilitiesSnapshot,
  Clip,
  CompareMode,
  CropAspectRatio,
  CropRect,
  EditorMode,
  ExportConfig,
  ExportJob,
  ExportState,
  FixtureScenarioName,
  HistoryState,
  MediaItem,
  MediaLibraryState,
  Overlay,
  PlayheadState,
  PreviewQuality,
  PreviewStatusState,
  ProcessingState,
  Project,
  ProjectAspect,
  Result,
  SavedProjectSummary,
  ScrubState,
  SelectionState,
  SelectionType,
  SettingsState,
  StageGeometry,
  ThemeSetting,
  TierOverride,
  TrackKind,
  TransitionType,
} from '../types';
import {
  buildScenarioSeed,
  defaultAdj,
  defaultExportCfg,
  defaultTx,
  FIXTURE_SCENARIOS,
  makeFixtureThumbDataUrl,
  makeFixtureWaveformPeaks,
  makeFixtureWaveformThumb,
} from './scenarios';

export { FIXTURE_SCENARIOS, type FixtureScenarioMeta } from './scenarios';

const VALID_SCENARIOS = new Set<string>(FIXTURE_SCENARIOS.map((s) => s.name));

/**
 * Parses the `?fixture=` query parameter and returns a valid scenario name or `null`.
 * @remarks Returns `null` when absent or unknown so the real engine runs by default.
 * @example
 * ```ts
 * const scenario = parseFixtureQueryParam(window.location.search);
 * ```
 */
export function parseFixtureQueryParam(search: string): FixtureScenarioName | null {
  if (!search) return null;
  const params = new URLSearchParams(search);
  const val = params.get('fixture');
  if (val && VALID_SCENARIOS.has(val)) {
    return val as FixtureScenarioName;
  }
  return null;
}

/**
 * Creates a fully in-memory fake `EditorApiRuntime` implementing the exact same contract as the real engine.
 * @remarks Requires zero workers, FFmpeg, Dexie, or real media files. Mounts an animated test-card preview canvas.
 * @example
 * ```ts
 * const runtime = createFixtureApiRuntime('loaded-video-small');
 * await runtime.dispatch({ id: 'play' });
 * ```
 */
export function createFixtureApiRuntime(
  scenario: FixtureScenarioName = 'empty'
): EditorApiRuntime {
  const seed = buildScenarioSeed(scenario);

  let project: Project = seed.project;
  let mediaItems: MediaItem[] = seed.mediaItems;
  let missingMediaIds: string[] = [];
  let mediaSearch = '';
  let mediaFilter: 'all' | 'photo' | 'video' | 'audio' = 'all';
  let mediaSortBy: 'name' | 'dateImported' | 'duration' = 'dateImported';
  let mediaSortDirection: 'asc' | 'desc' = 'desc';
  let derivedCacheBytes = 4_200_000;

  let selection: SelectionState = seed.selection;
  let capabilities: CapabilitiesSnapshot = seed.capabilities;
  let settings: SettingsState = seed.settings;
  const processing: ProcessingState = seed.processing;
  let exportState: ExportState = seed.exportState;
  let previewStatus: PreviewStatusState = seed.previewStatus;
  let savedProjects: SavedProjectSummary[] = seed.savedProjects;
  const savedSnapshots = new Map<string, { project: Project; mediaItems: MediaItem[] }>();
  let lastError: { code: string; message: string } | null = null;

  const undoStack: Array<{ label: string; before: Project; after: Project }> = [];
  const redoStack: Array<{ label: string; before: Project; after: Project }> = [];

  let playhead: PlayheadState = { currentTimeSec: 0, isPlaying: false, playbackRate: 1 };
  let scrub: ScrubState = { isScrubbing: false, scrubTimeSec: 0 };
  let stageZoom: number | 'fit' | 'fill' = 'fit';
  let panX = 0;
  let panY = 0;
  let compareMode: CompareMode = 'off';
  let compareSplitPosition = 0.5;
  let stageSize = { width: 640, height: 360 };

  let playTimer: ReturnType<typeof setInterval> | null = null;
  let exportTimer: ReturnType<typeof setInterval> | null = null;
  let attachedCanvas: HTMLCanvasElement | null = null;
  let attachedRaf: number | null = null;

  const stateListeners = new Set<() => void>();
  const playheadListeners = new Set<(s: PlayheadState) => void>();
  const scrubListeners = new Set<(s: ScrubState) => void>();
  const geomListeners = new Set<(g: StageGeometry) => void>();

  let cachedMediaLib: MediaLibraryState | null = null;
  let cachedHistory: HistoryState | null = null;
  let cachedGeometry: StageGeometry | null = null;

  function computeMediaLib(): MediaLibraryState {
    const q = mediaSearch.trim().toLowerCase();
    const filtered = mediaItems
      .filter((m) => (mediaFilter === 'all' || m.kind === mediaFilter) && (!q || m.name.toLowerCase().includes(q)))
      .sort((a, b) => {
        const d = mediaSortDirection === 'asc' ? 1 : -1;
        if (mediaSortBy === 'name') return a.name.localeCompare(b.name) * d;
        if (mediaSortBy === 'duration') return ((a.durationSec ?? 0) - (b.durationSec ?? 0)) * d;
        return (a.importedAt - b.importedAt) * d;
      });
    const originals = mediaItems.reduce((acc, m) => acc + m.sizeBytes, 0);
    return {
      items: mediaItems,
      filteredItems: filtered,
      missingMediaIds,
      totalStorageBytes: originals + derivedCacheBytes,
      derivedCacheBytes,
      search: mediaSearch,
      filter: mediaFilter,
      sortBy: mediaSortBy,
      sortDirection: mediaSortDirection,
    };
  }

  function computeHistory(): HistoryState {
    return {
      canUndo: undoStack.length > 0,
      canRedo: redoStack.length > 0,
      undoLabel: undoStack[undoStack.length - 1]?.label ?? null,
      redoLabel: redoStack[redoStack.length - 1]?.label ?? null,
      undoCount: undoStack.length,
      redoCount: redoStack.length,
    };
  }

  function computeGeometry(): StageGeometry {
    const cw = stageSize.width;
    const ch = stageSize.height;
    const fitScale = Math.min(cw / project.width, ch / project.height);
    const fillScale = Math.max(cw / project.width, ch / project.height);
    const effZoom =
      stageZoom === 'fit' ? fitScale : stageZoom === 'fill' ? fillScale : stageZoom * fitScale;
    const dw = project.width * effZoom;
    const dh = project.height * effZoom;
    const mediaRect = { x: (cw - dw) / 2 + panX, y: (ch - dh) / 2 + panY, width: dw, height: dh };

    let cropRect = null;
    if (project.mode === 'photo' && project.activePhotoMediaId) {
      const c = project.photoConfigsByMediaId[project.activePhotoMediaId]?.transform.crop;
      if (c) {
        cropRect = {
          x: mediaRect.x + c.x * mediaRect.width,
          y: mediaRect.y + c.y * mediaRect.height,
          width: c.width * mediaRect.width,
          height: c.height * mediaRect.height,
        };
      }
    }

    const overlayBoxes = Object.values(project.overlaysById)
      .filter((o) =>
        project.mode === 'photo'
          ? o.targetKind === 'photo' && o.targetMediaId === project.activePhotoMediaId
          : o.targetKind === 'timeline'
      )
      .map((o) => {
        const bw = Math.max(48, mediaRect.width * 0.25 * o.scale);
        const bh = Math.max(28, mediaRect.height * 0.1 * o.scale);
        return {
          overlayId: o.id,
          kind: o.kind,
          rect: {
            x: mediaRect.x + o.x * mediaRect.width - bw / 2,
            y: mediaRect.y + o.y * mediaRect.height - bh / 2,
            width: bw,
            height: bh,
          },
          rotationDeg: o.rotationDeg,
          selected: selection.itemType === 'overlay' && selection.selectedIds.includes(o.id),
        };
      });

    return {
      containerWidth: cw,
      containerHeight: ch,
      mediaRect,
      cropRect,
      overlayBoxes,
      zoom: stageZoom,
      effectiveZoom: effZoom,
      panX,
      panY,
      compareMode,
      compareSplitPosition,
      safeAreaGuides: settings.showSafeAreaGuides,
      ruleOfThirdsGuides: settings.showRuleOfThirdsGuides,
    };
  }

  cachedMediaLib = computeMediaLib();
  cachedHistory = computeHistory();
  cachedGeometry = computeGeometry();

  function emitState() {
    cachedMediaLib = computeMediaLib();
    cachedHistory = computeHistory();
    cachedGeometry = computeGeometry();
    for (const l of stateListeners) l();
    for (const l of geomListeners) l(cachedGeometry);
    drawFixtureCanvas();
  }

  function emitPlayhead() {
    for (const l of playheadListeners) l(playhead);
    drawFixtureCanvas();
  }

  function emitScrub() {
    for (const l of scrubListeners) l(scrub);
  }

  function commitMutation(label: string, next: Project) {
    undoStack.push({ label, before: structuredClone(project), after: structuredClone(next) });
    redoStack.length = 0;
    project = next;
    lastError = null;
    emitState();
  }

  function drawFixtureCanvas() {
    if (!attachedCanvas) return;
    const ctx = typeof attachedCanvas.getContext === 'function' ? attachedCanvas.getContext('2d') : null;
    if (!ctx) return;
    const w = attachedCanvas.width;
    const h = attachedCanvas.height;
    const phase = (playhead.currentTimeSec * 40) % 360;

    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, `hsl(${phase}, 55%, 22%)`);
    grad.addColorStop(1, `hsl(${(phase + 90) % 360}, 65%, 14%)`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(255,255,255,0.2)';
    ctx.strokeRect(12, 12, w - 24, h - 24);

    ctx.fillStyle = '#e5e7eb';
    ctx.font = 'bold 14px monospace';
    ctx.fillText(`FIXTURE: ${scenario} | MODE: ${project.mode.toUpperCase()}`, 24, 36);
    ctx.font = '13px monospace';
    ctx.fillText(`TC: ${formatTimecode(playhead.currentTimeSec, project.fps)} | CLIPS: ${Object.keys(project.clipsById).length}`, 24, 58);

    if (project.mode === 'audio') {
      const peaks = mediaItems[0]?.waveformPeaks ?? makeFixtureWaveformPeaks(1, 100);
      const step = (w - 48) / peaks.length;
      ctx.fillStyle = '#60a5fa';
      peaks.forEach((p, i) => {
        const bh = Math.max(4, p * (h * 0.45));
        ctx.fillRect(24 + i * step, h * 0.55 - bh / 2, Math.max(1, step * 0.7), bh);
      });
    }

    for (const ov of Object.values(project.overlaysById)) {
      if (ov.kind === 'text' && ov.text) {
        ctx.fillStyle = ov.color ?? '#ffffff';
        ctx.font = 'bold 20px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(ov.text, ov.x * w, ov.y * h);
        ctx.textAlign = 'start';
      }
    }

    if (compareMode === 'split') {
      const sx = w * compareSplitPosition;
      ctx.strokeStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, h);
      ctx.stroke();
    }
  }

  function can(commandId: CommandId, args?: Record<string, unknown>): CanResult {
    switch (commandId) {
      case 'undo':
        return undoStack.length > 0 ? { enabled: true } : { enabled: false, reason: 'Nothing to undo' };
      case 'redo':
        return redoStack.length > 0 ? { enabled: true } : { enabled: false, reason: 'Nothing to redo' };
      case 'removeMedia':
        return mediaItems.length > 0 ? { enabled: true } : { enabled: false, reason: 'No media item selected' };
      case 'relinkMedia':
        return missingMediaIds.length > 0 ? { enabled: true } : { enabled: false, reason: 'No missing media item to relink' };
      case 'openProject':
      case 'duplicateProject':
      case 'deleteProject':
        return savedProjects.length > 0 ? { enabled: true } : { enabled: false, reason: 'No saved projects found' };
      case 'removeTrack':
        return project.trackOrder.length > 1 ? { enabled: true } : { enabled: false, reason: 'At least one track is required' };
      case 'renameTrack':
      case 'reorderTrack':
        return project.trackOrder.length > 0 ? { enabled: true } : { enabled: false, reason: 'No track available' };
      case 'addMusicToTimeline':
        return mediaItems.some((m) => m.kind === 'audio' && m.status === 'ready')
          ? { enabled: true }
          : { enabled: false, reason: 'Import a ready audio file first' };
      case 'addClipToTimeline':
        return mediaItems.some((m) => m.status === 'ready')
          ? { enabled: true }
          : { enabled: false, reason: 'Import ready media before adding to timeline' };
      case 'moveClip':
      case 'trimClip':
      case 'setClipProperty':
      case 'setTransition':
      case 'detachAudioFromClip': {
        const cid = (args?.clipId as string | undefined) ?? (selection.itemType === 'clip' ? selection.primaryId ?? undefined : undefined);
        if (!cid || !project.clipsById[cid]) return { enabled: false, reason: 'No clip selected' };
        const tr = project.tracksById[project.clipsById[cid]!.trackId];
        if (tr?.locked) return { enabled: false, reason: 'Track is locked' };
        if (commandId === 'detachAudioFromClip' && project.clipsById[cid]!.kind !== 'video') {
          return { enabled: false, reason: 'Audio detachment requires a video clip' };
        }
        return { enabled: true };
      }
      case 'splitAtPlayhead': {
        const cid = (args?.clipId as string | undefined) ?? (selection.itemType === 'clip' ? selection.primaryId ?? undefined : undefined);
        const clip = cid ? project.clipsById[cid] : undefined;
        if (!clip) return { enabled: false, reason: 'No clip selected' };
        const end = clip.startSec + getClipDurationSec(clip);
        if (playhead.currentTimeSec <= clip.startSec + 0.05 || playhead.currentTimeSec >= end - 0.05) {
          return { enabled: false, reason: 'Move playhead inside the selected clip to split' };
        }
        return { enabled: true };
      }
      case 'duplicateSelection':
      case 'deleteSelection':
        return selection.selectedIds.length > 0 ? { enabled: true } : { enabled: false, reason: 'No item selected' };
      case 'setAdjustment':
      case 'resetAdjustments':
      case 'applyPreset':
      case 'setCrop':
      case 'rotateClip':
      case 'setRotation':
      case 'flipClip':
      case 'resizeMedia':
        return project.activePhotoMediaId || Object.keys(project.clipsById).length > 0
          ? { enabled: true }
          : { enabled: false, reason: 'Select a photo or timeline clip first' };
      case 'addImageOverlay':
        return mediaItems.some((m) => m.kind === 'photo' && m.status === 'ready')
          ? { enabled: true }
          : { enabled: false, reason: 'Import a photo to add an image overlay' };
      case 'updateOverlay':
      case 'duplicateOverlay':
      case 'removeOverlay':
        return Object.keys(project.overlaysById).length > 0
          ? { enabled: true }
          : { enabled: false, reason: 'No overlay selected' };
      case 'updateMarker':
      case 'removeMarker':
        return project.markers.length > 0 ? { enabled: true } : { enabled: false, reason: 'Marker not found' };
      case 'setActivePhotoMedia':
        return mediaItems.some((m) => m.kind === 'photo')
          ? { enabled: true }
          : { enabled: false, reason: 'No photos in media library' };
      case 'play':
      case 'pause':
      case 'togglePlayPause':
        return project.mode === 'photo' ? { enabled: false, reason: 'Playback is for Video and Audio modes' } : { enabled: true };
      case 'startExport':
        if (exportState.job?.status === 'running') return { enabled: false, reason: 'An export is already in progress' };
        if (project.mode === 'photo' && !project.activePhotoMediaId) return { enabled: false, reason: 'Open or import a photo before exporting' };
        if (project.mode !== 'photo' && Object.keys(project.clipsById).length === 0) return { enabled: false, reason: 'Add at least one clip to the timeline before exporting' };
        return { enabled: true };
      case 'cancelExport':
        return exportState.job?.status === 'running' ? { enabled: true } : { enabled: false, reason: 'No active export to cancel' };
      case 'retryExport':
        return exportState.job && (exportState.job.status === 'failed' || exportState.job.status === 'cancelled')
          ? { enabled: true }
          : { enabled: false, reason: 'No failed or cancelled export to retry' };
      case 'openExportHistoryItem':
      case 'deleteExportHistoryItem':
        return exportState.history.length > 0 ? { enabled: true } : { enabled: false, reason: 'Export history is empty' };
      case 'extractAudio':
        return mediaItems.some((m) => m.kind === 'video') ? { enabled: true } : { enabled: false, reason: 'Import a video file to extract audio' };
      default:
        return { enabled: true };
    }
  }

  async function dispatch(command: Command): Promise<Result> {
    const id = command.id;
    const args = ((command as { args?: Record<string, unknown> }).args ?? {}) as Record<string, unknown>;
    const check = can(id, args);
    if (!check.enabled) {
      const err = { code: 'PRECONDITION_FAILED', message: check.reason ?? 'Action unavailable' };
      lastError = err;
      emitState();
      return { ok: false, ...err };
    }

    switch (id) {
      case 'importFiles': {
        const files = (args.files as File[] | undefined) ?? [];
        const added: MediaItem[] = files.map((f, idx) => {
          const kind = f.type.startsWith('image/')
            ? 'photo'
            : f.type.startsWith('audio/')
              ? 'audio'
              : f.type.startsWith('video/')
                ? 'video'
                : 'unsupported';
          const peaks = kind === 'audio' ? makeFixtureWaveformPeaks(idx + 1, 120) : null;
          return {
            id: `fx-imp-${Date.now()}-${idx}`,
            name: f.name,
            kind,
            mimeType: f.type || 'application/octet-stream',
            sizeBytes: f.size,
            checksum: `fx-sum-${f.name}`,
            width: kind === 'audio' ? null : 1280,
            height: kind === 'audio' ? null : 720,
            durationSec: kind === 'photo' || kind === 'unsupported' ? null : 6,
            fps: kind === 'video' ? 30 : null,
            hasAudio: kind === 'audio' || kind === 'video',
            status: kind === 'unsupported' ? 'unsupported' : 'ready',
            progress: 100,
            thumbnailDataUrl:
              kind === 'audio' && peaks
                ? makeFixtureWaveformThumb(peaks)
                : makeFixtureThumbDataUrl(f.name, '#3b82f6', '#1e293b'),
            thumbnailStripUrls: [],
            waveformPeaks: peaks,
            unsupportedReason: kind === 'unsupported' ? 'Unsupported format in fixture.' : null,
            suggestedAlternatives: kind === 'unsupported' ? ['Use PNG, MP4, or WAV.'] : [],
            importedAt: Date.now(),
          };
        });
        mediaItems = [...added, ...mediaItems];
        if (added[0]?.kind === 'photo' && !project.activePhotoMediaId) {
          project = { ...project, activePhotoMediaId: added[0].id };
        }
        previewStatus = { ...previewStatus, status: 'ready', stepName: 'Ready' };
        emitState();
        return { ok: true, data: added };
      }
      case 'removeMedia': {
        const mid = (args.mediaId as string | undefined) ?? mediaItems[0]!.id;
        mediaItems = mediaItems.filter((m) => m.id !== mid);
        emitState();
        return { ok: true };
      }
      case 'relinkMedia': {
        const mid = (args.mediaId as string | undefined) ?? missingMediaIds[0]!;
        missingMediaIds = missingMediaIds.filter((x) => x !== mid);
        emitState();
        return { ok: true };
      }
      case 'setMediaSearch':
        mediaSearch = String(args.query ?? '');
        emitState();
        return { ok: true };
      case 'setMediaFilter':
        mediaFilter = (args.filter as typeof mediaFilter) ?? 'all';
        emitState();
        return { ok: true };
      case 'setMediaSort':
        mediaSortBy = (args.sortBy as typeof mediaSortBy) ?? mediaSortBy;
        mediaSortDirection = (args.direction as typeof mediaSortDirection) ?? mediaSortDirection;
        emitState();
        return { ok: true };
      case 'clearDerivedCache':
        derivedCacheBytes = 0;
        emitState();
        return { ok: true };
      case 'newProject': {
        const mode = (args.mode as EditorMode | undefined) ?? project.mode;
        project = {
          ...buildScenarioSeed('empty').project,
          id: `fx-new-${Date.now()}`,
          name: (args.name as string | undefined) ?? 'Untitled Project',
          mode,
        };
        undoStack.length = 0;
        redoStack.length = 0;
        exportState = { ...exportState, config: defaultExportCfg(mode) };
        emitState();
        return { ok: true };
      }
      case 'saveProject': {
        const thumbId =
          project.activePhotoMediaId ??
          mediaItems.find((m) => m.kind !== 'audio')?.id;
        const thumbUrl = mediaItems.find((m) => m.id === thumbId)?.thumbnailDataUrl ?? null;
        savedSnapshots.set(project.id, { project: structuredClone(project), mediaItems: [...mediaItems] });
        savedProjects = [
          {
            id: project.id,
            name: project.name,
            updatedAt: Date.now(),
            mode: project.mode,
            durationSec: project.durationSec,
            thumbnailDataUrl: thumbUrl,
          },
          ...savedProjects.filter((p) => p.id !== project.id),
        ];
        project = { ...project, dirty: false, lastSavedAt: Date.now() };
        emitState();
        return { ok: true };
      }
      case 'duplicateProject': {
        const pid = (args.projectId as string | undefined) ?? savedProjects[0]!.id;
        const orig = savedProjects.find((p) => p.id === pid);
        const copyId = `fx-copy-${Date.now()}`;
        const snap = savedSnapshots.get(pid);
        if (snap) {
          savedSnapshots.set(copyId, {
            project: { ...structuredClone(snap.project), id: copyId, name: `${snap.project.name} (Copy)` },
            mediaItems: [...snap.mediaItems],
          });
        }
        savedProjects = [
          {
            id: copyId,
            name: `${orig?.name ?? 'Project'} (Copy)`,
            updatedAt: Date.now(),
            mode: orig?.mode ?? project.mode,
            durationSec: orig?.durationSec ?? project.durationSec,
            thumbnailDataUrl: orig?.thumbnailDataUrl ?? null,
          },
          ...savedProjects,
        ];
        emitState();
        return { ok: true, data: { projectId: copyId } };
      }
      case 'openProject': {
        const pid = (args.projectId as string | undefined) ?? savedProjects[0]!.id;
        const snap = savedSnapshots.get(pid);
        if (snap) {
          project = structuredClone(snap.project);
          mediaItems = [...snap.mediaItems];
        }
        emitState();
        return { ok: true };
      }
      case 'deleteProject': {
        const pid = (args.projectId as string | undefined) ?? savedProjects[0]!.id;
        savedProjects = savedProjects.filter((p) => p.id !== pid);
        emitState();
        return { ok: true };
      }
      case 'setProjectAspect': {
        const aspect = (args.aspect as ProjectAspect | undefined) ?? 'auto';
        const parts = aspect === 'auto' ? [16, 9] : aspect.split(':').map(Number);
        const ratio = (parts[0] ?? 16) / Math.max(1, parts[1] ?? 9);
        const even = (v: number) => Math.max(2, 2 * Math.round(v / 2));
        const long = even(1080 * Math.max(ratio, 1 / ratio));
        commitMutation('Change aspect ratio', {
          ...project,
          aspect,
          width: ratio >= 1 ? long : 1080,
          height: ratio >= 1 ? 1080 : long,
          dirty: true,
        });
        return { ok: true };
      }
      case 'renameProject': {
        const name = String(args.name ?? '').trim();
        if (!name) return { ok: false, code: 'INVALID_NAME', message: 'Project name cannot be empty.' };
        commitMutation('Rename project', { ...project, name, dirty: true });
        return { ok: true };
      }
      case 'setEditorMode': {
        const mode = args.mode as EditorMode;
        project = { ...project, mode };
        exportState = { ...exportState, config: defaultExportCfg(mode) };
        emitState();
        return { ok: true };
      }
      case 'setActivePhotoMedia': {
        const mid = (args.mediaId as string | undefined) ?? mediaItems.find((m) => m.kind === 'photo')?.id ?? null;
        project = { ...project, activePhotoMediaId: mid };
        if (mid) selection = { selectedIds: [mid], itemType: 'photo', primaryId: mid };
        emitState();
        return { ok: true };
      }
      case 'addTrack': {
        const kind = (args.kind as TrackKind | undefined) ?? 'video';
        const tid = `fx-tr-${Date.now()}`;
        commitMutation(`Add ${kind} track`, {
          ...project,
          trackOrder: [...project.trackOrder, tid],
          tracksById: {
            ...project.tracksById,
            [tid]: {
              id: tid,
              kind,
              name: String(args.name ?? `${kind} track`),
              visible: true,
              muted: false,
              locked: false,
              height: 56,
              clipIds: [],
            },
          },
        });
        return { ok: true, data: { trackId: tid } };
      }
      case 'removeTrack': {
        const tid = (args.trackId as string | undefined) ?? project.trackOrder[0]!;
        const tracksById = { ...project.tracksById };
        delete tracksById[tid];
        commitMutation('Remove track', {
          ...project,
          trackOrder: project.trackOrder.filter((t) => t !== tid),
          tracksById,
        });
        return { ok: true };
      }
      case 'renameTrack': {
        const tid = (args.trackId as string | undefined) ?? project.trackOrder[0]!;
        const tr = project.tracksById[tid];
        const nextName = String(args.name ?? '').trim();
        if (!tr || !nextName) return { ok: false, code: 'INVALID_NAME', message: 'Track name cannot be empty.' };
        commitMutation('Rename track', {
          ...project,
          tracksById: { ...project.tracksById, [tid]: { ...tr, name: nextName } },
        });
        return { ok: true };
      }
      case 'reorderTrack': {
        const tid = (args.trackId as string | undefined) ?? project.trackOrder[0]!;
        const dir = (args.direction as 'up' | 'down' | undefined) ?? 'up';
        const order = [...project.trackOrder];
        const idx = order.indexOf(tid);
        if (idx < 0) return { ok: false, code: 'TRACK_NOT_FOUND', message: 'Track not found.' };
        const swapIdx = dir === 'up' ? idx - 1 : idx + 1;
        if (swapIdx >= 0 && swapIdx < order.length) {
          [order[idx], order[swapIdx]] = [order[swapIdx]!, order[idx]!];
        }
        commitMutation('Reorder track', { ...project, trackOrder: order });
        return { ok: true };
      }
      case 'setTrackFlag': {
        const tid = (args.trackId as string | undefined) ?? project.trackOrder[0]!;
        const flag = args.flag as 'visible' | 'muted' | 'locked' | 'solo';
        const tr = project.tracksById[tid]!;
        commitMutation(`Toggle track ${flag}`, {
          ...project,
          tracksById: { ...project.tracksById, [tid]: { ...tr, [flag]: Boolean(args.value) } },
        });
        return { ok: true };
      }
      case 'setTrackHeight': {
        const tid = (args.trackId as string | undefined) ?? project.trackOrder[0]!;
        const tr = project.tracksById[tid]!;
        project = {
          ...project,
          tracksById: { ...project.tracksById, [tid]: { ...tr, height: Number(args.height ?? 64) } },
        };
        emitState();
        return { ok: true };
      }
      case 'addMusicToTimeline': {
        const m = args.mediaId
          ? mediaItems.find((x) => x.id === args.mediaId)
          : mediaItems.find((x) => x.kind === 'audio' && x.status === 'ready');
        if (!m || m.kind !== 'audio') return { ok: false, code: 'MEDIA_NOT_FOUND', message: 'Import an audio file to use as music.' };
        const tid = project.trackOrder.find((id) => project.tracksById[id]?.kind === 'audio') ?? project.trackOrder[0]!;
        const tr = project.tracksById[tid]!;
        const cid = `fx-music-${Date.now()}`;
        const dur = Math.min(m.durationSec ?? 5, Math.max(1, project.durationSec));
        const clip: Clip = {
          id: cid,
          trackId: tid,
          mediaId: m.id,
          kind: 'music',
          name: m.name,
          startSec: Number(args.startSec ?? 0),
          trimInSec: 0,
          trimOutSec: dur,
          sourceDurationSec: m.durationSec ?? 5,
          speed: 1,
          volume: Number(args.volume ?? 0.6),
          muted: false,
          fadeInSec: 0,
          fadeOutSec: Math.min(2, dur / 4),
          opacity: 1,
          adjustments: defaultAdj(),
          transform: defaultTx(),
          transitionIn: { type: 'none', durationSec: 0 },
          transitionOut: { type: 'none', durationSec: 0 },
        };
        commitMutation('Add music', {
          ...project,
          tracksById: { ...project.tracksById, [tid]: { ...tr, clipIds: [...tr.clipIds, cid] } },
          clipsById: { ...project.clipsById, [cid]: clip },
        });
        selection = { selectedIds: [cid], itemType: 'clip', primaryId: cid };
        emitState();
        return { ok: true, data: { clipId: cid } };
      }
      case 'addClipToTimeline': {
        const mid = (args.mediaId as string | undefined) ?? mediaItems.find((m) => m.status === 'ready')!.id;
        const m = mediaItems.find((x) => x.id === mid)!;
        const tid = (args.trackId as string | undefined) ?? project.trackOrder[0]!;
        const tr = project.tracksById[tid]!;
        const cid = `fx-clip-${Date.now()}`;
        const clip: Clip = {
          id: cid,
          trackId: tid,
          mediaId: mid,
          kind: m.kind === 'audio' ? 'audio' : m.kind === 'photo' ? 'photo' : 'video',
          name: m.name,
          startSec: Number(args.startSec ?? project.durationSec),
          trimInSec: 0,
          trimOutSec: m.durationSec ?? 5,
          sourceDurationSec: m.durationSec ?? 5,
          speed: 1,
          volume: 1,
          muted: false,
          fadeInSec: 0,
          fadeOutSec: 0,
          opacity: 1,
          adjustments: defaultAdj(),
          transform: defaultTx(),
          transitionIn: { type: 'none', durationSec: 0 },
          transitionOut: { type: 'none', durationSec: 0 },
        };
        commitMutation('Add clip to timeline', {
          ...project,
          durationSec: Math.max(project.durationSec, clip.startSec + (m.durationSec ?? 5)),
          tracksById: { ...project.tracksById, [tid]: { ...tr, clipIds: [...tr.clipIds, cid] } },
          clipsById: { ...project.clipsById, [cid]: clip },
        });
        selection = { selectedIds: [cid], itemType: 'clip', primaryId: cid };
        emitState();
        return { ok: true, data: { clipId: cid } };
      }
      case 'moveClip': {
        const cid = (args.clipId as string | undefined) ?? selection.primaryId!;
        const clip = project.clipsById[cid]!;
        const tid = (args.trackId as string | undefined) ?? clip.trackId;
        const destTrack = project.tracksById[tid];
        const srcTrack = project.tracksById[clip.trackId];
        if (!destTrack || !srcTrack) {
          return { ok: false, code: 'TRACK_NOT_FOUND', message: 'Destination track not found.' };
        }
        if (destTrack.locked || srcTrack.locked) {
          return { ok: false, code: 'TRACK_LOCKED', message: 'Track is locked.' };
        }
        const clipIsAudio = clip.kind === 'audio' || clip.kind === 'music';
        if (clipIsAudio !== (destTrack.kind === 'audio')) {
          return { ok: false, code: 'INCOMPATIBLE_TRACK', message: 'Incompatible track type.' };
        }
        const trackClips = destTrack.clipIds.map((id2) => project.clipsById[id2]!).filter(Boolean);
        const startSec = Math.max(0, Number(args.startSec ?? 0));
        if (clipOverlapsAt(trackClips, startSec, getClipDurationSec(clip), cid).overlaps) {
          return { ok: false, code: 'OVERLAP', message: 'Clips cannot overlap on the same track.' };
        }
        const nextTracks = { ...project.tracksById };
        if (tid !== clip.trackId) {
          nextTracks[srcTrack.id] = { ...srcTrack, clipIds: srcTrack.clipIds.filter((x) => x !== cid) };
          nextTracks[destTrack.id] = { ...destTrack, clipIds: [...destTrack.clipIds, cid] };
        }
        commitMutation('Move clip', {
          ...project,
          tracksById: nextTracks,
          clipsById: { ...project.clipsById, [cid]: { ...clip, startSec, trackId: tid } },
        });
        return { ok: true };
      }
      case 'trimClip': {
        const cid = (args.clipId as string | undefined) ?? selection.primaryId!;
        const clip = project.clipsById[cid]!;
        const edge = (args.edge as 'in' | 'out') ?? 'out';
        const proposed =
          args.newTimeSec !== undefined
            ? Number(args.newTimeSec)
            : (edge === 'in' ? clip.trimInSec : clip.trimOutSec) + Number(args.deltaSec ?? 0);
        const clamped = clampTrim(clip, edge, proposed);
        commitMutation('Trim clip', {
          ...project,
          clipsById: {
            ...project.clipsById,
            [cid]: edge === 'in' ? { ...clip, trimInSec: clamped.timeSec } : { ...clip, trimOutSec: clamped.timeSec },
          },
        });
        return { ok: true };
      }
      case 'splitAtPlayhead': {
        const cid = (args.clipId as string | undefined) ?? selection.primaryId!;
        const clip = project.clipsById[cid]!;
        const splitAt = clip.trimInSec + (playhead.currentTimeSec - clip.startSec) * clip.speed;
        const rightId = `fx-split-${Date.now()}`;
        commitMutation('Split clip', {
          ...project,
          clipsById: {
            ...project.clipsById,
            [cid]: { ...clip, trimOutSec: splitAt },
            [rightId]: { ...structuredClone(clip), id: rightId, startSec: playhead.currentTimeSec, trimInSec: splitAt },
          },
        });
        return { ok: true, data: { newClipId: rightId } };
      }
      case 'duplicateSelection': {
        const cid = selection.primaryId!;
        const clip = project.clipsById[cid];
        if (!clip) return { ok: false, code: 'NO_CLIP', message: 'No clip selected.' };
        const copyId = `fx-dup-${Date.now()}`;
        commitMutation('Duplicate clip', {
          ...project,
          clipsById: {
            ...project.clipsById,
            [copyId]: { ...structuredClone(clip), id: copyId, startSec: clip.startSec + getClipDurationSec(clip) },
          },
        });
        return { ok: true, data: { clipId: copyId } };
      }
      case 'deleteSelection': {
        const ids = new Set(selection.selectedIds);
        const nextClips = { ...project.clipsById };
        for (const cid of ids) delete nextClips[cid];
        commitMutation('Delete selection', { ...project, clipsById: nextClips });
        selection = { selectedIds: [], itemType: 'none', primaryId: null };
        emitState();
        return { ok: true };
      }
      case 'detachAudioFromClip': {
        const cid = (args.clipId as string | undefined) ?? selection.primaryId!;
        const clip = project.clipsById[cid]!;
        const aid = `fx-aud-det-${Date.now()}`;
        commitMutation('Detach audio from video', {
          ...project,
          clipsById: {
            ...project.clipsById,
            [cid]: { ...clip, muted: true },
            [aid]: { ...structuredClone(clip), id: aid, trackId: 'track-a1', kind: 'audio', muted: false },
          },
        });
        return { ok: true };
      }
      case 'selectItems': {
        const ids = (args.ids as string[]) ?? [];
        const itemType = (args.itemType as SelectionType) ?? 'clip';
        selection = { selectedIds: ids, itemType: ids.length ? itemType : 'none', primaryId: ids[0] ?? null };
        emitState();
        return { ok: true };
      }
      case 'clearSelection':
        selection = { selectedIds: [], itemType: 'none', primaryId: null };
        emitState();
        return { ok: true };
      case 'setTimelineZoom':
        settings = { ...settings, timelinePixelsPerSecond: Number(args.pixelsPerSecond ?? 60) };
        emitState();
        return { ok: true };
      case 'addMarker': {
        const mk = { id: `m-${Date.now()}`, timeSec: Number(args.timeSec ?? playhead.currentTimeSec), label: String(args.label ?? 'Marker') };
        commitMutation('Add marker', {
          ...project,
          markers: [...project.markers, mk],
        });
        return { ok: true, data: mk };
      }
      case 'updateMarker': {
        const mid = (args.markerId as string | undefined) ?? project.markers[0]?.id;
        if (!mid) return { ok: false, code: 'MARKER_NOT_FOUND', message: 'Marker not found.' };
        commitMutation('Update marker', {
          ...project,
          markers: project.markers.map((m) =>
            m.id === mid
              ? {
                  ...m,
                  timeSec: typeof args.timeSec === 'number' ? Math.max(0, args.timeSec) : m.timeSec,
                  label: typeof args.label === 'string' && args.label.trim() ? args.label.trim() : m.label,
                }
              : m
          ),
        });
        return { ok: true };
      }
      case 'removeMarker': {
        const mid = (args.markerId as string | undefined) ?? project.markers[0]?.id;
        if (!mid) return { ok: false, code: 'MARKER_NOT_FOUND', message: 'Marker not found.' };
        commitMutation('Remove marker', {
          ...project,
          markers: project.markers.filter((m) => m.id !== mid),
        });
        return { ok: true };
      }
      case 'clearInOut':
        commitMutation('Clear in/out range', { ...project, inPointSec: null, outPointSec: null });
        return { ok: true };
      case 'setClipProperty': {
        const cid = (args.clipId as string | undefined) ?? selection.primaryId!;
        const clip = project.clipsById[cid]!;
        const prop = args.property as keyof Clip;
        commitMutation(`Set clip ${prop}`, {
          ...project,
          clipsById: { ...project.clipsById, [cid]: { ...clip, [prop]: args.value } },
        });
        return { ok: true };
      }
      case 'setAdjustment': {
        const key = args.key as AdjustmentKey;
        const val = Number(args.value ?? 0);
        if (project.activePhotoMediaId) {
          const mid = project.activePhotoMediaId;
          const prev = project.photoConfigsByMediaId[mid] ?? { mediaId: mid, adjustments: defaultAdj(), transform: defaultTx() };
          commitMutation(`Adjust ${key}`, {
            ...project,
            photoConfigsByMediaId: { ...project.photoConfigsByMediaId, [mid]: { ...prev, adjustments: { ...prev.adjustments, [key]: val } } },
          });
        } else {
          const cid = (args.targetId as string | undefined) ?? selection.primaryId ?? Object.keys(project.clipsById)[0]!;
          const clip = project.clipsById[cid]!;
          commitMutation(`Adjust ${key}`, {
            ...project,
            clipsById: { ...project.clipsById, [cid]: { ...clip, adjustments: { ...clip.adjustments, [key]: val } } },
          });
        }
        return { ok: true };
      }
      case 'resetAdjustments': {
        const mid = project.activePhotoMediaId;
        if (mid) {
          commitMutation('Reset adjustments', {
            ...project,
            photoConfigsByMediaId: { ...project.photoConfigsByMediaId, [mid]: { mediaId: mid, adjustments: defaultAdj(), transform: defaultTx() } },
          });
        }
        return { ok: true };
      }
      case 'applyPreset': {
        const pid = String(args.presetId ?? 'none');
        const intensity = args.intensity as number | undefined;
        const mid = project.activePhotoMediaId;
        if (mid) {
          const prev = project.photoConfigsByMediaId[mid] ?? { mediaId: mid, adjustments: defaultAdj(), transform: defaultTx() };
          commitMutation(`Apply preset ${pid}`, {
            ...project,
            photoConfigsByMediaId: {
              ...project.photoConfigsByMediaId,
              [mid]: {
                ...prev,
                adjustments: {
                  ...prev.adjustments,
                  presetId: pid === 'none' ? null : pid,
                  presetIntensity: intensity ?? prev.adjustments.presetIntensity ?? 100,
                },
              },
            },
          });
        } else {
          const cid = (args.targetId as string | undefined) ?? selection.primaryId ?? Object.keys(project.clipsById)[0];
          const clip = cid ? project.clipsById[cid] : undefined;
          if (clip) {
            commitMutation(`Apply preset ${pid}`, {
              ...project,
              clipsById: {
                ...project.clipsById,
                [clip.id]: {
                  ...clip,
                  adjustments: {
                    ...clip.adjustments,
                    presetId: pid === 'none' ? null : pid,
                    presetIntensity: intensity ?? clip.adjustments.presetIntensity ?? 100,
                  },
                },
              },
            });
          }
        }
        return { ok: true };
      }
      case 'setCrop': {
        const mid = project.activePhotoMediaId;
        if (mid) {
          const prev = project.photoConfigsByMediaId[mid] ?? { mediaId: mid, adjustments: defaultAdj(), transform: defaultTx() };
          commitMutation('Crop media', {
            ...project,
            photoConfigsByMediaId: {
              ...project.photoConfigsByMediaId,
              [mid]: {
                ...prev,
                transform: {
                  ...prev.transform,
                  crop: (args.crop as CropRect | null) ?? null,
                  cropAspectRatio: (args.aspectRatio as CropAspectRatio | undefined) ?? prev.transform.cropAspectRatio,
                },
              },
            },
          });
        }
        return { ok: true };
      }
      case 'rotateClip':
      case 'setRotation':
      case 'flipClip':
      case 'resizeMedia': {
        const mid = project.activePhotoMediaId;
        if (mid) {
          const prev = project.photoConfigsByMediaId[mid] ?? { mediaId: mid, adjustments: defaultAdj(), transform: defaultTx() };
          const nextTx = { ...prev.transform };
          if (id === 'rotateClip') nextTx.rotateDeg = (nextTx.rotateDeg + Number(args.degrees ?? 90)) % 360;
          if (id === 'setRotation') nextTx.rotateDeg = Math.max(-180, Math.min(180, Number(args.degrees ?? 0)));
          if (id === 'flipClip') {
            if (args.axis === 'vertical') nextTx.flipY = !nextTx.flipY;
            else nextTx.flipX = !nextTx.flipX;
          }
          if (id === 'resizeMedia') {
            nextTx.resizeWidth = Number(args.width ?? 1280);
            nextTx.resizeHeight = Number(args.height ?? 720);
          }
          commitMutation('Transform media', {
            ...project,
            photoConfigsByMediaId: { ...project.photoConfigsByMediaId, [mid]: { ...prev, transform: nextTx } },
          });
        } else {
          const cid = (args.targetId as string | undefined) ?? selection.primaryId ?? Object.keys(project.clipsById)[0];
          const clip = cid ? project.clipsById[cid] : undefined;
          if (clip) {
            const nextTx = { ...clip.transform };
            if (id === 'rotateClip') nextTx.rotateDeg = (nextTx.rotateDeg + Number(args.degrees ?? 90)) % 360;
            if (id === 'setRotation') nextTx.rotateDeg = Math.max(-180, Math.min(180, Number(args.degrees ?? 0)));
            if (id === 'flipClip') {
              if (args.axis === 'vertical') nextTx.flipY = !nextTx.flipY;
              else nextTx.flipX = !nextTx.flipX;
            }
            if (id === 'resizeMedia') {
              nextTx.resizeWidth = Number(args.width ?? 1280);
              nextTx.resizeHeight = Number(args.height ?? 720);
            }
            commitMutation('Transform media', {
              ...project,
              clipsById: { ...project.clipsById, [clip.id]: { ...clip, transform: nextTx } },
            });
          }
        }
        return { ok: true };
      }
      case 'setTransition': {
        const cid = (args.clipId as string | undefined) ?? selection.primaryId!;
        const clip = project.clipsById[cid]!;
        const tr = { type: (args.type as TransitionType) ?? 'fade', durationSec: Number(args.durationSec ?? 0.5) };
        commitMutation('Set transition', {
          ...project,
          clipsById: {
            ...project.clipsById,
            [cid]: args.edge === 'out' ? { ...clip, transitionOut: tr } : { ...clip, transitionIn: tr },
          },
        });
        return { ok: true };
      }
      case 'addTextOverlay':
      case 'addImageOverlay': {
        const oid = `fx-ov-${Date.now()}`;
        const ov: Overlay = {
          id: oid,
          kind: id === 'addTextOverlay' ? 'text' : 'image',
          targetKind: project.mode === 'photo' ? 'photo' : 'timeline',
          targetMediaId: project.mode === 'photo' ? project.activePhotoMediaId : null,
          startSec: playhead.currentTimeSec,
          durationSec: 4,
          x: Number(args.x ?? 0.5),
          y: Number(args.y ?? 0.5),
          scale: Number(args.scale ?? 1),
          rotationDeg: 0,
          opacity: 1,
          text: id === 'addTextOverlay' ? String(args.text ?? 'Title') : null,
          fontSize: id === 'addTextOverlay' ? Number(args.fontSize ?? 36) : null,
          color: id === 'addTextOverlay' ? String(args.color ?? '#ffffff') : null,
          backgroundColor: null,
          imageMediaId: id === 'addImageOverlay' ? ((args.mediaId as string | undefined) ?? mediaItems.find((m) => m.kind === 'photo')!.id) : null,
        };
        commitMutation('Add overlay', { ...project, overlaysById: { ...project.overlaysById, [oid]: ov } });
        selection = { selectedIds: [oid], itemType: 'overlay', primaryId: oid };
        emitState();
        return { ok: true, data: { overlayId: oid } };
      }
      case 'updateOverlay': {
        const oid = (args.overlayId as string | undefined) ?? Object.keys(project.overlaysById)[0]!;
        const existing = project.overlaysById[oid]!;
        commitMutation('Update overlay', {
          ...project,
          overlaysById: { ...project.overlaysById, [oid]: { ...existing, ...(args.patch as Partial<Overlay>) } },
        });
        return { ok: true };
      }
      case 'duplicateOverlay': {
        const oid = (args.overlayId as string | undefined) ?? selection.primaryId ?? Object.keys(project.overlaysById)[0]!;
        const existing = project.overlaysById[oid];
        if (!existing) return { ok: false, code: 'NOT_FOUND', message: 'Overlay not found.' };
        const copyId = `fx-ov-dup-${Date.now()}`;
        const dup = { ...structuredClone(existing), id: copyId, x: Math.min(0.95, existing.x + 0.04), y: Math.min(0.95, existing.y + 0.04) };
        commitMutation('Duplicate overlay', { ...project, overlaysById: { ...project.overlaysById, [copyId]: dup } });
        selection = { selectedIds: [copyId], itemType: 'overlay', primaryId: copyId };
        emitState();
        return { ok: true, data: { overlayId: copyId } };
      }
      case 'removeOverlay': {
        const oid = (args.overlayId as string | undefined) ?? Object.keys(project.overlaysById)[0]!;
        const next = { ...project.overlaysById };
        delete next[oid];
        commitMutation('Remove overlay', { ...project, overlaysById: next });
        return { ok: true };
      }
      case 'setPlayhead':
        playhead = { ...playhead, currentTimeSec: Math.max(0, Math.min(project.durationSec, Number(args.timeSec ?? 0))) };
        emitPlayhead();
        return { ok: true };
      case 'stepFrame':
        playhead = { ...playhead, currentTimeSec: Math.max(0, Math.min(project.durationSec, playhead.currentTimeSec + Number(args.frames ?? 1) / project.fps)) };
        emitPlayhead();
        return { ok: true };
      case 'play':
        if (!playhead.isPlaying) {
          playhead = { ...playhead, isPlaying: true };
          emitPlayhead();
          playTimer = setInterval(() => {
            const next = playhead.currentTimeSec + 0.05 * playhead.playbackRate;
            if (next >= project.durationSec || next < 0) {
              if (playTimer) clearInterval(playTimer);
              playTimer = null;
              playhead = { ...playhead, isPlaying: false, currentTimeSec: Math.max(0, Math.min(project.durationSec, next)) };
            } else {
              playhead = { ...playhead, currentTimeSec: next };
            }
            emitPlayhead();
          }, 50);
        }
        return { ok: true };
      case 'pause':
        if (playTimer) {
          clearInterval(playTimer);
          playTimer = null;
        }
        playhead = { ...playhead, isPlaying: false };
        emitPlayhead();
        return { ok: true };
      case 'togglePlayPause':
        return dispatch(playhead.isPlaying ? { id: 'pause' } : { id: 'play' });
      case 'setSpeed':
        playhead = { ...playhead, playbackRate: Number(args.rate ?? 1) };
        emitPlayhead();
        return { ok: true };
      case 'setInPoint':
        commitMutation('Set in point', { ...project, inPointSec: playhead.currentTimeSec });
        return { ok: true };
      case 'setOutPoint':
        commitMutation('Set out point', { ...project, outPointSec: playhead.currentTimeSec });
        return { ok: true };
      case 'beginScrub':
      case 'scrubTo':
        scrub = { isScrubbing: true, scrubTimeSec: Number(args.timeSec ?? 0) };
        playhead = { ...playhead, currentTimeSec: scrub.scrubTimeSec };
        emitScrub();
        emitPlayhead();
        return { ok: true };
      case 'endScrub':
        scrub = { ...scrub, isScrubbing: false };
        emitScrub();
        return { ok: true };
      case 'setStageZoom':
        stageZoom = args.zoom === '50%' ? 0.5 : args.zoom === '100%' ? 1 : ((args.zoom as number | 'fit' | 'fill') ?? 'fit');
        emitState();
        return { ok: true };
      case 'setStagePan':
        panX = Number(args.x ?? 0);
        panY = Number(args.y ?? 0);
        emitState();
        return { ok: true };
      case 'setCompareMode':
        compareMode = (args.mode as CompareMode) ?? 'off';
        if (args.splitPosition !== undefined) compareSplitPosition = Number(args.splitPosition);
        emitState();
        return { ok: true };
      case 'setGuides':
        settings = {
          ...settings,
          showSafeAreaGuides: (args.safeArea as boolean | undefined) ?? settings.showSafeAreaGuides,
          showRuleOfThirdsGuides: (args.ruleOfThirds as boolean | undefined) ?? settings.showRuleOfThirdsGuides,
        };
        emitState();
        return { ok: true };
      case 'retryPreview':
        previewStatus = { ...previewStatus, status: 'ready', errorMessage: null };
        emitState();
        return { ok: true };
      case 'undo': {
        const e = undoStack.pop();
        if (!e) return { ok: false, code: 'NOTHING_TO_UNDO', message: 'Nothing to undo' };
        redoStack.push(e);
        project = structuredClone(e.before);
        emitState();
        return { ok: true };
      }
      case 'redo': {
        const e = redoStack.pop();
        if (!e) return { ok: false, code: 'NOTHING_TO_REDO', message: 'Nothing to redo' };
        undoStack.push(e);
        project = structuredClone(e.after);
        emitState();
        return { ok: true };
      }
      case 'setPreviewQuality':
        settings = { ...settings, previewQuality: (args.quality as PreviewQuality) ?? 'auto' };
        emitState();
        return { ok: true };
      case 'setTierOverride': {
        const t = (args.tier as TierOverride) ?? 'auto';
        settings = { ...settings, tierOverride: t };
        capabilities = { ...capabilities, effectiveTier: t === 'auto' ? capabilities.tier : t };
        emitState();
        return { ok: true };
      }
      case 'setTheme': {
        const theme = (args.theme as ThemeSetting) ?? 'dark';
        settings = { ...settings, theme, resolvedTheme: theme === 'light' ? 'light' : 'dark' };
        emitState();
        return { ok: true };
      }
      case 'setSnapping':
        settings = { ...settings, snapping: Boolean(args.enabled) };
        emitState();
        return { ok: true };
      case 'setRippleMode':
        settings = { ...settings, rippleMode: Boolean(args.enabled) };
        emitState();
        return { ok: true };
      case 'updateSettings':
        settings = { ...settings, ...((args.patch as Partial<SettingsState> | undefined) ?? {}) };
        emitState();
        return { ok: true };
      case 'clearAllLocalData':
        undoStack.length = 0;
        redoStack.length = 0;
        mediaItems = [];
        missingMediaIds = [];
        derivedCacheBytes = 0;
        savedProjects = [];
        savedSnapshots.clear();
        selection = { selectedIds: [], itemType: 'none', primaryId: null };
        exportState = { ...exportState, job: null, resultFile: null, history: [] };
        project = buildScenarioSeed('empty').project;
        emitState();
        return { ok: true };
      case 'dismissCapabilityNotice': {
        const nid = String(args.noticeId ?? '');
        capabilities = {
          ...capabilities,
          dismissedNoticeIds: [...capabilities.dismissedNoticeIds, nid],
          notes: capabilities.notes.filter((n) => n.id !== nid),
        };
        emitState();
        return { ok: true };
      }
      case 'setExportConfig':
        exportState = { ...exportState, config: { ...exportState.config, ...(args.config as Partial<ExportConfig>) } };
        emitState();
        return { ok: true };
      case 'startExport': {
        const cfg = { ...exportState.config, ...(args.config as Partial<ExportConfig>) };
        const jid = `fx-exp-${Date.now()}`;
        const job: ExportJob = {
          id: jid,
          status: 'running',
          progress: 20,
          stepName: 'Simulated fixture export',
          estimatedRemainingSec: 2,
          errorMessage: null,
          failingStep: null,
          startedAt: Date.now(),
          completedAt: null,
          config: cfg,
          resultFile: null,
        };
        exportState = { ...exportState, job };
        emitState();
        if (exportTimer) clearInterval(exportTimer);
        exportTimer = setInterval(() => {
          if (!exportState.job || exportState.job.status !== 'running') {
            if (exportTimer) clearInterval(exportTimer);
            return;
          }
          const nextProg = Math.min(100, exportState.job.progress + 40);
          if (nextProg >= 100) {
            if (exportTimer) clearInterval(exportTimer);
            exportTimer = null;
            const done: ExportJob = {
              ...exportState.job,
              status: 'completed',
              progress: 100,
              stepName: 'Export complete',
              estimatedRemainingSec: 0,
              completedAt: Date.now(),
              resultFile: {
                jobId: jid,
                filename: `${cfg.filename}.${cfg.format}`,
                mimeType: cfg.format === 'png' ? 'image/png' : 'video/mp4',
                sizeBytes: 2_400_000,
                durationSec: project.mode === 'photo' ? null : project.durationSec,
                width: cfg.width,
                height: cfg.height,
                createdAt: Date.now(),
                verifiedPlayable: true,
              },
            };
            exportState = { ...exportState, job: done, resultFile: done.resultFile, history: [done, ...exportState.history] };
          } else {
            exportState = { ...exportState, job: { ...exportState.job, progress: nextProg } };
          }
          emitState();
        }, 120);
        return { ok: true, data: job };
      }
      case 'cancelExport':
        if (exportTimer) {
          clearInterval(exportTimer);
          exportTimer = null;
        }
        if (exportState.job) {
          exportState = {
            ...exportState,
            job: { ...exportState.job, status: 'cancelled', progress: 0, stepName: 'Export cancelled. No file was created.' },
          };
          emitState();
        }
        return { ok: true };
      case 'retryExport':
        return dispatch({ id: 'startExport', args: {} });
      case 'clearExportResult':
        exportState = { ...exportState, job: null, resultFile: null };
        emitState();
        return { ok: true };
      case 'openExportHistoryItem': {
        const j = exportState.history.find((h) => h.id === args.jobId) ?? exportState.history[0] ?? null;
        exportState = { ...exportState, job: j, resultFile: j?.resultFile ?? null };
        emitState();
        return { ok: true };
      }
      case 'deleteExportHistoryItem': {
        const jid = (args.jobId as string | undefined) ?? exportState.history[0]?.id;
        exportState = {
          ...exportState,
          history: exportState.history.filter((h) => h.id !== jid),
          job: exportState.job?.id === jid ? null : exportState.job,
        };
        emitState();
        return { ok: true };
      }
      case 'extractAudio': {
        const peaks = makeFixtureWaveformPeaks(5, 120);
        const extracted: MediaItem = {
          id: `fx-ext-${Date.now()}`,
          name: `extracted.${String(args.format ?? 'wav')}`,
          kind: 'audio',
          mimeType: 'audio/wav',
          sizeBytes: 1_200_000,
          checksum: 'fx-ext-sum',
          width: null,
          height: null,
          durationSec: 12,
          fps: null,
          hasAudio: true,
          status: 'ready',
          progress: 100,
          thumbnailDataUrl: makeFixtureWaveformThumb(peaks),
          thumbnailStripUrls: [],
          waveformPeaks: peaks,
          unsupportedReason: null,
          suggestedAlternatives: [],
          importedAt: Date.now(),
        };
        mediaItems = [extracted, ...mediaItems];
        emitState();
        return { ok: true, data: extracted };
      }
    }
  }

  function attachPreview(containerEl: HTMLElement, _options?: AttachPreviewOptions): () => void {
    const canvas = document.createElement('canvas');
    canvas.dataset.engineOwned = 'true';
    canvas.dataset.fixturePreview = scenario;
    canvas.width = Math.max(320, containerEl.clientWidth || 640);
    canvas.height = Math.max(180, containerEl.clientHeight || 360);
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    containerEl.replaceChildren(canvas);
    attachedCanvas = canvas;
    stageSize = { width: canvas.width, height: canvas.height };
    cachedGeometry = computeGeometry();
    drawFixtureCanvas();

    const tick = () => {
      if (attachedCanvas === canvas) {
        drawFixtureCanvas();
        if (playhead.isPlaying && typeof requestAnimationFrame === 'function') {
          attachedRaf = requestAnimationFrame(tick);
        } else {
          attachedRaf = null;
        }
      }
    };
    if (playhead.isPlaying && typeof requestAnimationFrame === 'function') {
      attachedRaf = requestAnimationFrame(tick);
    }

    return () => {
      if (attachedRaf !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(attachedRaf);
        attachedRaf = null;
      }
      if (attachedCanvas === canvas) {
        canvas.remove();
        attachedCanvas = null;
      }
    };
  }

  async function attachExportPreview(containerEl: HTMLElement, jobId: string): Promise<() => void> {
    const box = document.createElement('div');
    box.dataset.fixtureExportPreview = jobId;
    box.style.padding = '12px';
    box.style.border = '1px solid #64748b';
    box.textContent = `Fixture Export Inline Preview (${exportState.resultFile?.filename ?? jobId})`;
    containerEl.replaceChildren(box);
    return () => box.remove();
  }

  return {
    isFixture: true,
    fixtureName: scenario,
    dispatch,
    can,
    attachPreview,
    attachExportPreview,
    downloadExportResult: async () => true,
    shareExportResult: async () => ({ shared: true }),
    getPresetThumbnails: () => ({
      none: makeFixtureThumbDataUrl('Orig', '#334155', '#1e293b'),
      vivid: makeFixtureThumbDataUrl('Vivid', '#2563eb', '#f59e0b'),
      warm: makeFixtureThumbDataUrl('Warm', '#b45309', '#f59e0b'),
      cool: makeFixtureThumbDataUrl('Cool', '#0f766e', '#1d4ed8'),
      'bw-classic': makeFixtureThumbDataUrl('B&W', '#334155', '#94a3b8'),
      cinematic: makeFixtureThumbDataUrl('Cinema', '#1e293b', '#0d9488'),
      fade: makeFixtureThumbDataUrl('Fade', '#475569', '#64748b'),
    }),
    subscribeState: (listener) => {
      stateListeners.add(listener);
      return () => stateListeners.delete(listener);
    },
    getProject: () => project,
    getSelection: () => selection,
    getMediaLibrary: () => cachedMediaLib!,
    getHistory: () => cachedHistory!,
    getCapabilities: () => capabilities,
    getSettings: () => settings,
    getProcessing: () => processing,
    getExport: () => exportState,
    getPreviewStatus: () => previewStatus,
    getStageGeometry: () => cachedGeometry!,
    getSavedProjects: () => savedProjects,
    getLastError: () => lastError,
    subscribePlayhead: (l) => {
      playheadListeners.add(l);
      return () => playheadListeners.delete(l);
    },
    getPlayheadSnapshot: () => playhead,
    subscribeScrub: (l) => {
      scrubListeners.add(l);
      return () => scrubListeners.delete(l);
    },
    getScrubSnapshot: () => scrub,
    subscribeStageGeometry: (l) => {
      geomListeners.add(l);
      return () => geomListeners.delete(l);
    },
    dispose: () => {
      if (playTimer) clearInterval(playTimer);
      if (exportTimer) clearInterval(exportTimer);
      if (attachedRaf !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(attachedRaf);
      }
      stateListeners.clear();
      playheadListeners.clear();
      scrubListeners.clear();
      geomListeners.clear();
    },
  };
}
