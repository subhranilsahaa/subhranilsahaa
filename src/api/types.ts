/**
 * Active workspace mode of the editor.
 * @remarks Updates when `setEditorMode` or `newProject` runs.
 * @example
 * ```ts
 * const mode: EditorMode = 'video';
 * ```
 */
export type EditorMode = 'photo' | 'video' | 'audio';

/**
 * Classification of an imported media asset.
 * @remarks Computed during file import based on MIME type and codec probing.
 * @example
 * ```ts
 * const kind: MediaKind = 'video';
 * ```
 */
export type MediaKind = 'photo' | 'video' | 'audio' | 'unsupported';

/**
 * Processing lifecycle status of a media item in the library.
 * @remarks Updated by background workers as proxies, thumbnails, and waveforms complete.
 * @example
 * ```ts
 * if (item.status === 'ready') console.log('Ready for editing');
 * ```
 */
export type MediaStatus =
  | 'ready'
  | 'preparing_proxy'
  | 'decoding'
  | 'unsupported'
  | 'missing'
  | 'error';

/**
 * Kind of timeline track.
 * @remarks Video and overlay tracks composite visually; audio tracks feed the Web Audio mixer.
 * @example
 * ```ts
 * const kind: TrackKind = 'audio';
 * ```
 */
export type TrackKind = 'video' | 'audio' | 'overlay';

/**
 * Kind of clip placed on a timeline track.
 * @remarks Determined from source media or audio detachment.
 * @example
 * ```ts
 * const clipKind: ClipKind = 'video';
 * ```
 */
export type ClipKind = 'video' | 'audio' | 'photo' | 'music';

/**
 * Type of currently selected entity.
 * @remarks Controlled by `selectItems` and `clearSelection`.
 * @example
 * ```ts
 * const selType: SelectionType = 'clip';
 * ```
 */
export type SelectionType = 'none' | 'media' | 'clip' | 'track' | 'overlay' | 'photo';

/**
 * Device performance capability tier (`A` = highest, `C` = constrained).
 * @remarks Governs preview resolution, worker concurrency, and thumbnail density.
 * @example
 * ```ts
 * const tier: Tier = 'B';
 * ```
 */
export type Tier = 'A' | 'B' | 'C';

/**
 * User preference for capability tier selection (`auto` uses detected tier).
 * @remarks Persisted via `setTierOverride`.
 * @example
 * ```ts
 * const override: TierOverride = 'auto';
 * ```
 */
export type TierOverride = 'auto' | Tier;

/**
 * Interactive preview quality mode.
 * @remarks `auto` adapts resolution dynamically to stay inside frame time budgets.
 * @example
 * ```ts
 * const quality: PreviewQuality = 'auto';
 * ```
 */
export type PreviewQuality = 'auto' | 'draft' | 'full';

/**
 * UI theme preference.
 * @remarks `system` follows OS `prefers-color-scheme`.
 * @example
 * ```ts
 * const theme: ThemeSetting = 'dark';
 * ```
 */
export type ThemeSetting = 'system' | 'dark' | 'light';

/**
 * Before/after comparison display mode on the preview stage.
 * @remarks Controlled via `setCompareMode`.
 * @example
 * ```ts
 * const mode: CompareMode = 'split';
 * ```
 */
export type CompareMode = 'off' | 'hold' | 'split';

/**
 * Aspect ratio preset for cropping.
 * @remarks Used by `setCrop`.
 * @example
 * ```ts
 * const ratio: CropAspectRatio = '16:9';
 * ```
 */
export type ProjectAspect = 'auto' | '16:9' | '9:16' | '1:1' | '4:3' | '3:4' | '4:5' | '21:9';
export type CropAspectRatio = 'free' | '1:1' | '4:3' | '16:9' | '9:16' | 'original';

/**
 * Clip edge transition style.
 * @remarks Applied by `setTransition`.
 * @example
 * ```ts
 * const transition: TransitionType = 'dissolve';
 * ```
 */
export type TransitionType =
  | 'none'
  | 'fade'
  | 'dissolve'
  | 'wipe-left'
  | 'wipe-right'
  | 'wipe-up'
  | 'wipe-down'
  | 'slide-left'
  | 'slide-right'
  | 'slide-up'
  | 'slide-down'
  | 'zoom';

/**
 * Adjustable image/video color and detail parameter key.
 * @remarks Updated via `setAdjustment`.
 * @example
 * ```ts
 * const key: AdjustmentKey = 'exposure';
 * ```
 */
