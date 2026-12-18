import { useMemo, useSyncExternalStore } from 'react';
import {
  COMMAND_REGISTRY,
  type CommandId,
  type ToolDescriptor,
} from '../commands';
import { getActiveRuntime, useRuntime } from '../runtime';
import type {
  CanResult,
  CapabilitiesSnapshot,
  EditorMode,
  ExportState,
  FixtureScenarioName,
  HistoryState,
  MediaLibraryState,
  PlayheadState,
  PreviewStatusState,
  ProcessingState,
  Project,
  SavedProjectSummary,
  ScrubState,
  SelectionState,
  SettingsState,
  StageGeometry,
} from '../types';

/**
 * Reads the normalized, serializable project metadata, tracks, clips, overlays, and photo edit settings.
 * @remarks Low-frequency hook: updates only on project mutations, never during playback ticks.
 * @example
 * ```tsx
 * const project = useProject();
 * return <span>{project.name} ({project.trackOrder.length} tracks)</span>;
 * ```
 */
export function useProject(): Project {
  const rt = useRuntime();
  return useSyncExternalStore(rt.subscribeState, rt.getProject, rt.getProject);
}

/**
 * Reads currently selected IDs, selection category, and primary selected ID.
 * @remarks Low-frequency hook: updates only when selection changes.
 * @example
 * ```tsx
 * const { primaryId, itemType } = useSelection();
 * ```
 */
export function useSelection(): SelectionState {
  const rt = useRuntime();
  return useSyncExternalStore(rt.subscribeState, rt.getSelection, rt.getSelection);
}

/**
 * Reads imported media items (plus filtered/sorted view), processing statuses, and local storage usage.
 * @remarks Low-frequency hook: updates on import progress, search/filter/sort changes, and cache clear.
 * @example
 * ```tsx
 * const { filteredItems, totalStorageBytes, missingMediaIds } = useMediaLibrary();
 * ```
 */
export function useMediaLibrary(): MediaLibraryState {
  const rt = useRuntime();
  return useSyncExternalStore(rt.subscribeState, rt.getMediaLibrary, rt.getMediaLibrary);
}

/**
 * Reads undo/redo availability and human-readable next action labels.
 * @remarks Low-frequency hook: updates whenever history stack changes.
 * @example
 * ```tsx
 * const { canUndo, undoLabel } = useHistory();
 * ```
 */
export function useHistory(): HistoryState {
  const rt = useRuntime();
  return useSyncExternalStore(rt.subscribeState, rt.getHistory, rt.getHistory);
}

/**
 * Reads detected hardware tier, WebCodecs availability, cross-origin isolation, worker limits, and user notices.
 * @remarks Low-frequency hook: updates at startup, on tier override, or when notices are dismissed.
 * @example
 * ```tsx
 * const { effectiveTier, singleThreadedFfmpeg, notes } = useCapabilities();
 * ```
 */
export function useCapabilities(): CapabilitiesSnapshot {
  const rt = useRuntime();
  return useSyncExternalStore(rt.subscribeState, rt.getCapabilities, rt.getCapabilities);
}

/**
 * Reads editor settings including theme, preview quality, tier override, snapping, ripple mode, and guides.
 * @remarks Low-frequency hook: updates when settings commands run.
 * @example
 * ```tsx
 * const { previewQuality, snapping, resolvedTheme } = useSettings();
 * ```
 */
export function useSettings(): SettingsState {
  const rt = useRuntime();
  return useSyncExternalStore(rt.subscribeState, rt.getSettings, rt.getSettings);
}

/**
 * Reads active background worker jobs, memory pressure warning, adaptive quality step-down, and wake-lock state.
 * @remarks Low-frequency hook: updates when background tasks or memory/power status change.
 * @example
 * ```tsx
 * const { activeJobs, memoryWarning, qualitySteppedDown } = useProcessing();
 * ```
 */
export function useProcessing(): ProcessingState {
  const rt = useRuntime();
  return useSyncExternalStore(rt.subscribeState, rt.getProcessing, rt.getProcessing);
}

