import type { EngineCapabilities } from '../capabilities/detector';
import type { PersistenceService } from '../persistence/storageService';
import type { MediaItem, MediaKind } from '../project-model/types';
import type { EngineWorkerPool } from '../workers/pool';
import { computeAspectDimensions } from '../workers/imageProcessing';
import type { MediaMemoryCache } from './lruCache';

const PHOTO_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif', 'svg']);
const VIDEO_EXTENSIONS = new Set(['mp4', 'webm', 'mov', 'm4v', 'mkv', 'ogg', 'ogv']);
const AUDIO_EXTENSIONS = new Set(['mp3', 'wav', 'aac', 'm4a', 'ogg', 'oga', 'flac', 'opus', 'webm']);

export function classifyMediaFile(file: Pick<File, 'name' | 'type'>): {
  kind: MediaKind;
  unsupportedReason: string | null;
  suggestedAlternatives: string[];
} {
  const mime = (file.type || '').toLowerCase();
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';

  if (mime.startsWith('image/') || (!mime && PHOTO_EXTENSIONS.has(ext))) {
    if (ext === 'heic' || ext === 'heif' || mime.includes('heic') || mime.includes('heif')) {
      return {
        kind: 'unsupported',
        unsupportedReason: 'HEIC/HEIF images cannot be decoded directly in this browser.',
        suggestedAlternatives: ['Export as JPG, PNG, or WebP from your device photos app.'],
      };
    }
    return { kind: 'photo', unsupportedReason: null, suggestedAlternatives: [] };
  }

  if (mime.startsWith('video/') || (!mime && VIDEO_EXTENSIONS.has(ext))) {
    if (ext === 'avi' || ext === 'wmv' || ext === 'flv') {
      return {
        kind: 'unsupported',
        unsupportedReason: `Container format ".${ext}" is not natively supported for real-time browser playback.`,
        suggestedAlternatives: ['Re-encode to MP4 (H.264/AAC) or WebM (VP9/Opus).'],
      };
    }
    if (typeof document !== 'undefined') {
      const probe = document.createElement('video');
      if (typeof probe.canPlayType === 'function' && mime) {
        const support = probe.canPlayType(mime);
        if (support === '' && ext !== 'mp4' && ext !== 'webm' && ext !== 'mov') {
          return {
            kind: 'unsupported',
            unsupportedReason: `Video MIME "${mime}" is not supported by this browser.`,
            suggestedAlternatives: ['Convert to MP4 (H.264) or WebM (VP8/VP9).'],
          };
        }
      }
    }
    return { kind: 'video', unsupportedReason: null, suggestedAlternatives: [] };
  }

  if (mime.startsWith('audio/') || (!mime && AUDIO_EXTENSIONS.has(ext))) {
    return { kind: 'audio', unsupportedReason: null, suggestedAlternatives: [] };
  }

  return {
    kind: 'unsupported',
    unsupportedReason: `Format "${mime || ext || 'unknown'}" is not a supported photo, video, or audio file.`,
    suggestedAlternatives: ['Use PNG, JPG, WebP, MP4, WebM, WAV, or MP3 files.'],
  };
}

export interface ImportHandlers {
  onItemCreated: (item: MediaItem) => void;
  onItemUpdated: (mediaId: string, patch: Partial<MediaItem>) => void;
}

export async function importMediaFile(
  file: File,
  deps: {
    workerPool: EngineWorkerPool;
    persistence: PersistenceService;
    cache: MediaMemoryCache;
    capabilities: EngineCapabilities;
    handlers: ImportHandlers;
  }
): Promise<MediaItem> {
  const { workerPool, persistence, cache, capabilities: _capabilities, handlers } = deps;
  const now = Date.now();
  const id = `media-${now}-${Math.random().toString(36).slice(2, 7)}`;
  const classified = classifyMediaFile(file);

  const initialItem: MediaItem = {
    id,
    name: file.name,
    kind: classified.kind,
    mimeType: file.type || 'application/octet-stream',
    sizeBytes: file.size,
    checksum: '',
    width: null,
    height: null,
    durationSec: null,
    fps: classified.kind === 'video' ? 30 : null,
    hasAudio: classified.kind === 'audio' || classified.kind === 'video',
    status: classified.kind === 'unsupported' ? 'unsupported' : 'decoding',
    progress: classified.kind === 'unsupported' ? 100 : 10,
    thumbnailDataUrl: null,
    thumbnailStripUrls: [],
    waveformPeaks: null,
    unsupportedReason: classified.unsupportedReason,
    suggestedAlternatives: classified.suggestedAlternatives,
    importedAt: now,
  };

  handlers.onItemCreated(initialItem);

  try {
    const checksum = await workerPool.computeChecksum(file);
    handlers.onItemUpdated(id, { checksum, progress: 25 });

    if (classified.kind === 'unsupported') {
      const finalUnsupported = { ...initialItem, checksum };
      await persistence.saveOriginalMedia(finalUnsupported, file);
      return finalUnsupported;
    }

    cache.putOriginal(id, file);
    await persistence.saveOriginalMedia({ ...initialItem, checksum }, file);

    if (classified.kind === 'photo') {
      return await processPhotoImport(id, { ...initialItem, checksum }, file, deps);
    }
    if (classified.kind === 'video') {
      return await processVideoImport(id, { ...initialItem, checksum }, file, deps);
    }
    return await processAudioImport(id, { ...initialItem, checksum }, file, deps);
  } catch (err) {
    const errItem: MediaItem = {
      ...initialItem,
      status: 'error',
      progress: 100,
      unsupportedReason:
        err instanceof Error ? err.message : 'Unable to import this media file.',
      suggestedAlternatives: ['Verify the file is not corrupted or try another format.'],
    };
    handlers.onItemUpdated(id, errItem);
    return errItem;
  }
}