export type AdjustmentKey =
  | 'exposure'
  | 'brightness'
  | 'contrast'
  | 'highlights'
  | 'shadows'
  | 'saturation'
  | 'blur'
  | 'sharpen';

/**
 * Color, light, and detail adjustments shared between preview and export engines.
 * @remarks Plain serializable object stored per clip or photo.
 * @example
 * ```ts
 * const adj: Adjustments = { exposure: 10, brightness: 0, contrast: 15, highlights: 0, shadows: 5, saturation: 12, blur: 0, sharpen: 20, presetId: null };
 * ```
 */
export interface Adjustments {
  /** Exposure offset (`-100` to `100`). */
  exposure: number;
  /** Brightness offset (`-100` to `100`). */
  brightness: number;
  /** Contrast offset (`-100` to `100`). */
  contrast: number;
  /** Highlights recovery/boost (`-100` to `100`). */
  highlights: number;
  /** Shadows lift/crush (`-100` to `100`). */
  shadows: number;
  /** Saturation offset (`-100` to `100`). */
  saturation: number;
  /** Gaussian blur radius (`0` to `40`). */
  blur: number;
  /** Unsharp mask amount (`0` to `100`). */
  sharpen: number;
  /** Active preset identifier or `null`. */
  presetId: string | null;
  /** Preset blend intensity (`0..100`, defaults to `100`). */
  presetIntensity?: number;
}

/**
 * Normalized crop rectangle (`0` to `1` relative to source media dimensions).
 * @remarks Used by both preview crop rendering and export cropping.
 * @example
 * ```ts
 * const crop: CropRect = { x: 0.1, y: 0.1, width: 0.8, height: 0.8 };
 * ```
 */
export interface CropRect {
  /** Normalized left edge (`0..1`). */
  x: number;
  /** Normalized top edge (`0..1`). */
  y: number;
  /** Normalized width (`0.05..1`). */
  width: number;
  /** Normalized height (`0.05..1`). */
  height: number;
}

/**
 * Spatial transformation parameters for a photo or clip.
 * @remarks Plain serializable object updated via `setCrop`, `rotateClip`, `flipClip`, and `resizeMedia`.
 * @example
 * ```ts
 * const tx: TransformConfig = { crop: null, cropAspectRatio: 'free', rotateDeg: 90, flipX: false, flipY: false, resizeWidth: null, resizeHeight: null };
 * ```
 */
export interface TransformConfig {
  /** Normalized crop rectangle or `null` when uncropped. */
  crop: CropRect | null;
  /** Active aspect ratio constraint. */
  cropAspectRatio: CropAspectRatio;
  /** Rotation in degrees. */
  rotateDeg: number;
  /** Horizontal mirror flag. */
  flipX: boolean;
  /** Vertical mirror flag. */
  flipY: boolean;
  /** Optional explicit output width. */
  resizeWidth: number | null;
  /** Optional explicit output height. */
  resizeHeight: number | null;
}

/**
 * Edge transition configuration for a timeline clip.
 * @remarks Configured via `setTransition`.
 * @example
 * ```ts
 * const tr: TransitionConfig = { type: 'fade', durationSec: 0.5 };
 * ```
 */
export interface TransitionConfig {
  /** Transition style. */
  type: TransitionType;
  /** Transition duration in seconds (`0..3`). */
  durationSec: number;
}

/**
 * Text or image overlay placed on a photo or timeline.
 * @remarks Managed by `addTextOverlay`, `addImageOverlay`, `updateOverlay`, and `removeOverlay`.
 * @example
 * ```ts
 * // Read from project.overlaysById[id]
 * ```
 */
export interface Overlay {
  /** Unique overlay ID. */
  id: string;
  /** Overlay type (`text` or `image`). */
  kind: 'text' | 'image';
  /** Whether overlay belongs to a single photo or the video timeline. */
  targetKind: 'photo' | 'timeline';
  /** Photo media ID when `targetKind === 'photo'`. */
  targetMediaId: string | null;
  /** Timeline start time in seconds. */
  startSec: number;
  /** Timeline duration in seconds. */
  durationSec: number;
  /** Normalized center X position (`0..1`). */
  x: number;
  /** Normalized center Y position (`0..1`). */
  y: number;
  /** Uniform scale multiplier. */
  scale: number;
  /** Rotation in degrees. */
  rotationDeg: number;
  /** Opacity (`0..1`). */
  opacity: number;
  /** Text content when `kind === 'text'`. */
  text: string | null;
  /** Base font size in reference pixels. */
  fontSize: number | null;
  /** Optional CSS font-family stack. */
  fontFamily?: string | null;
  /** Optional font weight. */
  fontWeight?: 'normal' | 'bold' | number;
  /** Optional horizontal alignment. */
  textAlign?: 'left' | 'center' | 'right';
  /** Foreground CSS color string. */
  color: string | null;
  /** Optional background pill CSS color string. */
  backgroundColor: string | null;
  /** Optional background pill opacity (`0..1`). */
  backgroundOpacity?: number;
  /** Optional outline stroke CSS color string (`none` disables). */
  strokeColor?: string | null;
  /** Optional drop shadow blur in reference pixels. */
  shadowBlur?: number;
  /** Referenced media ID when `kind === 'image'`. */
  imageMediaId: string | null;
}

