import type { EngineCapabilities } from '../capabilities/detector';
import {
  createDefaultAdjustments,
  createDefaultTransform,
} from '../project-model/defaults';
import { getClipEffectiveDuration } from '../project-model/math';
import { FILTER_PRESETS } from '../project-model/presets';
import type {
  Clip,
  CompareMode,
  EditorMode,
  MediaItem,
  OverlayBoxGeometry,
  PreviewQuality,
  Project,
  SelectionType,
  StageGeometry,
  StageRect,
} from '../project-model/types';
import type { MediaMemoryCache } from '../proxies/lruCache';
import {
  getTransformedDimensions,
  hasNonDefaultAdjustments,
  renderOverlaysToContext,
  renderTransformedMediaToContext,
} from '../workers/imageProcessing';
import { computeClipAudioGain, PreviewAudioMixer } from './audioMixer';

export interface PlayheadState {
  currentTimeSec: number;
  isPlaying: boolean;
  playbackRate: number;
}

export interface ScrubState {
  isScrubbing: boolean;
  scrubTimeSec: number;
}

export interface PreviewStatusState {
  status: 'empty' | 'loading' | 'ready' | 'unsupported' | 'error';
  stepName: string;
  progress: number;
  errorMessage: string | null;
  unsupportedReason: string | null;
  suggestedAlternatives: string[];
  qualitySteppedDown: boolean;
  effectivePreviewScale: number;
  lastFrameTimeMs: number;
  p50FrameTimeMs: number;
  p95FrameTimeMs: number;
}

export interface PreviewStageOptions {
  mode?: EditorMode;
  cropMode?: boolean;
}

interface AttachedContainer {
  el: HTMLElement;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D | null;
  resizeObserver: ResizeObserver | null;
  width: number;
  height: number;
}

export class PreviewEngine {
  private cache: MediaMemoryCache;
  private audioMixer: PreviewAudioMixer;
  private masterMuted = false;
  private masterVolume = 1;
  private capabilities: EngineCapabilities;
  private previewQuality: PreviewQuality = 'auto';

  private project: Project;
  private mediaById: Record<string, MediaItem> = {};
  private selectedIds: string[] = [];
  private selectionType: SelectionType = 'none';

  private playhead: PlayheadState = {
    currentTimeSec: 0,
    isPlaying: false,
    playbackRate: 1,
  };
  private scrub: ScrubState = {
    isScrubbing: false,
    scrubTimeSec: 0,
  };
  private stageZoom: number | 'fit' | 'fill' = 'fit';
  private panX = 0;
  private panY = 0;
  private compareMode: CompareMode = 'off';
  private compareSplitPosition = 0.5;
  private safeAreaGuides = false;
  private ruleOfThirdsGuides = false;
  private stageGeometry: StageGeometry;
  private previewStatus: PreviewStatusState = {
    status: 'empty',
    stepName: 'Idle',
    progress: 0,
    errorMessage: null,
    unsupportedReason: null,
    suggestedAlternatives: [],
    qualitySteppedDown: false,
    effectivePreviewScale: 1,
    lastFrameTimeMs: 0,
    p50FrameTimeMs: 0,
    p95FrameTimeMs: 0,
  };

  private attached: AttachedContainer | null = null;
  private videoPool = new Map<string, HTMLVideoElement>();
  private imagePool = new Map<string, HTMLImageElement>();
  private loadingImages = new Set<string>();
  private lastVideoSeekAt = new Map<string, number>();

  private rafId: number | null = null;
  private lastTickAt = 0;
  private frameTimesMs: number[] = [];
  private consecutiveSlowFrames = 0;
  private consecutiveFastFrames = 0;
  private pausedForHidden = false;
  private renderScheduled = false;
  private lastRenderAt = 0;
  private lastPlayheadEmitAt = 0;
  private scratchPool: Array<{ canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }> = [];
  private scratchCursor = 0;
  private cropEditing = false;
  private loopPlayback = false;

  private playheadListeners = new Set<(s: PlayheadState) => void>();
  private scrubListeners = new Set<(s: ScrubState) => void>();
  private geometryListeners = new Set<(g: StageGeometry) => void>();
  private statusListeners = new Set<(s: PreviewStatusState) => void>();

  constructor(
    initialProject: Project,
    capabilities: EngineCapabilities,
    cache: MediaMemoryCache
  ) {
    this.project = initialProject;
    this.capabilities = capabilities;
    this.cache = cache;
    this.audioMixer = new PreviewAudioMixer(cache);
    this.stageGeometry = this.computeGeometry(800, 450);
  }

  setCapabilities(capabilities: EngineCapabilities): void {
    this.capabilities = capabilities;
    this.scheduleRender();
  }

  setPreviewQuality(quality: PreviewQuality): void {
    this.previewQuality = quality;
    if (quality === 'full') {
      this.previewStatus = {
        ...this.previewStatus,
        qualitySteppedDown: false,
        effectivePreviewScale: 1,
      };
    } else if (quality === 'draft') {
      this.previewStatus = {
        ...this.previewStatus,
        qualitySteppedDown: false,
        effectivePreviewScale: 0.5,
      };
    } else {
      const autoScale =
        this.capabilities.effectiveTier === 'C'
          ? 0.55
          : this.capabilities.effectiveTier === 'B'
            ? 0.75
            : 1;
      this.previewStatus = {
        ...this.previewStatus,
        qualitySteppedDown: false,
        effectivePreviewScale: autoScale,
      };
    }
    this.emitStatus();
    this.scheduleRender();
  }

  setGuides(safeArea?: boolean, ruleOfThirds?: boolean): void {
    if (safeArea !== undefined) this.safeAreaGuides = safeArea;
    if (ruleOfThirds !== undefined) this.ruleOfThirdsGuides = ruleOfThirds;
    this.recomputeGeometry();
    this.scheduleRender();
  }

  setStageZoom(zoom: number | 'fit' | 'fill' | '50%' | '100%'): void {
    if (zoom === '50%') this.stageZoom = 0.5;
    else if (zoom === '100%') this.stageZoom = 1;
    else this.stageZoom = zoom;
    this.recomputeGeometry();
    this.scheduleRender();
  }

  setStagePan(panX: number, panY: number): void {
    this.panX = panX;
    this.panY = panY;
    this.recomputeGeometry();
    this.scheduleRender();
  }

  setCompareMode(mode: CompareMode, splitPosition = 0.5): void {
    this.compareMode = mode;
    this.compareSplitPosition = Math.max(0.05, Math.min(0.95, splitPosition));
    this.recomputeGeometry();
    this.scheduleRender();
  }