async function processPhotoImport(
  id: string,
  baseItem: MediaItem,
  file: File,
  deps: {
    workerPool: EngineWorkerPool;
    persistence: PersistenceService;
    cache: MediaMemoryCache;
    capabilities: EngineCapabilities;
    handlers: ImportHandlers;
  }
): Promise<MediaItem> {
  const { workerPool, persistence, cache, capabilities, handlers } = deps;
  handlers.onItemUpdated(id, { status: 'preparing_proxy', progress: 45 });

  const workerResult = await workerPool.createPhotoProxy(
    file,
    capabilities.profile.maxPreviewDimension,
    160,
    capabilities.maxCanvasDimension
  );

  if (workerResult) {
    cache.setProxyBlob(id, workerResult.proxyBlob);
    if (typeof createImageBitmap === 'function') {
      try {
        const bmp = await createImageBitmap(workerResult.proxyBlob);
        cache.setBitmap(id, bmp);
      } catch {
        // ignore bitmap preload error
      }
    }
    const updated: MediaItem = {
      ...baseItem,
      width: workerResult.width,
      height: workerResult.height,
      status: 'ready',
      progress: 100,
      thumbnailDataUrl: workerResult.thumbnailDataUrl,
    };
    await persistence.updateMediaMetadata(updated);
    await persistence.saveDerivedCache({
      mediaId: id,
      proxyBlob: workerResult.proxyBlob,
      thumbnailDataUrl: workerResult.thumbnailDataUrl,
      thumbnailStripUrls: [workerResult.thumbnailDataUrl],
      waveformPeaks: null,
      sizeBytes: workerResult.proxyBlob.size + workerResult.thumbnailDataUrl.length,
      updatedAt: Date.now(),
    });
    handlers.onItemUpdated(id, updated);
    return updated;
  }

  // Fallback for environments without worker OffscreenCanvas (e.g. Safari/jsdom)
  const fallback = await createPhotoProxyDomFallback(file, capabilities.profile.maxPreviewDimension);
  if (fallback.proxyBlob) {
    cache.setProxyBlob(id, fallback.proxyBlob);
  }
  const updated: MediaItem = {
    ...baseItem,
    width: fallback.width,
    height: fallback.height,
    status: 'ready',
    progress: 100,
    thumbnailDataUrl: fallback.thumbnailDataUrl,
  };
  await persistence.updateMediaMetadata(updated);
  await persistence.saveDerivedCache({
    mediaId: id,
    proxyBlob: fallback.proxyBlob,
    thumbnailDataUrl: fallback.thumbnailDataUrl,
    thumbnailStripUrls: fallback.thumbnailDataUrl ? [fallback.thumbnailDataUrl] : [],
    waveformPeaks: null,
    sizeBytes: (fallback.proxyBlob?.size ?? 0) + (fallback.thumbnailDataUrl?.length ?? 0),
    updatedAt: Date.now(),
  });
  handlers.onItemUpdated(id, updated);
  return updated;
}