/**
 * Saved editing configuration for an individual photo in Photo mode.
 * @remarks Preserved per photo when switching in the filmstrip.
 * @example
 * ```ts
 * const cfg = project.photoConfigsByMediaId[mediaId];
 * ```
 */
export interface PhotoEditConfig {
  /** Associated photo media ID. */
  mediaId: string;
  /** Photo color and detail adjustments. */
  adjustments: Adjustments;
  /** Photo crop, rotation, flip, and resize parameters. */
  transform: TransformConfig;
}

/**
 * Single editable clip on a timeline track.
 * @remarks Plain serializable object consumed by both preview and export engines.
 * @example
 * ```ts
 * const clip = project.clipsById[clipId];
 * ```
 */
export interface Clip {
  /** Unique clip ID. */
  id: string;
  /** Parent track ID. */
  trackId: string;
  /** Source media ID in the media library. */
  mediaId: string;
  /** Clip category. */
  kind: ClipKind;
  /** Display name. */
  name: string;
  /** Timeline start position in seconds. */
  startSec: number;
  /** Source media in-trim offset in seconds. */
  trimInSec: number;
  /** Source media out-trim offset in seconds. */
  trimOutSec: number;
  /** Total duration of source media in seconds. */
  sourceDurationSec: number;
  /** Playback speed multiplier (`0.25..4.0`). */
  speed: number;
  /** Audio volume multiplier (`0..2.0`). */
  volume: number;
  /** Clip-level mute flag. */
  muted: boolean;
  /** Audio fade-in duration in seconds. */
  fadeInSec: number;
  /** Audio fade-out duration in seconds. */
  fadeOutSec: number;
  /** Visual opacity (`0..1`). */
  opacity: number;
  /** Clip color and detail adjustments. */
  adjustments: Adjustments;
  /** Clip spatial transform and crop. */
  transform: TransformConfig;
  /** Entry transition configuration. */
  transitionIn: TransitionConfig;
  /** Exit transition configuration. */
  transitionOut: TransitionConfig;
}

/**
 * Timeline track lane containing ordered clip IDs.
 * @remarks Managed by `addTrack`, `removeTrack`, `setTrackFlag`, and `setTrackHeight`.
 * @example
 * ```ts
 * const track = project.tracksById[trackId];
 * ```
 */
export interface Track {
  /** Unique track ID. */
  id: string;
  /** Track media role. */
  kind: TrackKind;
  /** Human-readable track title. */
  name: string;
  /** Whether visual/audio content on this track is rendered. */
  visible: boolean;
  /** Whether track is muted. */
  muted: boolean;
  /** Whether clips on this track are protected from edits. */
  locked: boolean;
  /** Optional audio solo flag. */
  solo?: boolean;
  /** Track height in pixels (`>= 44` for touch). */
  height: number;
  /** IDs of clips residing on this track. */
  clipIds: string[];
}

/**
 * Named timeline marker for snapping and navigation.
 * @remarks Added via `addMarker`.
 * @example
 * ```ts
 * const marker: TimelineMarker = { id: 'm1', timeSec: 4.5, label: 'Beat Drop' };
 * ```
 */
export interface TimelineMarker {
  /** Unique marker ID. */
  id: string;
  /** Timeline timestamp in seconds. */
  timeSec: number;
  /** Marker label. */
  label: string;
}

/**
 * Normalized, serializable project model shared by preview and export engines.
 * @remarks Returned by `useProject()`. Updates only on project/timeline/edit mutations.
 * @example
 * ```ts
 * const project = useProject();
 * console.log(project.name, project.trackOrder.length);
 * ```
 */
