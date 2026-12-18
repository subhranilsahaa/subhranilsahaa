import type {
  Adjustments,
  CapabilitiesSnapshot,
  Clip,
  ExportConfig,
  ExportJob,
  ExportState,
  FixtureScenarioName,
  MediaItem,
  Overlay,
  PreviewStatusState,
  ProcessingState,
  Project,
  SavedProjectSummary,
  SelectionState,
  SettingsState,
  Track,
  TransformConfig,
} from '../types';

export interface FixtureScenarioMeta {
  name: FixtureScenarioName;
  description: string;
}

/**
 * List of all named `?fixture=` scenarios supported for engine-free UI development and screenshots.
 * @remarks Pass `?fixture=<name>` in the URL query string to launch any scenario.
 * @example
 * ```ts
 * FIXTURE_SCENARIOS.forEach((s) => console.log(s.name, s.description));
 * ```
 */
export const FIXTURE_SCENARIOS: FixtureScenarioMeta[] = [
  { name: 'empty', description: 'Fresh empty project with zero media items and empty timeline.' },
  { name: 'loaded-photo', description: 'Photo mode with 2 photos, active color adjustments, crop rect, and text overlay.' },
  { name: 'loaded-video-small', description: 'Video mode with 3 clips across video and audio tracks.' },
  { name: 'loaded-video-large', description: 'Stress scenario with 20 clips distributed across 5 video/audio/overlay tracks.' },
  { name: 'audio-with-waveform', description: 'Audio mode with 2 music/voice tracks and generated waveform peak arrays.' },
  { name: 'exporting', description: 'Active mid-progress video export (48%) with wake lock and background indicator.' },
  { name: 'export-failed', description: 'Failed export state naming the failing step and offering lower-resolution retry.' },
  { name: 'export-done', description: 'Completed verified export ready for inline preview, download, and export history.' },
  { name: 'unsupported-format', description: 'Media library and preview stage showing an unsupported HEIC/AVI codec error and alternatives.' },
  { name: 'low-memory', description: 'Low-memory warning active (86% budget) with adaptive preview quality stepped down.' },
  { name: 'ios-safari-single-thread', description: 'Tier B/C iOS Safari simulation: single-threaded FFmpeg, no Wake Lock, 4096px canvas cap.' },
];

