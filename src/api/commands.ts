import type {
  AdjustmentKey,
  CanResult,
  CompareMode,
  CropAspectRatio,
  CropRect,
  EditorMode,
  ExportConfig,
  FilterPresetInfo,
  PreviewQuality,
  ProjectAspect,
  Result,
  SelectionType,
  ThemeSetting,
  TierOverride,
  TrackKind,
  TransitionType,
} from './types';

/**
 * Available built-in photo/video color presets.
 * @remarks Pass `id` to `applyPreset` to apply or `'none'` to clear.
 * @example
 * ```ts
 * dispatch({ id: 'applyPreset', args: { presetId: 'vivid' } });
 * ```
 */
export const FILTER_PRESETS_INFO: FilterPresetInfo[] = [
  { id: 'none', label: 'Original' },
  { id: 'vivid', label: 'Vivid' },
  { id: 'warm', label: 'Warm' },
  { id: 'cool', label: 'Cool' },
  { id: 'bw-classic', label: 'B&W Classic' },
  { id: 'cinematic', label: 'Cinematic' },
  { id: 'fade', label: 'Soft Fade' },
];

/**
 * Typed argument map keyed by command ID.
 * @remarks Every command in `dispatch()` validates against this map.
 * @example
 * ```ts
 * const args: CommandArgsMap['trimClip'] = { clipId: 'c1', edge: 'out', deltaSec: -0.5 };
 * ```
 */
export interface CommandArgsMap {
  importFiles: { files: File[] };
  removeMedia: { mediaId?: string; removeLinkedClips?: boolean };
  relinkMedia: { mediaId?: string; file: File };
  setMediaSearch: { query: string };
  setMediaFilter: { filter: 'all' | 'photo' | 'video' | 'audio' };
  setMediaSort: { sortBy: 'name' | 'dateImported' | 'duration'; direction?: 'asc' | 'desc' };
  clearDerivedCache: Record<string, never>;
  newProject: { name?: string; mode?: EditorMode; width?: number; height?: number; fps?: number };
  openProject: { projectId?: string };
  saveProject: Record<string, never>;
  renameProject: { name: string };
  setProjectAspect: { aspect: ProjectAspect };
  addMusicToTimeline: { mediaId?: string; startSec?: number; fitToVideo?: boolean; volume?: number };
  duplicateProject: { projectId?: string };
  deleteProject: { projectId?: string };
  setEditorMode: { mode: EditorMode };
  setActivePhotoMedia: { mediaId?: string };
  addTrack: { kind: TrackKind; name?: string };
  removeTrack: { trackId?: string };
  renameTrack: { trackId: string; name: string };
  reorderTrack: { trackId: string; direction: 'up' | 'down' };
  setTrackFlag: { trackId?: string; flag: 'visible' | 'muted' | 'locked' | 'solo'; value: boolean };
  setTrackHeight: { trackId?: string; height: number };
  addClipToTimeline: { mediaId?: string; trackId?: string; startSec?: number };
  moveClip: { clipId?: string; trackId?: string; startSec: number; ignoreSnap?: boolean; coalesce?: boolean };
  trimClip: { clipId?: string; edge: 'in' | 'out'; deltaSec?: number; newTimeSec?: number; coalesce?: boolean };
  splitAtPlayhead: { clipId?: string };
  duplicateSelection: { startSec?: number };
  deleteSelection: Record<string, never>;
  detachAudioFromClip: { clipId?: string };
  selectItems: { ids: string[]; itemType: SelectionType; mode?: 'replace' | 'toggle' | 'add' };
  clearSelection: Record<string, never>;
  setTimelineZoom: { pixelsPerSecond: number };
  addMarker: { timeSec?: number; label?: string };
  updateMarker: { markerId: string; timeSec?: number; label?: string; coalesce?: boolean };
  removeMarker: { markerId: string };
  clearInOut: Record<string, never>;
  setClipProperty: {
    clipId?: string;
    property: 'volume' | 'muted' | 'speed' | 'fadeInSec' | 'fadeOutSec' | 'opacity' | 'name';
    value: number | boolean | string;
    coalesce?: boolean;
  };
  setAdjustment: { targetId?: string; key: AdjustmentKey; value: number; coalesce?: boolean };
  resetAdjustments: { targetId?: string; section?: 'light' | 'color' | 'detail' | 'transform' | 'all' };
  applyPreset: { targetId?: string; presetId: string; intensity?: number; coalesce?: boolean };
  setCrop: { targetId?: string; crop: CropRect | null; aspectRatio?: CropAspectRatio; commit?: boolean };
  rotateClip: { targetId?: string; degrees: number };
  setRotation: { targetId?: string; degrees: number; coalesce?: boolean };
  flipClip: { targetId?: string; axis: 'horizontal' | 'vertical' };
  resizeMedia: { targetId?: string; width: number; height: number };
  setTransition: { clipId?: string; edge: 'in' | 'out'; type: TransitionType; durationSec: number };
  addTextOverlay: {
    text: string;
    startSec?: number;
    durationSec?: number;
    x?: number;
    y?: number;
    fontSize?: number;
    fontFamily?: string | null;
    fontWeight?: 'normal' | 'bold' | number;
    textAlign?: 'left' | 'center' | 'right';
    color?: string;
    backgroundColor?: string | null;
    backgroundOpacity?: number;
    strokeColor?: string | null;
    shadowBlur?: number;
  };
  addImageOverlay: {
    mediaId?: string;
    startSec?: number;
    durationSec?: number;
    x?: number;
    y?: number;
    scale?: number;
  };
  updateOverlay: {
    overlayId?: string;
    coalesce?: boolean;
    patch: {
      x?: number;
      y?: number;
      scale?: number;
      rotationDeg?: number;
      opacity?: number;
      text?: string;
      fontSize?: number;
      fontFamily?: string | null;
      fontWeight?: 'normal' | 'bold' | number;
      textAlign?: 'left' | 'center' | 'right';
      color?: string;
      backgroundColor?: string | null;
      backgroundOpacity?: number;
      strokeColor?: string | null;
      shadowBlur?: number;
      startSec?: number;
      durationSec?: number;
    };
  };
  duplicateOverlay: { overlayId?: string };
  removeOverlay: { overlayId?: string };
  setPlayhead: { timeSec: number };
  stepFrame: { frames: number };
  play: Record<string, never>;
  pause: Record<string, never>;
  togglePlayPause: Record<string, never>;
  setSpeed: { rate: number };
  setInPoint: { timeSec?: number };
  setOutPoint: { timeSec?: number };
  beginScrub: { timeSec: number };
  scrubTo: { timeSec: number };
  endScrub: Record<string, never>;
  setStageZoom: { zoom: number | 'fit' | 'fill' | '50%' | '100%' };
  setStagePan: { x: number; y: number };
  setCompareMode: { mode: CompareMode; splitPosition?: number };
  setGuides: { safeArea?: boolean; ruleOfThirds?: boolean };
  retryPreview: Record<string, never>;
  undo: Record<string, never>;
  redo: Record<string, never>;
  setPreviewQuality: { quality: PreviewQuality };
  setTierOverride: { tier: TierOverride };
  setTheme: { theme: ThemeSetting };
  setSnapping: { enabled: boolean };
  setRippleMode: { enabled: boolean };
  updateSettings: {
    patch: {
      autosaveEnabled?: boolean;
      autosaveIntervalSec?: number;
      reduceMotion?: boolean;
      defaultExportPreset?: string;
      language?: string;
      loopPlayback?: boolean;
      followPlayhead?: boolean;
      stageMuted?: boolean;
      stageVolume?: number;
    };
  };
  clearAllLocalData: Record<string, never>;
  dismissCapabilityNotice: { noticeId: string };
  setExportConfig: { config: Partial<ExportConfig> };
  startExport: { config?: Partial<ExportConfig> };
  cancelExport: Record<string, never>;
  retryExport: { lowerResolution?: boolean };
  clearExportResult: Record<string, never>;
  openExportHistoryItem: { jobId?: string };
  deleteExportHistoryItem: { jobId?: string };
  extractAudio: { mediaId?: string; format: 'wav' | 'mp3' | 'aac' | 'ogg'; bitrateKbps?: number };
}

