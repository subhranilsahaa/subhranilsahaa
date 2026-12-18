export type EditorMode = 'photo' | 'video' | 'audio';
export type MediaKind = 'photo' | 'video' | 'audio' | 'unsupported';
export type MediaStatus =
  | 'ready'
  | 'preparing_proxy'
  | 'decoding'
  | 'unsupported'
  | 'missing'
  | 'error';

export type TrackKind = 'video' | 'audio' | 'overlay';
export type ClipKind = 'video' | 'audio' | 'photo' | 'music';
export type SelectionType = 'none' | 'media' | 'clip' | 'track' | 'overlay' | 'photo';

export type Tier = 'A' | 'B' | 'C';
export type TierOverride = 'auto' | Tier;
export type PreviewQuality = 'auto' | 'draft' | 'full';
export type ThemeSetting = 'system' | 'dark' | 'light';
export type CompareMode = 'off' | 'hold' | 'split';
export type ProjectAspect = 'auto' | '16:9' | '9:16' | '1:1' | '4:3' | '3:4' | '4:5' | '21:9';
export type CropAspectRatio = 'free' | '1:1' | '4:3' | '16:9' | '9:16' | 'original';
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

export type AdjustmentKey =
  | 'exposure'
  | 'brightness'
  | 'contrast'
  | 'highlights'
  | 'shadows'
  | 'saturation'
  | 'blur'
  | 'sharpen';

export interface Adjustments {
  exposure: number;
  brightness: number;
  contrast: number;
  highlights: number;
  shadows: number;
  saturation: number;
  blur: number;
  sharpen: number;
  presetId: string | null;
  presetIntensity?: number;
}

export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TransformConfig {
  crop: CropRect | null;
  cropAspectRatio: CropAspectRatio;
  rotateDeg: number;
  flipX: boolean;
  flipY: boolean;
  resizeWidth: number | null;
  resizeHeight: number | null;
}

export interface TransitionConfig {
  type: TransitionType;
  durationSec: number;
}

export interface Overlay {
  id: string;
  kind: 'text' | 'image';
  targetKind: 'photo' | 'timeline';
  targetMediaId: string | null;
  startSec: number;
  durationSec: number;
  x: number;
  y: number;
  scale: number;
  rotationDeg: number;
  opacity: number;
  text: string | null;
  fontSize: number | null;
  fontFamily?: string | null;
  fontWeight?: 'normal' | 'bold' | number;
  textAlign?: 'left' | 'center' | 'right';
  color: string | null;
  backgroundColor: string | null;
  backgroundOpacity?: number;
  strokeColor?: string | null;
  shadowBlur?: number;
  imageMediaId: string | null;
}

export interface PhotoEditConfig {
  mediaId: string;
  adjustments: Adjustments;
  transform: TransformConfig;
}

export interface Clip {
  id: string;
  trackId: string;
  mediaId: string;
  kind: ClipKind;
  name: string;
  startSec: number;
  trimInSec: number;
  trimOutSec: number;
  sourceDurationSec: number;
  speed: number;
  volume: number;
  muted: boolean;
  fadeInSec: number;
  fadeOutSec: number;
  opacity: number;
  adjustments: Adjustments;
  transform: TransformConfig;
  transitionIn: TransitionConfig;
  transitionOut: TransitionConfig;
}

export interface Track {
  id: string;
  kind: TrackKind;
  name: string;
  visible: boolean;
  muted: boolean;
  locked: boolean;
  solo?: boolean;
  height: number;
  clipIds: string[];
}

export interface TimelineMarker {
  id: string;
  timeSec: number;
  label: string;
}

export interface Project {
  id: string;
  name: string;
  mode: EditorMode;
  width: number;
  height: number;
  /** Canvas aspect ratio mode; 'auto' follows the first clip on the timeline. */
  aspect?: ProjectAspect;
  fps: number;
  durationSec: number;
  activePhotoMediaId: string | null;
  inPointSec: number | null;
  outPointSec: number | null;
  trackOrder: string[];
  tracksById: Record<string, Track>;
  clipsById: Record<string, Clip>;
  overlaysById: Record<string, Overlay>;
  photoConfigsByMediaId: Record<string, PhotoEditConfig>;
  markers: TimelineMarker[];
  createdAt: number;
  updatedAt: number;
  dirty: boolean;
  lastSavedAt: number | null;
}

export interface MediaItem {
  id: string;
  name: string;
  kind: MediaKind;
  mimeType: string;
  sizeBytes: number;
  checksum: string;
  width: number | null;
  height: number | null;
  durationSec: number | null;
  fps: number | null;
  hasAudio: boolean;
  status: MediaStatus;
  progress: number;
  thumbnailDataUrl: string | null;
  thumbnailStripUrls: string[];
  waveformPeaks: number[] | null;
  unsupportedReason: string | null;
  suggestedAlternatives: string[];
  importedAt: number;
}

export interface ExportConfig {
  format: 'mp4' | 'webm' | 'png' | 'jpg' | 'webp' | 'wav' | 'mp3' | 'aac';
  width: number;
  height: number;
  fps: number;
  quality: number;
  videoBitrateKbps: number;
  audioBitrateKbps: number;
  filename: string;
  resumeSafe: boolean;
  useOriginalSize?: boolean;
  range?: 'project' | 'inOut' | 'selection';
}

export interface ExportResultFile {
  jobId: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  durationSec: number | null;
  width: number | null;
  height: number | null;
  createdAt: number;
  verifiedPlayable: boolean;
}

export interface ExportJob {
  id: string;
  status: 'idle' | 'running' | 'completed' | 'cancelled' | 'failed';
  progress: number;
  stepName: string;
  estimatedRemainingSec: number | null;
  errorMessage: string | null;
  failingStep: string | null;
  startedAt: number | null;
  completedAt: number | null;
  config: ExportConfig;
  resultFile: ExportResultFile | null;
}

export interface StageRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface OverlayBoxGeometry {
  overlayId: string;
  kind: 'text' | 'image';
  rect: StageRect;
  rotationDeg: number;
  selected: boolean;
}

export interface StageGeometry {
  containerWidth: number;
  containerHeight: number;
  mediaRect: StageRect;
  cropRect: StageRect | null;
  overlayBoxes: OverlayBoxGeometry[];
  zoom: number | 'fit' | 'fill';
  effectiveZoom: number;
  panX: number;
  panY: number;
  compareMode: CompareMode;
  compareSplitPosition: number;
  safeAreaGuides: boolean;
  ruleOfThirdsGuides: boolean;
}
