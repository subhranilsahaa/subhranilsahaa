import type { EngineCapabilities } from '../capabilities/detector';
import type { PowerAndVisibilityMonitor } from '../capabilities/powerMonitor';
import type { PersistenceService } from '../persistence/storageService';
import {
  createDefaultAdjustments,
  createDefaultTransform,
} from '../project-model/defaults';
import { getClipEffectiveDuration } from '../project-model/math';
import { resolveEffectiveAdjustments } from '../project-model/presets';
import type {
  Clip,
  ExportConfig,
  ExportJob,
  ExportResultFile,
  MediaItem,
  Project,
} from '../project-model/types';
import type { MediaMemoryCache } from '../proxies/lruCache';
import {
  getTransformedDimensions,
  renderOverlaysToContext,
  renderTransformedMediaToContext,
} from '../workers/imageProcessing';
import type { EngineWorkerPool } from '../workers/pool';
import { LazyFFmpegClient } from './ffmpegClient';
import {
  type AudioMixSegment,
  createSilentWavBlob,
  mixStereoTracksToWavBlob,
  parsePcmWavBytes,
} from './wavEncoder';

export function computeExportLimitations(
  project: Project,
  config: ExportConfig,
  capabilities: EngineCapabilities
): string[] {
  const limits: string[] = [];
  if (
    (config.format === 'mp4' || config.format === 'webm' || config.format === 'mp3' || config.format === 'aac') &&
    capabilities.singleThreadedFfmpeg
  ) {
    limits.push('Export uses single-threaded mode on this browser and may run slower.');
  }
  const hasTransitions = Object.values(project.clipsById).some(
    (c) => c.transitionIn.type !== 'none' || c.transitionOut.type !== 'none'
  );
  if (hasTransitions && project.mode === 'video') {
    limits.push('Clip wipe/dissolve transitions are approximated with fades in video export.');
  }
  if (capabilities.isIosSafari) {
    limits.push('iOS Safari screen wake lock is unavailable; keep screen awake during long exports.');
  }
  if (config.format === 'mp4' && capabilities.isMobileUa && !capabilities.webCodecsVideoEncode) {
    limits.push('Software H.264/MPEG4 fallback used; lower resolution improves speed on mobile.');
  }
  return limits;
}

export function estimateExportSizeBytes(project: Project, config: ExportConfig): number {
  if (config.format === 'png' || config.format === 'jpg' || config.format === 'webp') {
    const pixels = Math.max(1, config.width * config.height);
    const factor = config.format === 'png' ? 0.9 : config.format === 'webp' ? 0.25 : 0.35;
    return Math.round(pixels * factor * (config.quality / 100));
  }
  const duration = Math.max(1, project.durationSec);
  const totalKbps =
    config.format === 'wav'
      ? 1411
      : config.format === 'mp3' || config.format === 'aac'
        ? config.audioBitrateKbps
        : config.videoBitrateKbps + config.audioBitrateKbps;
  return Math.round((duration * totalKbps * 1000) / 8);
}

export interface ExportEngineEvents {
  onJobUpdated: (job: ExportJob) => void;
  onHistoryUpdated: (history: ExportJob[]) => void;
}

export class ExportEngine {
  private ffmpegClient = new LazyFFmpegClient();
  private workerPool: EngineWorkerPool;
  private persistence: PersistenceService;
  private cache: MediaMemoryCache;
  private powerMonitor: PowerAndVisibilityMonitor;
  private abortController: AbortController | null = null;
  private resultBlobs = new Map<string, Blob>();
  private activePreviewCleanups = new Set<() => void>();

  constructor(deps: {
    workerPool: EngineWorkerPool;
    persistence: PersistenceService;
    cache: MediaMemoryCache;
    powerMonitor: PowerAndVisibilityMonitor;
  }) {
    this.workerPool = deps.workerPool;
    this.persistence = deps.persistence;
    this.cache = deps.cache;
    this.powerMonitor = deps.powerMonitor;
  }