/**
 * Union of all valid command IDs supported by the editor engine.
 * @remarks Every command in `COMMAND_REGISTRY` maps to one key of `CommandArgsMap`.
 * @example
 * ```ts
 * const id: CommandId = 'splitAtPlayhead';
 * ```
 */
export type CommandId = keyof CommandArgsMap;

/**
 * Discriminated command payload passed to `dispatch(command)`.
 * @remarks Commands with no required properties may omit `args`.
 * @example
 * ```ts
 * await dispatch({ id: 'play' });
 * await dispatch({ id: 'setAdjustment', args: { key: 'contrast', value: 20 } });
 * ```
 */
export type Command = {
  [K in CommandId]: Record<string, never> extends CommandArgsMap[K]
    ? { id: K; args?: CommandArgsMap[K] }
    : { id: K; args: CommandArgsMap[K] };
}[CommandId];

/**
 * Static metadata entry describing a registered command.
 * @remarks Used to render menus, tooltips, shortcuts, undo labels, and generated docs.
 * @example
 * ```ts
 * const meta = COMMAND_REGISTRY.trimClip;
 * ```
 */
export interface CommandMetadata {
  /** Command identifier. */
  id: CommandId;
  /** Human-readable action label. */
  label: string;
  /** Label shown in Undo UI (null if non-undoable). */
  undoLabel: string | null;
  /** Whether dispatching pushes an entry onto the undo stack. */
  undoable: boolean;
  /** Optional default keyboard shortcut. */
  shortcut: string | null;
  /** Modes where this command is surfaced as a primary tool. */
  modes: EditorMode[];
  /** Logical UI grouping. */
  category: 'media' | 'project' | 'timeline' | 'edit' | 'overlay' | 'playback' | 'stage' | 'history' | 'settings' | 'export';
  /** Whether command should be listed in the user-facing Command Palette (`true` by default). */
  userFacing?: boolean;
  /** Short description of command effect. */
  effect: string;
  /** Typical user-facing reasons why `can()` may return `enabled: false`. */
  canReasons: string;
}

/**
 * Descriptor returned by `useToolsForMode(mode)` combining command metadata and live `can()` status.
 * @remarks Re-evaluates only when relevant low-frequency state changes.
 * @example
 * ```ts
 * const tools = useToolsForMode('photo');
 * ```
 */