/**
 * Reads export configuration, honest limitations list, active job progress, verified result file, and export history.
 * @remarks Low-frequency hook: updates during export configuration and export job progress.
 * @example
 * ```tsx
 * const { config, limitations, job, resultFile, history } = useExport();
 * ```
 */
export function useExport(): ExportState {
  const rt = useRuntime();
  return useSyncExternalStore(rt.subscribeState, rt.getExport, rt.getExport);
}

/**
 * Lists all tools available for the given editor mode along with their live `can()` status and disabled reasons.
 * @remarks Low-frequency hook: re-evaluates only when low-frequency project/selection/export state changes.
 * @example
 * ```tsx
 * const tools = useToolsForMode('video');
 * ```
 */
export function useToolsForMode(mode: EditorMode): ToolDescriptor[] {
  const rt = useRuntime();
  const project = useProject();
  const selection = useSelection();
  const media = useMediaLibrary();
  const history = useHistory();
  const exportState = useExport();

  return useMemo(() => {
    void project;
    void selection;
    void media;
    void history;
    void exportState;
    return (Object.values(COMMAND_REGISTRY) as Array<(typeof COMMAND_REGISTRY)[CommandId]>)
      .filter((meta) => meta.modes.includes(mode))
      .map((meta) => ({
        commandId: meta.id,
        label: meta.label,
        undoLabel: meta.undoLabel,
        shortcut: meta.shortcut,
        category: meta.category,
        can: rt.can(meta.id),
      }));
  }, [rt, mode, project, selection, media, history, exportState]);
}

/**
 * Evaluates live `can(commandId, args)` inside React components so disabled controls always explain why.
 * @remarks Low-frequency hook: recomputes when project, selection, or export state updates.
 * @example
 * ```tsx
 * const splitStatus = useCanCommand('splitAtPlayhead');
 * ```
 */
export function useCanCommand(
  commandId: CommandId,
  args?: Record<string, unknown>
): CanResult {
  const rt = useRuntime();
  const project = useProject();
  const selection = useSelection();
  const media = useMediaLibrary();
  const history = useHistory();
  const exportState = useExport();
  const playhead = usePlayhead();

  return useMemo(() => {
    void project;
    void selection;
    void media;
    void history;
    void exportState;
    void playhead;
    return rt.can(commandId, args);
  }, [rt, commandId, args, project, selection, media, history, exportState, playhead]);
}

/**
 * Reads preview stage readiness (`empty`, `loading`, `ready`, `unsupported`, `error`) and frame-time telemetry.
 * @remarks Updates when media readiness or quality step-down changes.
 * @example
 * ```tsx
 * const { status, unsupportedReason, p95FrameTimeMs } = usePreviewStatus();
 * ```
 */
export function usePreviewStatus(): PreviewStatusState {
  const rt = useRuntime();
  return useSyncExternalStore(rt.subscribeState, rt.getPreviewStatus, rt.getPreviewStatus);
}

/**
 * Reads engine-computed container pixel geometry for the media box, crop box, and overlay handles.
 * @remarks Updates on container resize, zoom/pan, crop, or overlay modifications.
 * @example
 * ```tsx
 * const geometry = useStageGeometry();
 * ```
 */
export function useStageGeometry(): StageGeometry {
  const rt = useRuntime();
  return useSyncExternalStore(
    rt.subscribeStageGeometry,
    rt.getStageGeometry,
    rt.getStageGeometry
  );
}

/**
 * Reads the list of locally persisted IndexedDB project summaries.
 * @remarks Low-frequency hook: updates after `saveProject` or `deleteProject`.
 * @example
 * ```tsx
 * const savedProjects = useSavedProjects();
 * ```
 */
export function useSavedProjects(): SavedProjectSummary[] {
  const rt = useRuntime();
  return useSyncExternalStore(rt.subscribeState, rt.getSavedProjects, rt.getSavedProjects);
}

/**
 * Reads the most recent command or engine error, or `null` when clean.
 * @remarks Low-frequency hook: updates when a command returns an error.
 * @example
 * ```tsx
 * const lastError = useLastError();
 * ```
 */