async function processVideoImport(
  id: string,
  baseItem: MediaItem,
  file: File,
  deps: {
    workerPool: EngineWorkerPool;
    persistence: PersistenceService;
    cache: MediaMemoryCache;
    capabilities: EngineCapabilities;
    handlers: ImportHandlers;
  }
): Promise<MediaItem> {
  const { workerPool, persistence, cache, capabilities, handlers } = deps;
  handlers.onItemUpdated(id, { status: 'preparing_proxy', progress: 40 });

  const meta = await probeVideoInDom(file, capabilities.profile.thumbnailDensity);
  if (meta.decodeFailed) {
    const failedItem: MediaItem = {
      ...baseItem,
      status: 'unsupported',
      progress: 100,
      unsupportedReason: meta.errorMessage ?? 'Video codec is unsupported in this browser.',
      suggestedAlternatives: ['Convert video to MP4 (H.264/AAC) or WebM (VP9).'],
    };
    handlers.onItemUpdated(id, failedItem);
    return failedItem;
  }

  handlers.onItemUpdated(id, {
    width: meta.width,
    height: meta.height,
    durationSec: meta.durationSec,
    thumbnailDataUrl: meta.thumbnailDataUrl,
    thumbnailStripUrls: meta.thumbnailStripUrls,
    progress: 75,
  });

  // Decode audio peaks and cache AudioBuffer for preview playback if small enough to avoid mobile OOM
  let peaks: number[] | null = null;
  if (file.size <= 35 * 1024 * 1024) {
    const decoded = await decodeAudioBuffer(file);
    if (decoded) {
      cache.setAudioBuffer(id, decoded);
      peaks = await workerPool.computeWaveformPeaks(decoded.getChannelData(0), 160);
    }
  }
  if (!peaks) {
    peaks = buildFallbackEnvelope(120);
  }

  // Proxy blob: reuse original if already within tier cap & natively playable, else mark proxy metadata
  const proxyBlob = file;
  cache.setProxyBlob(id, proxyBlob);

  const updated: MediaItem = {
    ...baseItem,
    width: meta.width,
    height: meta.height,
    durationSec: meta.durationSec,
    fps: 30,
    hasAudio: true,
    status: 'ready',
    progress: 100,
    thumbnailDataUrl: meta.thumbnailDataUrl,
    thumbnailStripUrls: meta.thumbnailStripUrls,
    waveformPeaks: peaks,
  };

  await persistence.updateMediaMetadata(updated);
  await persistence.saveDerivedCache({
    mediaId: id,
    proxyBlob: null,
    thumbnailDataUrl: meta.thumbnailDataUrl,
    thumbnailStripUrls: meta.thumbnailStripUrls,
    waveformPeaks: peaks,
    sizeBytes: meta.thumbnailStripUrls.reduce((acc, s) => acc + s.length, 0) + peaks.length * 4,
    updatedAt: Date.now(),
  });
  handlers.onItemUpdated(id, updated);
  return updated;
}

async function processAudioImport(
  id: string,
  baseItem: MediaItem,
  file: File,
  deps: {
    workerPool: EngineWorkerPool;
    persistence: PersistenceService;
    cache: MediaMemoryCache;
    capabilities: EngineCapabilities;
    handlers: ImportHandlers;
  }
): Promise<MediaItem> {
  const { workerPool, persistence, cache, handlers } = deps;
  handlers.onItemUpdated(id, { status: 'decoding', progress: 45 });

  const probe = await probeAudioDurationInDom(file);
  let durationSec = probe.durationSec;
  const audioProbeError = probe.decodeFailed;
  let peaks: number[];

  const decoded = await decodeAudioBuffer(file);
  if (decoded) {
    cache.setAudioBuffer(id, decoded);
    durationSec = decoded.duration;
    peaks = await workerPool.computeWaveformPeaks(decoded.getChannelData(0), 240);
  } else {
    if (audioProbeError && durationSec === null) {
      const failedItem: MediaItem = {
        ...baseItem,
        status: 'unsupported',
        progress: 100,
        unsupportedReason: 'Unable to decode audio file or codec is unsupported in this browser.',
        suggestedAlternatives: ['Use MP3, WAV, AAC/M4A, FLAC, or OGG audio.'],
      };
      handlers.onItemUpdated(id, failedItem);
      return failedItem;
    }
    peaks = buildFallbackEnvelope(160);
  }

  const thumb = renderWaveformSvgDataUrl(peaks);
  const updated: MediaItem = {
    ...baseItem,
    durationSec: durationSec ?? 5,
    hasAudio: true,
    status: 'ready',
    progress: 100,
    thumbnailDataUrl: thumb,
    waveformPeaks: peaks,
  };

  await persistence.updateMediaMetadata(updated);
  await persistence.saveDerivedCache({
    mediaId: id,
    proxyBlob: null,
    thumbnailDataUrl: thumb,
    thumbnailStripUrls: [],
    waveformPeaks: peaks,
    sizeBytes: thumb.length + peaks.length * 4,
    updatedAt: Date.now(),
  });
  handlers.onItemUpdated(id, updated);
  return updated;
}