export interface Project {
  /** Unique project ID. */
  id: string;
  /** User-editable project title. */
  name: string;
  /** Active editor workspace mode. */
  mode: EditorMode;
  /** Project canvas width in pixels. */
  width: number;
  /** Project canvas height in pixels. */
  height: number;
  /** Canvas aspect ratio mode; 'auto' follows the first clip on the timeline. */
  aspect?: ProjectAspect;
  /** Project timeline frame rate. */
  fps: number;
  /** Computed project timeline duration in seconds. */
  durationSec: number;
  /** Currently open photo media ID in Photo mode. */
  activePhotoMediaId: string | null;
  /** Optional range in-point in seconds. */
  inPointSec: number | null;
  /** Optional range out-point in seconds. */
  outPointSec: number | null;
  /** Ordered list of track IDs from top to bottom. */
  trackOrder: string[];
  /** Normalized map of tracks keyed by ID. */
  tracksById: Record<string, Track>;
  /** Normalized map of clips keyed by ID. */
  clipsById: Record<string, Clip>;
  /** Normalized map of overlays keyed by ID. */
  overlaysById: Record<string, Overlay>;
  /** Per-photo edit settings keyed by media ID. */
  photoConfigsByMediaId: Record<string, PhotoEditConfig>;
  /** Timeline markers. */
  markers: TimelineMarker[];
  /** Creation epoch timestamp (ms). */
  createdAt: number;
  /** Last modification epoch timestamp (ms). */
  updatedAt: number;
  /** Whether unsaved edits exist since last save. */
  dirty: boolean;
  /** Epoch timestamp (ms) of last local IndexedDB save, or `null`. */
  lastSavedAt: number | null;
}

/**
 * Imported local media item metadata and derived preview status.
 * @remarks Original binary blobs stay inside IndexedDB/engine cache and are never exposed to the UI.
 * @example
 * ```ts
 * const { items } = useMediaLibrary();
 * ```
 */
export interface MediaItem {
  /** Unique media ID. */
  id: string;
  /** Original filename. */
  name: string;
  /** Media classification. */
  kind: MediaKind;
  /** Detected MIME type. */
  mimeType: string;
  /** File byte size. */
  sizeBytes: number;
  /** Content checksum used for local relinking. */
  checksum: string;
  /** Natural pixel width when visual, else `null`. */
  width: number | null;
  /** Natural pixel height when visual, else `null`. */
  height: number | null;
  /** Duration in seconds for time-based media, else `null`. */
  durationSec: number | null;
  /** Nominal frames per second for video, else `null`. */
  fps: number | null;
  /** Whether an audio stream exists. */
  hasAudio: boolean;
  /** Proxy/decoding status. */
  status: MediaStatus;
  /** Import/proxy generation progress (`0..100`). */
  progress: number;
  /** Generated thumbnail data URL. */
  thumbnailDataUrl: string | null;
  /** Timeline strip frame data URLs. */
  thumbnailStripUrls: string[];
  /** Normalized audio amplitude peaks (`0..1`) for waveform visualization. */
  waveformPeaks: number[] | null;
  /** End-user explanation when `status === 'unsupported'` or `'missing'`. */
  unsupportedReason: string | null;
  /** Actionable alternatives when format is unsupported. */
  suggestedAlternatives: string[];
  /** Import timestamp (ms). */
  importedAt: number;
}

/**
 * Output encoding parameters for export.
 * @remarks Updated via `setExportConfig`.
 * @example
 * ```ts
 * dispatch({ id: 'setExportConfig', args: { config: { format: 'mp4', width: 1280, height: 720 } } });
 * ```
 */
export interface ExportConfig {
  /** Output container/image format. */
  format: 'mp4' | 'webm' | 'png' | 'jpg' | 'webp' | 'wav' | 'mp3' | 'aac';
  /** Target output width in pixels. */
  width: number;
  /** Target output height in pixels. */
  height: number;
  /** Target frame rate for video export. */
  fps: number;
  /** Quality percentage (`1..100`). */
  quality: number;
  /** Video bitrate in kbps. */
  videoBitrateKbps: number;
  /** Audio bitrate in kbps. */
  audioBitrateKbps: number;
  /** Base output filename without extension. */
  filename: string;
  /** Save intermediate state for mobile suspension resilience. */
  resumeSafe: boolean;
  /** Export active photo at its natural transformed dimensions. */
  useOriginalSize?: boolean;
  /** Export timeline span (`project`, `inOut`, or `selection`). */
  range?: 'project' | 'inOut' | 'selection';
}