export function makeFixtureThumbDataUrl(title: string, c1: string, c2: string): string {
  const safe = title.replace(/[<>&"']/g, '').slice(0, 18);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90" viewBox="0 0 160 90"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/></linearGradient></defs><rect width="160" height="90" fill="url(#g)"/><rect x="6" y="6" width="148" height="78" fill="none" stroke="rgba(255,255,255,0.4)"/><text x="80" y="50" fill="#fff" font-family="sans-serif" font-size="11" font-weight="600" text-anchor="middle">${safe}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export function makeFixtureWaveformPeaks(seed = 1, count = 160): number[] {
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const v = 0.18 + 0.72 * Math.abs(Math.sin((i + seed * 7) * 0.23) * Math.cos(i * 0.09 + seed));
    out.push(Number(v.toFixed(3)));
  }
  return out;
}

export function makeFixtureWaveformThumb(peaks: number[]): string {
  const w = 160;
  const h = 48;
  const step = w / Math.max(1, peaks.length);
  const bars = peaks
    .map((p, idx) => {
      const bh = Math.max(2, Math.round(p * (h - 8)));
      return `<rect x="${(idx * step).toFixed(1)}" y="${Math.round((h - bh) / 2)}" width="${Math.max(1, step * 0.7).toFixed(1)}" height="${bh}" fill="#60a5fa"/>`;
    })
    .join('');
  return `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#111827"/>${bars}</svg>`)}`;
}

export function defaultAdj(patch?: Partial<Adjustments>): Adjustments {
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
    ...patch,
  };
}

export function defaultTx(patch?: Partial<TransformConfig>): TransformConfig {
  return {
    crop: null,
    cropAspectRatio: 'free',
    rotateDeg: 0,
    flipX: false,
    flipY: false,
    resizeWidth: null,
    resizeHeight: null,
    ...patch,
  };
}

export function defaultExportCfg(mode: 'photo' | 'video' | 'audio' = 'video'): ExportConfig {
  if (mode === 'photo') {
    return {
      format: 'png',
      width: 1920,
      height: 1080,
      fps: 30,
      quality: 92,
      videoBitrateKbps: 0,
      audioBitrateKbps: 192,
      filename: 'photo-edit',
      resumeSafe: true,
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
      filename: 'audio-mix',
      resumeSafe: true,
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
    filename: 'video-project',
    resumeSafe: true,
  };
}

export interface FixtureSeedState {
  project: Project;
  mediaItems: MediaItem[];
  selection: SelectionState;
  capabilities: CapabilitiesSnapshot;
  settings: SettingsState;
  processing: ProcessingState;
  exportState: ExportState;
  previewStatus: PreviewStatusState;
  savedProjects: SavedProjectSummary[];
}

export function buildScenarioSeed(scenario: FixtureScenarioName): FixtureSeedState {
  const now = 1765980000000;
  const baseTracks: Record<string, Track> = {
    'track-v1': { id: 'track-v1', kind: 'video', name: 'Video 1', visible: true, muted: false, locked: false, height: 64, clipIds: [] },
    'track-a1': { id: 'track-a1', kind: 'audio', name: 'Audio 1', visible: true, muted: false, locked: false, height: 52, clipIds: [] },
  };

  const baseCaps: CapabilitiesSnapshot = {
    tier: 'A',
    effectiveTier: 'A',
    webCodecs: true,
    webCodecsVideoEncode: true,
    webCodecsVideoDecode: true,
    crossOriginIsolated: true,
    sharedArrayBuffer: true,
    singleThreadedFfmpeg: false,
    maxWorkers: 4,
    hardwareConcurrency: 8,
    deviceMemoryGb: 8,
    wakeLockSupported: true,
    batteryStatusAvailable: true,
    isIosSafari: false,
    maxCanvasDimension: 8192,
    supportedVideoCodecs: ['H.264/MP4', 'VP9/WebM', 'VP8/WebM'],
    supportedAudioCodecs: ['WAV/PCM', 'MP3', 'AAC', 'Opus/OGG'],
    notes: [],
    dismissedNoticeIds: [],
  };

  const baseSettings: SettingsState = {
    theme: 'dark',
    resolvedTheme: 'dark',
    previewQuality: 'auto',
    tierOverride: 'auto',
    snapping: true,
    rippleMode: false,
    timelinePixelsPerSecond: 60,
    showSafeAreaGuides: false,
    showRuleOfThirdsGuides: false,
  };

  const baseProcessing: ProcessingState = {
    activeJobs: [],
    overallProgress: 0,
    memoryUsedBytes: 24 * 1024 * 1024,
    memoryBudgetBytes: 512 * 1024 * 1024,
    memoryWarning: false,
    qualitySteppedDown: false,
    currentEffectivePreviewScale: 1,
    wakeLockActive: false,
    pausedForVisibility: false,
  };

  const baseProject: Project = {
    id: `fx-${scenario}`,
    name: `Fixture: ${scenario}`,
    mode: 'video',
    width: 1920,
    height: 1080,
    fps: 30,
    durationSec: 10,
    activePhotoMediaId: null,
    inPointSec: null,
    outPointSec: null,
    trackOrder: ['track-v1', 'track-a1'],
    tracksById: baseTracks,
    clipsById: {},
    overlaysById: {},
    photoConfigsByMediaId: {},
    markers: [],
    createdAt: now,
    updatedAt: now,
    dirty: false,
    lastSavedAt: now - 60000,
  };

  const baseSaved: SavedProjectSummary[] = [
    { id: 'proj-sample-1', name: 'Summer Montage', updatedAt: now - 3600000 },
  ];

  const makeExportState = (mode: 'photo' | 'video' | 'audio' = 'video', job: ExportJob | null = null, history: ExportJob[] = []): ExportState => {
    const cfg = defaultExportCfg(mode);
    return {
      config: cfg,
      limitations: [],
      estimatedSizeBytes: 6_400_000,
      mobileBatteryWarning: false,
      job,
      resultFile: job?.resultFile ?? null,
      history,
    };
  };

  if (scenario === 'empty') {
    return {
      project: baseProject,
      mediaItems: [],
      selection: { selectedIds: [], itemType: 'none', primaryId: null },
      capabilities: baseCaps,
      settings: baseSettings,
      processing: baseProcessing,
      exportState: makeExportState('video'),
      previewStatus: {
        status: 'empty',
        stepName: 'Empty',
        progress: 0,
        errorMessage: null,
        unsupportedReason: null,
        suggestedAlternatives: [],
        qualitySteppedDown: false,
        effectivePreviewScale: 1,
        lastFrameTimeMs: 2.1,
        p50FrameTimeMs: 2.4,
        p95FrameTimeMs: 3.8,
      },
      savedProjects: baseSaved,
    };
  }

  const photo1: MediaItem = {
    id: 'fx-photo-1',
    name: 'sunset_coast.jpg',
    kind: 'photo',
    mimeType: 'image/jpeg',
    sizeBytes: 2_450_000,
    checksum: 'sha256-photo-1',
    width: 1920,
    height: 1080,
    durationSec: null,
    fps: null,
    hasAudio: false,
    status: 'ready',
    progress: 100,
    thumbnailDataUrl: makeFixtureThumbDataUrl('sunset_coast.jpg', '#f97316', '#3b82f6'),
    thumbnailStripUrls: [],
    waveformPeaks: null,
    unsupportedReason: null,
    suggestedAlternatives: [],
    importedAt: now - 50000,
  };

  const photo2: MediaItem = {
    id: 'fx-photo-2',
    name: 'portrait_studio.png',
    kind: 'photo',
    mimeType: 'image/png',
    sizeBytes: 3_100_000,
    checksum: 'sha256-photo-2',
    width: 1440,
    height: 1800,
    durationSec: null,
    fps: null,
    hasAudio: false,
    status: 'ready',
    progress: 100,
    thumbnailDataUrl: makeFixtureThumbDataUrl('portrait_studio', '#ec4899', '#6366f1'),
    thumbnailStripUrls: [],
    waveformPeaks: null,
    unsupportedReason: null,
    suggestedAlternatives: [],
    importedAt: now - 40000,
  };

  const vid1: MediaItem = {
    id: 'fx-vid-1',
    name: 'drone_harbor.mp4',
    kind: 'video',
    mimeType: 'video/mp4',
    sizeBytes: 18_400_000,
    checksum: 'sha256-vid-1',
    width: 1920,
    height: 1080,
    durationSec: 12,
    fps: 30,
    hasAudio: true,
    status: 'ready',
    progress: 100,
    thumbnailDataUrl: makeFixtureThumbDataUrl('drone_harbor.mp4', '#0284c7', '#1e293b'),
    thumbnailStripUrls: [
      makeFixtureThumbDataUrl('00:00', '#0284c7', '#1e293b'),
      makeFixtureThumbDataUrl('00:04', '#0369a1', '#1e293b'),
      makeFixtureThumbDataUrl('00:08', '#0ea5e9', '#0f172a'),
    ],
    waveformPeaks: makeFixtureWaveformPeaks(2, 120),
    unsupportedReason: null,
    suggestedAlternatives: [],
    importedAt: now - 30000,
  };

  const vid2: MediaItem = {
    id: 'fx-vid-2',
    name: 'city_timelapse.webm',
    kind: 'video',
    mimeType: 'video/webm',
    sizeBytes: 9_800_000,
    checksum: 'sha256-vid-2',
    width: 1280,
    height: 720,
    durationSec: 8,
    fps: 30,
    hasAudio: false,
    status: 'ready',
    progress: 100,
    thumbnailDataUrl: makeFixtureThumbDataUrl('city_timelapse', '#7c3aed', '#0f172a'),
    thumbnailStripUrls: [
      makeFixtureThumbDataUrl('00:00', '#7c3aed', '#0f172a'),
      makeFixtureThumbDataUrl('00:04', '#6d28d9', '#1e1b4b'),
    ],
    waveformPeaks: null,
    unsupportedReason: null,
    suggestedAlternatives: [],
    importedAt: now - 20000,
  };

  const peaks1 = makeFixtureWaveformPeaks(3, 180);
  const peaks2 = makeFixtureWaveformPeaks(9, 180);
  const aud1: MediaItem = {
    id: 'fx-aud-1',
    name: 'ambient_theme.wav',
    kind: 'audio',
    mimeType: 'audio/wav',
    sizeBytes: 5_200_000,
    checksum: 'sha256-aud-1',
    width: null,
    height: null,
    durationSec: 18,
    fps: null,
    hasAudio: true,
    status: 'ready',
    progress: 100,
    thumbnailDataUrl: makeFixtureWaveformThumb(peaks1),
    thumbnailStripUrls: [],
    waveformPeaks: peaks1,
    unsupportedReason: null,
    suggestedAlternatives: [],
    importedAt: now - 15000,
  };

  const aud2: MediaItem = {
    id: 'fx-aud-2',
    name: 'voiceover_intro.mp3',
    kind: 'audio',
    mimeType: 'audio/mpeg',
    sizeBytes: 1_400_000,
    checksum: 'sha256-aud-2',
    width: null,
    height: null,
    durationSec: 10,
    fps: null,
    hasAudio: true,
    status: 'ready',
    progress: 100,
    thumbnailDataUrl: makeFixtureWaveformThumb(peaks2),
    thumbnailStripUrls: [],
    waveformPeaks: peaks2,
    unsupportedReason: null,
    suggestedAlternatives: [],
    importedAt: now - 10000,
  };

  if (scenario === 'loaded-photo') {
    const overlay1: Overlay = {
      id: 'fx-ov-1',
      kind: 'text',
      targetKind: 'photo',
      targetMediaId: photo1.id,
      startSec: 0,
      durationSec: 5,
      x: 0.5,
      y: 0.2,
      scale: 1,
      rotationDeg: 0,
      opacity: 1,
      text: 'Golden Hour',
      fontSize: 42,
      color: '#ffffff',
      backgroundColor: 'rgba(0,0,0,0.45)',
      imageMediaId: null,
    };
    return {
      project: {
        ...baseProject,
        mode: 'photo',
        activePhotoMediaId: photo1.id,
        overlaysById: { [overlay1.id]: overlay1 },
        photoConfigsByMediaId: {
          [photo1.id]: {
            mediaId: photo1.id,
            adjustments: defaultAdj({ exposure: 12, contrast: 18, saturation: 22, presetId: 'warm' }),
            transform: defaultTx({ crop: { x: 0.08, y: 0.08, width: 0.84, height: 0.84 }, cropAspectRatio: '16:9' }),
          },
        },
      },
      mediaItems: [photo1, photo2],
      selection: { selectedIds: [photo1.id], itemType: 'photo', primaryId: photo1.id },
      capabilities: baseCaps,
      settings: baseSettings,
      processing: baseProcessing,
      exportState: makeExportState('photo'),
      previewStatus: {
        status: 'ready',
        stepName: 'Ready',
        progress: 100,
        errorMessage: null,
        unsupportedReason: null,
        suggestedAlternatives: [],
        qualitySteppedDown: false,
        effectivePreviewScale: 1,
        lastFrameTimeMs: 3.4,
        p50FrameTimeMs: 3.6,
        p95FrameTimeMs: 5.2,
      },
      savedProjects: baseSaved,
    };
  }

  const makeClip = (
    id: string,
    trackId: string,
    media: MediaItem,
    startSec: number,
    dur: number
  ): Clip => ({
    id,
    trackId,
    mediaId: media.id,
    kind: media.kind === 'audio' ? 'audio' : media.kind === 'photo' ? 'photo' : 'video',
    name: media.name,
    startSec,
    trimInSec: 0,
    trimOutSec: dur,
    sourceDurationSec: media.durationSec ?? dur,
    speed: 1,
    volume: 1,
    muted: false,
    fadeInSec: media.kind === 'audio' ? 0.5 : 0,
    fadeOutSec: media.kind === 'audio' ? 0.5 : 0,
    opacity: 1,
    adjustments: defaultAdj(),
    transform: defaultTx(),
    transitionIn: { type: 'none', durationSec: 0 },
    transitionOut: { type: 'none', durationSec: 0 },
  });

  if (scenario === 'audio-with-waveform') {
    const c1 = makeClip('fx-aclip-1', 'track-a1', aud1, 0, 14);
    const c2 = makeClip('fx-aclip-2', 'track-a2', aud2, 1.5, 9);
    return {
      project: {
        ...baseProject,
        mode: 'audio',
        durationSec: 14,
        trackOrder: ['track-a1', 'track-a2'],
        tracksById: {
          'track-a1': { id: 'track-a1', kind: 'audio', name: 'Music Bed', visible: true, muted: false, locked: false, height: 64, clipIds: [c1.id] },
          'track-a2': { id: 'track-a2', kind: 'audio', name: 'Voiceover', visible: true, muted: false, locked: false, height: 64, clipIds: [c2.id] },
        },
        clipsById: { [c1.id]: c1, [c2.id]: c2 },
      },
      mediaItems: [aud1, aud2],
      selection: { selectedIds: [c1.id], itemType: 'clip', primaryId: c1.id },
      capabilities: baseCaps,
      settings: baseSettings,
      processing: baseProcessing,
      exportState: makeExportState('audio'),
      previewStatus: {
        status: 'ready',
        stepName: 'Ready',
        progress: 100,
        errorMessage: null,
        unsupportedReason: null,
        suggestedAlternatives: [],
        qualitySteppedDown: false,
        effectivePreviewScale: 1,
        lastFrameTimeMs: 2.8,
        p50FrameTimeMs: 2.9,
        p95FrameTimeMs: 4.1,
      },
      savedProjects: baseSaved,
    };
  }

  if (scenario === 'loaded-video-large') {
    const trackOrder = ['track-v1', 'track-v2', 'track-ov1', 'track-a1', 'track-a2'];
    const tracksById: Record<string, Track> = {
      'track-v1': { id: 'track-v1', kind: 'video', name: 'Video 1', visible: true, muted: false, locked: false, height: 64, clipIds: [] },
      'track-v2': { id: 'track-v2', kind: 'video', name: 'B-Roll 2', visible: true, muted: false, locked: false, height: 60, clipIds: [] },
      'track-ov1': { id: 'track-ov1', kind: 'overlay', name: 'Titles', visible: true, muted: false, locked: false, height: 48, clipIds: [] },
      'track-a1': { id: 'track-a1', kind: 'audio', name: 'Music', visible: true, muted: false, locked: false, height: 52, clipIds: [] },
      'track-a2': { id: 'track-a2', kind: 'audio', name: 'SFX / VO', visible: true, muted: false, locked: false, height: 52, clipIds: [] },
    };
    const clipsById: Record<string, Clip> = {};
    const mediaCycle = [vid1, vid2, photo1, aud1, aud2];
    for (let i = 0; i < 20; i++) {
      const targetTrackId =
        i < 7 ? 'track-v1' : i < 12 ? 'track-v2' : i < 16 ? 'track-a1' : 'track-a2';
      const src =
        targetTrackId.startsWith('track-a')
          ? mediaCycle[3 + (i % 2)]!
          : mediaCycle[i % 3]!;
      const trackClipIdx = tracksById[targetTrackId]!.clipIds.length;
      const startSec = trackClipIdx * 4.5;
      const cid = `fx-large-clip-${i + 1}`;
      const clip = makeClip(cid, targetTrackId, src, startSec, 4);
      clip.name = `${src.name.split('.')[0]} #${i + 1}`;
      clipsById[cid] = clip;
      tracksById[targetTrackId]!.clipIds.push(cid);
    }

    const overlay: Overlay = {
      id: 'fx-ov-large',
      kind: 'text',
      targetKind: 'timeline',
      targetMediaId: null,
      startSec: 1,
      durationSec: 6,
      x: 0.5,
      y: 0.82,
      scale: 1,
      rotationDeg: 0,
      opacity: 1,
      text: '20-Clip Timeline Benchmark',
      fontSize: 34,
      color: '#f8fafc',
      backgroundColor: 'rgba(15,23,42,0.7)',
      imageMediaId: null,
    };

    return {
      project: {
        ...baseProject,
        name: 'Large 20-Clip Edit',
        durationSec: 32,
        trackOrder,
        tracksById,
        clipsById,
        overlaysById: { [overlay.id]: overlay },
        markers: [
          { id: 'm1', timeSec: 4.5, label: 'Beat 1' },
          { id: 'm2', timeSec: 13.5, label: 'Chorus' },
        ],
      },
      mediaItems: [vid1, vid2, photo1, photo2, aud1, aud2],
      selection: { selectedIds: ['fx-large-clip-1'], itemType: 'clip', primaryId: 'fx-large-clip-1' },
      capabilities: baseCaps,
      settings: baseSettings,
      processing: baseProcessing,
      exportState: makeExportState('video'),
      previewStatus: {
        status: 'ready',
        stepName: 'Ready',
        progress: 100,
        errorMessage: null,
        unsupportedReason: null,
        suggestedAlternatives: [],
        qualitySteppedDown: false,
        effectivePreviewScale: 1,
        lastFrameTimeMs: 8.4,
        p50FrameTimeMs: 8.1,
        p95FrameTimeMs: 12.6,
      },
      savedProjects: baseSaved,
    };
  }

  // Default small loaded video baseline shared by loaded-video-small, exporting, export-failed, export-done, low-memory, ios-safari
  const c1 = makeClip('fx-vclip-1', 'track-v1', vid1, 0, 6);
  const c2 = makeClip('fx-vclip-2', 'track-v1', vid2, 6, 5);
  const c3 = makeClip('fx-aclip-bg', 'track-a1', aud1, 0, 11);
  const smallProject: Project = {
    ...baseProject,
    durationSec: 11,
    tracksById: {
      'track-v1': { ...baseTracks['track-v1']!, clipIds: [c1.id, c2.id] },
      'track-a1': { ...baseTracks['track-a1']!, clipIds: [c3.id] },
    },
    clipsById: { [c1.id]: c1, [c2.id]: c2, [c3.id]: c3 },
  };

  if (scenario === 'unsupported-format') {
    const badItem: MediaItem = {
      id: 'fx-bad-1',
      name: 'raw_camera.heic',
      kind: 'unsupported',
      mimeType: 'image/heic',
      sizeBytes: 6_400_000,
      checksum: 'sha256-bad-1',
      width: null,
      height: null,
      durationSec: null,
      fps: null,
      hasAudio: false,
      status: 'unsupported',
      progress: 100,
      thumbnailDataUrl: null,
      thumbnailStripUrls: [],
      waveformPeaks: null,
      unsupportedReason: 'HEIC/HEIF images cannot be decoded directly in this browser.',
      suggestedAlternatives: ['Convert to JPG, PNG, or WebP before importing.'],
      importedAt: now - 5000,
    };
    const decodingItem: MediaItem = {
      ...vid1,
      id: 'fx-vid-proc',
      status: 'preparing_proxy',
      progress: 62,
    };
    return {
      project: { ...baseProject, mode: 'photo', activePhotoMediaId: badItem.id },
      mediaItems: [badItem, decodingItem],
      selection: { selectedIds: [badItem.id], itemType: 'media', primaryId: badItem.id },
      capabilities: baseCaps,
      settings: baseSettings,
      processing: {
        ...baseProcessing,
        activeJobs: [{ id: 'proxy-1', label: 'Generating 720p proxy for drone_harbor.mp4', progress: 62 }],
        overallProgress: 62,
      },
      exportState: makeExportState('photo'),
      previewStatus: {
        status: 'unsupported',
        stepName: 'Unsupported format',
        progress: 100,
        errorMessage: null,
        unsupportedReason: badItem.unsupportedReason,
        suggestedAlternatives: badItem.suggestedAlternatives,
        qualitySteppedDown: false,
        effectivePreviewScale: 1,
        lastFrameTimeMs: 1.5,
        p50FrameTimeMs: 1.8,
        p95FrameTimeMs: 2.5,
      },
      savedProjects: baseSaved,
    };
  }

  if (scenario === 'low-memory') {
    const tierBCaps: CapabilitiesSnapshot = {
      ...baseCaps,
      tier: 'B',
      effectiveTier: 'B',
      maxWorkers: 2,
      deviceMemoryGb: 2,
    };
    return {
      project: smallProject,
      mediaItems: [vid1, vid2, aud1],
      selection: { selectedIds: [c1.id], itemType: 'clip', primaryId: c1.id },
      capabilities: tierBCaps,
      settings: { ...baseSettings, previewQuality: 'auto' },
      processing: {
        ...baseProcessing,
        memoryUsedBytes: 222 * 1024 * 1024,
        memoryBudgetBytes: 256 * 1024 * 1024,
        memoryWarning: true,
        qualitySteppedDown: true,
        currentEffectivePreviewScale: 0.5,
      },
      exportState: makeExportState('video'),
      previewStatus: {
        status: 'ready',
        stepName: 'Stepped down to 0.5x to meet frame budget',
        progress: 100,
        errorMessage: null,
        unsupportedReason: null,
        suggestedAlternatives: [],
        qualitySteppedDown: true,
        effectivePreviewScale: 0.5,
        lastFrameTimeMs: 14.2,
        p50FrameTimeMs: 13.8,
        p95FrameTimeMs: 15.9,
      },
      savedProjects: baseSaved,
    };
  }

  if (scenario === 'ios-safari-single-thread') {
    const iosCaps: CapabilitiesSnapshot = {
      ...baseCaps,
      tier: 'B',
      effectiveTier: 'B',
      webCodecs: false,
      webCodecsVideoDecode: false,
      webCodecsVideoEncode: false,
      crossOriginIsolated: false,
      sharedArrayBuffer: false,
      singleThreadedFfmpeg: true,
      maxWorkers: 2,
      wakeLockSupported: false,
      batteryStatusAvailable: false,
      isIosSafari: true,
      maxCanvasDimension: 4096,
      notes: [
        {
          id: 'single-thread-ffmpeg',
          severity: 'warning',
          message: 'Cross-origin isolation is unavailable; video export uses single-threaded mode and may run slower.',
        },
        {
          id: 'no-webcodecs',
          severity: 'info',
          message: 'WebCodecs is not available in this browser; using Canvas and HTMLVideoElement fallback.',
        },
        {
          id: 'ios-safari-canvas-limit',
          severity: 'info',
          message: 'iOS Safari memory limits active: large photos are tiled/capped at 4096px and screen stays manual during export.',
        },
      ],
    };
    const ex = makeExportState('video');
    ex.mobileBatteryWarning = true;
    ex.limitations = [
      'Export uses single-threaded mode on this browser and may run slower.',
      'iOS Safari screen wake lock is unavailable; keep screen awake during long exports.',
    ];
    return {
      project: smallProject,
      mediaItems: [vid1, vid2, aud1],
      selection: { selectedIds: [c1.id], itemType: 'clip', primaryId: c1.id },
      capabilities: iosCaps,
      settings: baseSettings,
      processing: { ...baseProcessing, memoryBudgetBytes: 256 * 1024 * 1024 },
      exportState: ex,
      previewStatus: {
        status: 'ready',
        stepName: 'Ready',
        progress: 100,
        errorMessage: null,
        unsupportedReason: null,
        suggestedAlternatives: [],
        qualitySteppedDown: false,
        effectivePreviewScale: 0.75,
        lastFrameTimeMs: 11.4,
        p50FrameTimeMs: 11.8,
        p95FrameTimeMs: 15.1,
      },
      savedProjects: baseSaved,
    };
  }

  if (scenario === 'exporting') {
    const runningJob: ExportJob = {
      id: 'fx-exp-running',
      status: 'running',
      progress: 48,
      stepName: 'Encoding clip 2/2 with FFmpeg',
      estimatedRemainingSec: 7,
      errorMessage: null,
      failingStep: null,
      startedAt: now - 5000,
      completedAt: null,
      config: defaultExportCfg('video'),
      resultFile: null,
    };
    return {
      project: smallProject,
      mediaItems: [vid1, vid2, aud1],
      selection: { selectedIds: [c1.id], itemType: 'clip', primaryId: c1.id },
      capabilities: baseCaps,
      settings: baseSettings,
      processing: { ...baseProcessing, wakeLockActive: true },
      exportState: makeExportState('video', runningJob),
      previewStatus: {
        status: 'ready',
        stepName: 'Ready',
        progress: 100,
        errorMessage: null,
        unsupportedReason: null,
        suggestedAlternatives: [],
        qualitySteppedDown: false,
        effectivePreviewScale: 1,
        lastFrameTimeMs: 7.2,
        p50FrameTimeMs: 7.5,
        p95FrameTimeMs: 10.4,
      },
      savedProjects: baseSaved,
    };
  }

  if (scenario === 'export-failed') {
    const failedJob: ExportJob = {
      id: 'fx-exp-failed',
      status: 'failed',
      progress: 64,
      stepName: 'Failed during Encoding video with FFmpeg',
      estimatedRemainingSec: null,
      errorMessage: 'Browser ran out of WASM heap memory at 1080p. Try retrying at 720p.',
      failingStep: 'Encoding video with FFmpeg',
      startedAt: now - 12000,
      completedAt: now - 2000,
      config: { ...defaultExportCfg('video'), width: 1920, height: 1080 },
      resultFile: null,
    };
    return {
      project: smallProject,
      mediaItems: [vid1, vid2, aud1],
      selection: { selectedIds: [c1.id], itemType: 'clip', primaryId: c1.id },
      capabilities: baseCaps,
      settings: baseSettings,
      processing: baseProcessing,
      exportState: makeExportState('video', failedJob, [failedJob]),
      previewStatus: {
        status: 'ready',
        stepName: 'Ready',
        progress: 100,
        errorMessage: null,
        unsupportedReason: null,
        suggestedAlternatives: [],
        qualitySteppedDown: false,
        effectivePreviewScale: 1,
        lastFrameTimeMs: 6.1,
        p50FrameTimeMs: 6.5,
        p95FrameTimeMs: 9.2,
      },
      savedProjects: baseSaved,
    };
  }

  if (scenario === 'export-done') {
    const doneJob: ExportJob = {
      id: 'fx-exp-done',
      status: 'completed',
      progress: 100,
      stepName: 'Export complete',
      estimatedRemainingSec: 0,
      errorMessage: null,
      failingStep: null,
      startedAt: now - 10000,
      completedAt: now - 1000,
      config: defaultExportCfg('video'),
      resultFile: {
        jobId: 'fx-exp-done',
        filename: 'video-project.mp4',
        mimeType: 'video/mp4',
        sizeBytes: 4_850_000,
        durationSec: 11,
        width: 1280,
        height: 720,
        createdAt: now - 1000,
        verifiedPlayable: true,
      },
    };
    return {
      project: smallProject,
      mediaItems: [vid1, vid2, aud1],
      selection: { selectedIds: [c1.id], itemType: 'clip', primaryId: c1.id },
      capabilities: baseCaps,
      settings: baseSettings,
      processing: baseProcessing,
      exportState: makeExportState('video', doneJob, [doneJob]),
      previewStatus: {
        status: 'ready',
        stepName: 'Ready',
        progress: 100,
        errorMessage: null,
        unsupportedReason: null,
        suggestedAlternatives: [],
        qualitySteppedDown: false,
        effectivePreviewScale: 1,
        lastFrameTimeMs: 5.5,
        p50FrameTimeMs: 5.9,
        p95FrameTimeMs: 8.8,
      },
      savedProjects: baseSaved,
    };
  }

  // loaded-video-small
  return {
    project: smallProject,
    mediaItems: [vid1, vid2, aud1],
    selection: { selectedIds: [c1.id], itemType: 'clip', primaryId: c1.id },
    capabilities: baseCaps,
    settings: baseSettings,
    processing: baseProcessing,
    exportState: makeExportState('video'),
    previewStatus: {
      status: 'ready',
      stepName: 'Ready',
      progress: 100,
      errorMessage: null,
      unsupportedReason: null,
      suggestedAlternatives: [],
      qualitySteppedDown: false,
      effectivePreviewScale: 1,
      lastFrameTimeMs: 5.2,
      p50FrameTimeMs: 5.6,
      p95FrameTimeMs: 8.4,
    },
    savedProjects: baseSaved,
  };
}
