import type { Tier, TierOverride } from '../project-model/types';

export interface CapabilityNotice {
  id: string;
  severity: 'info' | 'warning';
  message: string;
}

export interface TierProfile {
  tier: Tier;
  maxWorkers: number;
  maxPreviewHeight: number;
  maxPreviewDimension: number;
  thumbnailDensity: 'full' | 'reduced' | 'selected';
  memoryBudgetBytes: number;
  reducedAnimations: boolean;
  frameBudgetMs: number;
}

export interface EngineCapabilities {
  detectedTier: Tier;
  effectiveTier: Tier;
  tierOverride: TierOverride;
  profile: TierProfile;
  webCodecs: boolean;
  webCodecsVideoEncode: boolean;
  webCodecsVideoDecode: boolean;
  crossOriginIsolated: boolean;
  sharedArrayBuffer: boolean;
  singleThreadedFfmpeg: boolean;
  maxWorkers: number;
  hardwareConcurrency: number;
  deviceMemoryGb: number | null;
  wakeLockSupported: boolean;
  batteryStatusAvailable: boolean;
  isIosSafari: boolean;
  isMobileUa: boolean;
  maxCanvasDimension: number;
  supportedVideoCodecs: string[];
  supportedAudioCodecs: string[];
  notes: CapabilityNotice[];
}

export const TIER_PROFILES: Record<Tier, TierProfile> = {
  A: {
    tier: 'A',
    maxWorkers: 4,
    maxPreviewHeight: 1080,
    maxPreviewDimension: 1920,
    thumbnailDensity: 'full',
    memoryBudgetBytes: 512 * 1024 * 1024,
    reducedAnimations: false,
    frameBudgetMs: 16,
  },
  B: {
    tier: 'B',
    maxWorkers: 2,
    maxPreviewHeight: 720,
    maxPreviewDimension: 1280,
    thumbnailDensity: 'reduced',
    memoryBudgetBytes: 256 * 1024 * 1024,
    reducedAnimations: false,
    frameBudgetMs: 16,
  },
  C: {
    tier: 'C',
    maxWorkers: 1,
    maxPreviewHeight: 540,
    maxPreviewDimension: 960,
    thumbnailDensity: 'selected',
    memoryBudgetBytes: 128 * 1024 * 1024,
    reducedAnimations: true,
    frameBudgetMs: 33,
  },
};

export function detectEnvironmentCapabilitiesSync(
  tierOverride: TierOverride = 'auto',
  measuredAvgFrameMs?: number
): EngineCapabilities {
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  const ua = nav?.userAgent ?? '';
  const isIos = /iPad|iPhone|iPod/i.test(ua) || (ua.includes('Macintosh') && typeof document !== 'undefined' && 'ontouchend' in document);
  const isSafari = /Safari/i.test(ua) && !/Chrome|CriOS|Edg|OPR/i.test(ua);
  const isIosSafari = isIos && isSafari;
  const isMobileUa = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);

  const hardwareConcurrency = Math.max(1, nav?.hardwareConcurrency ?? 2);
  const deviceMemoryRaw = (nav as { deviceMemory?: number } | undefined)?.deviceMemory;
  const deviceMemoryGb = typeof deviceMemoryRaw === 'number' ? deviceMemoryRaw : null;

  const crossOriginIsolated = typeof globalThis.crossOriginIsolated === 'boolean' ? globalThis.crossOriginIsolated : false;
  const sharedArrayBuffer = typeof SharedArrayBuffer !== 'undefined' && crossOriginIsolated;
  const singleThreadedFfmpeg = !sharedArrayBuffer;

  const hasVideoDecoder = typeof VideoDecoder !== 'undefined';
  const hasVideoEncoder = typeof VideoEncoder !== 'undefined';
  const webCodecs = hasVideoDecoder || hasVideoEncoder;
  const wakeLockSupported = Boolean(nav && 'wakeLock' in nav);
  const batteryStatusAvailable = Boolean(nav && 'getBattery' in nav);

  let detectedTier: Tier = 'B';
  if (
    hardwareConcurrency >= 8 &&
    (deviceMemoryGb === null || deviceMemoryGb >= 8) &&
    !isIosSafari &&
    (measuredAvgFrameMs === undefined || measuredAvgFrameMs <= 16)
  ) {
    detectedTier = 'A';
  } else if (
    hardwareConcurrency <= 2 ||
    (deviceMemoryGb !== null && deviceMemoryGb <= 2) ||
    (measuredAvgFrameMs !== undefined && measuredAvgFrameMs > 26)
  ) {
    detectedTier = 'C';
  } else if (isMobileUa && (deviceMemoryGb !== null && deviceMemoryGb <= 4)) {
    detectedTier = 'B';
  } else if (hardwareConcurrency >= 4 && !isMobileUa) {
    detectedTier = 'A';
  }

  const effectiveTier: Tier = tierOverride === 'auto' ? detectedTier : tierOverride;
  const profile = TIER_PROFILES[effectiveTier];
  const maxCanvasDimension = isIosSafari ? 4096 : effectiveTier === 'C' ? 4096 : 8192;

  const notes: CapabilityNotice[] = [];
  if (singleThreadedFfmpeg) {
    notes.push({
      id: 'single-thread-ffmpeg',
      severity: 'warning',
      message: 'Cross-origin isolation is unavailable; video export uses single-threaded mode and may run slower.',
    });
  }
  if (!webCodecs) {
    notes.push({
      id: 'no-webcodecs',
      severity: 'info',
      message: 'WebCodecs is not available in this browser; using Canvas and HTMLVideoElement fallback.',
    });
  }
  if (isIosSafari) {
    notes.push({
      id: 'ios-safari-canvas-limit',
      severity: 'info',
      message: 'iOS Safari memory limits active: large photos are tiled/capped at 4096px and screen stays manual during export.',
    });
  }

  return {
    detectedTier,
    effectiveTier,
    tierOverride,
    profile,
    webCodecs,
    webCodecsVideoEncode: hasVideoEncoder,
    webCodecsVideoDecode: hasVideoDecoder,
    crossOriginIsolated,
    sharedArrayBuffer,
    singleThreadedFfmpeg,
    maxWorkers: singleThreadedFfmpeg ? Math.min(profile.maxWorkers, 2) : profile.maxWorkers,
    hardwareConcurrency,
    deviceMemoryGb,
    wakeLockSupported,
    batteryStatusAvailable,
    isIosSafari,
    isMobileUa,
    maxCanvasDimension,
    supportedVideoCodecs: probeBrowserVideoSupport(),
    supportedAudioCodecs: probeBrowserAudioSupport(),
    notes,
  };
}