  setPausedForVisibility(hidden: boolean): void {
    this.pausedForHidden = hidden;
    if (hidden && this.playhead.isPlaying) {
      this.pause();
    }
  }

  setLoopPlayback(loop: boolean): void {
    this.loopPlayback = loop;
  }

  setMasterAudio(muted: boolean, volume: number): void {
    this.masterMuted = muted;
    this.masterVolume = Math.max(0, Math.min(1, volume));
    this.audioMixer.setMasterAudio(muted, this.masterVolume);
    if (this.playhead.isPlaying) {
      this.audioMixer.updateLiveVolumes(this.project, this.playhead.currentTimeSec);
      this.syncActiveVideoAudio(false);
    }
  }

  generatePresetThumbnails(): Record<string, string> {
    if (typeof document === 'undefined') return {};
    let source: CanvasImageSource | null = null;
    let srcW = 160;
    let srcH = 90;
    let transform = createDefaultTransform();

    if (this.project.mode === 'photo' && this.project.activePhotoMediaId) {
      const m = this.mediaById[this.project.activePhotoMediaId];
      const img = m ? this.resolveBitmapOrImage(m.id) : null;
      if (img) {
        source = img;
        srcW = (img as { width?: number }).width || m?.width || 160;
        srcH = (img as { height?: number }).height || m?.height || 90;
        transform = this.project.photoConfigsByMediaId[this.project.activePhotoMediaId]?.transform ?? transform;
      }
    } else {
      const clips = this.getActiveVisualClipsAt(this.playhead.currentTimeSec);
      const firstClip = clips[0] ?? Object.values(this.project.clipsById).find((c) => c.kind !== 'audio' && c.kind !== 'music');
      if (firstClip) {
        const m = this.mediaById[firstClip.mediaId];
        if (m?.kind === 'photo') {
          const img = this.resolveBitmapOrImage(m.id);
          if (img) {
            source = img;
            srcW = (img as { width?: number }).width || m.width || 160;
            srcH = (img as { height?: number }).height || m.height || 90;
            transform = firstClip.transform;
          }
        } else if (m?.kind === 'video') {
          const v = this.videoPool.get(m.id);
          if (v && v.readyState >= 2 && v.videoWidth > 0) {
            source = v;
            srcW = v.videoWidth;
            srcH = v.videoHeight;
            transform = firstClip.transform;
          }
        }
      }
    }

    if (!source) return {};
    const c = document.createElement('canvas');
    c.width = 72;
    c.height = 48;
    const ctx = c.getContext('2d');
    if (!ctx) return {};

    const out: Record<string, string> = {};
    for (const presetId of Object.keys(FILTER_PRESETS)) {
      try {
        const adj = { ...createDefaultAdjustments(), presetId: presetId === 'none' ? null : presetId };
        renderTransformedMediaToContext(ctx, source, srcW, srcH, c.width, c.height, transform, adj, true);
        out[presetId] = c.toDataURL('image/jpeg', 0.72);
      } catch {
        // ignore tainted/unavailable canvas readback
      }
    }
    return out;
  }

  updateState(
    project: Project,
    mediaItems: MediaItem[],
    selectedIds: string[],
    selectionType: SelectionType
  ): void {
    this.project = project;
    const map: Record<string, MediaItem> = {};
    for (const item of mediaItems) map[item.id] = item;
    this.mediaById = map;
    this.selectedIds = selectedIds;
    this.selectionType = selectionType;

    this.refreshStatusFromState();
    this.recomputeGeometry();
    this.audioMixer.preload(this.project);
    if (this.project.mode !== 'video') {
      this.pauseVideos();
    } else if (this.playhead.isPlaying) {
      this.audioMixer.updateLiveVolumes(this.project, this.playhead.currentTimeSec);
      this.syncActiveVideoAudio(false);
    }
    this.scheduleRender();
  }

  setPlayhead(timeSec: number): void {
    const clamped = Math.max(0, Math.min(this.project.durationSec, timeSec));
    this.playhead = { ...this.playhead, currentTimeSec: clamped };
    this.emitPlayhead();
    if (this.playhead.isPlaying) {
      this.audioMixer.startPlayback(this.project, clamped, this.playhead.playbackRate);
      this.syncActiveVideoAudio(true);
    }
    this.scheduleRender();
  }

  setSpeed(rate: number): void {
    const safeRate = Math.max(-4, Math.min(4, rate));
    this.playhead = { ...this.playhead, playbackRate: safeRate };
    this.emitPlayhead();
    if (this.playhead.isPlaying) {
      this.audioMixer.startPlayback(this.project, this.playhead.currentTimeSec, safeRate);
      this.syncActiveVideoAudio(false);
    }
  }

  play(): void {
    if (this.playhead.isPlaying || this.pausedForHidden) return;
    const start =
      this.playhead.currentTimeSec >= this.project.durationSec - 0.02
        ? 0
        : this.playhead.currentTimeSec;
    this.playhead = {
      ...this.playhead,
      currentTimeSec: start,
      isPlaying: true,
      playbackRate: this.playhead.playbackRate === 0 ? 1 : this.playhead.playbackRate,
    };
    this.lastTickAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.audioMixer.unlock();
    this.audioMixer.startPlayback(this.project, start, this.playhead.playbackRate);
    this.syncActiveVideoAudio(true);
    this.emitPlayhead();
    this.startLoop();
  }

  pause(): void {
    if (!this.playhead.isPlaying) return;
    this.playhead = { ...this.playhead, isPlaying: false };
    this.audioMixer.stopAll();
    this.pauseVideos();
    this.stopLoop();
    this.emitPlayhead();
    this.scheduleRender();
  }

  beginScrub(timeSec: number): void {
    if (this.playhead.isPlaying) {
      this.pause();
    }
    const clamped = Math.max(0, Math.min(this.project.durationSec, timeSec));
    this.scrub = { isScrubbing: true, scrubTimeSec: clamped };
    this.playhead = { ...this.playhead, currentTimeSec: clamped };
    this.emitScrub();
    this.emitPlayhead();
    this.scheduleRender();
  }

  scrubTo(timeSec: number): void {
    const clamped = Math.max(0, Math.min(this.project.durationSec, timeSec));
    this.scrub = { isScrubbing: true, scrubTimeSec: clamped };
    this.playhead = { ...this.playhead, currentTimeSec: clamped };
    this.emitScrub();
    this.emitPlayhead();
    this.scheduleRender();
  }

  endScrub(): void {
    this.scrub = { ...this.scrub, isScrubbing: false };
    this.emitScrub();
    this.scheduleRender();
  }

  retry(): void {
    this.refreshStatusFromState();
    this.scheduleRender();
  }