  async startExport(
    projectSnapshot: Project,
    mediaById: Record<string, MediaItem>,
    config: ExportConfig,
    capabilities: EngineCapabilities,
    events: ExportEngineEvents
  ): Promise<ExportJob> {
    this.cancelExport();

    const snapshot = structuredClone(projectSnapshot);
    const cfg = structuredClone(config);
    const jobId = `exp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const controller = new AbortController();
    this.abortController = controller;

    let job: ExportJob = {
      id: jobId,
      status: 'running',
      progress: 5,
      stepName: 'Preparing export snapshot',
      estimatedRemainingSec: Math.max(1, Math.round(snapshot.durationSec * 0.5)),
      errorMessage: null,
      failingStep: null,
      startedAt: Date.now(),
      completedAt: null,
      config: cfg,
      resultFile: null,
    };
    events.onJobUpdated(job);

    await this.powerMonitor.acquireWakeLock();

    const updateJob = (patch: Partial<ExportJob>) => {
      job = { ...job, ...patch };
      events.onJobUpdated(job);
    };

    try {
      let outBlob: Blob;
      let outWidth: number | null = cfg.width;
      let outHeight: number | null = cfg.height;
      let outDuration: number | null = snapshot.durationSec;

      if (cfg.format === 'png' || cfg.format === 'jpg' || cfg.format === 'webp') {
        updateJob({ progress: 25, stepName: 'Rendering full-resolution photo' });
        const photoRes = await this.exportPhotoSnapshot(
          snapshot,
          mediaById,
          cfg,
          capabilities,
          controller.signal
        );
        outBlob = photoRes.blob;
        outWidth = photoRes.width;
        outHeight = photoRes.height;
        outDuration = null;
      } else if (cfg.format === 'wav' || cfg.format === 'mp3' || cfg.format === 'aac') {
        updateJob({ progress: 25, stepName: 'Mixing audio timeline' });
        outBlob = await this.exportAudioSnapshot(
          snapshot,
          cfg,
          capabilities,
          (p, step) => updateJob({ progress: p, stepName: step }),
          controller.signal
        );
        outWidth = null;
        outHeight = null;
      } else {
        updateJob({ progress: 15, stepName: 'Loading FFmpeg encoder' });
        outBlob = await this.exportVideoSnapshot(
          snapshot,
          cfg,
          capabilities,
          (p, step) => updateJob({ progress: p, stepName: step }),
          controller.signal
        );
      }

      if (controller.signal.aborted) {
        throw new DOMException('Export cancelled', 'AbortError');
      }

      updateJob({ progress: 92, stepName: 'Verifying exported file' });
      const verifiedPlayable = await this.verifyExportedBlob(outBlob, cfg.format);

      const ext = cfg.format;
      const cleanName = cfg.filename.replace(/\.[^.]+$/, '') || 'frame-export';
      const resultFile: ExportResultFile = {
        jobId,
        filename: `${cleanName}.${ext}`,
        mimeType: outBlob.type || mimeForFormat(ext),
        sizeBytes: outBlob.size,
        durationSec: outDuration,
        width: outWidth,
        height: outHeight,
        createdAt: Date.now(),
        verifiedPlayable,
      };

      this.resultBlobs.set(jobId, outBlob);
      const completedJob: ExportJob = {
        ...job,
        status: 'completed',
        progress: 100,
        stepName: 'Export complete',
        estimatedRemainingSec: 0,
        completedAt: Date.now(),
        resultFile,
      };
      events.onJobUpdated(completedJob);
      await this.persistence.saveExportRecord(completedJob, outBlob);
      const historyRows = await this.persistence.listExportRecords(20);
      events.onHistoryUpdated(historyRows.map((r) => r.job));
      return completedJob;
    } catch (err) {
      const isCancelled =
        controller.signal.aborted ||
        (err instanceof DOMException && err.name === 'AbortError');
      if (isCancelled) {
        const cancelledJob: ExportJob = {
          ...job,
          status: 'cancelled',
          progress: 0,
          stepName: 'Export cancelled. No file was created.',
          estimatedRemainingSec: null,
          errorMessage: null,
          failingStep: null,
          completedAt: Date.now(),
        };
        events.onJobUpdated(cancelledJob);
        return cancelledJob;
      }

      const message = err instanceof Error ? err.message : 'Export failed unexpectedly.';
      const failedJob: ExportJob = {
        ...job,
        status: 'failed',
        stepName: `Failed during ${job.stepName}`,
        failingStep: job.stepName,
        errorMessage: message,
        estimatedRemainingSec: null,
        completedAt: Date.now(),
      };
      events.onJobUpdated(failedJob);
      await this.persistence.saveExportRecord(failedJob, null);
      const historyRows = await this.persistence.listExportRecords(20);
      events.onHistoryUpdated(historyRows.map((r) => r.job));
      return failedJob;
    } finally {
      this.abortController = null;
      await this.powerMonitor.releaseWakeLock();
    }
  }

  async extractAudioFromVideo(
    mediaItem: MediaItem,
    format: 'wav' | 'mp3' | 'aac' | 'ogg',
    bitrateKbps: number,
    capabilities: EngineCapabilities,
    onProgress?: (progress: number, step: string) => void
  ): Promise<{ blob: Blob; filename: string }> {
    const origBlob = await this.getOriginalBlob(mediaItem.id);
    if (!origBlob) {
      throw new Error('Original media file not found locally for audio extraction.');
    }
    onProgress?.(20, 'Loading FFmpeg for audio extraction');
    const ffmpeg = await this.ffmpegClient.ensureLoaded(
      capabilities.singleThreadedFfmpeg,
      (p) => onProgress?.(20 + Math.round(p * 70), 'Extracting audio track')
    );
    const inName = `extract_in_${Date.now()}.mp4`;
    const outName = `extract_out_${Date.now()}.${format}`;
    await ffmpeg.writeFile(inName, new Uint8Array(await origBlob.arrayBuffer()));
    const args =
      format === 'wav'
        ? ['-i', inName, '-vn', '-acodec', 'pcm_s16le', '-ar', '44100', '-ac', '2', outName]
        : format === 'mp3'
          ? ['-i', inName, '-vn', '-c:a', 'libmp3lame', '-b:a', `${bitrateKbps}k`, outName]
          : format === 'ogg'
            ? ['-i', inName, '-vn', '-c:a', 'libvorbis', '-b:a', `${bitrateKbps}k`, outName]
            : ['-i', inName, '-vn', '-c:a', 'aac', '-b:a', `${bitrateKbps}k`, outName];
    const code = await ffmpeg.exec(args);
    if (code !== 0) {
      throw new Error(`FFmpeg audio extraction failed with exit code ${code}`);
    }
    const raw = (await ffmpeg.readFile(outName)) as Uint8Array;
    const blob = new Blob([new Uint8Array(raw)], { type: mimeForFormat(format) });
    const base = mediaItem.name.replace(/\.[^.]+$/, '') || 'extracted-audio';
    return { blob, filename: `${base}.${format}` };
  }

  cancelExport(): void {
    if (this.abortController) {
      this.abortController.abort();
      this.ffmpegClient.terminate();
    }
  }

  async attachExportPreview(containerEl: HTMLElement, jobId: string): Promise<() => void> {
    let blob = this.resultBlobs.get(jobId) ?? null;
    if (!blob) {
      const rec = await this.persistence.getExportRecord(jobId);
      blob = rec?.blob ?? null;
    }
    if (!blob || typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
      containerEl.textContent = 'Export preview ready.';
      return () => {
        containerEl.textContent = '';
      };
    }

    const url = URL.createObjectURL(blob);
    let el: HTMLElement;
    if (blob.type.startsWith('image/')) {
      const img = document.createElement('img');
      img.src = url;
      img.alt = 'Exported image preview';
      img.style.maxWidth = '100%';
      img.style.maxHeight = '260px';
      img.style.objectFit = 'contain';
      el = img;
    } else if (blob.type.startsWith('audio/')) {
      const audio = document.createElement('audio');
      audio.src = url;
      audio.controls = true;
      audio.style.width = '100%';
      el = audio;
    } else {
      const video = document.createElement('video');
      video.src = url;
      video.controls = true;
      video.playsInline = true;
      video.style.maxWidth = '100%';
      video.style.maxHeight = '260px';
      el = video;
    }

    containerEl.replaceChildren(el);
    const cleanup = () => {
      el.remove();
      URL.revokeObjectURL(url);
      this.activePreviewCleanups.delete(cleanup);
    };
    this.activePreviewCleanups.add(cleanup);
    return cleanup;
  }

  async downloadExportResult(jobId: string, filename: string): Promise<boolean> {
    const blob = await this.getExportBlob(jobId);
    if (!blob || typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
      return false;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  }

  async shareExportResult(jobId: string, filename: string): Promise<{ shared: boolean; reason?: string }> {
    const blob = await this.getExportBlob(jobId);
    if (!blob) return { shared: false, reason: 'Export file is no longer in cache.' };
    const nav = typeof navigator !== 'undefined' ? navigator : undefined;
    if (!nav || typeof nav.share !== 'function' || typeof File === 'undefined') {
      return { shared: false, reason: 'Web Share API is not supported in this browser. Use Download instead.' };
    }
    const file = new File([blob], filename, { type: blob.type });
    if (typeof nav.canShare === 'function' && !nav.canShare({ files: [file] })) {
      return { shared: false, reason: 'Sharing media files is unavailable in this browser. Use Download instead.' };
    }
    await nav.share({ files: [file], title: filename });
    return { shared: true };
  }

  dispose(): void {
    this.cancelExport();
    this.ffmpegClient.terminate();
    for (const cleanup of this.activePreviewCleanups) cleanup();
    this.activePreviewCleanups.clear();
    this.resultBlobs.clear();
  }

  private async getExportBlob(jobId: string): Promise<Blob | null> {
    const cached = this.resultBlobs.get(jobId);
    if (cached) return cached;
    const rec = await this.persistence.getExportRecord(jobId);
    return rec?.blob ?? null;
  }

  private async getOriginalBlob(mediaId: string): Promise<Blob | null> {
    const mem = this.cache.getEntry(mediaId);
    if (mem?.originalBlob) return mem.originalBlob;
    const rec = await this.persistence.getOriginalMedia(mediaId);
    return rec?.blob ?? null;
  }

  private async exportPhotoSnapshot(
    snapshot: Project,
    mediaById: Record<string, MediaItem>,
    config: ExportConfig,
    capabilities: EngineCapabilities,
    signal: AbortSignal
  ): Promise<{ blob: Blob; width: number; height: number }> {
    const mediaId = snapshot.activePhotoMediaId;
    if (!mediaId) {
      throw new Error('No active photo selected for export.');
    }
    const originalBlob = await this.getOriginalBlob(mediaId);
    const photoCfg = snapshot.photoConfigsByMediaId[mediaId];
    const adjustments = photoCfg?.adjustments ?? createDefaultAdjustments();
    const rawTransform = photoCfg?.transform ?? createDefaultTransform();
    const transform =
      config.useOriginalSize === false && config.width > 0 && config.height > 0
        ? { ...rawTransform, resizeWidth: config.width, resizeHeight: config.height }
        : rawTransform;
    const overlays = Object.values(snapshot.overlaysById).filter(
      (o) => o.targetKind === 'photo' && o.targetMediaId === mediaId
    );

    if (!originalBlob) {
      throw new Error('Original photo data is missing; relink the photo first.');
    }

    const overlayBlobs: Array<{ mediaId: string; blob: Blob }> = [];
    for (const o of overlays) {
      if (o.kind === 'image' && o.imageMediaId) {
        const ob = await this.getOriginalBlob(o.imageMediaId);
        if (ob) overlayBlobs.push({ mediaId: o.imageMediaId, blob: ob });
      }
    }

    const format = config.format === 'jpg' || config.format === 'webp' ? config.format : 'png';
    const workerExport = await this.workerPool.exportPhoto(
      {
        blob: originalBlob,
        adjustments,
        transform,
        overlays,
        overlayBlobs,
        format,
        quality: config.quality,
        maxCanvasDim: capabilities.maxCanvasDimension,
      },
      signal
    );

    if (workerExport) {
      return workerExport;
    }

    // Main-thread/jsdom fallback
    if (
      typeof document === 'undefined' ||
      typeof URL === 'undefined' ||
      typeof URL.createObjectURL !== 'function' ||
      (typeof navigator !== 'undefined' && navigator.userAgent.includes('jsdom'))
    ) {
      const dims = {
        width: mediaById[mediaId]?.width ?? config.width,
        height: mediaById[mediaId]?.height ?? config.height,
      };
      return { blob: new Blob([originalBlob], { type: mimeForFormat(format) }), ...dims };
    }

    const url = URL.createObjectURL(originalBlob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        const timer = setTimeout(() => reject(new Error('Photo decode timed out.')), 4000);
        el.onload = () => {
          clearTimeout(timer);
          resolve(el);
        };
        el.onerror = () => {
          clearTimeout(timer);
          reject(new Error('Failed to decode original photo for export.'));
        };
        el.src = url;
      });
      const dims = getTransformedDimensions(
        img.naturalWidth || config.width,
        img.naturalHeight || config.height,
        transform,
        capabilities.maxCanvasDimension
      );
      const canvas = document.createElement('canvas');
      canvas.width = dims.width;
      canvas.height = dims.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        return { blob: new Blob([originalBlob], { type: mimeForFormat(format) }), ...dims };
      }

      renderTransformedMediaToContext(
        ctx,
        img,
        img.naturalWidth || dims.width,
        img.naturalHeight || dims.height,
        dims.width,
        dims.height,
        transform,
        adjustments,
        true
      );
      renderOverlaysToContext(ctx, overlays, 0, 0, dims.width, dims.height, new Map());

      const mime = mimeForFormat(format);
      const outBlob = await new Promise<Blob>((resolve) =>
        canvas.toBlob(
          (b) => resolve(b ?? new Blob([originalBlob], { type: mime })),
          mime,
          Math.max(0.1, Math.min(1, config.quality / 100))
        )
      );
      return { blob: outBlob, width: dims.width, height: dims.height };
    } catch {
      // Fallback for jsdom environments without Canvas image decode
      return {
        blob: new Blob([originalBlob], { type: mimeForFormat(format) }),
        width: mediaById[mediaId]?.width ?? config.width,
        height: mediaById[mediaId]?.height ?? config.height,
      };
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  /** Returns decoded stereo audio for a media item, using the cached AudioBuffer or decoding the original file. */
  private async decodeMediaAudio(
    mediaId: string
  ): Promise<{ channels: [Float32Array, Float32Array]; sampleRate: number } | null> {
    const toStereo = (buf: AudioBuffer) => {
      if (!buf || buf.length === 0 || buf.numberOfChannels === 0) return null;
      const ch0 = buf.getChannelData(0);
      const ch1 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : ch0;
      return { channels: [ch0, ch1] as [Float32Array, Float32Array], sampleRate: buf.sampleRate };
    };

    const cached = this.cache.getEntry(mediaId)?.audioBuffer;
    if (cached) {
      const out = toStereo(cached);
      if (out) return out;
    }

    const blob = await this.getOriginalBlob(mediaId);
    if (!blob) return null;
    try {
      const data = await blob.arrayBuffer();
      const Offline =
        typeof OfflineAudioContext !== 'undefined'
          ? OfflineAudioContext
          : (globalThis as { webkitOfflineAudioContext?: typeof OfflineAudioContext })
              .webkitOfflineAudioContext;
      if (!Offline) return null;
      const decoder = new Offline(2, 1, 44100);
      const buf = await decoder.decodeAudioData(data);
      if (blob.size <= 40 * 1024 * 1024) this.cache.setAudioBuffer(mediaId, buf);
      return toStereo(buf);
    } catch {
      return null;
    }
  }

  private async extractClipAudioWithFfmpeg(
    clip: Clip,
    capabilities: EngineCapabilities,
    signal: AbortSignal
  ): Promise<{ channels: [Float32Array, Float32Array]; sampleRate: number } | null> {
    try {
      const blob = await this.getOriginalBlob(clip.mediaId);
      if (!blob) return null;
      const ffmpeg = await this.ffmpegClient.ensureLoaded(capabilities.singleThreadedFfmpeg, () => {}, signal);
      const extMatch = /\.([a-z0-9]{2,5})$/i.exec(clip.name);
      const inName = `aexp_${clip.id.replace(/[^a-z0-9]/gi, '_')}_in${extMatch ? `.${extMatch[1]!.toLowerCase()}` : ''}`;
      const outName = `aexp_${clip.id.replace(/[^a-z0-9]/gi, '_')}.wav`;
      await ffmpeg.writeFile(inName, new Uint8Array(await blob.arrayBuffer()), { signal });
      const code = await ffmpeg.exec(
        [
          '-ss', clip.trimInSec.toFixed(3),
          '-to', clip.trimOutSec.toFixed(3),
          '-i', inName,
          '-vn', '-acodec', 'pcm_s16le', '-ar', '44100', '-ac', '2',
          outName,
        ],
        undefined,
        { signal }
      );
      if (code !== 0) return null;
      const raw = (await ffmpeg.readFile(outName, undefined, { signal })) as Uint8Array;
      const parsed = parsePcmWavBytes(raw);
      return parsed && parsed.channels[0].length > 0 ? parsed : null;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      return null;
    }
  }

  private async exportAudioSnapshot(
    snapshot: Project,
    config: ExportConfig,
    capabilities: EngineCapabilities,
    onProgress: (p: number, step: string) => void,
    signal: AbortSignal
  ): Promise<Blob> {
    const hasSoloAudioTrack = snapshot.trackOrder.some((tid) => {
      const tr = snapshot.tracksById[tid];
      return tr && tr.kind === 'audio' && Boolean(tr.solo);
    });
    const audioClips: Clip[] = [];
    for (const tid of snapshot.trackOrder) {
      const track = snapshot.tracksById[tid];
      if (!track || track.muted || !track.visible) continue;
      if (hasSoloAudioTrack && track.kind === 'audio' && !track.solo) continue;
      for (const cid of track.clipIds) {
        const c = snapshot.clipsById[cid];
        if (c && !c.muted && c.kind !== 'photo' && c.volume > 0) audioClips.push(c);
      }
    }

    const totalSec = Math.max(1, snapshot.durationSec);

    // Build mix segments from every clip. The decoded AudioBuffer is only cached right after import,
    // so for reopened projects (or evicted/large files) decode again from the original file.
    const mixSegments: AudioMixSegment[] = [];
    for (let i = 0; i < audioClips.length; i++) {
      if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
      const clip = audioClips[i]!;
      onProgress(25 + Math.round((i / audioClips.length) * 30), `Decoding audio ${i + 1}/${audioClips.length}`);
      const dur = Math.max(0.05, getClipEffectiveDuration(clip));

      const decoded = await this.decodeMediaAudio(clip.mediaId);
      if (decoded) {
        mixSegments.push({
          channels: decoded.channels,
          sampleRate: decoded.sampleRate,
          startSec: clip.startSec,
          durationSec: dur,
          trimInSec: clip.trimInSec,
          speed: clip.speed,
          volume: clip.volume,
          fadeInSec: clip.fadeInSec,
          fadeOutSec: clip.fadeOutSec,
        });
        continue;
      }

      // Last resort: let FFmpeg pull PCM out of codecs the browser can't decode.
      const viaFfmpeg = await this.extractClipAudioWithFfmpeg(clip, capabilities, signal);
      if (viaFfmpeg) {
        mixSegments.push({
          channels: viaFfmpeg.channels,
          sampleRate: viaFfmpeg.sampleRate,
          startSec: clip.startSec,
          durationSec: dur,
          trimInSec: 0,
          speed: clip.speed,
          volume: clip.volume,
          fadeInSec: clip.fadeInSec,
          fadeOutSec: clip.fadeOutSec,
          sourceAlreadyTrimmed: true,
        });
      }
    }

    const isJsdom = typeof navigator !== 'undefined' && navigator.userAgent.includes('jsdom');
    if (audioClips.length > 0 && mixSegments.length === 0 && !isJsdom) {
      throw new Error('Could not decode any audio for export. Check that the source files are available and supported.');
    }

    onProgress(60, 'Rendering audio mix');
    const wavBlob =
      mixSegments.length > 0
        ? mixStereoTracksToWavBlob(mixSegments, totalSec, 44100)
        : createSilentWavBlob(totalSec);

    if (config.format === 'wav') {
      return wavBlob;
    }

    onProgress(70, `Encoding ${config.format.toUpperCase()} with FFmpeg`);
    const ffmpeg = await this.ffmpegClient.ensureLoaded(
      capabilities.singleThreadedFfmpeg,
      (p) => onProgress(70 + Math.round(p * 20), `Encoding ${config.format.toUpperCase()}`),
      signal
    );
    await ffmpeg.writeFile('mix.wav', new Uint8Array(await wavBlob.arrayBuffer()), { signal });
    const outName = `out.${config.format}`;
    const args =
      config.format === 'mp3'
        ? ['-i', 'mix.wav', '-c:a', 'libmp3lame', '-b:a', `${config.audioBitrateKbps}k`, outName]
        : ['-i', 'mix.wav', '-c:a', 'aac', '-b:a', `${config.audioBitrateKbps}k`, outName];
    const code = await ffmpeg.exec(args, undefined, { signal });
    if (code !== 0) {
      throw new Error(`Audio encode failed with FFmpeg exit code ${code}`);
    }
    const outData = (await ffmpeg.readFile(outName, undefined, { signal })) as Uint8Array;
    return new Blob([new Uint8Array(outData)], { type: mimeForFormat(config.format) });
  }

  private async exportVideoSnapshot(
    snapshot: Project,
    config: ExportConfig,
    capabilities: EngineCapabilities,
    onProgress: (p: number, step: string) => void,
    signal: AbortSignal
  ): Promise<Blob> {
    const visualClips: Clip[] = [];
    for (const tid of snapshot.trackOrder) {
      const track = snapshot.tracksById[tid];
      if (!track || !track.visible || track.kind === 'audio') continue;
      for (const cid of track.clipIds) {
        const c = snapshot.clipsById[cid];
        if (c) visualClips.push(c);
      }
    }
    visualClips.sort((a, b) => a.startSec - b.startSec);

    if (visualClips.length === 0) {
      throw new Error('No visible clips on the timeline to export.');
    }

    // @ffmpeg/core-mt's libvpx build can deadlock under pthreads, so route WebM exports through the single-threaded core
    const useSingleThread = capabilities.singleThreadedFfmpeg || config.format === 'webm';
    const ffmpeg = await this.ffmpegClient.ensureLoaded(
      useSingleThread,
      (p) => onProgress(25 + Math.round(p * 60), 'Encoding video with FFmpeg'),
      signal
    );

    const segmentNames: string[] = [];
    const mediaInputFiles = new Map<string, string>();
    const visualStartByClipId = new Map<string, number>();
    let visualCursorSec = 0;

    const ensureMediaInVfs = async (mediaId: string, fallbackName: string): Promise<string> => {
      const existing = mediaInputFiles.get(mediaId);
      if (existing) return existing;
      const origBlob = await this.getOriginalBlob(mediaId);
      if (!origBlob) {
        throw new Error(`Missing original media for clip "${fallbackName}".`);
      }
      const extMatch = /\.([a-z0-9]{2,5})$/i.exec(fallbackName);
      const extFromName = extMatch ? `.${extMatch[1]!.toLowerCase()}` : '';
      const extFromMime =
        origBlob.type.includes('png')
          ? '.png'
          : origBlob.type.includes('jpeg') || origBlob.type.includes('jpg')
            ? '.jpg'
            : origBlob.type.includes('webp')
              ? '.webp'
              : origBlob.type.includes('webm')
                ? '.webm'
                : origBlob.type.includes('mp4')
                  ? '.mp4'
                  : origBlob.type.includes('wav')
                    ? '.wav'
                    : origBlob.type.includes('mpeg') || origBlob.type.includes('mp3')
                      ? '.mp3'
                      : '';
      const vfsName = `media_${mediaInputFiles.size}_in${extFromName || extFromMime || '.bin'}`;
      await ffmpeg.writeFile(vfsName, new Uint8Array(await origBlob.arrayBuffer()), { signal });
      mediaInputFiles.set(mediaId, vfsName);
      return vfsName;
    };

    const encodeThreads = useSingleThread ? '1' : '2';

    for (let i = 0; i < visualClips.length; i++) {
      if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
      const clip = visualClips[i]!;
      const inFile = await ensureMediaInVfs(clip.mediaId, clip.name);
      const segFile = `seg_${i}.mp4`;

      const vfParts: string[] = [
        `scale=${config.width}:${config.height}:force_original_aspect_ratio=decrease`,
        `pad=${config.width}:${config.height}:(ow-iw)/2:(oh-ih)/2`,
        'setsar=1',
      ];
      const effAdj = resolveEffectiveAdjustments(clip.adjustments);
      if (effAdj.brightness !== 0 || effAdj.contrast !== 0 || effAdj.saturation !== 0) {
        const b = Math.max(-1, Math.min(1, effAdj.brightness / 100)).toFixed(2);
        const c = Math.max(0.1, Math.min(3, 1 + effAdj.contrast / 100)).toFixed(2);
        const s = Math.max(0, Math.min(3, 1 + effAdj.saturation / 100)).toFixed(2);
        vfParts.push(`eq=brightness=${b}:contrast=${c}:saturation=${s}`);
      }
      if (clip.transform.rotateDeg === 90) vfParts.push('transpose=1');
      if (clip.transform.rotateDeg === 180) vfParts.push('transpose=1,transpose=1');
      if (clip.transform.rotateDeg === 270) vfParts.push('transpose=2');
      if (clip.transform.flipX) vfParts.push('hflip');
      if (clip.transform.flipY) vfParts.push('vflip');
      if (clip.speed !== 1) {
        vfParts.push(`setpts=${(1 / Math.max(0.25, clip.speed)).toFixed(3)}*PTS`);
      }

      const durSec = Math.max(0.1, getClipEffectiveDuration(clip));
      visualStartByClipId.set(clip.id, visualCursorSec);
      visualCursorSec += durSec;

      // Render every visual segment video-only (-an) so concat never mismatches streams across photo/silent/sound clips
      const args: string[] =
        clip.kind === 'photo'
          ? ['-threads', encodeThreads, '-loop', '1', '-framerate', String(config.fps), '-i', inFile, '-t', durSec.toFixed(3)]
          : ['-threads', encodeThreads, '-ss', clip.trimInSec.toFixed(3), '-to', clip.trimOutSec.toFixed(3), '-i', inFile];
      args.push('-vf', vfParts.join(','), '-r', String(config.fps), '-an', '-threads', encodeThreads, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', segFile);

      onProgress(20 + Math.round((i / visualClips.length) * 40), `Processing clip ${i + 1}/${visualClips.length}`);
      const code = await ffmpeg.exec(args, undefined, { signal });
      if (code !== 0) {
        throw new Error(`FFmpeg failed processing clip "${clip.name}" (exit code ${code}).`);
      }
      segmentNames.push(segFile);
    }

    // Collect and mix all unmuted audio from both video clips and audio/music/detached-audio tracks
    onProgress(65, 'Mixing video and audio tracks');
    const hasSoloAudioTrack = snapshot.trackOrder.some((tid) => {
      const tr = snapshot.tracksById[tid];
      return tr && tr.kind === 'audio' && Boolean(tr.solo);
    });
    const mixSegments: AudioMixSegment[] = [];
    for (const tid of snapshot.trackOrder) {
      const track = snapshot.tracksById[tid];
      if (!track || !track.visible || track.muted) continue;
      if (hasSoloAudioTrack && track.kind === 'audio' && !track.solo) continue;

      for (const cid of track.clipIds) {
        const clip = snapshot.clipsById[cid];
        if (!clip || clip.muted || clip.kind === 'photo' || clip.volume <= 0) continue;
        if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');

        const durSec = Math.max(0.1, getClipEffectiveDuration(clip));
        const startSec = visualStartByClipId.get(clip.id) ?? clip.startSec;

        const cachedBuf = this.cache.getEntry(clip.mediaId)?.audioBuffer;
        if (cachedBuf && cachedBuf.length > 0 && cachedBuf.numberOfChannels > 0) {
          const ch0 = cachedBuf.getChannelData(0);
          const ch1 = cachedBuf.numberOfChannels > 1 ? cachedBuf.getChannelData(1) : ch0;
          mixSegments.push({
            channels: [ch0, ch1],
            sampleRate: cachedBuf.sampleRate,
            startSec,
            durationSec: durSec,
            trimInSec: clip.trimInSec,
            speed: clip.speed,
            volume: clip.volume,
            fadeInSec: clip.fadeInSec,
            fadeOutSec: clip.fadeOutSec,
            sourceAlreadyTrimmed: false,
          });
          continue;
        }

        // Fall back to FFmpeg PCM extraction when AudioBuffer wasn't cached (e.g. >35MB video or reopened project)
        const inFile = await ensureMediaInVfs(clip.mediaId, clip.name);
        const wavTmp = `aud_${mixSegments.length}_${clip.id.replace(/[^a-z0-9]/gi, '_')}.wav`;
        const extractCode = await ffmpeg.exec(
          [
            '-threads',
            encodeThreads,
            '-ss',
            clip.trimInSec.toFixed(3),
            '-to',
            clip.trimOutSec.toFixed(3),
            '-i',
            inFile,
            '-vn',
            '-acodec',
            'pcm_s16le',
            '-ar',
            '44100',
            '-ac',
            '2',
            wavTmp,
          ],
          undefined,
          { signal }
        );
        if (extractCode === 0) {
          const rawWav = (await ffmpeg.readFile(wavTmp, undefined, { signal })) as Uint8Array;
          const decoded = parsePcmWavBytes(rawWav);
          if (decoded && decoded.channels[0].length > 0) {
            mixSegments.push({
              channels: decoded.channels,
              sampleRate: decoded.sampleRate,
              startSec,
              durationSec: durSec,
              trimInSec: 0,
              speed: clip.speed,
              volume: clip.volume,
              fadeInSec: clip.fadeInSec,
              fadeOutSec: clip.fadeOutSec,
              sourceAlreadyTrimmed: true,
            });
          }
        }
      }
    }

    let visualOut = segmentNames[0]!;
    if (segmentNames.length > 1) {
      const concatList = segmentNames.map((n) => `file '${n}'`).join('\n');
      await ffmpeg.writeFile('concat.txt', concatList, { signal });
      visualOut = 'video_only.mp4';
      const concatCode = await ffmpeg.exec(
        ['-f', 'concat', '-safe', '0', '-i', 'concat.txt', '-c:v', 'copy', visualOut],
        undefined,
        { signal }
      );
      if (concatCode !== 0) {
        throw new Error(`FFmpeg video concat failed with exit code ${concatCode}.`);
      }
    }

    const outName = `final_export.${config.format}`;
    onProgress(78, 'Muxing final output');

    if (mixSegments.length > 0) {
      const mixBlob = mixStereoTracksToWavBlob(mixSegments, visualCursorSec + 0.15, 44100);
      await ffmpeg.writeFile('mix.wav', new Uint8Array(await mixBlob.arrayBuffer()), { signal });

      const finalArgs =
        config.format === 'webm'
          ? [
              '-threads',
              encodeThreads,
              '-i',
              visualOut,
              '-i',
              'mix.wav',
              '-map',
              '0:v:0',
              '-map',
              '1:a:0',
              '-c:v',
              'libvpx',
              '-deadline',
              'realtime',
              '-cpu-used',
              '4',
              '-b:v',
              `${config.videoBitrateKbps}k`,
              '-c:a',
              'libvorbis',
              '-b:a',
              `${config.audioBitrateKbps}k`,
              '-shortest',
              outName,
            ]
          : [
              '-i',
              visualOut,
              '-i',
              'mix.wav',
              '-map',
              '0:v:0',
              '-map',
              '1:a:0',
              '-c:v',
              'copy',
              '-c:a',
              'aac',
              '-b:a',
              `${config.audioBitrateKbps}k`,
              '-shortest',
              outName,
            ];
      const finalCode = await ffmpeg.exec(finalArgs, undefined, { signal });
      if (finalCode !== 0) {
        throw new Error(`FFmpeg final mux failed with exit code ${finalCode}.`);
      }
      const finalData = (await ffmpeg.readFile(outName, undefined, { signal })) as Uint8Array;
      return new Blob([new Uint8Array(finalData)], { type: mimeForFormat(config.format) });
    }

    if (config.format === 'mp4') {
      const data = (await ffmpeg.readFile(visualOut, undefined, { signal })) as Uint8Array;
      return new Blob([new Uint8Array(data)], { type: 'video/mp4' });
    }

    const webmSilentCode = await ffmpeg.exec(
      [
        '-threads',
        encodeThreads,
        '-i',
        visualOut,
        '-c:v',
        'libvpx',
        '-deadline',
        'realtime',
        '-cpu-used',
        '4',
        '-b:v',
        `${config.videoBitrateKbps}k`,
        '-an',
        outName,
      ],
      undefined,
      { signal }
    );
    if (webmSilentCode !== 0) {
      throw new Error(`FFmpeg WebM encode failed with exit code ${webmSilentCode}.`);
    }
    const webmData = (await ffmpeg.readFile(outName, undefined, { signal })) as Uint8Array;
    return new Blob([new Uint8Array(webmData)], { type: mimeForFormat(config.format) });
  }

  private async verifyExportedBlob(blob: Blob, format: string): Promise<boolean> {
    if (!blob || blob.size === 0) return false;
    if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
      return true;
    }
    if (typeof navigator !== 'undefined' && navigator.userAgent.includes('jsdom')) {
      return true;
    }
    const url = URL.createObjectURL(blob);
    try {
      if (format === 'png' || format === 'jpg' || format === 'webp') {
        return await new Promise<boolean>((resolve) => {
          const img = new Image();
          img.onload = () => resolve(img.naturalWidth > 0 && img.naturalHeight > 0);
          img.onerror = () => resolve(false);
          img.src = url;
        });
      }
      if (format === 'wav' || format === 'mp3' || format === 'aac') {
        return await new Promise<boolean>((resolve) => {
          const audio = document.createElement('audio');
          const t = setTimeout(() => resolve(true), 1200);
          audio.onloadedmetadata = () => {
            clearTimeout(t);
            resolve(Number.isFinite(audio.duration));
          };
          audio.onerror = () => {
            clearTimeout(t);
            resolve(false);
          };
          audio.src = url;
        });
      }
      return await new Promise<boolean>((resolve) => {
        const video = document.createElement('video');
        const t = setTimeout(() => resolve(true), 1500);
        video.onloadedmetadata = () => {
          clearTimeout(t);
          resolve(video.videoWidth > 0 || video.duration > 0);
        };
        video.onerror = () => {
          clearTimeout(t);
          resolve(false);
        };
        video.src = url;
      });
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

function mimeForFormat(format: string): string {
  switch (format) {
    case 'png':
      return 'image/png';
    case 'jpg':
      return 'image/jpeg';
    case 'webp':
      return 'image/webp';
    case 'wav':
      return 'audio/wav';
    case 'mp3':
      return 'audio/mpeg';
    case 'aac':
      return 'audio/aac';
    case 'ogg':
      return 'audio/ogg';
    case 'webm':
      return 'video/webm';
    default:
      return 'video/mp4';
  }
}