/**
 * Metadata describing a completed export output stored in the engine.
 * @remarks Previewed via `attachExportPreview()` without exposing raw Blob URLs to UI code.
 * @example
 * ```ts
 * const { resultFile } = useExport();
 * ```
 */
export interface ExportResultFile {
  /** Originating export job ID. */
  jobId: string;
  /** Output filename with extension. */
  filename: string;
  /** Output MIME type. */
  mimeType: string;
  /** Output size in bytes. */
  sizeBytes: number;
  /** Output duration in seconds, or `null` for photos. */
  durationSec: number | null;
  /** Output pixel width, or `null` for audio. */
  width: number | null;
  /** Output pixel height, or `null` for audio. */
  height: number | null;
  /** Creation timestamp (ms). */
  createdAt: number;
  /** Whether the engine reopened and verified the exported media file. */
  verifiedPlayable: boolean;
}

/**
 * Active or historical export job record.
 * @remarks Exposed via `useExport()`.
 * @example
 * ```ts
 * const { job } = useExport();
 * ```
 */
export interface ExportJob {
  /** Unique job ID. */
  id: string;
  /** Job execution state. */
  status: 'idle' | 'running' | 'completed' | 'cancelled' | 'failed';
  /** Progress percentage (`0..100`). */
  progress: number;
  /** Current processing step description. */
  stepName: string;
  /** Estimated seconds remaining, or `null`. */
  estimatedRemainingSec: number | null;
  /** User-facing failure reason when `status === 'failed'`. */
  errorMessage: string | null;
  /** Step name where failure occurred. */
  failingStep: string | null;
  /** Start timestamp (ms). */
  startedAt: number | null;
  /** Completion timestamp (ms). */
  completedAt: number | null;
  /** Snapshot of export configuration used for this job. */
  config: ExportConfig;
  /** Verified result metadata once completed. */
  resultFile: ExportResultFile | null;
}

/**
 * Axis-aligned rectangle in stage container CSS pixel coordinates.
 * @remarks Used by `StageGeometry` for drawing crop and overlay handles.
 * @example
 * ```ts
 * const rect: StageRect = { x: 40, y: 20, width: 320, height: 180 };
 * ```
 */
export interface StageRect {
  /** Left coordinate in container pixels. */
  x: number;
  /** Top coordinate in container pixels. */
  y: number;
  /** Rectangle width in container pixels. */
  width: number;
  /** Rectangle height in container pixels. */
  height: number;
}

/**
 * Computed container-space bounding box for an interactive stage overlay.
 * @remarks Read from `StageGeometry.overlayBoxes`.
 * @example
 * ```ts
 * const box = geometry.overlayBoxes[0];
 * ```
 */
export interface OverlayBoxGeometry {
  /** Referenced overlay ID. */
  overlayId: string;
  /** Overlay type. */
  kind: 'text' | 'image';
  /** Bounding box in container pixel coordinates. */
  rect: StageRect;
  /** Overlay rotation in degrees. */
  rotationDeg: number;
  /** Whether the overlay is currently selected. */
  selected: boolean;
}

/**
 * Container-pixel geometry of the engine-managed preview stage.
 * @remarks Updated when container resizes, zoom/pan changes, or crop/overlays change.
 * @example
 * ```ts
 * const geom = useStageGeometry();
 * ```
 */
export interface StageGeometry {
  /** Container width in CSS pixels. */
  containerWidth: number;
  /** Container height in CSS pixels. */
  containerHeight: number;
  /** Displayed media bounds inside container. */
  mediaRect: StageRect;
  /** Active crop rectangle in container coordinates, or `null`. */
  cropRect: StageRect | null;
  /** Active overlay handle rectangles. */
  overlayBoxes: OverlayBoxGeometry[];
  /** Current stage zoom setting. */
  zoom: number | 'fit' | 'fill';
  /** Effective scale factor applied to source dimensions. */
  effectiveZoom: number;
  /** Horizontal pan offset in CSS pixels. */
  panX: number;
  /** Vertical pan offset in CSS pixels. */
  panY: number;
  /** Before/after comparison mode. */
  compareMode: CompareMode;
  /** Split divider ratio (`0.05..0.95`). */
  compareSplitPosition: number;
  /** Safe-area guide overlay visibility. */
  safeAreaGuides: boolean;
  /** Rule-of-thirds guide overlay visibility. */
  ruleOfThirdsGuides: boolean;
}

/**
 * Capability warning or informational notice surfaced once to the user.
 * @remarks Dismissible via `dismissCapabilityNotice`.
 * @example
 * ```ts
 * const { notes } = useCapabilities();
 * ```
 */