export function useLastError(): { code: string; message: string } | null {
  const rt = useRuntime();
  return useSyncExternalStore(rt.subscribeState, rt.getLastError, rt.getLastError);
}

/**
 * Returns the active `?fixture=` scenario name, or `null` when running the real engine.
 * @remarks Constant per mount.
 * @example
 * ```tsx
 * const fixture = useActiveFixture();
 * ```
 */
export function useActiveFixture(): FixtureScenarioName | null {
  const rt = useRuntime();
  return rt.fixtureName;
}

/**
 * High-frequency isolated hook returning only playhead timestamp, playing flag, and playback rate.
 * @remarks Updates every animation frame during playback. Does not trigger re-renders in low-frequency hooks.
 * @example
 * ```tsx
 * const { currentTimeSec, isPlaying } = usePlayhead();
 * ```
 */
export function usePlayhead(): PlayheadState {
  const rt = useRuntime();
  return useSyncExternalStore(
    rt.subscribePlayhead,
    rt.getPlayheadSnapshot,
    rt.getPlayheadSnapshot
  );
}

/**
 * High-frequency isolated hook returning active scrubbing state and scrub position.
 * @remarks Updates only during `beginScrub` / `scrubTo` / `endScrub`.
 * @example
 * ```tsx
 * const { isScrubbing, scrubTimeSec } = useScrubState();
 * ```
 */
export function useScrubState(): ScrubState {
  const rt = useRuntime();
  return useSyncExternalStore(rt.subscribeScrub, rt.getScrubSnapshot, rt.getScrubSnapshot);
}

/**
 * Subscribes directly to per-frame playhead updates without causing React re-renders.
 * @remarks Ideal for moving the timeline playhead needle and waveform cursor via direct DOM `transform`.
 * @example
 * ```ts
 * return subscribePlayhead(({ currentTimeSec }) => {
 *   lineEl.style.transform = `translateX(${timeToPixels(currentTimeSec, pps)}px)`;
 * });
 * ```
 */
export function subscribePlayhead(listener: (state: PlayheadState) => void): () => void {
  return getActiveRuntime().subscribePlayhead(listener);
}

/**
 * Subscribes directly to high-frequency scrub updates without React re-renders.
 * @remarks Use for smooth scrub tooltip or ruler indicator updates.
 * @example
 * ```ts
 * return subscribeScrub(({ isScrubbing, scrubTimeSec }) => { ... });
 * ```
 */
export function subscribeScrub(listener: (state: ScrubState) => void): () => void {
  return getActiveRuntime().subscribeScrub(listener);
}

/**
 * Subscribes directly to preview stage geometry updates without React re-renders.
 * @remarks Fires when container resizes or zoom/pan/crop/overlay geometry updates.
 * @example
 * ```ts
 * return subscribeStageGeometry((geom) => { ... });
 * ```
 */
export function subscribeStageGeometry(listener: (geom: StageGeometry) => void): () => void {
  return getActiveRuntime().subscribeStageGeometry(listener);
}

/**
 * Synchronously reads the latest playhead state snapshot outside React render.
 * @remarks Useful inside pointer event handlers and imperative canvas loops.
 * @example
 * ```ts
 * const t = getPlayheadSnapshot().currentTimeSec;
 * ```
 */
export function getPlayheadSnapshot(): PlayheadState {
  return getActiveRuntime().getPlayheadSnapshot();
}

/**
 * Synchronously reads the latest scrub state snapshot outside React render.
 * @remarks Useful inside timeline drag handlers.
 * @example
 * ```ts
 * const scrub = getScrubSnapshot();
 * ```
 */
export function getScrubSnapshot(): ScrubState {
  return getActiveRuntime().getScrubSnapshot();
}

/**
 * Synchronously reads the latest preview stage geometry snapshot outside React render.
 * @remarks Useful inside stage overlay pointer drag handlers.
 * @example
 * ```ts
 * const geom = getStageGeometrySnapshot();
 * ```
 */
export function getStageGeometrySnapshot(): StageGeometry {
  return getActiveRuntime().getStageGeometry();
}
