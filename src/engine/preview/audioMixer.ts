import { getClipEffectiveDuration } from '../project-model/math';
import type { Clip, Project } from '../project-model/types';
import type { MediaMemoryCache } from '../proxies/lruCache';

export function computeClipAudioGain(clip: Clip, timelineTimeSec: number, trackMuted: boolean): number {
  if (trackMuted || clip.muted) return 0;
  const duration = getClipEffectiveDuration(clip);
  const local = timelineTimeSec - clip.startSec;
  if (local < 0 || local > duration) return 0;

  let gain = Math.max(0, Math.min(2, clip.volume));
  if (clip.fadeInSec > 0 && local < clip.fadeInSec) {
    gain *= Math.max(0, Math.min(1, local / clip.fadeInSec));
  }
  if (clip.fadeOutSec > 0 && duration - local < clip.fadeOutSec) {
    gain *= Math.max(0, Math.min(1, (duration - local) / clip.fadeOutSec));
  }
  return gain;
}

const MAX_LAZY_DECODE_BYTES = 80 * 1024 * 1024;

export class PreviewAudioMixer {
  private audioCtx: AudioContext | null = null;
  private activeSources = new Map<string, { source: AudioBufferSourceNode; gain: GainNode }>();
  private cache: MediaMemoryCache;
  private masterMuted = false;
  private masterVolume = 1;
  // Playback session bookkeeping, used to schedule clips that become ready late
  // (audio still decoding, or AudioContext still resuming after a user gesture).
  private session = 0;
  private decoding = new Map<string, Promise<AudioBuffer | null>>();
  private decodeFailed = new WeakSet<Blob>();