export interface CapabilityNotice {
  /** Stable notice identifier. */
  id: string;
  /** Notice severity. */
  severity: 'info' | 'warning';
  /** Plain-language explanation for the user. */
  message: string;
}

/**
 * Browser/device capability summary and assigned tier.
 * @remarks Returned by `useCapabilities()`. Updates at startup or when tier override changes.
 * @example
 * ```ts
 * const caps = useCapabilities();
 * ```
 */
export interface CapabilitiesSnapshot {
  /** Hardware-detected tier. */
  tier: Tier;
  /** Active tier accounting for `tierOverride`. */
  effectiveTier: Tier;
  /** Whether WebCodecs encode or decode is supported. */
  webCodecs: boolean;
  /** Whether WebCodecs `VideoEncoder` is usable. */
  webCodecsVideoEncode: boolean;
  /** Whether WebCodecs `VideoDecoder` is usable. */
  webCodecsVideoDecode: boolean;
  /** Whether `crossOriginIsolated` headers are active. */
  crossOriginIsolated: boolean;
  /** Whether `SharedArrayBuffer` multi-threading is enabled. */
  sharedArrayBuffer: boolean;
  /** Whether FFmpeg runs in single-threaded fallback mode. */
  singleThreadedFfmpeg: boolean;
  /** Worker pool concurrency cap (`1..4`). */
  maxWorkers: number;
  /** Logical CPU cores reported by browser. */
  hardwareConcurrency: number;
  /** Approximate device RAM in GB, or `null`. */
  deviceMemoryGb: number | null;
  /** Whether Screen Wake Lock API is available. */
  wakeLockSupported: boolean;
  /** Whether Battery Status API is available. */
  batteryStatusAvailable: boolean;
  /** Whether running on iOS Safari with lower canvas memory bounds. */
  isIosSafari: boolean;
  /** Max safe canvas side length in pixels. */
  maxCanvasDimension: number;
  /** Codec capabilities supported for video playback. */
  supportedVideoCodecs: string[];
  /** Codec capabilities supported for audio playback. */
  supportedAudioCodecs: string[];
  /** Active notices not yet dismissed. */
  notes: CapabilityNotice[];
  /** IDs of notices dismissed by the user. */
  dismissedNoticeIds: string[];
}

/**
 * Current UI selection state.
 * @remarks Returned by `useSelection()`.
 * @example
 * ```ts
 * const { selectedIds, itemType } = useSelection();
 * ```
 */
export interface SelectionState {
  /** IDs of all selected items. */
  selectedIds: string[];
  /** Type of selected items. */
  itemType: SelectionType;
  /** Primary selected ID, or `null`. */
  primaryId: string | null;
}

/**
 * Media library view state and derived item list.
 * @remarks Returned by `useMediaLibrary()`.
 * @example
 * ```ts
 * const lib = useMediaLibrary();
 * ```
 */
export interface MediaLibraryState {
  /** All imported media items (unfiltered). */
  items: MediaItem[];
  /** Items filtered and sorted according to search/filter/sort settings. */
  filteredItems: MediaItem[];
  /** IDs of media items referenced by opened project that are missing locally. */
  missingMediaIds: string[];
  /** Total local IndexedDB storage bytes (originals + derived caches). */
  totalStorageBytes: number;
  /** Bytes used by derived thumbnails/proxies/waveforms (safe to clear). */
  derivedCacheBytes: number;
  /** Active search text query. */
  search: string;
  /** Active media kind filter. */
  filter: 'all' | 'photo' | 'video' | 'audio';
  /** Active sort field. */
  sortBy: 'name' | 'dateImported' | 'duration';
  /** Active sort direction. */
  sortDirection: 'asc' | 'desc';
}

/**
 * Undo/redo stack summary.
 * @remarks Returned by `useHistory()`.
 * @example
 * ```ts
 * const { canUndo, undoLabel } = useHistory();
 * ```
 */
export interface HistoryState {
  /** True when at least one undo entry exists. */
  canUndo: boolean;
  /** True when at least one redo entry exists. */
  canRedo: boolean;
  /** Human label for next undo action, e.g. `"Trim clip"`. */
  undoLabel: string | null;
  /** Human label for next redo action. */
  redoLabel: string | null;
  /** Number of entries in undo stack. */
  undoCount: number;
  /** Number of entries in redo stack. */
  redoCount: number;
}