export interface ToolDescriptor {
  /** Command ID to dispatch. */
  commandId: CommandId;
  /** Human label for tool button. */
  label: string;
  /** Undo label if undoable. */
  undoLabel: string | null;
  /** Default keyboard shortcut or `null`. */
  shortcut: string | null;
  /** Tool category. */
  category: CommandMetadata['category'];
  /** Current availability and disabled reason. */
  can: CanResult;
}

const ALL_MODES: EditorMode[] = ['photo', 'video', 'audio'];

/**
 * Complete registry of all editor commands, labels, shortcuts, and undo metadata.
 * @remarks Single source of truth for UI controls, contract tests, and `docs/UI_CONTRACT.md`.
 * @example
 * ```ts
 * console.log(COMMAND_REGISTRY.splitAtPlayhead.shortcut); // "S"
 * ```
 */
export const COMMAND_REGISTRY: Record<CommandId, CommandMetadata> = {
  importFiles: {
    id: 'importFiles',
    label: 'Import Media',
    undoLabel: null,
    undoable: false,
    shortcut: 'Mod+I',
    modes: ALL_MODES,
    category: 'media',
    effect: 'Imports local files, computes checksums, probes codecs, and builds background proxies.',
    canReasons: 'Always enabled',
  },
  removeMedia: {
    id: 'removeMedia',
    label: 'Remove Media',
    undoLabel: 'Remove media & clips',
    undoable: true,
    shortcut: null,
    modes: ALL_MODES,
    category: 'media',
    effect: 'Deletes a media item from the local library (and optionally linked clips).',
    canReasons: 'No media item selected',
  },
  relinkMedia: {
    id: 'relinkMedia',
    label: 'Relink Missing Media',
    undoLabel: null,
    undoable: false,
    shortcut: null,
    modes: ALL_MODES,
    category: 'media',
    effect: 'Matches a local file against missing media checksum and restores playback.',
    canReasons: 'No missing media item to relink',
  },
  setMediaSearch: {
    id: 'setMediaSearch',
    label: 'Search Media',
    undoLabel: null,
    undoable: false,
    shortcut: null,
    modes: ALL_MODES,
    category: 'media',
    userFacing: false,
    effect: 'Filters library items by filename query.',
    canReasons: 'Always enabled',
  },
  setMediaFilter: {
    id: 'setMediaFilter',
    label: 'Filter Media Type',
    undoLabel: null,
    undoable: false,
    shortcut: null,
    modes: ALL_MODES,
    category: 'media',
    userFacing: false,
    effect: 'Filters media library by photo, video, audio, or all.',
    canReasons: 'Always enabled',
  },
  setMediaSort: {
    id: 'setMediaSort',
    label: 'Sort Media',
    undoLabel: null,
    undoable: false,
    shortcut: null,
    modes: ALL_MODES,
    category: 'media',
    userFacing: false,
    effect: 'Sorts media library by name, import date, or duration.',
    canReasons: 'Always enabled',
  },
  clearDerivedCache: {
    id: 'clearDerivedCache',
    label: 'Clear Proxy Cache',
    undoLabel: null,
    undoable: false,
    shortcut: null,
    modes: ALL_MODES,
    category: 'media',
    effect: 'Clears derived proxies, thumbnails, and waveforms without deleting original media.',
    canReasons: 'Always enabled',
  },
  newProject: {
    id: 'newProject',
    label: 'New Project',
    undoLabel: null,
    undoable: false,
    shortcut: null,
    modes: ALL_MODES,
    category: 'project',
    effect: 'Creates a fresh empty project and resets history.',
    canReasons: 'Always enabled',
  },
  openProject: {
    id: 'openProject',
    label: 'Open Project',
    undoLabel: null,
    undoable: false,
    shortcut: null,
    modes: ALL_MODES,
    category: 'project',
    effect: 'Loads a saved project from IndexedDB and flags any missing local media.',
    canReasons: 'No saved projects found',
  },
  saveProject: {
    id: 'saveProject',
    label: 'Save Project',
    undoLabel: null,
    undoable: false,
    shortcut: 'Mod+S',
    modes: ALL_MODES,
    category: 'project',
    effect: 'Persists normalized project state and media checksums to IndexedDB.',
    canReasons: 'Always enabled',
  },
  renameProject: {
    id: 'renameProject',
    label: 'Rename Project',
    undoLabel: 'Rename project',
    undoable: true,
    shortcut: null,
    modes: ALL_MODES,
    category: 'project',
    effect: 'Updates the project title.',
    canReasons: 'Project name cannot be empty',
  },
  addMusicToTimeline: {
    id: 'addMusicToTimeline',
    label: 'Add Music',
    undoLabel: 'Add music',
    undoable: true,
    shortcut: null,
    modes: ['video'],
    category: 'timeline',
    effect: 'Places an imported audio file on a dedicated Music track (default at 0s), trims it to the video length with a fade-out, and sets a background volume.',
    canReasons: 'Import a ready audio file first',
  },
  setProjectAspect: {
    id: 'setProjectAspect',
    label: 'Project Aspect Ratio',
    undoLabel: 'Change aspect ratio',
    undoable: true,
    shortcut: null,
    modes: ['video'],
    category: 'project',
    effect: 'Sets the project canvas aspect ratio (`auto` follows the first clip); clips with a different ratio are letterboxed.',
    canReasons: 'Video mode only',
  },
  duplicateProject: {
    id: 'duplicateProject',
    label: 'Duplicate Saved Project',
    undoLabel: null,
    undoable: false,
    shortcut: null,
    modes: ALL_MODES,
    category: 'project',
    effect: 'Creates a copy of a locally saved project in IndexedDB.',
    canReasons: 'No saved projects found',
  },
  deleteProject: {
    id: 'deleteProject',
    label: 'Delete Saved Project',
    undoLabel: null,
    undoable: false,
    shortcut: null,
    modes: ALL_MODES,
    category: 'project',
    effect: 'Deletes a project record from local IndexedDB storage.',
    canReasons: 'No saved projects found',
  },
  setEditorMode: {
    id: 'setEditorMode',
    label: 'Switch Editor Mode',
    undoLabel: null,
    undoable: false,
    shortcut: null,
    modes: ALL_MODES,
    category: 'project',
    effect: 'Switches between Photo, Video, and Audio workspaces while keeping edits intact.',
    canReasons: 'Always enabled',
  },
  setActivePhotoMedia: {
    id: 'setActivePhotoMedia',
    label: 'Open Photo',
    undoLabel: null,
    undoable: false,
    shortcut: null,
    modes: ['photo'],
    category: 'project',
    effect: 'Selects an imported photo as the active image on the Photo stage.',
    canReasons: 'No photos in media library',
  },
  addTrack: {
    id: 'addTrack',
    label: 'Add Track',
    undoLabel: 'Add track',
    undoable: true,
    shortcut: null,
    modes: ['video', 'audio'],
    category: 'timeline',
    effect: 'Adds a video, audio, or overlay track to the timeline.',
    canReasons: 'Always enabled',
  },
  removeTrack: {
    id: 'removeTrack',
    label: 'Remove Track',
    undoLabel: 'Remove track',
    undoable: true,
    shortcut: null,
    modes: ['video', 'audio'],
    category: 'timeline',
    effect: 'Removes a track and its clips from the timeline.',
    canReasons: 'At least one track is required',
  },
  renameTrack: {
    id: 'renameTrack',
    label: 'Rename Track',
    undoLabel: 'Rename track',
    undoable: true,
    shortcut: null,
    modes: ['video', 'audio'],
    category: 'timeline',
    userFacing: false,
    effect: 'Updates the display name of a timeline track.',
    canReasons: 'No track available',
  },
  reorderTrack: {
    id: 'reorderTrack',
    label: 'Reorder Track',
    undoLabel: 'Reorder track',
    undoable: true,
    shortcut: null,
    modes: ['video', 'audio'],
    category: 'timeline',
    userFacing: false,
    effect: 'Moves a track earlier or later in stacking order.',
    canReasons: 'No track available',
  },
  setTrackFlag: {
    id: 'setTrackFlag',
    label: 'Toggle Track Flag',
    undoLabel: 'Toggle track flag',
    undoable: true,
    shortcut: null,
    modes: ['video', 'audio'],
    category: 'timeline',
    effect: 'Toggles track visible, muted, locked, or solo state.',
    canReasons: 'No track available',
  },
  setTrackHeight: {
    id: 'setTrackHeight',
    label: 'Resize Track Height',
    undoLabel: null,
    undoable: false,
    shortcut: null,
    modes: ['video', 'audio'],
    category: 'timeline',
    userFacing: false,
    effect: 'Changes vertical lane height in pixels.',
    canReasons: 'No track available',
  },
  addClipToTimeline: {
    id: 'addClipToTimeline',
    label: 'Add Clip to Timeline',
    undoLabel: 'Add clip to timeline',
    undoable: true,
    shortcut: null,
    modes: ['video', 'audio'],
    category: 'timeline',
    effect: 'Places a ready media item onto a compatible unlocked track.',
    canReasons: 'Import ready media before adding to timeline',
  },
  moveClip: {
    id: 'moveClip',
    label: 'Move Clip',
    undoLabel: 'Move clip',
    undoable: true,
    shortcut: null,
    modes: ['video', 'audio'],
    category: 'timeline',
    userFacing: false,
    effect: 'Moves a clip across time or tracks with optional snapping and overlap checks.',
    canReasons: 'No clip selected / Track is locked',
  },
  trimClip: {
    id: 'trimClip',
    label: 'Trim Clip',
    undoLabel: 'Trim clip',
    undoable: true,
    shortcut: null,
    modes: ['video', 'audio'],
    category: 'timeline',
    userFacing: false,
    effect: 'Adjusts clip in or out trim bounds.',
    canReasons: 'No clip selected / Track is locked',
  },
  splitAtPlayhead: {
    id: 'splitAtPlayhead',
    label: 'Split at Playhead',
    undoLabel: 'Split clip',
    undoable: true,
    shortcut: 'S',
    modes: ['video', 'audio'],
    category: 'timeline',
    effect: 'Splits the selected clip into two clips at the current playhead timestamp.',
    canReasons: 'No clip selected / Move playhead inside the selected clip to split',
  },
  duplicateSelection: {
    id: 'duplicateSelection',
    label: 'Duplicate Selection',
    undoLabel: 'Duplicate clip',
    undoable: true,
    shortcut: 'Mod+D',
    modes: ['video', 'audio'],
    category: 'timeline',
    effect: 'Appends a copy of the selected clip on its track.',
    canReasons: 'No item selected',
  },
  deleteSelection: {
    id: 'deleteSelection',
    label: 'Delete Selection',
    undoLabel: 'Delete clip',
    undoable: true,
    shortcut: 'Delete',
    modes: ALL_MODES,
    category: 'timeline',
    effect: 'Deletes currently selected clips or overlays.',
    canReasons: 'No item selected',
  },
  detachAudioFromClip: {
    id: 'detachAudioFromClip',
    label: 'Detach Audio',
    undoLabel: 'Detach audio from video',
    undoable: true,
    shortcut: null,
    modes: ['video', 'audio'],
    category: 'timeline',
    effect: 'Creates a linked audio clip on an audio track and mutes the video clip.',
    canReasons: 'No clip selected / Audio detachment requires a video clip',
  },
  selectItems: {
    id: 'selectItems',
    label: 'Select Items',
    undoLabel: null,
    undoable: false,
    shortcut: null,
    modes: ALL_MODES,
    category: 'timeline',
    userFacing: false,
    effect: 'Updates active selection IDs and item type.',
    canReasons: 'Always enabled',
  },
  clearSelection: {
    id: 'clearSelection',
    label: 'Clear Selection',
    undoLabel: null,
    undoable: false,
    shortcut: 'Escape',
    modes: ALL_MODES,
    category: 'timeline',
    effect: 'Clears current selection.',
    canReasons: 'Always enabled',
  },
  setTimelineZoom: {
    id: 'setTimelineZoom',
    label: 'Zoom Timeline',
    undoLabel: null,
    undoable: false,
    shortcut: 'Mod+Wheel',
    modes: ['video', 'audio'],
    category: 'timeline',
    effect: 'Sets timeline zoom in pixels per second.',
    canReasons: 'Always enabled',
  },
  addMarker: {
    id: 'addMarker',
    label: 'Add Marker',
    undoLabel: 'Add marker',
    undoable: true,
    shortcut: 'M',
    modes: ['video', 'audio'],
    category: 'timeline',
    effect: 'Places a snap marker at the playhead or given time.',
    canReasons: 'Always enabled',
  },
  updateMarker: {
    id: 'updateMarker',
    label: 'Update Marker',
    undoLabel: 'Update marker',
    undoable: true,
    shortcut: null,
    modes: ['video', 'audio'],
    category: 'timeline',
    userFacing: false,
    effect: 'Moves or renames an existing timeline marker.',
    canReasons: 'Marker not found',
  },
  removeMarker: {
    id: 'removeMarker',
    label: 'Remove Marker',
    undoLabel: 'Remove marker',
    undoable: true,
    shortcut: null,
    modes: ['video', 'audio'],
    category: 'timeline',
    userFacing: false,
    effect: 'Deletes a marker from the timeline.',
    canReasons: 'Marker not found',
  },
  clearInOut: {
    id: 'clearInOut',
    label: 'Clear In/Out Range',
    undoLabel: 'Clear in/out range',
    undoable: true,
    shortcut: null,
    modes: ['video', 'audio'],
    category: 'playback',
    effect: 'Clears the project in-point and out-point range.',
    canReasons: 'Always enabled',
  },
  setClipProperty: {
    id: 'setClipProperty',
    label: 'Set Clip Property',
    undoLabel: 'Set clip property',
    undoable: true,
    shortcut: null,
    modes: ['video', 'audio'],
    category: 'edit',
    userFacing: false,
    effect: 'Updates clip volume, muted, speed, fadeInSec, fadeOutSec, opacity, or name.',
    canReasons: 'No clip selected / Track is locked',
  },
  setAdjustment: {
    id: 'setAdjustment',
    label: 'Adjust Light/Color/Detail',
    undoLabel: 'Adjust parameter',
    undoable: true,
    shortcut: null,
    modes: ['photo', 'video'],
    category: 'edit',
    userFacing: false,
    effect: 'Sets exposure, brightness, contrast, highlights, shadows, saturation, blur, or sharpen.',
    canReasons: 'Select a photo or timeline clip first',
  },
  resetAdjustments: {
    id: 'resetAdjustments',
    label: 'Reset Adjustments',
    undoLabel: 'Reset adjustments',
    undoable: true,
    shortcut: null,
    modes: ['photo', 'video'],
    category: 'edit',
    effect: 'Restores one section or all adjustments/transforms back to defaults.',
    canReasons: 'Select a photo or timeline clip first',
  },
  applyPreset: {
    id: 'applyPreset',
    label: 'Apply Filter Preset',
    undoLabel: 'Apply preset',
    undoable: true,
    shortcut: null,
    modes: ['photo', 'video'],
    category: 'edit',
    effect: 'Applies a named color filter preset.',
    canReasons: 'Select a photo or timeline clip first',
  },
  setCrop: {
    id: 'setCrop',
    label: 'Crop',
    undoLabel: 'Crop media',
    undoable: true,
    shortcut: null,
    modes: ['photo', 'video'],
    category: 'edit',
    effect: 'Sets normalized crop rectangle and optional aspect ratio lock.',
    canReasons: 'Select a photo or timeline clip first',
  },
  rotateClip: {
    id: 'rotateClip',
    label: 'Rotate',
    undoLabel: 'Rotate media',
    undoable: true,
    shortcut: null,
    modes: ['photo', 'video'],
    category: 'edit',
    effect: 'Rotates the active photo or selected clip by degrees.',
    canReasons: 'Select a photo or timeline clip first',
  },
  setRotation: {
    id: 'setRotation',
    label: 'Set Rotation Angle',
    undoLabel: 'Rotate media',
    undoable: true,
    shortcut: null,
    modes: ['photo', 'video'],
    category: 'edit',
    userFacing: false,
    effect: 'Sets exact rotation angle in degrees (-180..180).',
    canReasons: 'Select a photo or timeline clip first',
  },
  flipClip: {
    id: 'flipClip',
    label: 'Flip',
    undoLabel: 'Flip media',
    undoable: true,
    shortcut: null,
    modes: ['photo', 'video'],
    category: 'edit',
    effect: 'Mirrors the active photo or selected clip horizontally or vertically.',
    canReasons: 'Select a photo or timeline clip first',
  },
  resizeMedia: {
    id: 'resizeMedia',
    label: 'Resize',
    undoLabel: 'Resize media',
    undoable: true,
    shortcut: null,
    modes: ['photo', 'video'],
    category: 'edit',
    effect: 'Sets explicit target resize dimensions.',
    canReasons: 'Select a photo or timeline clip first',
  },
  setTransition: {
    id: 'setTransition',
    label: 'Set Transition',
    undoLabel: 'Set transition',
    undoable: true,
    shortcut: null,
    modes: ['video'],
    category: 'edit',
    effect: 'Configures clip entry or exit transition.',
    canReasons: 'No clip selected',
  },
  addTextOverlay: {
    id: 'addTextOverlay',
    label: 'Add Text Overlay',
    undoLabel: 'Add text overlay',
    undoable: true,
    shortcut: null,
    modes: ['photo', 'video'],
    category: 'overlay',
    effect: 'Adds a text overlay onto the active photo or timeline.',
    canReasons: 'Always enabled',
  },
  addImageOverlay: {
    id: 'addImageOverlay',
    label: 'Add Image Overlay',
    undoLabel: 'Add image overlay',
    undoable: true,
    shortcut: null,
    modes: ['photo', 'video'],
    category: 'overlay',
    effect: 'Places an imported image as a floating overlay.',
    canReasons: 'Import a photo to add an image overlay',
  },
  updateOverlay: {
    id: 'updateOverlay',
    label: 'Update Overlay',
    undoLabel: 'Update overlay',
    undoable: true,
    shortcut: null,
    modes: ['photo', 'video'],
    category: 'overlay',
    userFacing: false,
    effect: 'Moves, scales, rotates, or edits an existing overlay.',
    canReasons: 'No overlay selected',
  },
  duplicateOverlay: {
    id: 'duplicateOverlay',
    label: 'Duplicate Overlay',
    undoLabel: 'Duplicate overlay',
    undoable: true,
    shortcut: null,
    modes: ['photo', 'video'],
    category: 'overlay',
    effect: 'Duplicates the selected text or image overlay.',
    canReasons: 'No overlay selected',
  },
  removeOverlay: {
    id: 'removeOverlay',
    label: 'Remove Overlay',
    undoLabel: 'Remove overlay',
    undoable: true,
    shortcut: null,
    modes: ['photo', 'video'],
    category: 'overlay',
    effect: 'Deletes an overlay from the project.',
    canReasons: 'No overlay selected',
  },
  setPlayhead: {
    id: 'setPlayhead',
    label: 'Seek Playhead',
    undoLabel: null,
    undoable: false,
    shortcut: null,
    modes: ['video', 'audio'],
    category: 'playback',
    userFacing: false,
    effect: 'Moves playhead to an exact timestamp.',
    canReasons: 'Always enabled',
  },
  stepFrame: {
    id: 'stepFrame',
    label: 'Step Frame',
    undoLabel: null,
    undoable: false,
    shortcut: 'ArrowLeft / ArrowRight',
    modes: ['video', 'audio'],
    category: 'playback',
    effect: 'Steps playhead forward or backward by N frames.',
    canReasons: 'Always enabled',
  },
  play: {
    id: 'play',
    label: 'Play',
    undoLabel: null,
    undoable: false,
    shortcut: 'Space',
    modes: ['video', 'audio'],
    category: 'playback',
    effect: 'Starts real-time preview and Web Audio playback.',
    canReasons: 'Playback is for Video and Audio modes',
  },
  pause: {
    id: 'pause',
    label: 'Pause',
    undoLabel: null,
    undoable: false,
    shortcut: 'Space',
    modes: ['video', 'audio'],
    category: 'playback',
    effect: 'Pauses playback.',
    canReasons: 'Playback is for Video and Audio modes',
  },
  togglePlayPause: {
    id: 'togglePlayPause',
    label: 'Play / Pause',
    undoLabel: null,
    undoable: false,
    shortcut: 'Space',
    modes: ['video', 'audio'],
    category: 'playback',
    effect: 'Toggles playback state.',
    canReasons: 'Playback is for Video and Audio modes',
  },
  setSpeed: {
    id: 'setSpeed',
    label: 'Set Playback Rate',
    undoLabel: null,
    undoable: false,
    shortcut: 'J / K / L',
    modes: ['video', 'audio'],
    category: 'playback',
    effect: 'Changes transport shuttle speed (including negative reverse playback).',
    canReasons: 'Always enabled',
  },
  setInPoint: {
    id: 'setInPoint',
    label: 'Set In Point',
    undoLabel: 'Set in point',
    undoable: true,
    shortcut: 'I',
    modes: ['video', 'audio'],
    category: 'playback',
    effect: 'Marks project in-point at playhead.',
    canReasons: 'Always enabled',
  },
  setOutPoint: {
    id: 'setOutPoint',
    label: 'Set Out Point',
    undoLabel: 'Set out point',
    undoable: true,
    shortcut: 'O',
    modes: ['video', 'audio'],
    category: 'playback',
    effect: 'Marks project out-point at playhead.',
    canReasons: 'Always enabled',
  },
  beginScrub: {
    id: 'beginScrub',
    label: 'Begin Scrub',
    undoLabel: null,
    undoable: false,
    shortcut: null,
    modes: ['video', 'audio'],
    category: 'playback',
    userFacing: false,
    effect: 'Enters throttled scrubbing mode.',
    canReasons: 'Always enabled',
  },
  scrubTo: {
    id: 'scrubTo',
    label: 'Scrub To',
    undoLabel: null,
    undoable: false,
    shortcut: null,
    modes: ['video', 'audio'],
    category: 'playback',
    userFacing: false,
    effect: 'Updates scrub target position.',
    canReasons: 'Always enabled',
  },
  endScrub: {
    id: 'endScrub',
    label: 'End Scrub',
    undoLabel: null,
    undoable: false,
    shortcut: null,
    modes: ['video', 'audio'],
    category: 'playback',
    userFacing: false,
    effect: 'Exits scrubbing mode.',
    canReasons: 'Always enabled',
  },
  setStageZoom: {
    id: 'setStageZoom',
    label: 'Stage Zoom',
    undoLabel: null,
    undoable: false,
    shortcut: null,
    modes: ALL_MODES,
    category: 'stage',
    effect: 'Sets preview stage zoom (`fit`, `fill`, `50%`, `100%`, or numeric scale).',
    canReasons: 'Always enabled',
  },
  setStagePan: {
    id: 'setStagePan',
    label: 'Stage Pan',
    undoLabel: null,
    undoable: false,
    shortcut: null,
    modes: ALL_MODES,
    category: 'stage',
    userFacing: false,
    effect: 'Sets stage pan offset in container pixels.',
    canReasons: 'Always enabled',
  },
  setCompareMode: {
    id: 'setCompareMode',
    label: 'Compare Before/After',
    undoLabel: null,
    undoable: false,
    shortcut: null,
    modes: ['photo', 'video'],
    category: 'stage',
    effect: 'Switches preview between `off`, `hold` original, and `split` divider.',
    canReasons: 'Always enabled',
  },
  setGuides: {
    id: 'setGuides',
    label: 'Toggle Stage Guides',
    undoLabel: null,
    undoable: false,
    shortcut: null,
    modes: ALL_MODES,
    category: 'stage',
    effect: 'Shows or hides safe-area and rule-of-thirds overlays.',
    canReasons: 'Always enabled',
  },
  retryPreview: {
    id: 'retryPreview',
    label: 'Retry Preview',
    undoLabel: null,
    undoable: false,
    shortcut: null,
    modes: ALL_MODES,
    category: 'stage',
    effect: 'Retries preview decoding/rendering after an error.',
    canReasons: 'Always enabled',
  },
  undo: {
    id: 'undo',
    label: 'Undo',
    undoLabel: null,
    undoable: false,
    shortcut: 'Mod+Z',
    modes: ALL_MODES,
    category: 'history',
    effect: 'Reverts the latest project mutation.',
    canReasons: 'Nothing to undo',
  },
  redo: {
    id: 'redo',
    label: 'Redo',
    undoLabel: null,
    undoable: false,
    shortcut: 'Mod+Shift+Z',
    modes: ALL_MODES,
    category: 'history',
    effect: 'Reapplies the latest undone project mutation.',
    canReasons: 'Nothing to redo',
  },
  setPreviewQuality: {
    id: 'setPreviewQuality',
    label: 'Preview Quality',
    undoLabel: null,
    undoable: false,
    shortcut: null,
    modes: ALL_MODES,
    category: 'settings',
    effect: 'Selects Auto, Draft, or Full preview sharpness.',
    canReasons: 'Always enabled',
  },
  setTierOverride: {
    id: 'setTierOverride',
    label: 'Device Tier Override',
    undoLabel: null,
    undoable: false,
    shortcut: null,
    modes: ALL_MODES,
    category: 'settings',
    effect: 'Overrides detected device tier (`auto`, `A`, `B`, `C`).',
    canReasons: 'Always enabled',
  },
  setTheme: {
    id: 'setTheme',
    label: 'Theme',
    undoLabel: null,
    undoable: false,
    shortcut: null,
    modes: ALL_MODES,
    category: 'settings',
    effect: 'Sets UI theme (`system`, `dark`, `light`).',
    canReasons: 'Always enabled',
  },
  setSnapping: {
    id: 'setSnapping',
    label: 'Toggle Snapping',
    undoLabel: null,
    undoable: false,
    shortcut: null,
    modes: ['video', 'audio'],
    category: 'settings',
    effect: 'Enables or disables timeline edge snapping.',
    canReasons: 'Always enabled',
  },
  setRippleMode: {
    id: 'setRippleMode',
    label: 'Toggle Ripple Mode',
    undoLabel: null,
    undoable: false,
    shortcut: null,
    modes: ['video', 'audio'],
    category: 'settings',
    effect: 'Toggles ripple vs overwrite editing mode.',
    canReasons: 'Always enabled',
  },
  updateSettings: {
    id: 'updateSettings',
    label: 'Update Preferences',
    undoLabel: null,
    undoable: false,
    shortcut: null,
    modes: ALL_MODES,
    category: 'settings',
    userFacing: false,
    effect: 'Updates loop playback, follow playhead, autosave, reduce motion, or stage audio.',
    canReasons: 'Always enabled',
  },
  clearAllLocalData: {
    id: 'clearAllLocalData',
    label: 'Clear All Local Data',
    undoLabel: null,
    undoable: false,
    shortcut: null,
    modes: ALL_MODES,
    category: 'settings',
    effect: 'Erases all locally stored projects, media files, exports, and preferences.',
    canReasons: 'Always enabled',
  },
  dismissCapabilityNotice: {
    id: 'dismissCapabilityNotice',
    label: 'Dismiss Capability Notice',
    undoLabel: null,
    undoable: false,
    shortcut: null,
    modes: ALL_MODES,
    category: 'settings',
    userFacing: false,
    effect: 'Marks a one-time capability notice as dismissed.',
    canReasons: 'Always enabled',
  },
  setExportConfig: {
    id: 'setExportConfig',
    label: 'Configure Export',
    undoLabel: null,
    undoable: false,
    shortcut: null,
    modes: ALL_MODES,
    category: 'export',
    userFacing: false,
    effect: 'Updates export format, dimensions, fps, bitrate, quality, or filename.',
    canReasons: 'Always enabled',
  },
  startExport: {
    id: 'startExport',
    label: 'Export',
    undoLabel: null,
    undoable: false,
    shortcut: 'Mod+E',
    modes: ALL_MODES,
    category: 'export',
    effect: 'Snapshots the project and runs local off-thread export using original media.',
    canReasons: 'An export is already in progress / Open media first',
  },
  cancelExport: {
    id: 'cancelExport',
    label: 'Cancel Export',
    undoLabel: null,
    undoable: false,
    shortcut: null,
    modes: ALL_MODES,
    category: 'export',
    effect: 'Cancels the active export job and terminates encoder workers.',
    canReasons: 'No active export to cancel',
  },
  retryExport: {
    id: 'retryExport',
    label: 'Retry Export',
    undoLabel: null,
    undoable: false,
    shortcut: null,
    modes: ALL_MODES,
    category: 'export',
    effect: 'Retries the last failed/cancelled export (optionally at lower resolution).',
    canReasons: 'No failed or cancelled export to retry',
  },
  clearExportResult: {
    id: 'clearExportResult',
    label: 'Close Export Result',
    undoLabel: null,
    undoable: false,
    shortcut: null,
    modes: ALL_MODES,
    category: 'export',
    userFacing: false,
    effect: 'Dismisses the active export job panel.',
    canReasons: 'Always enabled',
  },
  openExportHistoryItem: {
    id: 'openExportHistoryItem',
    label: 'Open Export History Item',
    undoLabel: null,
    undoable: false,
    shortcut: null,
    modes: ALL_MODES,
    category: 'export',
    userFacing: false,
    effect: 'Loads a previous export result into the inline export preview.',
    canReasons: 'Export history is empty',
  },
  deleteExportHistoryItem: {
    id: 'deleteExportHistoryItem',
    label: 'Delete Export History Item',
    undoLabel: null,
    undoable: false,
    shortcut: null,
    modes: ALL_MODES,
    category: 'export',
    userFacing: false,
    effect: 'Deletes a finished export record from local history.',
    canReasons: 'Export history is empty',
  },
  extractAudio: {
    id: 'extractAudio',
    label: 'Extract Audio from Video',
    undoLabel: null,
    undoable: false,
    shortcut: null,
    modes: ['audio', 'video'],
    category: 'export',
    effect: 'Extracts the audio track of a video via FFmpeg and adds it to the media library.',
    canReasons: 'Import a video file to extract audio',
  },
};