  constructor(cache: MediaMemoryCache) {
    this.cache = cache;
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      // Browsers only allow audio after a user gesture; create/resume the context on the first one.
      const unlockOnce = (): void => {
        window.removeEventListener('pointerdown', unlockOnce, true);
        window.removeEventListener('keydown', unlockOnce, true);
        this.unlock();
      };
      window.addEventListener('pointerdown', unlockOnce, true);
      window.addEventListener('keydown', unlockOnce, true);
    }
  }

  setMasterAudio(muted: boolean, volume: number): void {
    this.masterMuted = muted;
    this.masterVolume = Math.max(0, Math.min(1, volume));
  }

  private ensureContext(): AudioContext | null {
    if (this.audioCtx && this.audioCtx.state !== 'closed') return this.audioCtx;
    const Ctor =
      typeof AudioContext !== 'undefined'
        ? AudioContext
        : (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    try {
      this.audioCtx = new Ctor();
    } catch {
      return null;
    }
    return this.audioCtx;
  }

  /**
   * Call from a user gesture (e.g. the play button) so the browser's autoplay
   * policy lets the AudioContext start.
   */
  unlock(): void {
    const ctx = this.ensureContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
  }

  private needsMixerBuffer(clip: Clip, project: Project): boolean {
    // Video clips fall back to the native <video> audio; audio clips have no fallback.
    const track = project.tracksById[clip.trackId];
    if (track?.kind === 'audio') return true;
    const type = this.cache.getEntry(clip.mediaId)?.originalBlob.type ?? '';
    return type.startsWith('audio/');
  }

  /** Decode (once) the audio of clips whose AudioBuffer is missing, e.g. after reopening a project. */
  preload(project: Project): void {
    for (const trackId of project.trackOrder) {
      const track = project.tracksById[trackId];
      if (!track) continue;
      for (const clipId of track.clipIds) {
        const clip = project.clipsById[clipId];
        if (!clip) continue;
        const entry = this.cache.getEntry(clip.mediaId);
        if (!entry || entry.audioBuffer) continue;
        if (!this.needsMixerBuffer(clip, project)) continue;
        void this.loadBuffer(clip.mediaId);
      }
    }
  }

  private loadBuffer(mediaId: string): Promise<AudioBuffer | null> {
    const entry = this.cache.getEntry(mediaId);
    if (!entry) return Promise.resolve(null);
    if (entry.audioBuffer) return Promise.resolve(entry.audioBuffer);
    const blob = entry.originalBlob;
    if (this.decodeFailed.has(blob) || blob.size > MAX_LAZY_DECODE_BYTES) return Promise.resolve(null);
    const existing = this.decoding.get(mediaId);
    if (existing) return existing;

    const task = (async (): Promise<AudioBuffer | null> => {
      try {
        const data = await blob.arrayBuffer();
        const Offline =
          typeof OfflineAudioContext !== 'undefined'
            ? OfflineAudioContext
            : (globalThis as { webkitOfflineAudioContext?: typeof OfflineAudioContext })
                .webkitOfflineAudioContext;
        let decoder: BaseAudioContext | null = null;
        if (Offline) {
          try {
            decoder = new Offline(2, 1, 44100);
          } catch {
            decoder = null;
          }
        }
        decoder = decoder ?? this.ensureContext();
        if (!decoder) return null;
        const decoded = await decoder.decodeAudioData(data);
        this.cache.setAudioBuffer(mediaId, decoded);
        return decoded;
      } catch {
        this.decodeFailed.add(blob);
        return null;
      } finally {
        this.decoding.delete(mediaId);
      }
    })();
    this.decoding.set(mediaId, task);
    return task;
  }

  startPlayback(project: Project, timelineTimeSec: number, playbackRate: number): void {
    this.stopAll();
    if (playbackRate <= 0) return;

    const ctx = this.ensureContext();
    if (!ctx) return;

    const session = ++this.session;
    const startedAtMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const timelineNow = (): number => {
      const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      return timelineTimeSec + ((nowMs - startedAtMs) / 1000) * playbackRate;
    };

    if (ctx.state !== 'running') {
      // Autoplay policy: wait until the context is actually running, then schedule
      // from where the timeline is by then.
      void ctx
        .resume()
        .then(() => {
          if (session !== this.session || ctx.state !== 'running') return;
          this.scheduleAll(ctx, project, timelineNow(), playbackRate, session, timelineNow);
        })
        .catch(() => {});
      return;
    }
    this.scheduleAll(ctx, project, timelineTimeSec, playbackRate, session, timelineNow);
  }

  private scheduleAll(
    ctx: AudioContext,
    project: Project,
    timelineTimeSec: number,
    playbackRate: number,
    session: number,
    timelineNow: () => number
  ): void {
    const hasSoloAudioTrack = project.trackOrder.some((tid) => {
      const tr = project.tracksById[tid];
      return tr && tr.kind === 'audio' && Boolean(tr.solo);
    });

    for (const trackId of project.trackOrder) {
      const track = project.tracksById[trackId];
      if (!track || track.muted || !track.visible) continue;
      if (hasSoloAudioTrack && track.kind === 'audio' && !track.solo) continue;
      for (const clipId of track.clipIds) {
        const clip = project.clipsById[clipId];
        if (!clip || clip.muted) continue;
        if (project.mode === 'audio' && track.kind !== 'audio') continue;

        const dur = getClipEffectiveDuration(clip);
        if (timelineTimeSec >= clip.startSec + dur) continue;

        const entry = this.cache.getEntry(clip.mediaId);
        if (!entry) continue;
        if (entry.audioBuffer) {
          this.scheduleClip(ctx, clip, entry.audioBuffer, timelineTimeSec, playbackRate);
        } else if (this.needsMixerBuffer(clip, project)) {
          void this.loadBuffer(clip.mediaId).then((buf) => {
            if (!buf || session !== this.session || ctx.state === 'closed') return;
            if (this.activeSources.has(clip.id)) return;
            this.scheduleClip(ctx, clip, buf, timelineNow(), playbackRate);
          });
        }
      }
    }
  }

  private scheduleClip(
    ctx: AudioContext,
    clip: Clip,
    audioBuffer: AudioBuffer,
    timelineTimeSec: number,
    playbackRate: number
  ): void {
    const dur = getClipEffectiveDuration(clip);
    if (timelineTimeSec >= clip.startSec + dur) return;
    const masterMult = this.masterMuted ? 0 : this.masterVolume;

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    const rate = Math.max(0.25, Math.min(4, (clip.speed || 1) * playbackRate));
    source.playbackRate.value = rate;

    const gainNode = ctx.createGain();
    const now = ctx.currentTime;
    const delay = Math.max(0, (clip.startSec - timelineTimeSec) / playbackRate);
    const offsetInClip = Math.max(0, timelineTimeSec - clip.startSec);
    const sourceOffset = clip.trimInSec + offsetInClip * (clip.speed || 1);
    const remainingSource = Math.max(0, clip.trimOutSec - sourceOffset);
    if (remainingSource <= 0.01) return;

    const startAt = now + delay;
    const baseVol = Math.max(0, Math.min(2, clip.volume)) * masterMult;
    gainNode.gain.setValueAtTime(
      offsetInClip < clip.fadeInSec && clip.fadeInSec > 0
        ? baseVol * (offsetInClip / clip.fadeInSec)
        : baseVol,
      startAt
    );

    if (clip.fadeInSec > 0 && offsetInClip < clip.fadeInSec) {
      gainNode.gain.linearRampToValueAtTime(
        baseVol,
        startAt + (clip.fadeInSec - offsetInClip) / playbackRate
      );
    }

    const totalTimelineRemaining = dur - offsetInClip;
    if (clip.fadeOutSec > 0 && totalTimelineRemaining > 0) {
      const fadeStartDelay = Math.max(0, totalTimelineRemaining - clip.fadeOutSec) / playbackRate;
      gainNode.gain.setValueAtTime(baseVol, startAt + fadeStartDelay);
      gainNode.gain.linearRampToValueAtTime(0, startAt + totalTimelineRemaining / playbackRate);
    }

    source.connect(gainNode);
    gainNode.connect(ctx.destination);
    try {
      source.start(startAt, Math.max(0, Math.min(audioBuffer.duration - 0.01, sourceOffset)), remainingSource);
      this.activeSources.set(clip.id, { source, gain: gainNode });
    } catch {
      // ignore scheduling failure on short/invalid offset
    }
  }

  updateLiveVolumes(project: Project, timelineTimeSec: number): void {
    if (!this.audioCtx) return;
    const masterMult = this.masterMuted ? 0 : this.masterVolume;
    const hasSoloAudioTrack = project.trackOrder.some((tid) => {
      const tr = project.tracksById[tid];
      return tr && tr.kind === 'audio' && Boolean(tr.solo);
    });
    for (const [clipId, node] of this.activeSources.entries()) {
      const clip = project.clipsById[clipId];
      if (!clip) continue;
      const track = project.tracksById[clip.trackId];
      const mutedBySolo = Boolean(hasSoloAudioTrack && track?.kind === 'audio' && !track.solo);
      const gain = computeClipAudioGain(clip, timelineTimeSec, Boolean(track?.muted) || mutedBySolo) * masterMult;
      node.gain.gain.setTargetAtTime(gain, this.audioCtx.currentTime, 0.015);
    }
  }

  stopAll(): void {
    this.session++;
    for (const node of this.activeSources.values()) {
      try {
        node.source.stop();
        node.source.disconnect();
        node.gain.disconnect();
      } catch {
        // ignore
      }
    }
    this.activeSources.clear();
  }

  dispose(): void {
    this.stopAll();
    if (this.audioCtx && typeof this.audioCtx.close === 'function') {
      void this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
  }
}
