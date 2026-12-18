import React, { createContext, useContext, useEffect, useState } from 'react';
import { registerCommandHandlers, type Command, type CommandId } from './commands';
import { createFixtureApiRuntime, parseFixtureQueryParam } from './fixtures';
import type {
  AttachPreviewOptions,
  CanResult,
  CapabilitiesSnapshot,
  ExportState,
  FixtureScenarioName,
  HistoryState,
  MediaLibraryState,
  PlayheadState,
  PreviewStatusState,
  ProcessingState,
  Project,
  Result,
  SavedProjectSummary,
  ScrubState,
  SelectionState,
  SettingsState,
  StageGeometry,
} from './types';

export interface EditorApiRuntime {
  readonly isFixture: boolean;
  readonly fixtureName: FixtureScenarioName | null;
  dispatch: (command: Command) => Promise<Result>;
  can: (commandId: CommandId, args?: Record<string, unknown>) => CanResult;
  attachPreview: (containerEl: HTMLElement, options?: AttachPreviewOptions) => () => void;
  attachExportPreview: (containerEl: HTMLElement, jobId: string) => Promise<() => void>;
  downloadExportResult: (jobId: string, filename: string) => Promise<boolean>;
  shareExportResult: (jobId: string, filename: string) => Promise<{ shared: boolean; reason?: string }>;
  getPresetThumbnails?: () => Record<string, string>;
  subscribeState: (listener: () => void) => () => void;
  getProject: () => Project;
  getSelection: () => SelectionState;
  getMediaLibrary: () => MediaLibraryState;
  getHistory: () => HistoryState;
  getCapabilities: () => CapabilitiesSnapshot;
  getSettings: () => SettingsState;
  getProcessing: () => ProcessingState;
  getExport: () => ExportState;
  getPreviewStatus: () => PreviewStatusState;
  getStageGeometry: () => StageGeometry;
  getSavedProjects: () => SavedProjectSummary[];
  getLastError: () => { code: string; message: string } | null;
  subscribePlayhead: (listener: (state: PlayheadState) => void) => () => void;
  getPlayheadSnapshot: () => PlayheadState;
  subscribeScrub: (listener: (state: ScrubState) => void) => () => void;
  getScrubSnapshot: () => ScrubState;
  subscribeStageGeometry: (listener: (geom: StageGeometry) => void) => () => void;
  dispose: () => void;
}

let activeRuntime: EditorApiRuntime | null = null;
const runtimeSwapListeners = new Set<() => void>();

export function setActiveRuntime(runtime: EditorApiRuntime): void {
  activeRuntime = runtime;
  registerCommandHandlers(runtime.dispatch, runtime.can);
  for (const listener of runtimeSwapListeners) {
    listener();
  }
}

export function getActiveRuntime(): EditorApiRuntime {
  if (!activeRuntime) {
    // Fallback synchronous fixture runtime so imports never throw before ApiProvider mounts
    const fallback = createFixtureApiRuntime('empty');
    setActiveRuntime(fallback);
    return fallback;
  }
  return activeRuntime;
}

export function subscribeRuntimeSwap(listener: () => void): () => void {
  runtimeSwapListeners.add(listener);
  return () => {
    runtimeSwapListeners.delete(listener);
  };
}

const ApiRuntimeContext = createContext<EditorApiRuntime | null>(null);

export interface ApiProviderProps {
  /** UI subtree rendered once the API runtime is ready. */
  children: React.ReactNode;
  /** Optional explicit runtime override (used by automated tests or custom hosts). */
  runtime?: EditorApiRuntime;
  /** Optional fixture scenario override (takes precedence over `?fixture=` URL query). */
  fixture?: FixtureScenarioName;
}

/**
 * Root provider that initializes either the `?fixture=` fake API or the real headless engine dynamically.
 * @remarks When a `?fixture=` scenario is active, the real engine bundle is never imported or loaded.
 * @example
 * ```tsx
 * <ApiProvider>
 *   <EditorUI />
 * </ApiProvider>
 * ```
 */
export function ApiProvider({ children, runtime, fixture }: ApiProviderProps): React.ReactElement {
  const queryFixture =
    fixture ??
    (typeof window !== 'undefined' ? parseFixtureQueryParam(window.location.search) : null);

  const [loadedRealRuntime, setLoadedRealRuntime] = useState<EditorApiRuntime | null>(null);

  const syncRuntime = React.useMemo(() => {
    if (runtime) return runtime;
    if (queryFixture) return createFixtureApiRuntime(queryFixture);
    return null;
  }, [runtime, queryFixture]);

  const resolvedRuntime = syncRuntime ?? loadedRealRuntime;

  useEffect(() => {
    if (syncRuntime) {
      setActiveRuntime(syncRuntime);
      return () => {
        if (!runtime) syncRuntime.dispose();
      };
    }

    let cancelled = false;
    let created: EditorApiRuntime | null = null;
    void import('./realRuntime').then(({ createRealApiRuntime }) => {
      if (cancelled) return;
      created = createRealApiRuntime();
      setActiveRuntime(created);
      setLoadedRealRuntime(created);
    });

    return () => {
      cancelled = true;
      created?.dispose();
    };
  }, [syncRuntime, runtime]);

  if (!resolvedRuntime) {
    return React.createElement(
      'div',
      { 'data-testid': 'api-loading', style: { padding: 16, fontFamily: 'sans-serif' } },
      'Initializing editor engine...'
    );
  }

  return React.createElement(ApiRuntimeContext.Provider, { value: resolvedRuntime }, children);
}

export function useRuntime(): EditorApiRuntime {
  const ctx = useContext(ApiRuntimeContext);
  return ctx ?? getActiveRuntime();
}