export type DispatcherFn = (command: Command) => Promise<Result>;
export type CanCheckFn = (commandId: CommandId, args?: Record<string, unknown>) => CanResult;

let activeDispatcher: DispatcherFn | null = null;
let activeCanChecker: CanCheckFn | null = null;

export function registerCommandHandlers(
  dispatcher: DispatcherFn,
  canChecker: CanCheckFn
): void {
  activeDispatcher = dispatcher;
  activeCanChecker = canChecker;
}

/**
 * Single typed dispatcher for every editor command.
 * @remarks Validates `can()`, executes on the active runtime (real engine or `?fixture=`), pushes history for mutations, and returns a `Result`.
 * @example
 * ```ts
 * const res = await dispatch({ id: 'splitAtPlayhead' });
 * if (!res.ok) console.warn(res.message);
 * ```
 */
export async function dispatch(command: Command): Promise<Result> {
  if (!activeDispatcher) {
    return {
      ok: false,
      code: 'NOT_INITIALIZED',
      message: 'Editor engine is still initializing.',
    };
  }
  return activeDispatcher(command);
}

/**
 * Checks whether a command can execute in the current state and returns an end-user reason when disabled.
 * @remarks Every button or tool in the UI should consult `can()` rather than hiding failure causes.
 * @example
 * ```ts
 * const check = can('undo');
 * // { enabled: false, reason: 'Nothing to undo' }
 * ```
 */
export function can(commandId: CommandId, args?: Record<string, unknown>): CanResult {
  if (!activeCanChecker) {
    return { enabled: false, reason: 'Editor engine is initializing' };
  }
  return activeCanChecker(commandId, args);
}