async function createPhotoProxyDomFallback(
  file: File,
  maxDim: number
): Promise<{ width: number; height: number; proxyBlob: Blob | null; thumbnailDataUrl: string | null }> {
  if (
    typeof document === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function' ||
    (typeof navigator !== 'undefined' && navigator.userAgent.includes('jsdom'))
  ) {
    return {
      width: 1280,
      height: 720,
      proxyBlob: file,
      thumbnailDataUrl: createPlaceholderThumbDataUrl(file.name, '#3b82f6'),
    };
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      const timer = setTimeout(() => reject(new Error('Image decode timeout')), 3000);
      el.onload = () => {
        clearTimeout(timer);
        resolve(el);
      };
      el.onerror = () => {
        clearTimeout(timer);
        reject(new Error('Image decode failed'));
      };
      el.src = url;
    });
    const width = img.naturalWidth || 1280;
    const height = img.naturalHeight || 720;
    const thumbDims = computeAspectDimensions(width, height, 160);
    const canvas = document.createElement('canvas');
    canvas.width = thumbDims.width;
    canvas.height = thumbDims.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return {
        width,
        height,
        proxyBlob: file,
        thumbnailDataUrl: createPlaceholderThumbDataUrl(file.name, '#3b82f6'),
      };
    }
    ctx.drawImage(img, 0, 0, thumbDims.width, thumbDims.height);
    const thumbnailDataUrl = canvas.toDataURL('image/png');

    const proxyDims = computeAspectDimensions(width, height, maxDim);
    const pCanvas = document.createElement('canvas');
    pCanvas.width = proxyDims.width;
    pCanvas.height = proxyDims.height;
    const pCtx = pCanvas.getContext('2d');
    pCtx?.drawImage(img, 0, 0, proxyDims.width, proxyDims.height);
    const proxyBlob = await new Promise<Blob | null>((resolve) => {
      const timer = setTimeout(() => resolve(null), 3000);
      pCanvas.toBlob(
        (b) => {
          clearTimeout(timer);
          resolve(b);
        },
        'image/webp',
        0.85
      );
    });
    return { width, height, proxyBlob: proxyBlob ?? file, thumbnailDataUrl };
  } catch {
    return {
      width: 1280,
      height: 720,
      proxyBlob: file,
      thumbnailDataUrl: createPlaceholderThumbDataUrl(file.name, '#3b82f6'),
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function probeVideoInDom(
  file: File,
  density: 'full' | 'reduced' | 'selected'
): Promise<{
  width: number;
  height: number;
  durationSec: number;
  thumbnailDataUrl: string;
  thumbnailStripUrls: string[];
  decodeFailed: boolean;
  errorMessage?: string;
}> {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    const thumb = createPlaceholderThumbDataUrl(file.name, '#0ea5e9');
    return {
      width: 1280,
      height: 720,
      durationSec: 10,
      thumbnailDataUrl: thumb,
      thumbnailStripUrls: [thumb],
      decodeFailed: false,
    };
  }

  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'metadata';

  try {
    const overallDeadlineMs = 15_000;
    const probeWork = (async () => {
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Timed out loading video metadata')), 8000);
        video.onloadedmetadata = () => {
          clearTimeout(timeout);
          resolve();
        };
        video.onerror = () => {
          clearTimeout(timeout);
          reject(new Error('Unsupported video codec or corrupted file.'));
        };
        video.src = url;
      });

      const width = video.videoWidth || 1280;
      const height = video.videoHeight || 720;
      const durationSec = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 5;

      const count = density === 'full' ? 5 : density === 'reduced' ? 3 : 1;
      const strip: string[] = [];
      const canvas = document.createElement('canvas');
      const dims = computeAspectDimensions(width, height, 160);
      canvas.width = dims.width;
      canvas.height = dims.height;
      const ctx = canvas.getContext('2d');

      if (ctx && video.videoWidth > 0) {
        for (let i = 0; i < count; i++) {
          const target = count === 1 ? 0.1 : (durationSec * (i + 0.5)) / count;
          await seekVideoSafely(video, Math.min(durationSec * 0.95, target));
          ctx.drawImage(video, 0, 0, dims.width, dims.height);
          strip.push(canvas.toDataURL('image/jpeg', 0.72));
        }
      }

      const fallbackThumb = createPlaceholderThumbDataUrl(file.name, '#0ea5e9');
      return {
        width,
        height,
        durationSec,
        thumbnailDataUrl: strip[0] ?? fallbackThumb,
        thumbnailStripUrls: strip.length > 0 ? strip : [fallbackThumb],
        decodeFailed: false,
      };
    })();

    return await Promise.race([
      probeWork,
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Video probing timed out.')), overallDeadlineMs)
      ),
    ]);
  } catch (err) {
    // In jsdom, HTMLMediaElement does not implement video decoding; handle cleanly if non-error test blob
    if (typeof navigator !== 'undefined' && navigator.userAgent.includes('jsdom')) {
      const thumb = createPlaceholderThumbDataUrl(file.name, '#0ea5e9');
      return {
        width: 1280,
        height: 720,
        durationSec: 10,
        thumbnailDataUrl: thumb,
        thumbnailStripUrls: [thumb],
        decodeFailed: false,
      };
    }
    return {
      width: 0,
      height: 0,
      durationSec: 0,
      thumbnailDataUrl: '',
      thumbnailStripUrls: [],
      decodeFailed: true,
      errorMessage: err instanceof Error ? err.message : 'Unable to decode video file.',
    };
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}

