import { createStore, type StoreApi } from 'zustand/vanilla';
import {
  detectEnvironmentCapabilitiesSync,
  probeAsyncCapabilities,
  type EngineCapabilities,
} from './capabilities/detector';
import { PowerAndVisibilityMonitor } from './capabilities/powerMonitor';
import {
  computeExportLimitations,
  estimateExportSizeBytes,
  ExportEngine,
} from './export/exportEngine';
import { PersistenceService } from './persistence/storageService';
import {
  PreviewEngine,
  type PlayheadState,
  type PreviewStageOptions,
  type PreviewStatusState,
  type ScrubState,
} from './preview/previewEngine';
import {
  createDefaultAdjustments,
  createDefaultExportConfig,
  createDefaultTransform,
  createEmptyProject,
} from './project-model/defaults';
import { ProjectHistoryStack } from './project-model/history';
import { getClipEffectiveDuration, recomputeProjectDuration } from './project-model/math';
import {
  addClipToProject,
  addOverlayToProject,
  addTrackToProject,
  applyAdjustmentOnTarget,
  applyPresetOnTarget,
  moveClipInProject,
  setCropOnTarget,
  setTransitionOnClip,
  applyProjectAspect,
  frameSizeForRatio,
  getFirstVisualMedia,
  splitClipAtTime,
  trimClipInProject,
  updateTransformOnTarget,
} from './project-model/mutators';
import type {
  AdjustmentKey,
  Clip,
  CompareMode,
  CropAspectRatio,
  CropRect,
  EditorMode,
  ExportConfig,
  ExportJob,
  MediaItem,
  Overlay,
  PreviewQuality,
  Project,
  ProjectAspect,
  SelectionType,
  StageGeometry,
  ThemeSetting,
  TierOverride,
  TrackKind,
  TransitionType,
} from './project-model/types';
import { MediaMemoryCache } from './proxies/lruCache';
import { importMediaFile } from './proxies/mediaImporter';
import { EngineWorkerPool } from './workers/pool';

export interface CanResult {
  enabled: boolean;
  reason?: string;
}

export type CommandResult<T = unknown> =
  | { ok: true; data?: T; message?: string }
  | { ok: false; code: string; message: string };

export interface ProcessingJobSummary {
  id: string;
  label: string;
  progress: number;
}

export interface EngineStoreState {
  project: Project;
  savedProjects: Array<{ id: string; name: string; updatedAt: number }>;
  selection: {
    selectedIds: string[];
    itemType: SelectionType;
    primaryId: string | null;
  };
  mediaLibrary: {
    items: MediaItem[];
    missingMediaIds: string[];
    totalStorageBytes: number;
    derivedCacheBytes: number;
    search: string;
    filter: 'all' | 'photo' | 'video' | 'audio';
    sortBy: 'name' | 'dateImported' | 'duration';
    sortDirection: 'asc' | 'desc';
  };
  history: {
    canUndo: boolean;
    canRedo: boolean;
    undoLabel: string | null;
    redoLabel: string | null;
    undoCount: number;
    redoCount: number;
  };
  capabilities: EngineCapabilities & { dismissedNoticeIds: string[] };
  settings: {
    theme: ThemeSetting;
    resolvedTheme: 'dark' | 'light';
    previewQuality: PreviewQuality;
    tierOverride: TierOverride;
    snapping: boolean;
    rippleMode: boolean;
    timelinePixelsPerSecond: number;
    showSafeAreaGuides: boolean;
    showRuleOfThirdsGuides: boolean;
    loopPlayback?: boolean;
    followPlayhead?: boolean;
    stageMuted?: boolean;
    stageVolume?: number;
    autosaveEnabled?: boolean;
    autosaveIntervalSec?: number;
    reduceMotion?: boolean;
    defaultExportPreset?: string;
    language?: string;
  };
  processing: {
    activeJobs: ProcessingJobSummary[];
    overallProgress: number;
    memoryUsedBytes: number;
    memoryBudgetBytes: number;
    memoryWarning: boolean;
    qualitySteppedDown: boolean;
    currentEffectivePreviewScale: number;
    wakeLockActive: boolean;
    pausedForVisibility: boolean;
  };
  exportState: {
    config: ExportConfig;
    limitations: string[];
    estimatedSizeBytes: number;
    mobileBatteryWarning: boolean;
    job: ExportJob | null;
    history: ExportJob[];
  };
  previewStatus: PreviewStatusState;
  lastError: { code: string; message: string } | null;
}

function resolveTheme(theme: ThemeSetting): 'dark' | 'light' {
  if (theme === 'dark' || theme === 'light') return theme;
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }
  return 'dark';
}

export class EngineController {
  readonly store: StoreApi<EngineStoreState>;
  private history = new ProjectHistoryStack(100);
  private persistence = new PersistenceService();
  private cache: MediaMemoryCache;
  private workerPool: EngineWorkerPool;
  private powerMonitor = new PowerAndVisibilityMonitor();
  private previewEngine: PreviewEngine;
  private exportEngine: ExportEngine;
  private unsubs: Array<() => void> = [];
  private autosaveTimer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    const caps = detectEnvironmentCapabilitiesSync('auto');
    const initialProject = createEmptyProject({ mode: 'video' });
    const initialExportCfg = createDefaultExportConfig('video');

    this.cache = new MediaMemoryCache(caps.profile.memoryBudgetBytes);
    this.workerPool = new EngineWorkerPool(caps.maxWorkers);
    this.previewEngine = new PreviewEngine(initialProject, caps, this.cache);
    this.exportEngine = new ExportEngine({
      workerPool: this.workerPool,
      persistence: this.persistence,
      cache: this.cache,
      powerMonitor: this.powerMonitor,
    });

    this.store = createStore<EngineStoreState>(() => ({
      project: initialProject,
      savedProjects: [],
      selection: { selectedIds: [], itemType: 'none', primaryId: null },
      mediaLibrary: {
        items: [],
        missingMediaIds: [],
        totalStorageBytes: 0,
        derivedCacheBytes: 0,
        search: '',
        filter: 'all',
        sortBy: 'dateImported',
        sortDirection: 'desc',
      },
      history: {
        canUndo: false,
        canRedo: false,
        undoLabel: null,
        redoLabel: null,
        undoCount: 0,
        redoCount: 0,
      },
      capabilities: { ...caps, dismissedNoticeIds: [] },
      settings: {
        theme: 'dark',
        resolvedTheme: resolveTheme('dark'),
        previewQuality: 'auto',
        tierOverride: 'auto',
        snapping: true,
        rippleMode: false,
        timelinePixelsPerSecond: 60,
        showSafeAreaGuides: false,
        showRuleOfThirdsGuides: false,
        loopPlayback: false,
        followPlayhead: true,
        stageMuted: false,
        stageVolume: 1,
        autosaveEnabled: false,
        autosaveIntervalSec: 60,
        reduceMotion: false,
        defaultExportPreset: '1080p',
        language: 'en',
      },
      processing: {
        activeJobs: [],
        overallProgress: 0,
        memoryUsedBytes: 0,
        memoryBudgetBytes: caps.profile.memoryBudgetBytes,
        memoryWarning: false,
        qualitySteppedDown: false,
        currentEffectivePreviewScale: 1,
        wakeLockActive: false,
        pausedForVisibility: false,
      },
      exportState: {
        config: initialExportCfg,
        limitations: computeExportLimitations(initialProject, initialExportCfg, caps),
        estimatedSizeBytes: estimateExportSizeBytes(initialProject, initialExportCfg),
        mobileBatteryWarning: caps.isMobileUa,
        job: null,
        history: [],
      },
      previewStatus: this.previewEngine.getStatusState(),
      lastError: null,
    }));