/**
 * User settings state.
 * @remarks Returned by `useSettings()`.
 * @example
 * ```ts
 * const { theme, previewQuality } = useSettings();
 * ```
 */
export interface SettingsState {
  /** Theme preference (`system`, `dark`, `light`). */
  theme: ThemeSetting;
  /** Concrete resolved theme (`dark` or `light`). */
  resolvedTheme: 'dark' | 'light';
  /** Preview quality setting. */
  previewQuality: PreviewQuality;
  /** Capability tier override. */
  tierOverride: TierOverride;
  /** Timeline snapping toggle. */
  snapping: boolean;
  /** Timeline ripple edit toggle. */
  rippleMode: boolean;
  /** Timeline horizontal zoom factor in pixels per second. */
  timelinePixelsPerSecond: number;
  /** Safe-area guide overlay state. */
  showSafeAreaGuides: boolean;
  /** Rule-of-thirds guide overlay state. */
  showRuleOfThirdsGuides: boolean;
  /** Loop playback back to start at project end. */
  loopPlayback?: boolean;
  /** Auto-scroll desktop timeline to follow playhead. */
  followPlayhead?: boolean;
  /** Stage preview audio mute toggle. */
  stageMuted?: boolean;
  /** Stage preview master volume (`0..1`). */
  stageVolume?: number;
  /** Periodic local autosave toggle. */
  autosaveEnabled?: boolean;
  /** Autosave cadence in seconds. */
  autosaveIntervalSec?: number;
  /** User reduced-motion UI override. */
  reduceMotion?: boolean;
  /** Default export preset ID (`1080p`, `reels`, `square`, `original`). */
  defaultExportPreset?: string;
  /** UI locale code placeholder (`en`). */
  language?: string;
}

/**
 * Background worker processing and memory pressure status.
 * @remarks Returned by `useProcessing()`.
 * @example
 * ```ts
 * const { memoryWarning, qualitySteppedDown } = useProcessing();
 * ```
 */
export interface ProcessingState {
  /** Currently running background tasks (imports, proxies, extractions). */
  activeJobs: Array<{ id: string; label: string; progress: number }>;
  /** Average progress across active jobs (`0..100`). */
  overallProgress: number;
  /** Estimated in-memory cache consumption in bytes. */
  memoryUsedBytes: number;
  /** Tier memory budget ceiling in bytes. */
  memoryBudgetBytes: number;
  /** True when memory usage exceeds 80% of budget. */
  memoryWarning: boolean;
  /** True when Auto preview quality stepped down resolution to meet frame budget. */
  qualitySteppedDown: boolean;
  /** Current preview canvas resolution scale (`0.5..1`). */
  currentEffectivePreviewScale: number;
  /** True while Screen Wake Lock is held during export. */
  wakeLockActive: boolean;
  /** True when background work is paused because page is hidden. */
  pausedForVisibility: boolean;
}

/**
 * Export configuration, active job, limitations, and history state.
 * @remarks Returned by `useExport()`.
 * @example
 * ```ts
 * const { config, limitations, job, resultFile, history } = useExport();
 * ```
 */
export interface ExportState {
  /** Active export settings. */
  config: ExportConfig;
  /** Honest user-facing limitations for current config and browser. */
  limitations: string[];
  /** Estimated output file size in bytes. */
  estimatedSizeBytes: number;
  /** Whether to show mobile battery/screen-on advisory. */
  mobileBatteryWarning: boolean;
  /** Active or latest export job, or `null`. */
  job: ExportJob | null;
  /** Shortcut to `job?.resultFile ?? null`. */
  resultFile: ExportResultFile | null;
  /** Recent completed/failed export history. */
  history: ExportJob[];
}

/**
 * High-frequency playback clock state.
 * @remarks Returned by `usePlayhead()` or delivered via `subscribePlayhead()`. Updates every frame while playing.
 * @example
 * ```ts
 * const { currentTimeSec, isPlaying } = usePlayhead();
 * ```
 */
export interface PlayheadState {
  /** Current timeline position in seconds. */
  currentTimeSec: number;
  /** Whether playback is running. */
  isPlaying: boolean;
  /** Current playback speed multiplier (negative for reverse J/K/L). */
  playbackRate: number;
}

/**
 * High-frequency timeline scrubbing state.
 * @remarks Returned by `useScrubState()` or `subscribeScrub()`. Updates on pointer drag.
 * @example
 * ```ts
 * const { isScrubbing, scrubTimeSec } = useScrubState();
 * ```
 */
