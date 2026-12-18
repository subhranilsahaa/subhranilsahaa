import { EngineController } from '../engine/engineController';
import type { Command, CommandId } from './commands';
import type { EditorApiRuntime } from './runtime';
import type {
  AttachPreviewOptions,
  CapabilitiesSnapshot,
  ExportState,
  HistoryState,
  MediaItem,
  MediaLibraryState,
  PreviewStatusState,
  ProcessingState,
  Project,
  SavedProjectSummary,
  SelectionState,
  SettingsState,
  StageGeometry,
} from './types';

function computeFilteredMedia(
  items: MediaItem[],
  search: string,
  filter: 'all' | 'photo' | 'video' | 'audio',
  sortBy: 'name' | 'dateImported' | 'duration',
  sortDirection: 'asc' | 'desc'
): MediaItem[] {
  const q = search.trim().toLowerCase();
  const filtered = items.filter((item) => {
    if (filter !== 'all' && item.kind !== filter) return false;
    if (q && !item.name.toLowerCase().includes(q)) return false;
    return true;
  });

  const dir = sortDirection === 'asc' ? 1 : -1;
  return [...filtered].sort((a, b) => {
    if (sortBy === 'name') return a.name.localeCompare(b.name) * dir;
    if (sortBy === 'duration') return ((a.durationSec ?? 0) - (b.durationSec ?? 0)) * dir;
    return (a.importedAt - b.importedAt) * dir;
  });
}

/**
 * Creates a live `EditorApiRuntime` backed by the headless media engine without leaking engine classes.
 * @remarks Used automatically by `ApiProvider` when no `?fixture=` query parameter is set, and by contract tests.
 * @example
 * ```ts
 * const api = createRealApiRuntime();
 * await api.dispatch({ id: 'newProject', args: { mode: 'photo' } });
 * ```
 */
export function createRealApiRuntime(): EditorApiRuntime {
  const controller = new EngineController();

  let cachedMediaInput: unknown = null;
  let cachedMediaOut: MediaLibraryState | null = null;
  let cachedCapsInput: unknown = null;
  let cachedCapsOut: CapabilitiesSnapshot | null = null;
  let cachedExportInput: unknown = null;
  let cachedExportOut: ExportState | null = null;

  return {
    isFixture: false,
    fixtureName: null,

    dispatch: (command: Command) =>
      controller.dispatch({
        id: command.id,
        args: (command as { args?: Record<string, unknown> }).args,
      }),

    can: (commandId: CommandId, args?: Record<string, unknown>) =>
      controller.can(commandId, args),

    attachPreview: (containerEl: HTMLElement, options?: AttachPreviewOptions) =>
      controller.attachPreview(containerEl, options),

    attachExportPreview: (containerEl: HTMLElement, jobId: string) =>
      controller.attachExportPreview(containerEl, jobId),

    downloadExportResult: (jobId: string, filename: string) =>
      controller.downloadExportResult(jobId, filename),

    shareExportResult: (jobId: string, filename: string) =>
      controller.shareExportResult(jobId, filename),

    getPresetThumbnails: () => controller.getPresetThumbnails(),

    subscribeState: (listener: () => void) => controller.store.subscribe(listener),

    getProject: (): Project => controller.store.getState().project,

    getSelection: (): SelectionState => controller.store.getState().selection,

    getMediaLibrary: (): MediaLibraryState => {
      const m = controller.store.getState().mediaLibrary;
      if (m !== cachedMediaInput || !cachedMediaOut) {
        cachedMediaInput = m;
        cachedMediaOut = {
          ...m,
          filteredItems: computeFilteredMedia(
            m.items,
            m.search,
            m.filter,
            m.sortBy,
            m.sortDirection
          ),
        };
      }
      return cachedMediaOut as MediaLibraryState;
    },

    getHistory: (): HistoryState => controller.store.getState().history,

    getCapabilities: (): CapabilitiesSnapshot => {
      const c = controller.store.getState().capabilities;
      if (c !== cachedCapsInput || !cachedCapsOut) {
        cachedCapsInput = c;
        const dismissed = new Set(c.dismissedNoticeIds);
        cachedCapsOut = {
          tier: c.detectedTier,
          effectiveTier: c.effectiveTier,
          webCodecs: c.webCodecs,
          webCodecsVideoEncode: c.webCodecsVideoEncode,
          webCodecsVideoDecode: c.webCodecsVideoDecode,
          crossOriginIsolated: c.crossOriginIsolated,
          sharedArrayBuffer: c.sharedArrayBuffer,
          singleThreadedFfmpeg: c.singleThreadedFfmpeg,
          maxWorkers: c.maxWorkers,
          hardwareConcurrency: c.hardwareConcurrency,
          deviceMemoryGb: c.deviceMemoryGb,
          wakeLockSupported: c.wakeLockSupported,
          batteryStatusAvailable: c.batteryStatusAvailable,
          isIosSafari: c.isIosSafari,
          maxCanvasDimension: c.maxCanvasDimension,
          supportedVideoCodecs: c.supportedVideoCodecs,
          supportedAudioCodecs: c.supportedAudioCodecs,
          notes: c.notes.filter((n) => !dismissed.has(n.id)),
          dismissedNoticeIds: c.dismissedNoticeIds,
        };
      }
      return cachedCapsOut;
    },

    getSettings: (): SettingsState => controller.store.getState().settings,

    getProcessing: (): ProcessingState => controller.store.getState().processing,

    getExport: (): ExportState => {
      const ex = controller.store.getState().exportState;
      if (ex !== cachedExportInput || !cachedExportOut) {
        cachedExportInput = ex;
        cachedExportOut = {
          ...ex,
          resultFile: ex.job?.resultFile ?? null,
        };
      }
      return cachedExportOut;
    },

    getPreviewStatus: (): PreviewStatusState => controller.store.getState().previewStatus,

    getStageGeometry: (): StageGeometry => controller.getStageGeometrySnapshot(),

    getSavedProjects: (): SavedProjectSummary[] => controller.store.getState().savedProjects,

    getLastError: () => controller.store.getState().lastError,

    subscribePlayhead: (listener) => controller.subscribePlayhead(listener),
    getPlayheadSnapshot: () => controller.getPlayheadSnapshot(),
    subscribeScrub: (listener) => controller.subscribeScrub(listener),
    getScrubSnapshot: () => controller.getScrubSnapshot(),
    subscribeStageGeometry: (listener) => controller.subscribeStageGeometry(listener),
    dispose: () => controller.dispose(),
  };
}