    this.bindSubscriptions();
    void this.bootstrapAsync();
  }

  private bindSubscriptions(): void {
    this.powerMonitor.start();
    this.unsubs.push(
      this.powerMonitor.subscribe((power) => {
        this.workerPool.setPaused(power.isHidden);
        this.previewEngine.setPausedForVisibility(power.isHidden);
        if (power.lowBattery) {
          this.workerPool.setMaxWorkers(1);
        } else {
          this.workerPool.setMaxWorkers(this.store.getState().capabilities.maxWorkers);
        }
        this.store.setState((s) => ({
          processing: {
            ...s.processing,
            wakeLockActive: power.wakeLockActive,
            pausedForVisibility: power.isHidden,
          },
        }));
      })
    );

    this.unsubs.push(
      this.cache.subscribe(() => {
        this.store.setState((s) => ({
          processing: {
            ...s.processing,
            memoryUsedBytes: this.cache.getUsedBytes(),
            memoryBudgetBytes: this.cache.getBudgetBytes(),
            memoryWarning: this.cache.isMemoryWarning(),
          },
        }));
      })
    );

    this.unsubs.push(
      this.previewEngine.subscribeStatus((status) => {
        this.store.setState((s) => ({
          previewStatus: status,
          processing: {
            ...s.processing,
            qualitySteppedDown: status.qualitySteppedDown,
            currentEffectivePreviewScale: status.effectivePreviewScale,
          },
        }));
      })
    );
  }

  private async bootstrapAsync(): Promise<void> {
    const probed = await probeAsyncCapabilities(this.store.getState().capabilities);
    const savedSettings = await this.persistence.loadSettings();
    const savedProjects = await this.persistence.listProjects();
    const exportRows = await this.persistence.listExportRecords(20);
    const storage = await this.persistence.getStorageUsage();

    this.store.setState((s) => {
      const nextSettings = savedSettings
        ? {
            ...s.settings,
            theme: savedSettings.theme,
            resolvedTheme: resolveTheme(savedSettings.theme),
            previewQuality: savedSettings.previewQuality,
            tierOverride: savedSettings.tierOverride,
            snapping: savedSettings.snapping,
            rippleMode: savedSettings.rippleMode,
            showSafeAreaGuides: savedSettings.showSafeAreaGuides,
            showRuleOfThirdsGuides: savedSettings.showRuleOfThirdsGuides,
            loopPlayback: savedSettings.loopPlayback ?? s.settings.loopPlayback,
            followPlayhead: savedSettings.followPlayhead ?? s.settings.followPlayhead,
            stageMuted: savedSettings.stageMuted ?? s.settings.stageMuted,
            stageVolume: savedSettings.stageVolume ?? s.settings.stageVolume,
            autosaveEnabled: savedSettings.autosaveEnabled ?? s.settings.autosaveEnabled,
            autosaveIntervalSec: savedSettings.autosaveIntervalSec ?? s.settings.autosaveIntervalSec,
            reduceMotion: savedSettings.reduceMotion ?? s.settings.reduceMotion,
            defaultExportPreset: savedSettings.defaultExportPreset ?? s.settings.defaultExportPreset,
            language: savedSettings.language ?? s.settings.language,
          }
        : s.settings;
      const caps = detectEnvironmentCapabilitiesSync(nextSettings.tierOverride);
      const mergedCaps = { ...probed, ...caps, dismissedNoticeIds: s.capabilities.dismissedNoticeIds };
      this.cache.setBudgetBytes(mergedCaps.profile.memoryBudgetBytes);
      this.workerPool.setMaxWorkers(mergedCaps.maxWorkers);
      this.previewEngine.setCapabilities(mergedCaps);
      this.previewEngine.setPreviewQuality(nextSettings.previewQuality);
      this.previewEngine.setGuides(nextSettings.showSafeAreaGuides, nextSettings.showRuleOfThirdsGuides);
      this.previewEngine.setLoopPlayback(Boolean(nextSettings.loopPlayback));
      this.previewEngine.setMasterAudio(Boolean(nextSettings.stageMuted), nextSettings.stageVolume ?? 1);
      this.syncAutosaveTimer(Boolean(nextSettings.autosaveEnabled), nextSettings.autosaveIntervalSec ?? 60);

      return {
        savedProjects,
        capabilities: mergedCaps,
        settings: nextSettings,
        mediaLibrary: {
          ...s.mediaLibrary,
          totalStorageBytes: storage.totalBytes,
          derivedCacheBytes: storage.derivedCacheBytes,
        },
        exportState: {
          ...s.exportState,
          limitations: computeExportLimitations(s.project, s.exportState.config, mergedCaps),
          history: exportRows.map((r) => r.job),
        },
      };
    });
  }

  private syncPreviewEngine(): void {
    const s = this.store.getState();
    this.previewEngine.updateState(
      s.project,
      s.mediaLibrary.items,
      s.selection.selectedIds,
      s.selection.itemType
    );
  }

  private commitProjectMutation(label: string, nextProject: Project, coalesceKey?: string): void {
    const prev = this.store.getState().project;
    this.history.push(label, prev, nextProject, coalesceKey);
    const counts = this.history.getCounts();
    const s = this.store.getState();
    this.store.setState({
      project: nextProject,
      history: {
        canUndo: this.history.canUndo(),
        canRedo: this.history.canRedo(),
        undoLabel: this.history.nextUndoLabel(),
        redoLabel: this.history.nextRedoLabel(),
        undoCount: counts.undoCount,
        redoCount: counts.redoCount,
      },
      exportState: {
        ...s.exportState,
        estimatedSizeBytes: estimateExportSizeBytes(nextProject, s.exportState.config),
        limitations: computeExportLimitations(nextProject, s.exportState.config, s.capabilities),
      },
      lastError: null,
    });
    this.syncPreviewEngine();
  }

  /** Keeps the video export frame in step with the project canvas aspect ratio. */
  private syncExportSizeToProject(project: Project): void {
    if (project.mode !== 'video') return;
    const s = this.store.getState();
    const cfg = s.exportState.config;
    const shortEdge = Math.max(2, Math.min(cfg.width || 1080, cfg.height || 1080));
    const ratio = project.width / Math.max(1, project.height);
    const dims = frameSizeForRatio(ratio, shortEdge);
    if (dims.width === cfg.width && dims.height === cfg.height) return;
    const nextCfg = { ...cfg, width: dims.width, height: dims.height };
    this.store.setState({
      exportState: {
        ...s.exportState,
        config: nextCfg,
        estimatedSizeBytes: estimateExportSizeBytes(project, nextCfg),
        limitations: computeExportLimitations(project, nextCfg, s.capabilities),
      },
    });
  }

  private resolveSelectedTargetId(explicitId?: string): string | null {
    if (explicitId) return explicitId;
    const s = this.store.getState();
    if (s.project.mode === 'photo' && s.project.activePhotoMediaId) {
      return s.project.activePhotoMediaId;
    }
    if (s.selection.primaryId) {
      if (s.project.clipsById[s.selection.primaryId]) return s.selection.primaryId;
      if (s.project.photoConfigsByMediaId[s.selection.primaryId]) return s.selection.primaryId;
    }
    const firstClipId = Object.keys(s.project.clipsById)[0];
    return firstClipId ?? s.project.activePhotoMediaId;
  }

  can(commandId: string, args?: Record<string, unknown>): CanResult {
    const s = this.store.getState();
    switch (commandId) {
      case 'undo':
        return this.history.canUndo()
          ? { enabled: true }
          : { enabled: false, reason: 'Nothing to undo' };
      case 'redo':
        return this.history.canRedo()
          ? { enabled: true }
          : { enabled: false, reason: 'Nothing to redo' };
      case 'removeMedia': {
        const mediaId = (args?.mediaId as string | undefined) ?? s.selection.primaryId;
        if (!mediaId || !s.mediaLibrary.items.some((m) => m.id === mediaId)) {
          return { enabled: false, reason: 'No media item selected' };
        }
        return { enabled: true };
      }
      case 'relinkMedia': {
        const mediaId = (args?.mediaId as string | undefined) ?? s.mediaLibrary.missingMediaIds[0];
        if (!mediaId) return { enabled: false, reason: 'No missing media item to relink' };
        return { enabled: true };
      }
      case 'openProject':
      case 'duplicateProject':
      case 'deleteProject': {
        const projectId = (args?.projectId as string | undefined) ?? s.savedProjects[0]?.id;
        if (!projectId) return { enabled: false, reason: 'No saved projects found' };
        return { enabled: true };
      }
      case 'removeTrack':
      case 'renameTrack':
      case 'reorderTrack':
      case 'setTrackFlag':
      case 'setTrackHeight': {
        const trackId = (args?.trackId as string | undefined) ?? s.project.trackOrder[0];
        if (!trackId || !s.project.tracksById[trackId]) {
          return { enabled: false, reason: 'No track available' };
        }
        if (commandId === 'removeTrack' && s.project.trackOrder.length <= 1) {
          return { enabled: false, reason: 'At least one track is required' };
        }
        return { enabled: true };
      }
      case 'addMusicToTimeline': {
        const audio = args?.mediaId
          ? s.mediaLibrary.items.find((m) => m.id === args.mediaId)
          : s.mediaLibrary.items.find((m) => m.kind === 'audio' && m.status === 'ready');
        if (!audio || audio.kind !== 'audio') return { enabled: false, reason: 'Import a ready audio file first' };
        if (audio.status !== 'ready') return { enabled: false, reason: 'Audio is not ready yet' };
        return { enabled: true };
      }
      case 'addClipToTimeline': {
        const mediaId = (args?.mediaId as string | undefined) ?? s.mediaLibrary.items.find((m) => m.status === 'ready')?.id;
        if (!mediaId) return { enabled: false, reason: 'Import ready media before adding to timeline' };
        const item = s.mediaLibrary.items.find((m) => m.id === mediaId);
        if (!item || item.status !== 'ready') {
          return { enabled: false, reason: 'Selected media is not ready yet' };
        }
        return { enabled: true };
      }
      case 'moveClip':
      case 'trimClip':
      case 'setClipProperty':
      case 'setTransition':
      case 'detachAudioFromClip': {
        const clipId =
          (args?.clipId as string | undefined) ??
          (s.selection.itemType === 'clip' ? s.selection.primaryId ?? undefined : undefined);
        if (!clipId || !s.project.clipsById[clipId]) {
          return { enabled: false, reason: 'No clip selected' };
        }
        const clip = s.project.clipsById[clipId]!;
        const track = s.project.tracksById[clip.trackId];
        if (track?.locked) return { enabled: false, reason: 'Track is locked' };
        if (commandId === 'detachAudioFromClip' && clip.kind !== 'video') {
          return { enabled: false, reason: 'Audio detachment requires a video clip' };
        }
        return { enabled: true };
      }
      case 'splitAtPlayhead': {
        const clipId =
          (args?.clipId as string | undefined) ??
          (s.selection.itemType === 'clip' ? s.selection.primaryId ?? undefined : undefined);
        const target = clipId ? s.project.clipsById[clipId] : undefined;
        if (!target) return { enabled: false, reason: 'No clip selected' };
        const track = s.project.tracksById[target.trackId];
        if (track?.locked) return { enabled: false, reason: 'Track is locked' };
        const t = this.previewEngine.getPlayheadState().currentTimeSec;
        const end = target.startSec + getClipEffectiveDuration(target);
        if (t <= target.startSec + 0.05 || t >= end - 0.05) {
          return { enabled: false, reason: 'Move playhead inside the selected clip to split' };
        }
        return { enabled: true };
      }
      case 'duplicateSelection':
      case 'deleteSelection': {
        if (s.selection.selectedIds.length === 0) {
          return { enabled: false, reason: 'No item selected' };
        }
        return { enabled: true };
      }
      case 'setAdjustment':
      case 'resetAdjustments':
      case 'applyPreset':
      case 'setCrop':
      case 'rotateClip':
      case 'setRotation':
      case 'flipClip':
      case 'resizeMedia': {
        const targetId = this.resolveSelectedTargetId(args?.targetId as string | undefined);
        if (!targetId) {
          return { enabled: false, reason: 'Select a photo or timeline clip first' };
        }
        return { enabled: true };
      }
      case 'addImageOverlay': {
        const img = s.mediaLibrary.items.find((m) => m.kind === 'photo' && m.status === 'ready');
        if (!img && !args?.mediaId) {
          return { enabled: false, reason: 'Import a photo to add an image overlay' };
        }
        return { enabled: true };
      }
      case 'updateOverlay':
      case 'duplicateOverlay':
      case 'removeOverlay': {
        const oid =
          (args?.overlayId as string | undefined) ??
          (s.selection.itemType === 'overlay' ? s.selection.primaryId ?? undefined : undefined) ??
          Object.keys(s.project.overlaysById)[0];
        if (!oid || !s.project.overlaysById[oid]) {
          return { enabled: false, reason: 'No overlay selected' };
        }
        return { enabled: true };
      }
      case 'updateMarker':
      case 'removeMarker': {
        const mid = (args?.markerId as string | undefined) ?? s.project.markers[0]?.id;
        if (!mid || !s.project.markers.some((m) => m.id === mid)) {
          return { enabled: false, reason: 'Marker not found' };
        }
        return { enabled: true };
      }
      case 'setActivePhotoMedia': {
        const hasPhoto = s.mediaLibrary.items.some((m) => m.kind === 'photo');
        if (!hasPhoto) return { enabled: false, reason: 'No photos in media library' };
        return { enabled: true };
      }
      case 'play':
      case 'pause':
      case 'togglePlayPause':
        return s.project.mode === 'photo'
          ? { enabled: false, reason: 'Playback is for Video and Audio modes' }
          : { enabled: true };
      case 'startExport': {
        if (s.exportState.job?.status === 'running') {
          return { enabled: false, reason: 'An export is already in progress' };
        }
        if (s.project.mode === 'photo' && !s.project.activePhotoMediaId) {
          return { enabled: false, reason: 'Open or import a photo before exporting' };
        }
        if (s.project.mode !== 'photo' && Object.keys(s.project.clipsById).length === 0) {
          return { enabled: false, reason: 'Add at least one clip to the timeline before exporting' };
        }
        return { enabled: true };
      }
      case 'cancelExport':
        return s.exportState.job?.status === 'running'
          ? { enabled: true }
          : { enabled: false, reason: 'No active export to cancel' };
      case 'retryExport':
        return s.exportState.job && (s.exportState.job.status === 'failed' || s.exportState.job.status === 'cancelled')
          ? { enabled: true }
          : { enabled: false, reason: 'No failed or cancelled export to retry' };
      case 'openExportHistoryItem':
      case 'deleteExportHistoryItem':
        return s.exportState.history.length > 0
          ? { enabled: true }
          : { enabled: false, reason: 'Export history is empty' };
      case 'extractAudio': {
        const mid = (args?.mediaId as string | undefined) ?? s.mediaLibrary.items.find((m) => m.kind === 'video')?.id;
        if (!mid) return { enabled: false, reason: 'Import a video file to extract audio' };
        return { enabled: true };
      }
      default:
        return { enabled: true };
    }
  }

  async dispatch(command: { id: string; args?: Record<string, unknown> }): Promise<CommandResult> {
    const id = command.id;
    const args = command.args ?? {};
    const check = this.can(id, args);
    if (!check.enabled) {
      const err = { code: 'PRECONDITION_FAILED', message: check.reason ?? 'Action unavailable' };
      this.store.setState({ lastError: err });
      return { ok: false, ...err };
    }

    try {
      switch (id) {
        case 'importFiles': {
          const files = (args.files as File[] | undefined) ?? [];
          if (files.length === 0) {
            return { ok: false, code: 'NO_FILES', message: 'No files provided to import.' };
          }
          const imported: MediaItem[] = [];
          const badNames: string[] = [];
          for (const file of files) {
            const jobId = `import-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
            this.addProcessingJob(jobId, `Importing ${file.name}`, 5);
            try {
              const item = await importMediaFile(file, {
                workerPool: this.workerPool,
                persistence: this.persistence,
                cache: this.cache,
                capabilities: this.store.getState().capabilities,
                handlers: {
                  onItemCreated: (created) => {
                    this.store.setState((s) => ({
                      mediaLibrary: {
                        ...s.mediaLibrary,
                        items: [created, ...s.mediaLibrary.items],
                      },
                    }));
                  },
                  onItemUpdated: (mediaId, patch) => {
                    this.store.setState((s) => ({
                      mediaLibrary: {
                        ...s.mediaLibrary,
                        items: s.mediaLibrary.items.map((it) =>
                          it.id === mediaId ? { ...it, ...patch } : it
                        ),
                      },
                    }));
                    if (typeof patch.progress === 'number') {
                      this.updateProcessingJob(jobId, patch.progress);
                    }
                  },
                },
              });
              imported.push(item);

              if (item.status === 'unsupported' || item.status === 'error') {
                badNames.push(file.name);
              } else if (
                item.status === 'ready' &&
                item.kind === 'photo' &&
                !this.store.getState().project.activePhotoMediaId
              ) {
                this.store.setState((s) => ({
                  project: { ...s.project, activePhotoMediaId: item.id },
                }));
              }
            } catch {
              badNames.push(file.name);
            } finally {
              this.removeProcessingJob(jobId);
            }
          }
          await this.refreshStorageUsage();
          this.syncPreviewEngine();
          const readyCount = imported.filter((m) => m.status === 'ready').length;
          let summary = `Imported ${readyCount} file(s).`;
          if (badNames.length > 0 && readyCount > 0) {
            summary = `Imported ${readyCount} of ${files.length}. "${badNames[0]}" is not supported.`;
          } else if (badNames.length > 0 && readyCount === 0) {
            summary =
              badNames.length === 1
                ? `"${badNames[0]}" is not supported or could not be decoded.`
                : `${badNames.length} file(s) could not be imported (e.g. "${badNames[0]}").`;
          }
          return { ok: true, data: imported, message: summary };
        }

        case 'removeMedia': {
          const mediaId = (args.mediaId as string | undefined) ?? this.store.getState().selection.primaryId!;
          const removeLinkedClips = Boolean(args.removeLinkedClips);
          const s = this.store.getState();
          const linkedClips = Object.values(s.project.clipsById).filter((c) => c.mediaId === mediaId);
          if (linkedClips.length > 0 && !removeLinkedClips) {
            return {
              ok: false,
              code: 'MEDIA_IN_USE',
              message: `Media is used by ${linkedClips.length} clip(s) on the timeline. Confirm removing linked clips too.`,
            };
          }

          if (linkedClips.length > 0) {
            const nextClips = { ...s.project.clipsById };
            const nextTracks = { ...s.project.tracksById };
            const removedIds = new Set(linkedClips.map((c) => c.id));
            for (const cid of removedIds) delete nextClips[cid];
            for (const tid of s.project.trackOrder) {
              const tr = nextTracks[tid];
              if (tr) nextTracks[tid] = { ...tr, clipIds: tr.clipIds.filter((cid) => !removedIds.has(cid)) };
            }
            const nextProject: Project = {
              ...s.project,
              tracksById: nextTracks,
              clipsById: nextClips,
              activePhotoMediaId: s.project.activePhotoMediaId === mediaId ? null : s.project.activePhotoMediaId,
              updatedAt: Date.now(),
              dirty: true,
            };
            nextProject.durationSec = recomputeProjectDuration(nextProject);
            this.commitProjectMutation('Remove media & clips', nextProject);
          }

          this.cache.remove(mediaId);
          await this.persistence.deleteOriginalMedia(mediaId);
          this.store.setState((st) => ({
            mediaLibrary: {
              ...st.mediaLibrary,
              items: st.mediaLibrary.items.filter((m) => m.id !== mediaId),
              missingMediaIds: st.mediaLibrary.missingMediaIds.filter((id2) => id2 !== mediaId),
            },
          }));
          await this.refreshStorageUsage();
          this.syncPreviewEngine();
          return { ok: true };
        }

        case 'relinkMedia': {
          const mediaId = (args.mediaId as string | undefined) ?? this.store.getState().mediaLibrary.missingMediaIds[0]!;
          const file = args.file as File;
          const checksum = await this.workerPool.computeChecksum(file);
          const existing = this.store.getState().mediaLibrary.items.find((m) => m.id === mediaId);
          if (existing && existing.checksum && existing.checksum !== checksum) {
            return {
              ok: false,
              code: 'CHECKSUM_MISMATCH',
              message: `Selected file "${file.name}" does not match checksum of missing media "${existing.name}".`,
            };
          }
          await this.dispatch({ id: 'importFiles', args: { files: [file] } });
          this.store.setState((s) => ({
            mediaLibrary: {
              ...s.mediaLibrary,
              missingMediaIds: s.mediaLibrary.missingMediaIds.filter((id2) => id2 !== mediaId),
            },
          }));
          return { ok: true };
        }

        case 'setMediaSearch':
          this.store.setState((s) => ({
            mediaLibrary: { ...s.mediaLibrary, search: String(args.query ?? '') },
          }));
          return { ok: true };

        case 'setMediaFilter':
          this.store.setState((s) => ({
            mediaLibrary: {
              ...s.mediaLibrary,
              filter: (args.filter as 'all' | 'photo' | 'video' | 'audio') ?? 'all',
            },
          }));
          return { ok: true };

        case 'setMediaSort':
          this.store.setState((s) => ({
            mediaLibrary: {
              ...s.mediaLibrary,
              sortBy: (args.sortBy as 'name' | 'dateImported' | 'duration') ?? s.mediaLibrary.sortBy,
              sortDirection: (args.direction as 'asc' | 'desc') ?? s.mediaLibrary.sortDirection,
            },
          }));
          return { ok: true };

        case 'clearDerivedCache':
          this.cache.clearDerivedOnly();
          await this.persistence.clearDerivedCache();
          await this.refreshStorageUsage();
          return { ok: true };

        case 'newProject': {
          const next = createEmptyProject({
            name: args.name as string | undefined,
            mode: (args.mode as EditorMode | undefined) ?? this.store.getState().project.mode,
            width: args.width as number | undefined,
            height: args.height as number | undefined,
            fps: args.fps as number | undefined,
          });
          this.history.clear();
          const exportCfg = createDefaultExportConfig(next.mode);
          this.store.setState((s) => ({
            project: next,
            selection: { selectedIds: [], itemType: 'none', primaryId: null },
            history: { canUndo: false, canRedo: false, undoLabel: null, redoLabel: null, undoCount: 0, redoCount: 0 },
            exportState: {
              ...s.exportState,
              config: exportCfg,
              estimatedSizeBytes: estimateExportSizeBytes(next, exportCfg),
              limitations: computeExportLimitations(next, exportCfg, s.capabilities),
            },
          }));
          this.previewEngine.setPlayhead(0);
          this.syncPreviewEngine();
          return { ok: true, data: next };
        }

        case 'saveProject': {
          const s = this.store.getState();
          await this.persistence.saveProject(s.project, s.mediaLibrary.items);
          const list = await this.persistence.listProjects();
          this.store.setState((st) => ({
            project: { ...st.project, dirty: false, lastSavedAt: Date.now() },
            savedProjects: list,
          }));
          return { ok: true };
        }

        case 'openProject': {
          const pid = (args.projectId as string | undefined) ?? this.store.getState().savedProjects[0]!.id;
          const record = await this.persistence.loadProject(pid);
          if (!record) {
            return { ok: false, code: 'PROJECT_NOT_FOUND', message: 'Saved project not found.' };
          }
          const loadedItems: MediaItem[] = [];
          const missingIds: string[] = [];
          for (const ref of record.mediaRefs) {
            const orig = await this.persistence.getOriginalMedia(ref.id) ?? await this.persistence.findOriginalByChecksum(ref.checksum);
            if (!orig) {
              missingIds.push(ref.id);
              loadedItems.push({
                ...ref,
                status: 'missing',
                progress: 0,
                thumbnailDataUrl: null,
                thumbnailStripUrls: [],
                waveformPeaks: null,
                unsupportedReason: 'Original local file missing on this device. Relink file.',
                suggestedAlternatives: ['Use Relink Media to attach the original file.'],
                importedAt: Date.now(),
              });
            } else {
              this.cache.putOriginal(ref.id, orig.blob);
              const derived = await this.persistence.getDerivedCache(ref.id);
              if (derived?.proxyBlob) this.cache.setProxyBlob(ref.id, derived.proxyBlob);
              loadedItems.push({
                ...ref,
                status: 'ready',
                progress: 100,
                thumbnailDataUrl: derived?.thumbnailDataUrl ?? null,
                thumbnailStripUrls: derived?.thumbnailStripUrls ?? [],
                waveformPeaks: derived?.waveformPeaks ?? null,
                unsupportedReason: null,
                suggestedAlternatives: [],
                importedAt: orig.importedAt,
              });
            }
          }

          this.history.clear();
          const exportCfg = createDefaultExportConfig(record.project.mode);
          this.store.setState((s) => ({
            project: record.project,
            selection: { selectedIds: [], itemType: 'none', primaryId: null },
            mediaLibrary: {
              ...s.mediaLibrary,
              items: loadedItems,
              missingMediaIds: missingIds,
            },
            history: { canUndo: false, canRedo: false, undoLabel: null, redoLabel: null, undoCount: 0, redoCount: 0 },
            exportState: {
              ...s.exportState,
              config: exportCfg,
              estimatedSizeBytes: estimateExportSizeBytes(record.project, exportCfg),
              limitations: computeExportLimitations(record.project, exportCfg, s.capabilities),
            },
          }));
          this.previewEngine.setPlayhead(0);
          this.syncPreviewEngine();
          return { ok: true, data: { project: record.project, missingMediaIds: missingIds } };
        }

        case 'duplicateProject': {
          const pid = (args.projectId as string | undefined) ?? this.store.getState().savedProjects[0]!.id;
          const record = await this.persistence.loadProject(pid);
          if (!record) {
            return { ok: false, code: 'PROJECT_NOT_FOUND', message: 'Saved project not found.' };
          }
          const copyId = `proj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          const copyProject: Project = {
            ...structuredClone(record.project),
            id: copyId,
            name: `${record.project.name} (Copy)`,
            createdAt: Date.now(),
            updatedAt: Date.now(),
            dirty: false,
            lastSavedAt: Date.now(),
          };
          const mediaRefs = record.mediaRefs.map((r) => ({ ...r })) as MediaItem[];
          await this.persistence.saveProject(copyProject, mediaRefs);
          const list = await this.persistence.listProjects();
          this.store.setState({ savedProjects: list });
          return { ok: true, data: { projectId: copyId } };
        }

        case 'deleteProject': {
          const pid = (args.projectId as string | undefined) ?? this.store.getState().savedProjects[0]!.id;
          await this.persistence.deleteProject(pid);
          const list = await this.persistence.listProjects();
          this.store.setState({ savedProjects: list });
          return { ok: true };
        }

        case 'setProjectAspect': {
          const s = this.store.getState();
          const aspect = (args.aspect as ProjectAspect | undefined) ?? 'auto';
          const next = applyProjectAspect(
            s.project,
            aspect,
            aspect === 'auto' ? getFirstVisualMedia(s.project, s.mediaLibrary.items) : null
          );
          this.commitProjectMutation('Change aspect ratio', next);
          this.syncExportSizeToProject(next);
          return { ok: true };
        }

        case 'renameProject': {
          const name = String(args.name ?? '').trim();
          if (!name) return { ok: false, code: 'INVALID_NAME', message: 'Project name cannot be empty.' };
          const prev = this.store.getState().project;
          this.commitProjectMutation('Rename project', { ...prev, name, updatedAt: Date.now(), dirty: true });
          return { ok: true };
        }

        case 'setEditorMode': {
          const mode = args.mode as EditorMode;
          const s = this.store.getState();
          this.previewEngine.pause();
          const nextExport = createDefaultExportConfig(mode);
          const nextProject = { ...s.project, mode };
          this.store.setState({
            project: nextProject,
            exportState: {
              ...s.exportState,
              config: nextExport,
              estimatedSizeBytes: estimateExportSizeBytes(nextProject, nextExport),
              limitations: computeExportLimitations(nextProject, nextExport, s.capabilities),
            },
          });
          this.syncPreviewEngine();
          return { ok: true };
        }

        case 'setActivePhotoMedia': {
          const mediaId =
            (args.mediaId as string | undefined) ??
            this.store.getState().mediaLibrary.items.find((m) => m.kind === 'photo')?.id ??
            null;
          this.store.setState((s) => ({
            project: { ...s.project, activePhotoMediaId: mediaId },
            selection: mediaId
              ? { selectedIds: [mediaId], itemType: 'photo', primaryId: mediaId }
              : s.selection,
          }));
          this.syncPreviewEngine();
          return { ok: true };
        }

        case 'addTrack': {
          const kind = (args.kind as TrackKind | undefined) ?? 'video';
          const res = addTrackToProject(this.store.getState().project, kind, args.name as string | undefined);
          this.commitProjectMutation(`Add ${kind} track`, res.project);
          return { ok: true, data: { trackId: res.trackId } };
        }

        case 'removeTrack': {
          const trackId = (args.trackId as string | undefined) ?? this.store.getState().project.trackOrder[0]!;
          const s = this.store.getState();
          const tr = s.project.tracksById[trackId];
          if (!tr) return { ok: false, code: 'TRACK_NOT_FOUND', message: 'Track not found.' };
          const nextTracks = { ...s.project.tracksById };
          delete nextTracks[trackId];
          const nextClips = { ...s.project.clipsById };
          for (const cid of tr.clipIds) delete nextClips[cid];
          const nextProject: Project = {
            ...s.project,
            trackOrder: s.project.trackOrder.filter((t) => t !== trackId),
            tracksById: nextTracks,
            clipsById: nextClips,
            updatedAt: Date.now(),
            dirty: true,
          };
          nextProject.durationSec = recomputeProjectDuration(nextProject);
          this.commitProjectMutation('Remove track', nextProject);
          return { ok: true };
        }

        case 'renameTrack': {
          const s = this.store.getState();
          const trackId = (args.trackId as string | undefined) ?? s.project.trackOrder[0]!;
          const tr = s.project.tracksById[trackId];
          const nextName = String(args.name ?? '').trim();
          if (!tr || !nextName) return { ok: false, code: 'INVALID_NAME', message: 'Track name cannot be empty.' };
          this.commitProjectMutation('Rename track', {
            ...s.project,
            tracksById: {
              ...s.project.tracksById,
              [trackId]: { ...tr, name: nextName },
            },
            updatedAt: Date.now(),
            dirty: true,
          });
          return { ok: true };
        }

        case 'reorderTrack': {
          const s = this.store.getState();
          const trackId = (args.trackId as string | undefined) ?? s.project.trackOrder[0]!;
          const dir = (args.direction as 'up' | 'down' | undefined) ?? 'up';
          const order = [...s.project.trackOrder];
          const idx = order.indexOf(trackId);
          if (idx < 0) return { ok: false, code: 'TRACK_NOT_FOUND', message: 'Track not found.' };
          const swapIdx = dir === 'up' ? idx - 1 : idx + 1;
          if (swapIdx < 0 || swapIdx >= order.length) return { ok: true };
          [order[idx], order[swapIdx]] = [order[swapIdx]!, order[idx]!];
          this.commitProjectMutation('Reorder track', {
            ...s.project,
            trackOrder: order,
            updatedAt: Date.now(),
            dirty: true,
          });
          return { ok: true };
        }

        case 'setTrackFlag': {
          const s = this.store.getState();
          const trackId = (args.trackId as string | undefined) ?? s.project.trackOrder[0]!;
          const flag = args.flag as 'visible' | 'muted' | 'locked' | 'solo';
          const value = Boolean(args.value);
          const tr = s.project.tracksById[trackId]!;
          this.commitProjectMutation(`Toggle track ${flag}`, {
            ...s.project,
            tracksById: {
              ...s.project.tracksById,
              [trackId]: { ...tr, [flag]: value },
            },
            updatedAt: Date.now(),
            dirty: true,
          });
          return { ok: true };
        }

        case 'setTrackHeight': {
          const s = this.store.getState();
          const trackId = (args.trackId as string | undefined) ?? s.project.trackOrder[0]!;
          const height = Math.max(44, Math.min(160, Number(args.height ?? 64)));
          const tr = s.project.tracksById[trackId]!;
          this.store.setState({
            project: {
              ...s.project,
              tracksById: { ...s.project.tracksById, [trackId]: { ...tr, height } },
            },
          });
          return { ok: true };
        }

        case 'addMusicToTimeline': {
          const s = this.store.getState();
          const media = args.mediaId
            ? s.mediaLibrary.items.find((m) => m.id === args.mediaId)
            : s.mediaLibrary.items.find((m) => m.kind === 'audio' && m.status === 'ready');
          if (!media || media.kind !== 'audio') {
            return { ok: false, code: 'MEDIA_NOT_FOUND', message: 'Import an audio file to use as music.' };
          }
          if (media.status !== 'ready') {
            return { ok: false, code: 'MEDIA_NOT_READY', message: 'That audio file is still processing.' };
          }
          let project = s.project;
          let trackId = project.trackOrder.find((id) => {
            const t = project.tracksById[id];
            return t && t.kind === 'audio' && t.name === 'Music' && !t.locked;
          });
          if (!trackId) {
            const created = addTrackToProject(project, 'audio', 'Music');
            project = created.project;
            trackId = created.trackId;
          }
          const startSec = Math.max(0, Number(args.startSec ?? 0));
          const added = addClipToProject(project, media, { trackId, startSec, kindOverride: 'music' });
          if (added.error) return { ok: false, code: 'ADD_MUSIC_FAILED', message: added.error };
          const clip = added.project.clipsById[added.clipId]!;

          // Length of the picture content (everything except music) so the song never outlasts the video.
          const contentEnd = Object.values(added.project.clipsById)
            .filter((c) => c.kind !== 'music' && c.kind !== 'audio')
            .reduce((max, c) => Math.max(max, c.startSec + getClipEffectiveDuration(c)), 0);
          let trimOut = clip.trimOutSec;
          if (args.fitToVideo !== false && contentEnd > 0) {
            const available = contentEnd - clip.startSec;
            if (available >= 0.5 && trimOut > available) trimOut = Number(available.toFixed(3));
          }
          const effDur = trimOut - clip.trimInSec;
          const tuned: Clip = {
            ...clip,
            trimOutSec: trimOut,
            volume: Math.max(0, Math.min(2, Number(args.volume ?? 0.6))),
            fadeOutSec: Number(Math.min(2, Math.max(0, effDur / 4)).toFixed(2)),
          };
          const nextProject: Project = {
            ...added.project,
            clipsById: { ...added.project.clipsById, [clip.id]: tuned },
            updatedAt: Date.now(),
            dirty: true,
          };
          nextProject.durationSec = recomputeProjectDuration(nextProject);
          this.commitProjectMutation(`Add music: ${media.name}`, nextProject);
          this.store.setState({
            selection: { selectedIds: [clip.id], itemType: 'clip', primaryId: clip.id },
          });
          this.syncPreviewEngine();
          return { ok: true, data: { clipId: clip.id, trackId } };
        }

        case 'addClipToTimeline': {
          const s = this.store.getState();
          const mediaId =
            (args.mediaId as string | undefined) ??
            s.mediaLibrary.items.find((m) => m.status === 'ready')?.id;
          const media = s.mediaLibrary.items.find((m) => m.id === mediaId);
          if (!media) return { ok: false, code: 'MEDIA_NOT_FOUND', message: 'Media item not found.' };
          const res = addClipToProject(s.project, media, {
            trackId: args.trackId as string | undefined,
            startSec: args.startSec as number | undefined,
          });
          if (res.error) return { ok: false, code: 'ADD_CLIP_FAILED', message: res.error };
          let nextAfterAdd = res.project;
          const hadVisualClip = Object.values(s.project.clipsById).some((c) => c.kind === 'video' || c.kind === 'photo');
          const followsFirstClip =
            s.project.mode === 'video' &&
            (s.project.aspect ?? 'auto') === 'auto' &&
            !hadVisualClip &&
            media.kind !== 'audio' &&
            Boolean(media.width && media.height);
          if (followsFirstClip) {
            nextAfterAdd = applyProjectAspect(nextAfterAdd, 'auto', media);
          }
          this.commitProjectMutation(`Add ${media.name} to timeline`, nextAfterAdd);
          if (followsFirstClip) this.syncExportSizeToProject(nextAfterAdd);
          this.store.setState({
            selection: { selectedIds: [res.clipId], itemType: 'clip', primaryId: res.clipId },
          });
          this.syncPreviewEngine();
          return { ok: true, data: { clipId: res.clipId } };
        }

        case 'moveClip': {
          const s = this.store.getState();
          const clipId = (args.clipId as string | undefined) ?? s.selection.primaryId!;
          const res = moveClipInProject(
            s.project,
            clipId,
            args.trackId as string | undefined,
            Number(args.startSec ?? 0),
            {
              snapping: s.settings.snapping,
              ignoreSnap: Boolean(args.ignoreSnap),
              pixelsPerSecond: s.settings.timelinePixelsPerSecond,
              playheadSec: this.previewEngine.getPlayheadState().currentTimeSec,
            }
          );
          if (res.error) return { ok: false, code: 'MOVE_CLIP_FAILED', message: res.error };
          this.commitProjectMutation(
            'Move clip',
            res.project,
            args.coalesce ? `move:${clipId}` : undefined
          );
          return { ok: true };
        }

        case 'trimClip': {
          const s = this.store.getState();
          const clipId = (args.clipId as string | undefined) ?? s.selection.primaryId!;
          const edge = (args.edge as 'in' | 'out' | undefined) ?? 'out';
          const res = trimClipInProject(s.project, clipId, edge, {
            deltaSec: args.deltaSec as number | undefined,
            newTimeSec: args.newTimeSec as number | undefined,
          });
          if (res.error) return { ok: false, code: 'TRIM_CLIP_FAILED', message: res.error };
          this.commitProjectMutation(
            'Trim clip',
            res.project,
            args.coalesce ? `trim:${clipId}:${edge}` : undefined
          );
          return { ok: true };
        }

        case 'splitAtPlayhead': {
          const s = this.store.getState();
          const clipId = (args.clipId as string | undefined) ?? s.selection.primaryId!;
          const t = this.previewEngine.getPlayheadState().currentTimeSec;
          const res = splitClipAtTime(s.project, clipId, t);
          if (res.error) return { ok: false, code: 'SPLIT_FAILED', message: res.error };
          this.commitProjectMutation('Split clip', res.project);
          return { ok: true, data: { newClipId: res.newClipId } };
        }

        case 'duplicateSelection': {
          const s = this.store.getState();
          const cid = s.selection.primaryId;
          const clip = cid ? s.project.clipsById[cid] : undefined;
          if (!clip) return { ok: false, code: 'NO_CLIP', message: 'Select a clip to duplicate.' };
          const media = s.mediaLibrary.items.find((m) => m.id === clip.mediaId);
          if (!media) return { ok: false, code: 'MEDIA_NOT_FOUND', message: 'Original media missing.' };
          const track = s.project.tracksById[clip.trackId];
          if (!track || track.locked) {
            return { ok: false, code: 'TRACK_LOCKED', message: 'Track is locked.' };
          }
          const effDur = getClipEffectiveDuration(clip);
          const copyId = `clip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          const existingClips = track.clipIds.map((id2) => s.project.clipsById[id2]).filter((c): c is Clip => Boolean(c));
          const maxEnd = existingClips.reduce((m, c) => Math.max(m, c.startSec + getClipEffectiveDuration(c)), 0);
          let nextStart =
            typeof args.startSec === 'number'
              ? Math.max(0, args.startSec)
              : Number(Math.max(clip.startSec + effDur, maxEnd).toFixed(3));
          if (typeof args.startSec === 'number') {
            const collides = existingClips.some(
              (c) => nextStart < c.startSec + getClipEffectiveDuration(c) && nextStart + effDur > c.startSec
            );
            if (collides) {
              nextStart = Number(maxEnd.toFixed(3));
            }
          }
          const nextClip: Clip = {
            ...structuredClone(clip),
            id: copyId,
            name: `${clip.name} (Copy)`,
            startSec: Number(nextStart.toFixed(3)),
          };
          const nextProject: Project = {
            ...s.project,
            tracksById: {
              ...s.project.tracksById,
              [track.id]: { ...track, clipIds: [...track.clipIds, copyId] },
            },
            clipsById: {
              ...s.project.clipsById,
              [copyId]: nextClip,
            },
            updatedAt: Date.now(),
            dirty: true,
          };
          nextProject.durationSec = recomputeProjectDuration(nextProject);
          this.commitProjectMutation('Duplicate clip', nextProject);
          this.store.setState({ selection: { selectedIds: [copyId], itemType: 'clip', primaryId: copyId } });
          return { ok: true, data: { clipId: copyId } };
        }

        case 'deleteSelection': {
          const s = this.store.getState();
          const ids = new Set(s.selection.selectedIds);
          if (s.selection.itemType === 'overlay') {
            const nextOverlays = { ...s.project.overlaysById };
            for (const oid of ids) delete nextOverlays[oid];
            const nextProject = { ...s.project, overlaysById: nextOverlays, updatedAt: Date.now(), dirty: true };
            nextProject.durationSec = recomputeProjectDuration(nextProject);
            this.commitProjectMutation('Delete overlay', nextProject);
            this.store.setState({ selection: { selectedIds: [], itemType: 'none', primaryId: null } });
            return { ok: true };
          }
          const nextClips = { ...s.project.clipsById };
          const nextTracks = { ...s.project.tracksById };
          for (const cid of ids) delete nextClips[cid];
          for (const tid of s.project.trackOrder) {
            const tr = nextTracks[tid];
            if (tr) nextTracks[tid] = { ...tr, clipIds: tr.clipIds.filter((cid) => !ids.has(cid)) };
          }
          const nextProject = {
            ...s.project,
            tracksById: nextTracks,
            clipsById: nextClips,
            updatedAt: Date.now(),
            dirty: true,
          };
          nextProject.durationSec = recomputeProjectDuration(nextProject);
          this.commitProjectMutation('Delete clip', nextProject);
          this.store.setState({ selection: { selectedIds: [], itemType: 'none', primaryId: null } });
          return { ok: true };
        }

        case 'detachAudioFromClip': {
          const s = this.store.getState();
          const clipId = (args.clipId as string | undefined) ?? s.selection.primaryId!;
          const clip = s.project.clipsById[clipId]!;
          const media = s.mediaLibrary.items.find((m) => m.id === clip.mediaId);
          if (!media) return { ok: false, code: 'MEDIA_NOT_FOUND', message: 'Source media not found.' };
          let audioTrackId = s.project.trackOrder.find((id2) => {
            const tr = s.project.tracksById[id2];
            return tr && tr.kind === 'audio' && !tr.locked;
          });
          let baseProject = s.project;
          if (!audioTrackId) {
            const added = addTrackToProject(baseProject, 'audio', 'Extracted Audio');
            baseProject = added.project;
            audioTrackId = added.trackId;
          }
          const audioClipId = `clip-aud-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
          const audioClip: Clip = {
            ...structuredClone(clip),
            id: audioClipId,
            trackId: audioTrackId,
            kind: 'audio',
            name: `${clip.name} (Audio)`,
            muted: false,
          };
          const track = baseProject.tracksById[audioTrackId]!;
          const nextProject: Project = {
            ...baseProject,
            tracksById: {
              ...baseProject.tracksById,
              [audioTrackId]: { ...track, clipIds: [...track.clipIds, audioClipId] },
            },
            clipsById: {
              ...baseProject.clipsById,
              [clip.id]: { ...clip, muted: true },
              [audioClipId]: audioClip,
            },
            updatedAt: Date.now(),
            dirty: true,
          };
          this.commitProjectMutation('Detach audio from video', nextProject);
          return { ok: true, data: { audioClipId } };
        }

        case 'selectItems': {
          const ids = (args.ids as string[] | undefined) ?? [];
          const itemType = (args.itemType as SelectionType | undefined) ?? (ids.length > 0 ? 'clip' : 'none');
          const mode = (args.mode as 'replace' | 'toggle' | 'add' | undefined) ?? 'replace';
          const prev = this.store.getState().selection;
          let nextIds = ids;
          if (mode === 'add') {
            nextIds = Array.from(new Set([...prev.selectedIds, ...ids]));
          } else if (mode === 'toggle') {
            const set = new Set(prev.selectedIds);
            for (const x of ids) {
              if (set.has(x)) set.delete(x);
              else set.add(x);
            }
            nextIds = Array.from(set);
          }
          this.store.setState({
            selection: {
              selectedIds: nextIds,
              itemType: nextIds.length > 0 ? itemType : 'none',
              primaryId: nextIds[0] ?? null,
            },
          });
          this.syncPreviewEngine();
          return { ok: true };
        }

        case 'clearSelection':
          this.store.setState({ selection: { selectedIds: [], itemType: 'none', primaryId: null } });
          this.syncPreviewEngine();
          return { ok: true };

        case 'setTimelineZoom': {
          const pps = Math.max(8, Math.min(400, Number(args.pixelsPerSecond ?? 60)));
          this.store.setState((s) => ({
            settings: { ...s.settings, timelinePixelsPerSecond: pps },
          }));
          return { ok: true };
        }

        case 'addMarker': {
          const s = this.store.getState();
          const timeSec = (args.timeSec as number | undefined) ?? this.previewEngine.getPlayheadState().currentTimeSec;
          const marker = {
            id: `mk-${Date.now()}`,
            timeSec: Number(Math.max(0, timeSec).toFixed(3)),
            label: String(args.label ?? 'Marker'),
          };
          this.commitProjectMutation('Add marker', {
            ...s.project,
            markers: [...s.project.markers, marker],
            updatedAt: Date.now(),
            dirty: true,
          });
          return { ok: true, data: marker };
        }

        case 'updateMarker': {
          const s = this.store.getState();
          const mid = (args.markerId as string | undefined) ?? s.project.markers[0]?.id;
          const existing = s.project.markers.find((m) => m.id === mid);
          if (!existing) return { ok: false, code: 'MARKER_NOT_FOUND', message: 'Marker not found.' };
          const nextMarkers = s.project.markers.map((m) =>
            m.id === existing.id
              ? {
                  ...m,
                  timeSec:
                    typeof args.timeSec === 'number'
                      ? Number(Math.max(0, args.timeSec).toFixed(3))
                      : m.timeSec,
                  label: typeof args.label === 'string' && args.label.trim() ? args.label.trim() : m.label,
                }
              : m
          );
          this.commitProjectMutation(
            'Update marker',
            { ...s.project, markers: nextMarkers, updatedAt: Date.now(), dirty: true },
            args.coalesce ? `marker:${existing.id}` : undefined
          );
          return { ok: true };
        }

        case 'removeMarker': {
          const s = this.store.getState();
          const mid = (args.markerId as string | undefined) ?? s.project.markers[0]?.id;
          if (!mid || !s.project.markers.some((m) => m.id === mid)) {
            return { ok: false, code: 'MARKER_NOT_FOUND', message: 'Marker not found.' };
          }
          this.commitProjectMutation('Remove marker', {
            ...s.project,
            markers: s.project.markers.filter((m) => m.id !== mid),
            updatedAt: Date.now(),
            dirty: true,
          });
          return { ok: true };
        }

        case 'clearInOut': {
          const s = this.store.getState();
          this.commitProjectMutation('Clear in/out range', {
            ...s.project,
            inPointSec: null,
            outPointSec: null,
            updatedAt: Date.now(),
            dirty: true,
          });
          return { ok: true };
        }

        case 'setClipProperty': {
          const s = this.store.getState();
          const clipId = (args.clipId as string | undefined) ?? s.selection.primaryId!;
          const prop = args.property as 'volume' | 'muted' | 'speed' | 'fadeInSec' | 'fadeOutSec' | 'opacity' | 'name';
          const value = args.value;
          const clip = s.project.clipsById[clipId]!;
          let sanitized: number | boolean | string = value as number | boolean | string;
          if (prop === 'volume') sanitized = Math.max(0, Math.min(2, Number(value)));
          if (prop === 'speed') sanitized = Math.max(0.25, Math.min(4, Number(value)));
          if (prop === 'fadeInSec' || prop === 'fadeOutSec') sanitized = Math.max(0, Math.min(10, Number(value)));
          if (prop === 'opacity') sanitized = Math.max(0, Math.min(1, Number(value)));
          const nextProject: Project = {
            ...s.project,
            clipsById: {
              ...s.project.clipsById,
              [clipId]: { ...clip, [prop]: sanitized },
            },
            updatedAt: Date.now(),
            dirty: true,
          };
          nextProject.durationSec = recomputeProjectDuration(nextProject);
          this.commitProjectMutation(
            `Set clip ${prop}`,
            nextProject,
            args.coalesce ? `clip:${clipId}:${prop}` : undefined
          );
          return { ok: true };
        }

        case 'setAdjustment': {
          const s = this.store.getState();
          const targetId = this.resolveSelectedTargetId(args.targetId as string | undefined);
          const next = applyAdjustmentOnTarget(
            s.project,
            targetId,
            args.key as AdjustmentKey,
            Number(args.value ?? 0)
          );
          if (!next) return { ok: false, code: 'NO_TARGET', message: 'No photo or clip selected.' };
          this.commitProjectMutation(
            `Adjust ${String(args.key)}`,
            next,
            args.coalesce ? `adj:${targetId ?? 'none'}:${String(args.key)}` : undefined
          );
          return { ok: true };
        }

        case 'resetAdjustments': {
          const s = this.store.getState();
          const targetId = this.resolveSelectedTargetId(args.targetId as string | undefined);
          const section = (args.section as string | undefined) ?? 'all';
          if (!targetId) return { ok: false, code: 'NO_TARGET', message: 'No target selected.' };
          let next: Project | null = null;
          if (section === 'transform') {
            next = updateTransformOnTarget(s.project, targetId, () => createDefaultTransform());
          } else if (s.project.mode === 'photo' || targetId === s.project.activePhotoMediaId) {
            const prev = s.project.photoConfigsByMediaId[targetId];
            const defAdj = createDefaultAdjustments();
            next = {
              ...s.project,
              photoConfigsByMediaId: {
                ...s.project.photoConfigsByMediaId,
                [targetId]: {
                  mediaId: targetId,
                  adjustments: section === 'all' ? defAdj : { ...(prev?.adjustments ?? defAdj), ...pickResetSection(section, defAdj) },
                  transform: section === 'all' ? createDefaultTransform() : (prev?.transform ?? createDefaultTransform()),
                },
              },
              updatedAt: Date.now(),
              dirty: true,
            };
          } else if (s.project.clipsById[targetId]) {
            const clip = s.project.clipsById[targetId]!;
            const defAdj = createDefaultAdjustments();
            next = {
              ...s.project,
              clipsById: {
                ...s.project.clipsById,
                [targetId]: {
                  ...clip,
                  adjustments: section === 'all' ? defAdj : { ...clip.adjustments, ...pickResetSection(section, defAdj) },
                  transform: section === 'all' ? createDefaultTransform() : clip.transform,
                },
              },
              updatedAt: Date.now(),
              dirty: true,
            };
          }
          if (!next) return { ok: false, code: 'NO_TARGET', message: 'Target not found.' };
          this.commitProjectMutation('Reset adjustments', next);
          return { ok: true };
        }

        case 'applyPreset': {
          const s = this.store.getState();
          const targetId = this.resolveSelectedTargetId(args.targetId as string | undefined);
          const next = applyPresetOnTarget(
            s.project,
            targetId,
            String(args.presetId ?? 'none'),
            args.intensity as number | undefined
          );
          if (!next) return { ok: false, code: 'INVALID_PRESET', message: 'Invalid preset or no target.' };
          this.commitProjectMutation(
            `Apply preset ${String(args.presetId)}`,
            next,
            args.coalesce ? `preset:${targetId ?? 'none'}` : undefined
          );
          return { ok: true };
        }

        case 'setCrop': {
          const s = this.store.getState();
          const targetId = this.resolveSelectedTargetId(args.targetId as string | undefined);
          const next = setCropOnTarget(
            s.project,
            targetId,
            (args.crop as CropRect | null) ?? null,
            args.aspectRatio as CropAspectRatio | undefined
          );
          if (!next) return { ok: false, code: 'NO_TARGET', message: 'No target selected.' };
          this.commitProjectMutation('Crop media', next);
          return { ok: true };
        }

        case 'rotateClip': {
          const s = this.store.getState();
          const targetId = this.resolveSelectedTargetId(args.targetId as string | undefined);
          const deg = Number(args.degrees ?? 90);
          const next = updateTransformOnTarget(s.project, targetId, (t) => ({
            ...t,
            rotateDeg: ((t.rotateDeg + deg) % 360 + 360) % 360,
          }));
          if (!next) return { ok: false, code: 'NO_TARGET', message: 'No target selected.' };
          this.commitProjectMutation('Rotate media', next);
          return { ok: true };
        }

        case 'setRotation': {
          const s = this.store.getState();
          const targetId = this.resolveSelectedTargetId(args.targetId as string | undefined);
          const raw = Number(args.degrees ?? 0);
          const clamped = Math.max(-180, Math.min(180, Math.round(raw)));
          const next = updateTransformOnTarget(s.project, targetId, (t) => ({
            ...t,
            rotateDeg: clamped,
          }));
          if (!next) return { ok: false, code: 'NO_TARGET', message: 'No target selected.' };
          this.commitProjectMutation(
            'Rotate media',
            next,
            args.coalesce ? `rot:${targetId ?? 'none'}` : undefined
          );
          return { ok: true };
        }

        case 'flipClip': {
          const s = this.store.getState();
          const targetId = this.resolveSelectedTargetId(args.targetId as string | undefined);
          const axis = (args.axis as 'horizontal' | 'vertical' | undefined) ?? 'horizontal';
          const next = updateTransformOnTarget(s.project, targetId, (t) => ({
            ...t,
            flipX: axis === 'horizontal' ? !t.flipX : t.flipX,
            flipY: axis === 'vertical' ? !t.flipY : t.flipY,
          }));
          if (!next) return { ok: false, code: 'NO_TARGET', message: 'No target selected.' };
          this.commitProjectMutation(`Flip ${axis}`, next);
          return { ok: true };
        }

        case 'resizeMedia': {
          const s = this.store.getState();
          const targetId = this.resolveSelectedTargetId(args.targetId as string | undefined);
          const w = Math.max(16, Math.min(8192, Math.round(Number(args.width ?? 1280))));
          const h = Math.max(16, Math.min(8192, Math.round(Number(args.height ?? 720))));
          const next = updateTransformOnTarget(s.project, targetId, (t) => ({
            ...t,
            resizeWidth: w,
            resizeHeight: h,
          }));
          if (!next) return { ok: false, code: 'NO_TARGET', message: 'No target selected.' };
          this.commitProjectMutation('Resize media', next);
          return { ok: true };
        }

        case 'setTransition': {
          const s = this.store.getState();
          const clipId = (args.clipId as string | undefined) ?? s.selection.primaryId!;
          const next = setTransitionOnClip(
            s.project,
            clipId,
            (args.edge as 'in' | 'out') ?? 'in',
            (args.type as TransitionType) ?? 'fade',
            Number(args.durationSec ?? 0.5)
          );
          if (!next) return { ok: false, code: 'NO_CLIP', message: 'Clip not found.' };
          this.commitProjectMutation('Set transition', next);
          return { ok: true };
        }

        case 'addTextOverlay': {
          const s = this.store.getState();
          const oid = `ov-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
          const isPhoto = s.project.mode === 'photo' && Boolean(s.project.activePhotoMediaId);
          const overlay: Overlay = {
            id: oid,
            kind: 'text',
            targetKind: isPhoto ? 'photo' : 'timeline',
            targetMediaId: isPhoto ? s.project.activePhotoMediaId : null,
            startSec: Number(args.startSec ?? this.previewEngine.getPlayheadState().currentTimeSec),
            durationSec: Number(args.durationSec ?? 3),
            x: Number(args.x ?? 0.5),
            y: Number(args.y ?? 0.5),
            scale: 1,
            rotationDeg: 0,
            opacity: 1,
            text: String(args.text ?? 'Your text'),
            fontSize: Number(args.fontSize ?? 36),
            fontFamily: (args.fontFamily as string | undefined) ?? 'system-ui, -apple-system, sans-serif',
            fontWeight: (args.fontWeight as Overlay['fontWeight'] | undefined) ?? 'bold',
            textAlign: (args.textAlign as Overlay['textAlign'] | undefined) ?? 'center',
            color: String(args.color ?? '#ffffff'),
            backgroundColor: (args.backgroundColor as string | null | undefined) ?? null,
            backgroundOpacity: Number(args.backgroundOpacity ?? 0.8),
            strokeColor: (args.strokeColor as string | null | undefined) ?? 'rgba(0,0,0,0.45)',
            shadowBlur: Number(args.shadowBlur ?? 0),
            imageMediaId: null,
          };
          const next = addOverlayToProject(s.project, overlay);
          this.commitProjectMutation('Add text overlay', next);
          this.store.setState({ selection: { selectedIds: [oid], itemType: 'overlay', primaryId: oid } });
          this.syncPreviewEngine();
          return { ok: true, data: { overlayId: oid } };
        }

        case 'addImageOverlay': {
          const s = this.store.getState();
          const mediaId =
            (args.mediaId as string | undefined) ??
            s.mediaLibrary.items.find((m) => m.kind === 'photo' && m.status === 'ready')?.id;
          if (!mediaId) return { ok: false, code: 'NO_IMAGE', message: 'No image available for overlay.' };
          const oid = `ov-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
          const isPhoto = s.project.mode === 'photo' && Boolean(s.project.activePhotoMediaId);
          const overlay: Overlay = {
            id: oid,
            kind: 'image',
            targetKind: isPhoto ? 'photo' : 'timeline',
            targetMediaId: isPhoto ? s.project.activePhotoMediaId : null,
            startSec: Number(args.startSec ?? this.previewEngine.getPlayheadState().currentTimeSec),
            durationSec: Number(args.durationSec ?? 3),
            x: Number(args.x ?? 0.5),
            y: Number(args.y ?? 0.5),
            scale: Number(args.scale ?? 1),
            rotationDeg: 0,
            opacity: 1,
            text: null,
            fontSize: null,
            color: null,
            backgroundColor: null,
            imageMediaId: mediaId,
          };
          const next = addOverlayToProject(s.project, overlay);
          this.commitProjectMutation('Add image overlay', next);
          this.store.setState({ selection: { selectedIds: [oid], itemType: 'overlay', primaryId: oid } });
          this.syncPreviewEngine();
          return { ok: true, data: { overlayId: oid } };
        }

        case 'updateOverlay': {
          const s = this.store.getState();
          const oid =
            (args.overlayId as string | undefined) ??
            s.selection.primaryId ??
            Object.keys(s.project.overlaysById)[0]!;
          const existing = s.project.overlaysById[oid];
          if (!existing) return { ok: false, code: 'NOT_FOUND', message: 'Overlay not found.' };
          const patch = (args.patch as Partial<Overlay> | undefined) ?? {};
          const next: Project = {
            ...s.project,
            overlaysById: {
              ...s.project.overlaysById,
              [oid]: { ...existing, ...patch },
            },
            updatedAt: Date.now(),
            dirty: true,
          };
          next.durationSec = recomputeProjectDuration(next);
          this.commitProjectMutation(
            'Update overlay',
            next,
            args.coalesce ? `ov:${oid}` : undefined
          );
          return { ok: true };
        }

        case 'duplicateOverlay': {
          const s = this.store.getState();
          const oid =
            (args.overlayId as string | undefined) ??
            s.selection.primaryId ??
            Object.keys(s.project.overlaysById)[0]!;
          const existing = s.project.overlaysById[oid];
          if (!existing) return { ok: false, code: 'NOT_FOUND', message: 'Overlay not found.' };
          const copyId = `ov-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
          const dup: Overlay = {
            ...structuredClone(existing),
            id: copyId,
            x: Math.min(0.95, existing.x + 0.04),
            y: Math.min(0.95, existing.y + 0.04),
          };
          const next = addOverlayToProject(s.project, dup);
          this.commitProjectMutation('Duplicate overlay', next);
          this.store.setState({ selection: { selectedIds: [copyId], itemType: 'overlay', primaryId: copyId } });
          this.syncPreviewEngine();
          return { ok: true, data: { overlayId: copyId } };
        }

        case 'removeOverlay': {
          const s = this.store.getState();
          const oid =
            (args.overlayId as string | undefined) ??
            s.selection.primaryId ??
            Object.keys(s.project.overlaysById)[0]!;
          const nextOverlays = { ...s.project.overlaysById };
          delete nextOverlays[oid];
          const next = { ...s.project, overlaysById: nextOverlays, updatedAt: Date.now(), dirty: true };
          next.durationSec = recomputeProjectDuration(next);
          this.commitProjectMutation('Remove overlay', next);
          this.store.setState({ selection: { selectedIds: [], itemType: 'none', primaryId: null } });
          return { ok: true };
        }

        case 'setPlayhead':
          this.previewEngine.setPlayhead(Number(args.timeSec ?? 0));
          return { ok: true };

        case 'stepFrame': {
          const s = this.store.getState();
          const frames = Number(args.frames ?? 1);
          const cur = this.previewEngine.getPlayheadState().currentTimeSec;
          this.previewEngine.setPlayhead(cur + frames / Math.max(1, s.project.fps));
          return { ok: true };
        }

        case 'play':
          this.previewEngine.play();
          return { ok: true };

        case 'pause':
          this.previewEngine.pause();
          return { ok: true };

        case 'togglePlayPause':
          if (this.previewEngine.getPlayheadState().isPlaying) this.previewEngine.pause();
          else this.previewEngine.play();
          return { ok: true };

        case 'setSpeed':
          this.previewEngine.setSpeed(Number(args.rate ?? 1));
          return { ok: true };

        case 'setInPoint': {
          const s = this.store.getState();
          const t = (args.timeSec as number | undefined) ?? this.previewEngine.getPlayheadState().currentTimeSec;
          this.commitProjectMutation('Set in point', {
            ...s.project,
            inPointSec: Number(Math.max(0, t).toFixed(3)),
            updatedAt: Date.now(),
            dirty: true,
          });
          return { ok: true };
        }

        case 'setOutPoint': {
          const s = this.store.getState();
          const t = (args.timeSec as number | undefined) ?? this.previewEngine.getPlayheadState().currentTimeSec;
          this.commitProjectMutation('Set out point', {
            ...s.project,
            outPointSec: Number(Math.max(0, t).toFixed(3)),
            updatedAt: Date.now(),
            dirty: true,
          });
          return { ok: true };
        }

        case 'beginScrub':
          this.previewEngine.beginScrub(Number(args.timeSec ?? 0));
          return { ok: true };

        case 'scrubTo':
          this.previewEngine.scrubTo(Number(args.timeSec ?? 0));
          return { ok: true };

        case 'endScrub':
          this.previewEngine.endScrub();
          return { ok: true };

        case 'setStageZoom':
          this.previewEngine.setStageZoom((args.zoom as number | 'fit' | 'fill' | '50%' | '100%') ?? 'fit');
          return { ok: true };

        case 'setStagePan':
          this.previewEngine.setStagePan(Number(args.x ?? 0), Number(args.y ?? 0));
          return { ok: true };

        case 'setCompareMode':
          this.previewEngine.setCompareMode(
            (args.mode as CompareMode) ?? 'off',
            args.splitPosition as number | undefined
          );
          return { ok: true };

        case 'setGuides': {
          const s = this.store.getState();
          const safeArea = (args.safeArea as boolean | undefined) ?? s.settings.showSafeAreaGuides;
          const ruleOfThirds = (args.ruleOfThirds as boolean | undefined) ?? s.settings.showRuleOfThirdsGuides;
          this.previewEngine.setGuides(safeArea, ruleOfThirds);
          this.store.setState({
            settings: { ...s.settings, showSafeAreaGuides: safeArea, showRuleOfThirdsGuides: ruleOfThirds },
          });
          await this.persistCurrentSettings();
          return { ok: true };
        }

        case 'retryPreview':
          this.previewEngine.retry();
          return { ok: true };

        case 'undo': {
          const undone = this.history.undo();
          if (!undone) return { ok: false, code: 'NOTHING_TO_UNDO', message: 'Nothing to undo' };
          const counts = this.history.getCounts();
          const s = this.store.getState();
          this.store.setState({
            project: undone.project,
            history: {
              canUndo: this.history.canUndo(),
              canRedo: this.history.canRedo(),
              undoLabel: this.history.nextUndoLabel(),
              redoLabel: this.history.nextRedoLabel(),
              undoCount: counts.undoCount,
              redoCount: counts.redoCount,
            },
            exportState: {
              ...s.exportState,
              estimatedSizeBytes: estimateExportSizeBytes(undone.project, s.exportState.config),
            },
          });
          this.syncPreviewEngine();
          return { ok: true, data: { label: undone.label } };
        }

        case 'redo': {
          const redone = this.history.redo();
          if (!redone) return { ok: false, code: 'NOTHING_TO_REDO', message: 'Nothing to redo' };
          const counts = this.history.getCounts();
          const s = this.store.getState();
          this.store.setState({
            project: redone.project,
            history: {
              canUndo: this.history.canUndo(),
              canRedo: this.history.canRedo(),
              undoLabel: this.history.nextUndoLabel(),
              redoLabel: this.history.nextRedoLabel(),
              undoCount: counts.undoCount,
              redoCount: counts.redoCount,
            },
            exportState: {
              ...s.exportState,
              estimatedSizeBytes: estimateExportSizeBytes(redone.project, s.exportState.config),
            },
          });
          this.syncPreviewEngine();
          return { ok: true, data: { label: redone.label } };
        }

        case 'setPreviewQuality': {
          const quality = (args.quality as PreviewQuality) ?? 'auto';
          this.previewEngine.setPreviewQuality(quality);
          this.store.setState((s) => ({ settings: { ...s.settings, previewQuality: quality } }));
          await this.persistCurrentSettings();
          return { ok: true };
        }

        case 'setTierOverride': {
          const tier = (args.tier as TierOverride) ?? 'auto';
          const prev = this.store.getState().capabilities;
          const nextCaps = {
            ...detectEnvironmentCapabilitiesSync(tier),
            webCodecs: prev.webCodecs,
            webCodecsVideoDecode: prev.webCodecsVideoDecode,
            webCodecsVideoEncode: prev.webCodecsVideoEncode,
            dismissedNoticeIds: prev.dismissedNoticeIds,
          };
          this.cache.setBudgetBytes(nextCaps.profile.memoryBudgetBytes);
          this.workerPool.setMaxWorkers(nextCaps.maxWorkers);
          this.previewEngine.setCapabilities(nextCaps);
          this.store.setState((s) => ({
            capabilities: nextCaps,
            settings: { ...s.settings, tierOverride: tier },
            processing: { ...s.processing, memoryBudgetBytes: nextCaps.profile.memoryBudgetBytes },
            exportState: {
              ...s.exportState,
              limitations: computeExportLimitations(s.project, s.exportState.config, nextCaps),
            },
          }));
          await this.persistCurrentSettings();
          return { ok: true };
        }

        case 'setTheme': {
          const theme = (args.theme as ThemeSetting) ?? 'dark';
          this.store.setState((s) => ({
            settings: { ...s.settings, theme, resolvedTheme: resolveTheme(theme) },
          }));
          await this.persistCurrentSettings();
          return { ok: true };
        }

        case 'setSnapping': {
          const enabled = Boolean(args.enabled);
          this.store.setState((s) => ({ settings: { ...s.settings, snapping: enabled } }));
          await this.persistCurrentSettings();
          return { ok: true };
        }

        case 'setRippleMode': {
          const enabled = Boolean(args.enabled);
          this.store.setState((s) => ({ settings: { ...s.settings, rippleMode: enabled } }));
          await this.persistCurrentSettings();
          return { ok: true };
        }

        case 'updateSettings': {
          const patch = (args.patch as Partial<EngineStoreState['settings']> | undefined) ?? {};
          const prev = this.store.getState().settings;
          const next = { ...prev, ...patch };
          this.store.setState({ settings: next });
          if (patch.loopPlayback !== undefined) {
            this.previewEngine.setLoopPlayback(Boolean(next.loopPlayback));
          }
          if (patch.stageMuted !== undefined || patch.stageVolume !== undefined) {
            this.previewEngine.setMasterAudio(Boolean(next.stageMuted), next.stageVolume ?? 1);
          }
          if (patch.autosaveEnabled !== undefined || patch.autosaveIntervalSec !== undefined) {
            this.syncAutosaveTimer(Boolean(next.autosaveEnabled), next.autosaveIntervalSec ?? 60);
          }
          await this.persistCurrentSettings();
          return { ok: true };
        }

        case 'clearAllLocalData': {
          this.history.clear();
          this.cache.clearAll();
          await this.persistence.clearAllData();
          const blank = createEmptyProject({ mode: this.store.getState().project.mode });
          const exportCfg = createDefaultExportConfig(blank.mode);
          this.store.setState((s) => ({
            project: blank,
            savedProjects: [],
            selection: { selectedIds: [], itemType: 'none', primaryId: null },
            mediaLibrary: {
              ...s.mediaLibrary,
              items: [],
              missingMediaIds: [],
              totalStorageBytes: 0,
              derivedCacheBytes: 0,
            },
            history: { canUndo: false, canRedo: false, undoLabel: null, redoLabel: null, undoCount: 0, redoCount: 0 },
            exportState: {
              ...s.exportState,
              config: exportCfg,
              estimatedSizeBytes: estimateExportSizeBytes(blank, exportCfg),
              job: null,
              history: [],
            },
          }));
          this.syncPreviewEngine();
          return { ok: true };
        }

        case 'dismissCapabilityNotice': {
          const nid = String(args.noticeId ?? '');
          this.store.setState((s) => ({
            capabilities: {
              ...s.capabilities,
              dismissedNoticeIds: Array.from(new Set([...s.capabilities.dismissedNoticeIds, nid])),
            },
          }));
          return { ok: true };
        }

        case 'setExportConfig': {
          const patch = (args.config as Partial<ExportConfig> | undefined) ?? {};
          this.store.setState((s) => {
            const nextCfg = { ...s.exportState.config, ...patch };
            return {
              exportState: {
                ...s.exportState,
                config: nextCfg,
                estimatedSizeBytes: estimateExportSizeBytes(s.project, nextCfg),
                limitations: computeExportLimitations(s.project, nextCfg, s.capabilities),
              },
            };
          });
          return { ok: true };
        }

        case 'startExport': {
          const patch = (args.config as Partial<ExportConfig> | undefined) ?? {};
          const s = this.store.getState();
          const finalCfg = { ...s.exportState.config, ...patch };
          let exportSnapshot = structuredClone(s.project);
          if (finalCfg.range === 'selection' && s.selection.itemType === 'clip' && s.selection.selectedIds.length > 0) {
            const selSet = new Set(s.selection.selectedIds);
            const filteredClips: Record<string, Clip> = {};
            for (const cid of Object.keys(exportSnapshot.clipsById)) {
              if (selSet.has(cid)) filteredClips[cid] = exportSnapshot.clipsById[cid]!;
            }
            const nextTracks: Record<string, (typeof exportSnapshot.tracksById)[string]> = {};
            for (const tid of exportSnapshot.trackOrder) {
              const tr = exportSnapshot.tracksById[tid]!;
              nextTracks[tid] = { ...tr, clipIds: tr.clipIds.filter((cid) => selSet.has(cid)) };
            }
            exportSnapshot = {
              ...exportSnapshot,
              clipsById: filteredClips,
              tracksById: nextTracks,
              durationSec: recomputeProjectDuration({ ...exportSnapshot, clipsById: filteredClips, tracksById: nextTracks }),
            };
          } else if (
            finalCfg.range === 'inOut' &&
            exportSnapshot.inPointSec !== null &&
            exportSnapshot.outPointSec !== null &&
            exportSnapshot.outPointSec > exportSnapshot.inPointSec
          ) {
            const rangeStart = exportSnapshot.inPointSec;
            const rangeEnd = exportSnapshot.outPointSec;
            const clipped: Record<string, Clip> = {};
            for (const [cid, c] of Object.entries(exportSnapshot.clipsById)) {
              const eff = getClipEffectiveDuration(c);
              const cEnd = c.startSec + eff;
              if (cEnd <= rangeStart || c.startSec >= rangeEnd) continue;
              const overlapStart = Math.max(rangeStart, c.startSec);
              const overlapEnd = Math.min(rangeEnd, cEnd);
              const trimInDelta = (overlapStart - c.startSec) * c.speed;
              const trimOutDelta = (cEnd - overlapEnd) * c.speed;
              clipped[cid] = {
                ...c,
                startSec: Number((overlapStart - rangeStart).toFixed(3)),
                trimInSec: Number((c.trimInSec + trimInDelta).toFixed(3)),
                trimOutSec: Number(Math.max(c.trimInSec + trimInDelta + 0.05, c.trimOutSec - trimOutDelta).toFixed(3)),
              };
            }
            const nextTracks: Record<string, (typeof exportSnapshot.tracksById)[string]> = {};
            for (const tid of exportSnapshot.trackOrder) {
              const tr = exportSnapshot.tracksById[tid]!;
              nextTracks[tid] = { ...tr, clipIds: tr.clipIds.filter((cid) => Boolean(clipped[cid])) };
            }
            exportSnapshot = {
              ...exportSnapshot,
              clipsById: clipped,
              tracksById: nextTracks,
              durationSec: Number((rangeEnd - rangeStart).toFixed(3)),
            };
          }
          const mediaMap: Record<string, MediaItem> = {};
          for (const item of s.mediaLibrary.items) mediaMap[item.id] = item;

          const job = await this.exportEngine.startExport(
            exportSnapshot,
            mediaMap,
            finalCfg,
            s.capabilities,
            {
              onJobUpdated: (updatedJob) => {
                this.store.setState((st) => ({
                  exportState: { ...st.exportState, job: updatedJob },
                }));
              },
              onHistoryUpdated: (history) => {
                this.store.setState((st) => ({
                  exportState: { ...st.exportState, history },
                }));
              },
            }
          );

          if (job.status === 'failed') {
            return {
              ok: false,
              code: 'EXPORT_FAILED',
              message: job.errorMessage ?? 'Export failed',
            };
          }
          return { ok: true, data: job };
        }

        case 'cancelExport':
          this.exportEngine.cancelExport();
          return { ok: true };

        case 'retryExport': {
          const lower = Boolean(args.lowerResolution);
          const s = this.store.getState();
          const nextCfg = lower
            ? {
                ...s.exportState.config,
                width: Math.max(640, Math.round(s.exportState.config.width * 0.5)),
                height: Math.max(360, Math.round(s.exportState.config.height * 0.5)),
              }
            : s.exportState.config;
          return this.dispatch({ id: 'startExport', args: { config: nextCfg } });
        }

        case 'clearExportResult':
          this.store.setState((s) => ({
            exportState: { ...s.exportState, job: null },
          }));
          return { ok: true };

        case 'openExportHistoryItem': {
          const s = this.store.getState();
          const jobId = (args.jobId as string | undefined) ?? s.exportState.history[0]?.id;
          const found = s.exportState.history.find((j) => j.id === jobId);
          if (!found) return { ok: false, code: 'NOT_FOUND', message: 'Export history item not found.' };
          this.store.setState((st) => ({
            exportState: { ...st.exportState, job: found },
          }));
          return { ok: true, data: found };
        }

        case 'deleteExportHistoryItem': {
          const s = this.store.getState();
          const jobId = (args.jobId as string | undefined) ?? s.exportState.history[0]?.id;
          if (!jobId) return { ok: false, code: 'NOT_FOUND', message: 'Export history item not found.' };
          await this.persistence.deleteExportRecord(jobId);
          this.store.setState((st) => ({
            exportState: {
              ...st.exportState,
              history: st.exportState.history.filter((j) => j.id !== jobId),
              job: st.exportState.job?.id === jobId ? null : st.exportState.job,
            },
          }));
          return { ok: true };
        }

        case 'extractAudio': {
          const s = this.store.getState();
          const mediaId =
            (args.mediaId as string | undefined) ??
            s.mediaLibrary.items.find((m) => m.kind === 'video')?.id;
          const item = mediaId ? s.mediaLibrary.items.find((m) => m.id === mediaId) : undefined;
          if (!item) return { ok: false, code: 'NOT_FOUND', message: 'Video media not found.' };
          const format = (args.format as 'wav' | 'mp3' | 'aac' | 'ogg') ?? 'wav';
          const bitrate = Number(args.bitrateKbps ?? 192);
          const jobId = `extract-${Date.now()}`;
          this.addProcessingJob(jobId, `Extracting audio (${format})`, 10);
          try {
            const res = await this.exportEngine.extractAudioFromVideo(
              item,
              format,
              bitrate,
              s.capabilities,
              (p) => this.updateProcessingJob(jobId, p)
            );
            const extractedFile = new File([res.blob], res.filename, { type: res.blob.type });
            await this.dispatch({ id: 'importFiles', args: { files: [extractedFile] } });
            return { ok: true, data: { filename: res.filename, sizeBytes: res.blob.size } };
          } finally {
            this.removeProcessingJob(jobId);
          }
        }

        default:
          return {
            ok: false,
            code: 'UNKNOWN_COMMAND',
            message: `Unknown command "${id}".`,
          };
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unexpected engine error';
      this.store.setState({ lastError: { code: 'ENGINE_ERROR', message: msg } });
      return { ok: false, code: 'ENGINE_ERROR', message: msg };
    }
  }

  attachPreview(containerEl: HTMLElement, options?: PreviewStageOptions): () => void {
    return this.previewEngine.attachPreview(containerEl, options);
  }

  attachExportPreview(containerEl: HTMLElement, jobId: string): Promise<() => void> {
    return this.exportEngine.attachExportPreview(containerEl, jobId);
  }

  downloadExportResult(jobId: string, filename: string): Promise<boolean> {
    return this.exportEngine.downloadExportResult(jobId, filename);
  }

  shareExportResult(jobId: string, filename: string): Promise<{ shared: boolean; reason?: string }> {
    return this.exportEngine.shareExportResult(jobId, filename);
  }

  getPresetThumbnails(): Record<string, string> {
    return this.previewEngine.generatePresetThumbnails();
  }

  getPlayheadSnapshot(): PlayheadState {
    return this.previewEngine.getPlayheadState();
  }

  getScrubSnapshot(): ScrubState {
    return this.previewEngine.getScrubState();
  }

  getStageGeometrySnapshot(): StageGeometry {
    return this.previewEngine.getStageGeometry();
  }

  subscribePlayhead(listener: (s: PlayheadState) => void): () => void {
    return this.previewEngine.subscribePlayhead(listener);
  }

  subscribeScrub(listener: (s: ScrubState) => void): () => void {
    return this.previewEngine.subscribeScrub(listener);
  }

  subscribeStageGeometry(listener: (g: StageGeometry) => void): () => void {
    return this.previewEngine.subscribeGeometry(listener);
  }

  dispose(): void {
    if (this.autosaveTimer) {
      clearInterval(this.autosaveTimer);
      this.autosaveTimer = null;
    }
    for (const u of this.unsubs) u();
    this.unsubs = [];
    this.previewEngine.dispose();
    this.exportEngine.dispose();
    this.workerPool.dispose();
    this.powerMonitor.dispose();
    this.cache.clearAll();
  }

  private addProcessingJob(id: string, label: string, progress: number): void {
    this.store.setState((s) => {
      const activeJobs = [...s.processing.activeJobs, { id, label, progress }];
      return {
        processing: {
          ...s.processing,
          activeJobs,
          overallProgress: avgProgress(activeJobs),
        },
      };
    });
  }

  private updateProcessingJob(id: string, progress: number): void {
    this.store.setState((s) => {
      const activeJobs = s.processing.activeJobs.map((j) =>
        j.id === id ? { ...j, progress } : j
      );
      return {
        processing: {
          ...s.processing,
          activeJobs,
          overallProgress: avgProgress(activeJobs),
        },
      };
    });
  }

  private removeProcessingJob(id: string): void {
    this.store.setState((s) => {
      const activeJobs = s.processing.activeJobs.filter((j) => j.id !== id);
      return {
        processing: {
          ...s.processing,
          activeJobs,
          overallProgress: avgProgress(activeJobs),
        },
      };
    });
  }

  private async refreshStorageUsage(): Promise<void> {
    const usage = await this.persistence.getStorageUsage();
    this.store.setState((s) => ({
      mediaLibrary: {
        ...s.mediaLibrary,
        totalStorageBytes: usage.totalBytes,
        derivedCacheBytes: usage.derivedCacheBytes,
      },
    }));
  }

  private syncAutosaveTimer(enabled: boolean, intervalSec: number): void {
    if (this.autosaveTimer) {
      clearInterval(this.autosaveTimer);
      this.autosaveTimer = null;
    }
    if (!enabled) return;
    const ms = Math.max(10_000, Math.min(600_000, intervalSec * 1000));
    this.autosaveTimer = setInterval(() => {
      if (this.store.getState().project.dirty) {
        void this.dispatch({ id: 'saveProject' });
      }
    }, ms);
  }

  private async persistCurrentSettings(): Promise<void> {
    const s = this.store.getState().settings;
    await this.persistence.saveSettings({
      theme: s.theme,
      previewQuality: s.previewQuality,
      tierOverride: s.tierOverride,
      snapping: s.snapping,
      rippleMode: s.rippleMode,
      showSafeAreaGuides: s.showSafeAreaGuides,
      showRuleOfThirdsGuides: s.showRuleOfThirdsGuides,
      loopPlayback: s.loopPlayback,
      followPlayhead: s.followPlayhead,
      stageMuted: s.stageMuted,
      stageVolume: s.stageVolume,
      autosaveEnabled: s.autosaveEnabled,
      autosaveIntervalSec: s.autosaveIntervalSec,
      reduceMotion: s.reduceMotion,
      defaultExportPreset: s.defaultExportPreset,
      language: s.language,
    });
  }
}

function avgProgress(jobs: ProcessingJobSummary[]): number {
  if (jobs.length === 0) return 0;
  return Math.round(jobs.reduce((sum, j) => sum + j.progress, 0) / jobs.length);
}

function pickResetSection(section: string, def: ReturnType<typeof createDefaultAdjustments>) {
  if (section === 'light') {
    return {
      exposure: def.exposure,
      brightness: def.brightness,
      contrast: def.contrast,
      highlights: def.highlights,
      shadows: def.shadows,
    };
  }
  if (section === 'color') {
    return {
      saturation: def.saturation,
      presetId: def.presetId,
      presetIntensity: def.presetIntensity,
    };
  }
  if (section === 'detail') {
    return { blur: def.blur, sharpen: def.sharpen };
  }
  return {};
}