export interface ScrubState {
  /** True while user is actively dragging playhead/ruler. */
  isScrubbing: boolean;
  /** Current scrub target position in seconds. */
  scrubTimeSec: number;
}

/**
 * Preview stage health, decoding status, and measured frame-time telemetry.
 * @remarks Returned by `usePreviewStatus()`.
 * @example
 * ```ts
 * const { status, p50FrameTimeMs, p95FrameTimeMs } = usePreviewStatus();
 * ```
 */
export interface PreviewStatusState {
  /** Stage state (`empty`, `loading`, `ready`, `unsupported`, `error`). */
  status: 'empty' | 'loading' | 'ready' | 'unsupported' | 'error';
  /** Current loading/status label. */
  stepName: string;
  /** Determinate loading progress (`0..100`). */
  progress: number;
  /** Error message when `status === 'error'`. */
  errorMessage: string | null;
  /** Reason text when `status === 'unsupported'`. */
  unsupportedReason: string | null;
  /** Suggested alternative formats when unsupported. */
  suggestedAlternatives: string[];
  /** Whether adaptive quality stepped down. */
  qualitySteppedDown: boolean;
  /** Current preview scale (`0.5..1`). */
  effectivePreviewScale: number;
  /** Duration of most recent preview frame draw (ms). */
  lastFrameTimeMs: number;
  /** Median frame draw time over recent frames (ms). */
  p50FrameTimeMs: number;
  /** 95th percentile frame draw time over recent frames (ms). */
  p95FrameTimeMs: number;
}

/**
 * Command availability check outcome.
 * @remarks Returned by `can(commandId, args?)` and embedded in `useToolsForMode()`.
 * @example
 * ```ts
 * const status = can('undo');
 * if (!status.enabled) console.log(status.reason);
 * ```
 */
export interface CanResult {
  /** Whether the command can currently run. */
  enabled: boolean;
  /** End-user explanation when `enabled === false`. */
  reason?: string;
}

/**
 * Uniform result returned by `dispatch(command)`.
 * @remarks Never throws; errors include a code and human-readable message.
 * @example
 * ```ts
 * const res = await dispatch({ id: 'play' });
 * if (!res.ok) alert(res.message);
 * ```
 */
export type Result<T = unknown> =
  | { ok: true; data?: T; message?: string }
  | { ok: false; code: string; message: string };

/**
 * Summary entry for a locally saved project in IndexedDB.
 * @remarks Returned by `useSavedProjects()`.
 * @example
 * ```ts
 * const projects = useSavedProjects();
 * ```
 */
export interface SavedProjectSummary {
  /** Project ID. */
  id: string;
  /** Project name. */
  name: string;
  /** Last saved timestamp (ms). */
  updatedAt: number;
  /** Primary workspace mode when saved. */
  mode?: EditorMode;
  /** Timeline duration in seconds when saved. */
  durationSec?: number;
  /** Estimated local storage footprint in bytes for this saved project. */
  sizeBytes?: number;
  /** Optional thumbnail preview data URL for cards. */
  thumbnailDataUrl?: string | null;
}

/**
 * Filter preset metadata entry.
 * @remarks Use `FILTER_PRESETS_INFO` to render preset pickers.
 * @example
 * ```ts
 * FILTER_PRESETS_INFO.forEach((p) => console.log(p.id, p.label));
 * ```
 */
export interface FilterPresetInfo {
  /** Preset ID passed to `applyPreset`. */
  id: string;
  /** Human-readable preset name. */
  label: string;
}

/**
 * Options passed to `attachPreview()`.
 * @remarks Optional hints for mounting the preview stage.
 * @example
 * ```ts
 * const detach = attachPreview(el, { mode: 'video' });
 * ```
 */
export interface AttachPreviewOptions {
  /** Optional editor mode context. */
  mode?: EditorMode;
  /** Whether the UI currently has interactive crop overlay active (shows full uncropped source). */
  cropMode?: boolean;
}

/**
 * Named fixture scenario identifiers activated via `?fixture=<scenario>`.
 * @remarks Allows building and testing all UI states without running the real engine.
 * @example
 * ```ts
 * // Visit ?fixture=loaded-video-large
 * ```
 */
export type FixtureScenarioName =
  | 'empty'
  | 'loaded-photo'
  | 'loaded-video-small'
  | 'loaded-video-large'
  | 'audio-with-waveform'
  | 'exporting'
  | 'export-failed'
  | 'export-done'
  | 'unsupported-format'
  | 'low-memory'
  | 'ios-safari-single-thread';