  attachPreview(containerEl: HTMLElement, options?: PreviewStageOptions): () => void {
    this.detachCurrent();
    this.cropEditing = Boolean(options?.cropMode);

    const canvas = document.createElement('canvas');
    canvas.dataset.engineOwned = 'true';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.touchAction = 'none';
    containerEl.replaceChildren(canvas);

    const rect = containerEl.getBoundingClientRect();
    const w = Math.max(160, Math.round(rect.width || containerEl.clientWidth || 640));
    const h = Math.max(120, Math.round(rect.height || containerEl.clientHeight || 360));
    const ctx = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (!entry || !this.attached) return;
        const cw = Math.max(160, Math.round(entry.contentRect.width));
        const ch = Math.max(120, Math.round(entry.contentRect.height));
        if (cw !== this.attached.width || ch !== this.attached.height) {
          this.attached.width = cw;
          this.attached.height = ch;
          this.resizeCanvas(this.attached);
          this.recomputeGeometry();
          this.renderFrameNow();
        }
      });
      ro.observe(containerEl);
    }

    this.attached = { el: containerEl, canvas, ctx, resizeObserver: ro, width: w, height: h };
    this.resizeCanvas(this.attached);
    this.recomputeGeometry();
    this.renderFrameNow();

    return () => {
      if (this.attached?.el === containerEl) {
        this.detachCurrent();
      }
    };
  }

  getPlayheadState(): PlayheadState {
    return this.playhead;
  }

  getScrubState(): ScrubState {
    return this.scrub;
  }

  getStageGeometry(): StageGeometry {
    return this.stageGeometry;
  }

  getStatusState(): PreviewStatusState {
    return this.previewStatus;
  }

  subscribePlayhead(listener: (state: PlayheadState) => void): () => void {
    this.playheadListeners.add(listener);
    return () => this.playheadListeners.delete(listener);
  }

  subscribeScrub(listener: (state: ScrubState) => void): () => void {
    this.scrubListeners.add(listener);
    return () => this.scrubListeners.delete(listener);
  }

  subscribeGeometry(listener: (geom: StageGeometry) => void): () => void {
    this.geometryListeners.add(listener);
    return () => this.geometryListeners.delete(listener);
  }

  subscribeStatus(listener: (status: PreviewStatusState) => void): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  dispose(): void {
    this.pause();
    this.detachCurrent();
    this.audioMixer.dispose();
    for (const v of this.videoPool.values()) {
      v.pause();
      v.removeAttribute('src');
      v.load();
    }
    this.videoPool.clear();
    this.imagePool.clear();
    this.playheadListeners.clear();
    this.scrubListeners.clear();
    this.geometryListeners.clear();
    this.statusListeners.clear();
  }

  private detachCurrent(): void {
    if (!this.attached) return;
    this.attached.resizeObserver?.disconnect();
    this.attached.canvas.remove();
    this.attached = null;
  }

  private resizeCanvas(att: AttachedContainer): void {
    const dprCap =
      this.capabilities.effectiveTier === 'C'
        ? 1
        : this.capabilities.effectiveTier === 'B'
          ? 1.5
          : 2;
    const dpr = Math.min(
      dprCap,
      typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1
    );
    const scale = this.previewStatus.effectivePreviewScale;
    const targetW = Math.min(
      this.capabilities.maxCanvasDimension,
      Math.max(1, Math.round(att.width * dpr * scale))
    );
    const targetH = Math.min(
      this.capabilities.maxCanvasDimension,
      Math.max(1, Math.round(att.height * dpr * scale))
    );
    att.canvas.width = targetW;
    att.canvas.height = targetH;
  }

  private startLoop(): void {
    if (this.rafId !== null || typeof requestAnimationFrame !== 'function') return;
    const step = (now: number) => {
      if (!this.playhead.isPlaying) {
        this.rafId = null;
        return;
      }
      const dt = Math.max(0, Math.min(0.1, (now - this.lastTickAt) / 1000));
      this.lastTickAt = now;
      let nextTime = this.playhead.currentTimeSec + dt * this.playhead.playbackRate;
      if (nextTime >= this.project.durationSec) {
        if (this.loopPlayback && this.project.durationSec > 0.05) {
          this.playhead = { ...this.playhead, currentTimeSec: 0 };
          this.audioMixer.startPlayback(this.project, 0, this.playhead.playbackRate);
          this.emitPlayhead();
          this.renderFrameNow();
          this.rafId = requestAnimationFrame(step);
          return;
        }
        nextTime = this.project.durationSec;
        this.playhead = { ...this.playhead, currentTimeSec: nextTime, isPlaying: false };
        this.audioMixer.stopAll();
        this.pauseVideos();
        this.emitPlayhead();
        this.renderFrameNow();
        this.rafId = null;
        return;
      }
      if (nextTime < 0) {
        this.playhead = { ...this.playhead, currentTimeSec: 0, isPlaying: false };
        this.audioMixer.stopAll();
        this.pauseVideos();
        this.emitPlayhead();
        this.renderFrameNow();
        this.rafId = null;
        return;
      }
      this.playhead = { ...this.playhead, currentTimeSec: nextTime };
      this.audioMixer.updateLiveVolumes(this.project, nextTime);
      // Lower tiers push UI/playhead updates at ~30 Hz; the preview itself never needs to
      // redraw faster than the project frame rate (video content only changes at that rate).
      const lowTier = this.capabilities.effectiveTier !== 'A';
      const emitInterval = lowTier ? 33 : 0;
      if (now - this.lastPlayheadEmitAt >= emitInterval - 1) {
        this.lastPlayheadEmitAt = now;
        this.emitPlayhead();
      }
      const targetFps = Math.max(24, Math.min(lowTier ? 30 : 60, this.project.fps || 30));
      if (now - this.lastRenderAt >= 1000 / targetFps - 1.5) {
        this.lastRenderAt = now;
        this.renderFrameNow();
      }
      this.rafId = requestAnimationFrame(step);
    };
    this.rafId = requestAnimationFrame(step);
  }

  private stopLoop(): void {
    if (this.rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private scheduleRender(): void {
    if (!this.attached) return;
    if (this.playhead.isPlaying) return;
    if (this.renderScheduled) return;
    this.renderScheduled = true;
    const run = () => {
      this.renderScheduled = false;
      this.renderFrameNow();
    };
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(run);
    } else {
      setTimeout(run, 0);
    }
  }

  private renderFrameNow(): void {
    const att = this.attached;
    if (!att || !att.ctx) return;

    const startMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.scratchCursor = 0;
    const ctx = att.ctx;
    const cw = att.canvas.width;
    const ch = att.canvas.height;
    const scaleX = cw / Math.max(1, att.width);
    const scaleY = ch / Math.max(1, att.height);

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#090b0f';
    ctx.fillRect(0, 0, cw, ch);
    ctx.scale(scaleX, scaleY);

    try {
      const mr = this.stageGeometry.mediaRect;
      if (this.project.mode === 'photo') {
        this.renderPhotoStage(ctx, mr);
      } else if (this.project.mode === 'audio') {
        this.renderAudioStage(ctx, mr);
      } else {
        this.renderVideoStage(ctx, mr);
      }
      this.renderGuidesAndOverlays(ctx, mr);
    } catch (err) {
      this.previewStatus = {
        ...this.previewStatus,
        status: 'error',
        errorMessage: err instanceof Error ? err.message : 'Preview rendering error',
      };
      this.emitStatus();
    }

    ctx.restore();

    const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startMs;
    this.recordFrameTime(elapsed);
  }

  private renderPhotoStage(ctx: CanvasRenderingContext2D, mr: StageRect): void {
    const mediaId = this.project.activePhotoMediaId;
    if (!mediaId) return;
    const item = this.mediaById[mediaId];
    if (!item || item.status !== 'ready') return;

    const imgSource = this.resolveBitmapOrImage(mediaId);
    if (!imgSource) return;

    const photoCfg = this.project.photoConfigsByMediaId[mediaId];
    const adjustments = photoCfg?.adjustments ?? createDefaultAdjustments();
    const transform = photoCfg?.transform ?? createDefaultTransform();
    const overlays = Object.values(this.project.overlaysById).filter(
      (o) => o.targetKind === 'photo' && o.targetMediaId === mediaId
    );
    const overlayImages = this.resolveOverlayImageMap();

    const srcW = (imgSource as { width?: number }).width || item.width || 640;
    const srcH = (imgSource as { height?: number }).height || item.height || 360;
    const applyCrop = !this.cropEditing;

    if (this.compareMode === 'hold') {
      const cw = this.attached?.width ?? (mr.x * 2 + mr.width);
      const ch = this.attached?.height ?? (mr.y * 2 + mr.height);
      const fit = Math.min(cw / Math.max(1, srcW), ch / Math.max(1, srcH));
      const dw = srcW * fit;
      const dh = srcH * fit;
      ctx.drawImage(imgSource, (cw - dw) / 2, (ch - dh) / 2, dw, dh);
      return;
    }

    if (this.compareMode === 'split') {
      const splitX = mr.x + mr.width * this.compareSplitPosition;
      ctx.save();
      ctx.beginPath();
      ctx.rect(mr.x, mr.y, splitX - mr.x, mr.height);
      ctx.clip();
      const leftOff = this.getScratchCanvas(Math.max(1, Math.round(mr.width)), Math.max(1, Math.round(mr.height)));
      if (leftOff) {
        renderTransformedMediaToContext(
          leftOff.ctx,
          imgSource,
          srcW,
          srcH,
          leftOff.canvas.width,
          leftOff.canvas.height,
          transform,
          null,
          applyCrop
        );
        ctx.drawImage(leftOff.canvas, mr.x, mr.y, mr.width, mr.height);
      } else {
        ctx.drawImage(imgSource, mr.x, mr.y, mr.width, mr.height);
      }
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      ctx.rect(splitX, mr.y, mr.x + mr.width - splitX, mr.height);
      ctx.clip();
      const rightOff = this.getScratchCanvas(Math.max(1, Math.round(mr.width)), Math.max(1, Math.round(mr.height)));
      if (rightOff) {
        renderTransformedMediaToContext(
          rightOff.ctx,
          imgSource,
          srcW,
          srcH,
          rightOff.canvas.width,
          rightOff.canvas.height,
          transform,
          adjustments,
          applyCrop
        );
        ctx.drawImage(rightOff.canvas, mr.x, mr.y, mr.width, mr.height);
      }
      renderOverlaysToContext(ctx, overlays, mr.x, mr.y, mr.width, mr.height, overlayImages);
      ctx.restore();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(splitX, mr.y);
      ctx.lineTo(splitX, mr.y + mr.height);
      ctx.stroke();
      return;
    }

    // Standard edited view
    const direct = this.tryDrawDirect(ctx, imgSource, srcW, srcH, mr, transform, adjustments, applyCrop, 'stretch');
    const off = direct ? null : this.getScratchCanvas(Math.max(1, Math.round(mr.width)), Math.max(1, Math.round(mr.height)));
    if (off) {
      renderTransformedMediaToContext(
        off.ctx,
        imgSource,
        srcW,
        srcH,
        off.canvas.width,
        off.canvas.height,
        transform,
        adjustments,
        applyCrop
      );
      ctx.drawImage(off.canvas, mr.x, mr.y, mr.width, mr.height);
    } else if (!direct) {
      ctx.drawImage(imgSource, mr.x, mr.y, mr.width, mr.height);
    }
    renderOverlaysToContext(ctx, overlays, mr.x, mr.y, mr.width, mr.height, overlayImages);
  }

  private renderVideoStage(ctx: CanvasRenderingContext2D, mr: StageRect): void {
    const t = this.playhead.currentTimeSec;
    const activeClips = this.getActiveVisualClipsAt(t);
    const activeVideoMediaIds = new Set<string>();

    if (activeClips.length === 0) {
      ctx.fillStyle = '#11151d';
      ctx.fillRect(mr.x, mr.y, mr.width, mr.height);
    }

    for (const clip of activeClips) {
      const media = this.mediaById[clip.mediaId];
      if (!media || media.status !== 'ready') continue;
      if (media.kind === 'video') {
        activeVideoMediaIds.add(media.id);
      }

      const localSec = t - clip.startSec;
      const effDur = getClipEffectiveDuration(clip);
      let alpha = Math.max(0, Math.min(1, clip.opacity));
      if (clip.transitionIn.type === 'fade' || clip.transitionIn.type === 'dissolve') {
        if (clip.transitionIn.durationSec > 0 && localSec < clip.transitionIn.durationSec) {
          alpha *= Math.max(0, localSec / clip.transitionIn.durationSec);
        }
      }
      if (clip.transitionOut.type === 'fade' || clip.transitionOut.type === 'dissolve') {
        if (clip.transitionOut.durationSec > 0 && effDur - localSec < clip.transitionOut.durationSec) {
          alpha *= Math.max(0, (effDur - localSec) / clip.transitionOut.durationSec);
        }
      }

      ctx.save();
      ctx.globalAlpha = alpha;
      const applyTransitionGeometry = (
        type: Clip['transitionIn']['type'],
        progress: number,
        reverse = false
      ) => {
        const p = Math.max(0, Math.min(1, progress));
        const vis = reverse ? 1 - p : p;
        if (type === 'wipe-left') {
          ctx.beginPath();
          ctx.rect(mr.x, mr.y, mr.width * vis, mr.height);
          ctx.clip();
        } else if (type === 'wipe-right') {
          const w = mr.width * vis;
          ctx.beginPath();
          ctx.rect(mr.x + mr.width - w, mr.y, w, mr.height);
          ctx.clip();
        } else if (type === 'wipe-up') {
          ctx.beginPath();
          ctx.rect(mr.x, mr.y, mr.width, mr.height * vis);
          ctx.clip();
        } else if (type === 'wipe-down') {
          const h = mr.height * vis;
          ctx.beginPath();
          ctx.rect(mr.x, mr.y + mr.height - h, mr.width, h);
          ctx.clip();
        } else if (type === 'slide-left') {
          ctx.translate((1 - vis) * mr.width * (reverse ? -1 : 1), 0);
        } else if (type === 'slide-right') {
          ctx.translate((vis - 1) * mr.width * (reverse ? -1 : 1), 0);
        } else if (type === 'slide-up') {
          ctx.translate(0, (1 - vis) * mr.height * (reverse ? -1 : 1));
        } else if (type === 'slide-down') {
          ctx.translate(0, (vis - 1) * mr.height * (reverse ? -1 : 1));
        } else if (type === 'zoom') {
          const z = 0.8 + 0.2 * vis;
          const cx = mr.x + mr.width / 2;
          const cy = mr.y + mr.height / 2;
          ctx.translate(cx, cy);
          ctx.scale(z, z);
          ctx.translate(-cx, -cy);
        }
      };

      if (clip.transitionIn.type !== 'none' && clip.transitionIn.durationSec > 0 && localSec < clip.transitionIn.durationSec) {
        applyTransitionGeometry(clip.transitionIn.type, localSec / clip.transitionIn.durationSec, false);
      }
      if (clip.transitionOut.type !== 'none' && clip.transitionOut.durationSec > 0 && effDur - localSec < clip.transitionOut.durationSec) {
        applyTransitionGeometry(clip.transitionOut.type, 1 - (effDur - localSec) / clip.transitionOut.durationSec, true);
      }

      if (media.kind === 'photo') {
        const img = this.resolveBitmapOrImage(media.id);
        if (img) {
          const srcW = (img as { width?: number }).width || media.width || 640;
          const srcH = (img as { height?: number }).height || media.height || 360;
          const direct = this.tryDrawDirect(ctx, img, srcW, srcH, mr, clip.transform, clip.adjustments, true, 'contain');
          const off = direct ? null : this.getScratchCanvas(Math.max(1, Math.round(mr.width)), Math.max(1, Math.round(mr.height)));
          if (off) {
            renderTransformedMediaToContext(
              off.ctx,
              img,
              srcW,
              srcH,
              off.canvas.width,
              off.canvas.height,
              clip.transform,
              clip.adjustments,
              true,
              'contain'
            );
            ctx.drawImage(off.canvas, mr.x, mr.y, mr.width, mr.height);
          }
        }
      } else if (media.kind === 'video') {
        const videoEl = this.syncVideoElementForClip(clip, localSec);
        if (videoEl && videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
          const direct = this.tryDrawDirect(
            ctx,
            videoEl,
            videoEl.videoWidth,
            videoEl.videoHeight,
            mr,
            clip.transform,
            clip.adjustments,
            true,
            'contain'
          );
          const off = direct ? null : this.getScratchCanvas(Math.max(1, Math.round(mr.width)), Math.max(1, Math.round(mr.height)));
          if (off) {
            renderTransformedMediaToContext(
              off.ctx,
              videoEl,
              videoEl.videoWidth,
              videoEl.videoHeight,
              off.canvas.width,
              off.canvas.height,
              clip.transform,
              clip.adjustments,
              true,
              'contain'
            );
            ctx.drawImage(off.canvas, mr.x, mr.y, mr.width, mr.height);
          }
        } else {
          ctx.fillStyle = '#192231';
          ctx.fillRect(mr.x, mr.y, mr.width, mr.height);
          ctx.fillStyle = '#9ca3af';
          ctx.font = '13px system-ui, sans-serif';
          ctx.fillText(clip.name, mr.x + 12, mr.y + 24);
        }
      }
      ctx.restore();
    }

    const activeOverlays = Object.values(this.project.overlaysById).filter(
      (o) =>
        o.targetKind === 'timeline' &&
        t >= o.startSec &&
        t <= o.startSec + o.durationSec
    );
    const overlayImages = this.resolveOverlayImageMap();
    renderOverlaysToContext(ctx, activeOverlays, mr.x, mr.y, mr.width, mr.height, overlayImages);

    // Silence and pause pooled video elements whose clips are not active at the current playhead
    for (const [mediaId, video] of this.videoPool.entries()) {
      if (!activeVideoMediaIds.has(mediaId)) {
        video.muted = true;
        if (!video.paused) video.pause();
      }
    }
  }

  private renderAudioStage(ctx: CanvasRenderingContext2D, mr: StageRect): void {
    ctx.fillStyle = '#11161f';
    ctx.fillRect(mr.x, mr.y, mr.width, mr.height);

    const audioClips: Clip[] = [];
    for (const tid of this.project.trackOrder) {
      const track = this.project.tracksById[tid];
      if (!track || track.kind !== 'audio' || !track.visible) continue;
      for (const cid of track.clipIds) {
        const c = this.project.clipsById[cid];
        if (c) audioClips.push(c);
      }
    }

    const totalDur = Math.max(1, this.project.durationSec);
    if (audioClips.length === 0) {
      // Draw active single audio item if selected in media library
      const selectedMediaId = this.selectedIds[0];
      const item = selectedMediaId ? this.mediaById[selectedMediaId] : undefined;
      if (item?.waveformPeaks) {
        this.drawWaveformPeaks(ctx, item.waveformPeaks, mr.x + 12, mr.y + 24, mr.width - 24, mr.height - 48, 1);
      }
    } else {
      const hasSolo = audioClips.some((c) => Boolean(this.project.tracksById[c.trackId]?.solo));
      const laneH = Math.max(36, (mr.height - 24) / audioClips.length);
      audioClips.forEach((clip, idx) => {
        const media = this.mediaById[clip.mediaId];
        const peaks = media?.waveformPeaks ?? [0.2, 0.5, 0.8, 0.4, 0.6, 0.3];
        const x = mr.x + (clip.startSec / totalDur) * mr.width;
        const w = Math.max(12, (getClipEffectiveDuration(clip) / totalDur) * mr.width);
        const y = mr.y + 12 + idx * laneH;
        const track = this.project.tracksById[clip.trackId];
        const trackMutedBySolo = hasSolo && !track?.solo;
        const gain = computeClipAudioGain(clip, this.playhead.currentTimeSec, Boolean(track?.muted) || trackMutedBySolo);
        this.drawWaveformPeaks(ctx, peaks, x, y, w, laneH - 8, clip.muted || track?.muted || trackMutedBySolo ? 0.2 : Math.max(0.35, Math.min(1.5, clip.volume || gain)));
      });
    }

    // Playhead cursor
    const playX = mr.x + (this.playhead.currentTimeSec / totalDur) * mr.width;
    ctx.strokeStyle = '#3b82f6';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(playX, mr.y);
    ctx.lineTo(playX, mr.y + mr.height);
    ctx.stroke();
  }

  private drawWaveformPeaks(
    ctx: CanvasRenderingContext2D,
    peaks: number[],
    x: number,
    y: number,
    w: number,
    h: number,
    gainScale: number
  ): void {
    ctx.save();
    ctx.fillStyle = 'rgba(59, 130, 246, 0.14)';
    ctx.fillRect(x, y, w, h);
    const step = w / Math.max(1, peaks.length);
    ctx.fillStyle = '#60a5fa';
    for (let i = 0; i < peaks.length; i++) {
      const amp = Math.min(1, peaks[i]! * gainScale);
      const barH = Math.max(2, amp * (h - 6));
      const bx = x + i * step;
      const by = y + (h - barH) / 2;
      ctx.fillRect(bx, by, Math.max(1, step * 0.72), barH);
    }
    ctx.restore();
  }

  private renderGuidesAndOverlays(ctx: CanvasRenderingContext2D, mr: StageRect): void {
    if (this.safeAreaGuides) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.setLineDash([4, 4]);
      ctx.strokeRect(mr.x + mr.width * 0.05, mr.y + mr.height * 0.05, mr.width * 0.9, mr.height * 0.9);
      ctx.restore();
    }
    if (this.ruleOfThirdsGuides) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.28)';
      ctx.lineWidth = 1;
      for (const ratio of [1 / 3, 2 / 3]) {
        ctx.beginPath();
        ctx.moveTo(mr.x + mr.width * ratio, mr.y);
        ctx.lineTo(mr.x + mr.width * ratio, mr.y + mr.height);
        ctx.moveTo(mr.x, mr.y + mr.height * ratio);
        ctx.lineTo(mr.x + mr.width, mr.y + mr.height * ratio);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private getActiveVisualClipsAt(timeSec: number): Clip[] {
    const out: Clip[] = [];
    for (const trackId of this.project.trackOrder) {
      const track = this.project.tracksById[trackId];
      if (!track || !track.visible || track.kind === 'audio') continue;
      for (const cid of track.clipIds) {
        const clip = this.project.clipsById[cid];
        if (!clip) continue;
        const end = clip.startSec + getClipEffectiveDuration(clip);
        if (timeSec >= clip.startSec && timeSec <= end) {
          out.push(clip);
        }
      }
    }
    return out;
  }

  private computeNativeVideoAudioState(clip: Clip): { muted: boolean; volume: number } {
    const hasMixerBuffer = Boolean(this.cache.getEntry(clip.mediaId)?.audioBuffer);
    if (hasMixerBuffer || !this.playhead.isPlaying || this.playhead.playbackRate <= 0) {
      return { muted: true, volume: 0 };
    }
    const track = this.project.tracksById[clip.trackId];
    const masterMult = this.masterMuted ? 0 : this.masterVolume;
    const gain =
      computeClipAudioGain(clip, this.playhead.currentTimeSec, Boolean(track?.muted)) * masterMult;
    if (gain <= 0.001) {
      return { muted: true, volume: 0 };
    }
    return { muted: false, volume: Math.max(0, Math.min(1, gain)) };
  }

  private syncActiveVideoAudio(triggerPlay: boolean): void {
    if (this.project.mode !== 'video') {
      this.pauseVideos();
      return;
    }
    const activeClips = this.getActiveVisualClipsAt(this.playhead.currentTimeSec);
    const activeIds = new Set<string>();
    for (const clip of activeClips) {
      const media = this.mediaById[clip.mediaId];
      if (!media || media.kind !== 'video' || media.status !== 'ready') continue;
      activeIds.add(media.id);
      const localSec = this.playhead.currentTimeSec - clip.startSec;
      const video = this.syncVideoElementForClip(clip, localSec, triggerPlay);
      if (video && triggerPlay && video.paused) {
        const audioState = this.computeNativeVideoAudioState(clip);
        video.muted = audioState.muted;
        if (!audioState.muted) video.volume = audioState.volume;
        void video.play().catch(() => {
          if (!video.muted) {
            video.muted = true;
            void video.play().catch(() => {});
          }
        });
      }
    }
    for (const [mediaId, video] of this.videoPool.entries()) {
      if (!activeIds.has(mediaId)) {
        video.muted = true;
        if (!video.paused) video.pause();
      }
    }
  }

  private syncVideoElementForClip(
    clip: Clip,
    localSec: number,
    forceExactSeek = false
  ): HTMLVideoElement | null {
    if (typeof document === 'undefined') return null;
    const url = this.cache.getPlayableUrl(clip.mediaId, true);
    if (!url) return null;

    let video = this.videoPool.get(clip.mediaId);
    if (!video) {
      video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.preload = 'auto';
      video.src = url;
      this.videoPool.set(clip.mediaId, video);
    }

    const sourceTime = Math.max(
      clip.trimInSec,
      Math.min(clip.trimOutSec, clip.trimInSec + localSec * (clip.speed || 1))
    );

    const audioState = this.computeNativeVideoAudioState(clip);
    video.muted = audioState.muted;
    if (!audioState.muted) {
      video.volume = audioState.volume;
    }

    if (this.playhead.isPlaying) {
      video.playbackRate = Math.max(0.25, Math.min(4, (clip.speed || 1) * Math.abs(this.playhead.playbackRate)));
      const drift = Math.abs(video.currentTime - sourceTime);
      if (drift > (forceExactSeek ? 0.12 : 0.35)) {
        try {
          video.currentTime = sourceTime;
        } catch {
          // ignore unready seek
        }
      }
      if (video.paused && video.readyState >= 2) {
        void video.play().catch(() => {
          if (!video.muted) {
            video.muted = true;
            void video.play().catch(() => {});
          }
        });
      }
    } else {
      if (!video.paused) video.pause();
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const lastSeek = this.lastVideoSeekAt.get(clip.mediaId) ?? 0;
      const throttleMs = this.scrub.isScrubbing ? 33 : 16;
      if (now - lastSeek >= throttleMs && Math.abs(video.currentTime - sourceTime) > 0.03) {
        this.lastVideoSeekAt.set(clip.mediaId, now);
        try {
          video.currentTime = sourceTime;
        } catch {
          // ignore unready video seek
        }
      }
    }

    return video;
  }

  private pauseVideos(): void {
    for (const video of this.videoPool.values()) {
      video.muted = true;
      if (!video.paused) video.pause();
    }
  }

  private resolveBitmapOrImage(mediaId: string): CanvasImageSource | null {
    const cached = this.cache.getEntry(mediaId);
    if (cached?.bitmap) return cached.bitmap;

    const existing = this.imagePool.get(mediaId);
    if (existing && existing.complete && existing.naturalWidth > 0) {
      return existing;
    }

    if (!this.loadingImages.has(mediaId) && typeof Image !== 'undefined') {
      const url = this.cache.getPlayableUrl(mediaId, true);
      if (url) {
        this.loadingImages.add(mediaId);
        const img = new Image();
        img.onload = () => {
          this.loadingImages.delete(mediaId);
          this.imagePool.set(mediaId, img);
          this.scheduleRender();
        };
        img.onerror = () => {
          this.loadingImages.delete(mediaId);
        };
        img.src = url;
      }
    }
    return null;
  }

  private resolveOverlayImageMap(): Map<string, CanvasImageSource> {
    const map = new Map<string, CanvasImageSource>();
    if (Object.keys(this.project.overlaysById).length === 0) return map;
    for (const overlay of Object.values(this.project.overlaysById)) {
      if (overlay.kind === 'image' && overlay.imageMediaId) {
        const src = this.resolveBitmapOrImage(overlay.imageMediaId);
        if (src) map.set(overlay.imageMediaId, src);
      }
    }
    return map;
  }

  /**
   * Returns a reusable offscreen canvas. Canvases are pooled per frame (the cursor resets at the start of
   * each render) so a frame never allocates new GPU surfaces, and their size is capped because the result
   * is always scaled into the stage rectangle anyway (zooming in would otherwise create huge canvases).
   */
  private getScratchCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
    if (typeof document === 'undefined') return null;
    const maxPixels = this.capabilities.effectiveTier === 'A' ? 8_300_000 : 2_100_000;
    let tw = Math.max(1, Math.round(w));
    let th = Math.max(1, Math.round(h));
    if (tw * th > maxPixels) {
      const k = Math.sqrt(maxPixels / (tw * th));
      tw = Math.max(1, Math.floor(tw * k));
      th = Math.max(1, Math.floor(th * k));
    }
    const MAX_POOL = 8;
    const idx = Math.min(this.scratchCursor, MAX_POOL - 1);
    this.scratchCursor += 1;
    let entry = this.scratchPool[idx];
    if (!entry) {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      entry = { canvas, ctx };
      this.scratchPool[idx] = entry;
    }
    if (entry.canvas.width !== tw || entry.canvas.height !== th) {
      entry.canvas.width = tw;
      entry.canvas.height = th;
    }
    return entry;
  }

  /**
   * Fast path: when the media needs no crop, rotation, flip or pixel adjustments, draw it straight onto the
   * stage instead of copying it through an offscreen canvas first. Returns true when it drew.
   */
  private tryDrawDirect(
    ctx: CanvasRenderingContext2D,
    source: CanvasImageSource,
    srcW: number,
    srcH: number,
    mr: StageRect,
    transform: { crop: unknown; rotateDeg: number; flipX: boolean; flipY: boolean },
    adjustments: Parameters<typeof hasNonDefaultAdjustments>[0] | null,
    applyCrop: boolean,
    fit: 'stretch' | 'contain'
  ): boolean {
    if ((applyCrop && transform.crop) || transform.rotateDeg % 360 !== 0 || transform.flipX || transform.flipY) {
      return false;
    }
    if (adjustments && hasNonDefaultAdjustments(adjustments)) return false;
    if (srcW <= 0 || srcH <= 0) return false;
    if (fit === 'contain') {
      const k = Math.min(mr.width / srcW, mr.height / srcH);
      const dw = srcW * k;
      const dh = srcH * k;
      ctx.drawImage(source, mr.x + (mr.width - dw) / 2, mr.y + (mr.height - dh) / 2, dw, dh);
    } else {
      ctx.drawImage(source, mr.x, mr.y, mr.width, mr.height);
    }
    return true;
  }

  private refreshStatusFromState(): void {
    const allItems = Object.values(this.mediaById);
    const activePhoto = this.project.activePhotoMediaId
      ? this.mediaById[this.project.activePhotoMediaId]
      : undefined;
    const hasClips = Object.keys(this.project.clipsById).length > 0;

    if (this.project.mode === 'photo' && activePhoto) {
      if (activePhoto.status === 'unsupported') {
        this.previewStatus = {
          ...this.previewStatus,
          status: 'unsupported',
          stepName: 'Unsupported format',
          unsupportedReason: activePhoto.unsupportedReason,
          suggestedAlternatives: activePhoto.suggestedAlternatives,
          errorMessage: null,
        };
      } else if (activePhoto.status === 'decoding' || activePhoto.status === 'preparing_proxy') {
        this.previewStatus = {
          ...this.previewStatus,
          status: 'loading',
          stepName: activePhoto.status === 'preparing_proxy' ? 'Generating proxy' : 'Decoding media',
          progress: activePhoto.progress,
          unsupportedReason: null,
          errorMessage: null,
        };
      } else {
        this.previewStatus = {
          ...this.previewStatus,
          status: 'ready',
          stepName: 'Ready',
          progress: 100,
          unsupportedReason: null,
          errorMessage: null,
        };
      }
    } else if (hasClips || (this.project.mode === 'audio' && allItems.some((m) => m.kind === 'audio'))) {
      const decodingItem = allItems.find((m) => m.status === 'decoding' || m.status === 'preparing_proxy');
      if (decodingItem) {
        this.previewStatus = {
          ...this.previewStatus,
          status: 'loading',
          stepName: 'Preparing media proxy',
          progress: decodingItem.progress,
          unsupportedReason: null,
          errorMessage: null,
        };
      } else {
        this.previewStatus = {
          ...this.previewStatus,
          status: 'ready',
          stepName: 'Ready',
          progress: 100,
          unsupportedReason: null,
          errorMessage: null,
        };
      }
    } else if (allItems.length > 0 && allItems.every((m) => m.status === 'unsupported')) {
      const u = allItems[0]!;
      this.previewStatus = {
        ...this.previewStatus,
        status: 'unsupported',
        stepName: 'Unsupported format',
        unsupportedReason: u.unsupportedReason,
        suggestedAlternatives: u.suggestedAlternatives,
        errorMessage: null,
      };
    } else {
      this.previewStatus = {
        ...this.previewStatus,
        status: 'empty',
        stepName: 'Empty',
        progress: 0,
        unsupportedReason: null,
        errorMessage: null,
      };
    }
    this.emitStatus();
  }

  private recomputeGeometry(): void {
    const w = this.attached?.width ?? 800;
    const h = this.attached?.height ?? 450;
    this.stageGeometry = this.computeGeometry(w, h);
    this.emitGeometry();
  }

  private computeGeometry(cw: number, ch: number): StageGeometry {
    let mediaW = this.project.width || 1920;
    let mediaH = this.project.height || 1080;

    if (this.project.mode === 'photo' && this.project.activePhotoMediaId) {
      const item = this.mediaById[this.project.activePhotoMediaId];
      if (item?.width && item?.height) {
        const cfg = this.project.photoConfigsByMediaId[this.project.activePhotoMediaId];
        const effectiveTx = cfg
          ? {
              ...cfg.transform,
              crop: this.cropEditing ? null : cfg.transform.crop,
            }
          : createDefaultTransform();
        const dims = getTransformedDimensions(item.width, item.height, effectiveTx, 16384);
        mediaW = dims.width;
        mediaH = dims.height;
      }
    }

    const fitScale = Math.min(cw / Math.max(1, mediaW), ch / Math.max(1, mediaH));
    const fillScale = Math.max(cw / Math.max(1, mediaW), ch / Math.max(1, mediaH));
    const effectiveZoom =
      this.stageZoom === 'fit'
        ? fitScale
        : this.stageZoom === 'fill'
          ? fillScale
          : Math.max(0.1, Math.min(8, this.stageZoom)) * fitScale;

    const drawW = mediaW * effectiveZoom;
    const drawH = mediaH * effectiveZoom;
    const mediaRect: StageRect = {
      x: (cw - drawW) / 2 + this.panX,
      y: (ch - drawH) / 2 + this.panY,
      width: drawW,
      height: drawH,
    };

    let cropRect: StageRect | null = null;
    if (this.project.mode === 'photo' && this.project.activePhotoMediaId) {
      const cfg = this.project.photoConfigsByMediaId[this.project.activePhotoMediaId];
      if (cfg?.transform.crop) {
        const c = cfg.transform.crop;
        cropRect = {
          x: mediaRect.x + c.x * mediaRect.width,
          y: mediaRect.y + c.y * mediaRect.height,
          width: c.width * mediaRect.width,
          height: c.height * mediaRect.height,
        };
      }
    } else if (this.selectionType === 'clip' && this.selectedIds[0]) {
      const clip = this.project.clipsById[this.selectedIds[0]];
      if (clip?.transform.crop) {
        const c = clip.transform.crop;
        cropRect = {
          x: mediaRect.x + c.x * mediaRect.width,
          y: mediaRect.y + c.y * mediaRect.height,
          width: c.width * mediaRect.width,
          height: c.height * mediaRect.height,
        };
      }
    }

    const t = this.playhead.currentTimeSec;
    const overlayBoxes: OverlayBoxGeometry[] = Object.values(this.project.overlaysById)
      .filter((o) =>
        this.project.mode === 'photo'
          ? o.targetKind === 'photo' && o.targetMediaId === this.project.activePhotoMediaId
          : o.targetKind === 'timeline' && t >= o.startSec && t <= o.startSec + o.durationSec
      )
      .map((o) => {
        const bw = Math.max(48, mediaRect.width * 0.25 * o.scale);
        const bh = Math.max(28, mediaRect.height * 0.1 * o.scale);
        return {
          overlayId: o.id,
          kind: o.kind,
          rect: {
            x: mediaRect.x + o.x * mediaRect.width - bw / 2,
            y: mediaRect.y + o.y * mediaRect.height - bh / 2,
            width: bw,
            height: bh,
          },
          rotationDeg: o.rotationDeg,
          selected: this.selectionType === 'overlay' && this.selectedIds.includes(o.id),
        };
      });

    return {
      containerWidth: cw,
      containerHeight: ch,
      mediaRect,
      cropRect,
      overlayBoxes,
      zoom: this.stageZoom,
      effectiveZoom,
      panX: this.panX,
      panY: this.panY,
      compareMode: this.compareMode,
      compareSplitPosition: this.compareSplitPosition,
      safeAreaGuides: this.safeAreaGuides,
      ruleOfThirdsGuides: this.ruleOfThirdsGuides,
    };
  }

  private recordFrameTime(ms: number): void {
    this.frameTimesMs.push(ms);
    if (this.frameTimesMs.length > 120) this.frameTimesMs.shift();
    const sorted = [...this.frameTimesMs].sort((a, b) => a - b);
    const p50 = sorted[Math.floor(sorted.length * 0.5)] ?? ms;
    const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? ms;

    const budget = this.capabilities.profile.frameBudgetMs;
    let steppedDown = this.previewStatus.qualitySteppedDown;
    let scale = this.previewStatus.effectivePreviewScale;

    if (this.previewQuality === 'auto') {
      if (ms > budget * 1.25) {
        this.consecutiveSlowFrames += 1;
        this.consecutiveFastFrames = 0;
        if (this.consecutiveSlowFrames >= 6 && scale > 0.5) {
          scale = Number(Math.max(0.5, scale - 0.25).toFixed(2));
          steppedDown = true;
          this.consecutiveSlowFrames = 0;
          if (this.attached) this.resizeCanvas(this.attached);
        }
      } else if (ms < budget * 0.6) {
        this.consecutiveFastFrames += 1;
        this.consecutiveSlowFrames = 0;
        if (this.consecutiveFastFrames >= 30 && steppedDown) {
          scale = Number(Math.min(1, scale + 0.25).toFixed(2));
          steppedDown = scale < 1;
          this.consecutiveFastFrames = 0;
          if (this.attached) this.resizeCanvas(this.attached);
        }
      }
    }

    this.previewStatus = {
      ...this.previewStatus,
      lastFrameTimeMs: Number(ms.toFixed(2)),
      p50FrameTimeMs: Number(p50.toFixed(2)),
      p95FrameTimeMs: Number(p95.toFixed(2)),
      qualitySteppedDown: steppedDown,
      effectivePreviewScale: scale,
    };
    this.emitStatus();
  }

  private emitPlayhead(): void {
    for (const l of this.playheadListeners) l(this.playhead);
  }

  private emitScrub(): void {
    for (const l of this.scrubListeners) l(this.scrub);
  }

  private emitGeometry(): void {
    for (const l of this.geometryListeners) l(this.stageGeometry);
  }

  private emitStatus(): void {
    for (const l of this.statusListeners) l(this.previewStatus);
  }
}