export async function probeAsyncCapabilities(base: EngineCapabilities): Promise<EngineCapabilities> {
  let webCodecsVideoDecode = base.webCodecsVideoDecode;
  let webCodecsVideoEncode = base.webCodecsVideoEncode;

  if (typeof VideoDecoder !== 'undefined' && typeof VideoDecoder.isConfigSupported === 'function') {
    try {
      const vp8 = await VideoDecoder.isConfigSupported({ codec: 'vp8', codedWidth: 640, codedHeight: 360 });
      const avc = await VideoDecoder.isConfigSupported({ codec: 'avc1.42E01E', codedWidth: 640, codedHeight: 360 });
      webCodecsVideoDecode = Boolean(vp8.supported || avc.supported);
    } catch {
      webCodecsVideoDecode = false;
    }
  }

  if (typeof VideoEncoder !== 'undefined' && typeof VideoEncoder.isConfigSupported === 'function') {
    try {
      const vp8 = await VideoEncoder.isConfigSupported({
        codec: 'vp8',
        width: 640,
        height: 360,
        bitrate: 1_000_000,
        framerate: 30,
      });
      webCodecsVideoEncode = Boolean(vp8.supported);
    } catch {
      webCodecsVideoEncode = false;
    }
  }

  return {
    ...base,
    webCodecs: webCodecsVideoDecode || webCodecsVideoEncode,
    webCodecsVideoDecode,
    webCodecsVideoEncode,
  };
}

function probeBrowserVideoSupport(): string[] {
  if (typeof document === 'undefined') return ['video/mp4', 'video/webm'];
  const video = document.createElement('video');
  if (typeof video.canPlayType !== 'function') return [];
  const candidates = [
    { label: 'H.264/MP4', mime: 'video/mp4; codecs="avc1.42E01E, mp4a.40.2"' },
    { label: 'VP9/WebM', mime: 'video/webm; codecs="vp9, opus"' },
    { label: 'VP8/WebM', mime: 'video/webm; codecs="vp8, vorbis"' },
  ];
  return candidates.filter((c) => video.canPlayType(c.mime) !== '').map((c) => c.label);
}

function probeBrowserAudioSupport(): string[] {
  if (typeof document === 'undefined') return ['audio/wav', 'audio/mpeg'];
  const audio = document.createElement('audio');
  if (typeof audio.canPlayType !== 'function') return [];
  const candidates = [
    { label: 'WAV/PCM', mime: 'audio/wav; codecs="1"' },
    { label: 'MP3', mime: 'audio/mpeg' },
    { label: 'AAC', mime: 'audio/mp4; codecs="mp4a.40.2"' },
    { label: 'Opus/OGG', mime: 'audio/ogg; codecs="opus"' },
  ];
  return candidates.filter((c) => audio.canPlayType(c.mime) !== '').map((c) => c.label);
}
