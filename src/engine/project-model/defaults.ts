import type {
  Adjustments,
  EditorMode,
  ExportConfig,
  Project,
  Track,
  TransformConfig,
} from './types';

export function createDefaultAdjustments(): Adjustments {
  return {
    exposure: 0,
    brightness: 0,
    contrast: 0,
    highlights: 0,
    shadows: 0,
    saturation: 0,
    blur: 0,
    sharpen: 0,
    presetId: null,
    presetIntensity: 100,
  };
}

export function createDefaultTransform(): TransformConfig {
  return {
    crop: null,
    cropAspectRatio: 'free',
    rotateDeg: 0,
    flipX: false,
    flipY: false,
    resizeWidth: null,
    resizeHeight: null,
  };
}

export function createDefaultExportConfig(mode: EditorMode = 'video'): ExportConfig {
  if (mode === 'photo') {
    return {
      format: 'png',
      width: 1920,
      height: 1080,
      fps: 30,
      quality: 92,
      videoBitrateKbps: 6000,
      audioBitrateKbps: 192,
      filename: 'frame-photo-export',
      resumeSafe: true,
      useOriginalSize: true,
      range: 'project',
    };
  }
  if (mode === 'audio') {
    return {
      format: 'wav',
      width: 1920,
      height: 1080,
      fps: 30,
      quality: 90,
      videoBitrateKbps: 0,
      audioBitrateKbps: 192,
      filename: 'frame-audio-export',
      resumeSafe: true,
      useOriginalSize: false,
      range: 'project',
    };
  }
  return {
    format: 'mp4',
    width: 1280,
    height: 720,
    fps: 30,
    quality: 85,
    videoBitrateKbps: 5000,
    audioBitrateKbps: 192,
    filename: 'frame-video-export',
    resumeSafe: true,
    useOriginalSize: false,
    range: 'project',
  };
}

export function createDefaultTracks(): {
  trackOrder: string[];
  tracksById: Record<string, Track>;
} {
  const v1: Track = {
    id: 'track-v1',
    kind: 'video',
    name: 'Video 1',
    visible: true,
    muted: false,
    locked: false,
    height: 64,
    clipIds: [],
  };
  const a1: Track = {
    id: 'track-a1',
    kind: 'audio',
    name: 'Audio 1',
    visible: true,
    muted: false,
    locked: false,
    height: 52,
    clipIds: [],
  };
  return {
    trackOrder: [v1.id, a1.id],
    tracksById: {
      [v1.id]: v1,
      [a1.id]: a1,
    },
  };
}

export function createEmptyProject(options?: {
  id?: string;
  name?: string;
  mode?: EditorMode;
  width?: number;
  height?: number;
  fps?: number;
}): Project {
  const now = Date.now();
  const { trackOrder, tracksById } = createDefaultTracks();
  return {
    id: options?.id ?? `proj-${now}-${Math.random().toString(36).slice(2, 7)}`,
    name: options?.name ?? 'Untitled Project',
    mode: options?.mode ?? 'video',
    width: options?.width ?? 1920,
    height: options?.height ?? 1080,
    fps: options?.fps ?? 30,
    durationSec: 10,
    activePhotoMediaId: null,
    inPointSec: null,
    outPointSec: null,
    trackOrder,
    tracksById,
    clipsById: {},
    overlaysById: {},
    photoConfigsByMediaId: {},
    markers: [],
    createdAt: now,
    updatedAt: now,
    dirty: false,
    lastSavedAt: null,
  };
}