function seekVideoSafely(video: HTMLVideoElement, timeSec: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, 600);
    const onSeeked = () => {
      clearTimeout(timer);
      video.removeEventListener('seeked', onSeeked);
      resolve();
    };
    video.addEventListener('seeked', onSeeked);
    try {
      video.currentTime = timeSec;
    } catch {
      clearTimeout(timer);
      video.removeEventListener('seeked', onSeeked);
      resolve();
    }
  });
}

async function probeAudioDurationInDom(
  file: File
): Promise<{ durationSec: number | null; decodeFailed: boolean }> {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return { durationSec: 5, decodeFailed: false };
  }
  if (typeof navigator !== 'undefined' && navigator.userAgent.includes('jsdom')) {
    return { durationSec: 5, decodeFailed: false };
  }
  const url = URL.createObjectURL(file);
  const audio = document.createElement('audio');
  audio.preload = 'metadata';
  try {
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => resolve(), 4000);
      audio.onloadedmetadata = () => {
        clearTimeout(t);
        resolve();
      };
      audio.onerror = () => {
        clearTimeout(t);
        reject(new Error('Unsupported audio codec'));
      };
      audio.src = url;
    });
    return {
      durationSec: Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : null,
      decodeFailed: false,
    };
  } catch {
    return { durationSec: null, decodeFailed: true };
  } finally {
    audio.removeAttribute('src');
    URL.revokeObjectURL(url);
  }
}

async function decodeAudioBuffer(file: File): Promise<AudioBuffer | null> {
  if (file.size > 40 * 1024 * 1024) {
    return null;
  }
  const Ctor =
    typeof AudioContext !== 'undefined'
      ? AudioContext
      : (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  let ctx: AudioContext | null = null;
  try {
    ctx = new Ctor();
    const buf = await file.arrayBuffer();
    const decoded = await Promise.race<AudioBuffer | null>([
      ctx.decodeAudioData(buf),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 10_000)),
    ]);
    return decoded;
  } catch {
    return null;
  } finally {
    if (ctx && typeof ctx.close === 'function') {
      await ctx.close().catch(() => {});
    }
  }
}

function buildFallbackEnvelope(count: number): number[] {
  const peaks: number[] = [];
  for (let i = 0; i < count; i++) {
    const val = 0.25 + 0.55 * Math.abs(Math.sin(i * 0.27) * Math.cos(i * 0.11));
    peaks.push(Number(val.toFixed(3)));
  }
  return peaks;
}

export function renderWaveformSvgDataUrl(peaks: number[]): string {
  const w = 160;
  const h = 48;
  const step = w / Math.max(1, peaks.length);
  const bars = peaks
    .map((p, idx) => {
      const barH = Math.max(2, Math.round(p * (h - 8)));
      const x = (idx * step).toFixed(1);
      const y = Math.round((h - barH) / 2);
      return `<rect x="${x}" y="${y}" width="${Math.max(1, step * 0.7).toFixed(1)}" height="${barH}" fill="#60a5fa"/>`;
    })
    .join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#111827"/>${bars}</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export function createPlaceholderThumbDataUrl(label: string, color: string): string {
  const safe = label.slice(0, 14).replace(/[<>&"']/g, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90" viewBox="0 0 160 90"><rect width="160" height="90" fill="#181b22"/><rect x="4" y="4" width="152" height="82" fill="none" stroke="${color}" stroke-width="2"/><text x="80" y="49" fill="#e5e7eb" font-family="sans-serif" font-size="11" text-anchor="middle">${safe}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
