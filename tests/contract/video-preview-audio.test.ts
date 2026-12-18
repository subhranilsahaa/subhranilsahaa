import { afterEach, describe, expect, it, vi } from 'vitest';
import { detectEnvironmentCapabilitiesSync } from '../../src/engine/capabilities/detector';
import { PowerAndVisibilityMonitor } from '../../src/engine/capabilities/powerMonitor';
import { ExportEngine } from '../../src/engine/export/exportEngine';
import { LazyFFmpegClient } from '../../src/engine/export/ffmpegClient';
import {
  createSilentWavBlob,
  mixStereoTracksToWavBlob,
  parsePcmWavBytes,
} from '../../src/engine/export/wavEncoder';
import { PreviewEngine } from '../../src/engine/preview/previewEngine';
import { createDefaultExportConfig, createEmptyProject } from '../../src/engine/project-model/defaults';
import { addClipToProject } from '../../src/engine/project-model/mutators';
import type { MediaItem } from '../../src/engine/project-model/types';
import { MediaMemoryCache } from '../../src/engine/proxies/lruCache';
import { importMediaFile } from '../../src/engine/proxies/mediaImporter';
import { PersistenceService } from '../../src/engine/persistence/storageService';
import { EngineWorkerPool } from '../../src/engine/workers/pool';

function makeVideoItem(id: string): MediaItem {
  return {
    id,
    name: 'clip.mp4',
    kind: 'video',
    mimeType: 'video/mp4',
    sizeBytes: 1024,
    checksum: 'chk-1',
    durationSec: 6,
    width: 1280,
    height: 720,
    fps: 30,
    hasAudio: true,
    status: 'ready',
    progress: 100,
    thumbnailDataUrl: null,
    thumbnailStripUrls: [],
    waveformPeaks: [0.3, 0.7, 0.5],
    unsupportedReason: null,
    suggestedAlternatives: [],
    importedAt: Date.now(),
  };
}

describe('Video Preview Audio Playback', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('unmutes and controls native <video> audio during play when AudioBuffer is absent, and stays muted when AudioBuffer is cached', async () => {
    const origCreateObjectUrl = URL.createObjectURL;
    const origRevokeObjectUrl = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:mock-video');
    URL.revokeObjectURL = vi.fn();

    const caps = detectEnvironmentCapabilitiesSync();
    const cache = new MediaMemoryCache();
    const item = makeVideoItem('vid-1');
    cache.putOriginal(item.id, new Blob(['video-bytes'], { type: 'video/mp4' }));

    let project = createEmptyProject({ mode: 'video', name: 'Audio Test' });
    const added = addClipToProject(project, item, { startSec: 0 });
    project = added.project;

    const preview = new PreviewEngine(project, caps, cache);
    const createdVideos: HTMLVideoElement[] = [];
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tagName: string, options?: ElementCreationOptions) => {
      const el = origCreateElement(tagName, options);
      if (tagName.toLowerCase() === 'video') {
        const video = el as HTMLVideoElement;
        let isPaused = true;
        Object.defineProperty(video, 'paused', { configurable: true, get: () => isPaused });
        vi.spyOn(video, 'play').mockImplementation(async () => {
          isPaused = false;
        });
        vi.spyOn(video, 'pause').mockImplementation(() => {
          isPaused = true;
        });
        createdVideos.push(video);
      }
      return el;
    }) as typeof document.createElement);

    try {
      preview.updateState(project, [item], [added.clipId], 'clip');

      // 1. Without cached AudioBuffer: play() must unmute <video> and apply volume
      preview.play();
      expect(createdVideos.length).toBe(1);
      const videoEl = createdVideos[0]!;
      expect(videoEl.muted).toBe(false);
      expect(videoEl.volume).toBeCloseTo(1, 2);
      expect(videoEl.play).toHaveBeenCalled();

      // Master stage mute & live stage volume update immediately
      preview.setMasterAudio(true, 1);
      expect(videoEl.muted).toBe(true);
      preview.setMasterAudio(false, 0.4);
      expect(videoEl.muted).toBe(false);
      expect(videoEl.volume).toBeCloseTo(0.4, 2);

      // Clip mute updates immediately
      const mutedProject = {
        ...project,
        clipsById: {
          ...project.clipsById,
          [added.clipId]: { ...project.clipsById[added.clipId]!, muted: true },
        },
      };
      preview.updateState(mutedProject, [item], [added.clipId], 'clip');
      expect(videoEl.muted).toBe(true);

      // Unmute clip + pause resets muted=true and calls pause()
      preview.updateState(project, [item], [added.clipId], 'clip');
      expect(videoEl.muted).toBe(false);
      preview.pause();
      expect(videoEl.muted).toBe(true);
      expect(videoEl.pause).toHaveBeenCalled();

      // 2. With cached AudioBuffer: PreviewAudioMixer handles audio, so <video> stays muted
      const fakeAudioBuffer = {
        duration: 6,
        length: 6 * 44100,
        numberOfChannels: 2,
        sampleRate: 44100,
        getChannelData: () => new Float32Array(128),
      } as unknown as AudioBuffer;
      cache.setAudioBuffer(item.id, fakeAudioBuffer);

      preview.play();
      expect(videoEl.muted).toBe(true);
      preview.pause();
    } finally {
      preview.dispose();
      cache.clearAll();
      URL.createObjectURL = origCreateObjectUrl;
      URL.revokeObjectURL = origRevokeObjectUrl;
    }
  });

  it('caches decoded AudioBuffer on MediaMemoryCache when importing a video with audio', async () => {
    const origAudioCtx = globalThis.AudioContext;
    const decodedBuf = {
      duration: 2,
      length: 1024,
      numberOfChannels: 1,
      sampleRate: 22050,
      getChannelData: () => new Float32Array(1024).fill(0.25),
    } as unknown as AudioBuffer;

    class MockAudioCtx {
      async decodeAudioData() {
        return decodedBuf;
      }
      async close() {}
    }
    globalThis.AudioContext = MockAudioCtx as unknown as typeof AudioContext;

    const pool = new EngineWorkerPool(1);
    const persistence = new PersistenceService();
    const cache = new MediaMemoryCache();
    const caps = detectEnvironmentCapabilitiesSync();
    try {
      const videoFile = new File([new Uint8Array([0, 0, 0, 24])], 'sample.mp4', {
        type: 'video/mp4',
      });
      const imported = await importMediaFile(videoFile, {
        workerPool: pool,
        persistence,
        cache,
        capabilities: caps,
        handlers: {
          onItemCreated: () => {},
          onItemUpdated: () => {},
        },
      });
      expect(imported.status).toBe('ready');
      expect(cache.getEntry(imported.id)?.audioBuffer).toBe(decodedBuf);
    } finally {
      globalThis.AudioContext = origAudioCtx;
      pool.dispose();
      cache.clearAll();
    }
  });

  it('parses FFmpeg WAV chunks with extra headers and mixes multi-track segments into PCM WAV', async () => {
    // Build a 16-bit PCM WAV with an extra FFmpeg-style LIST chunk before data
    const baseWav = new Uint8Array(await createSilentWavBlob(0.1, 22050).arrayBuffer());
    const sampleCount = 200;
    const pcmData = new ArrayBuffer(sampleCount * 2);
    const pcmView = new DataView(pcmData);
    for (let i = 0; i < sampleCount; i++) {
      pcmView.setInt16(i * 2, i < 100 ? 10000 : -10000, true);
    }
    const listBody = new Uint8Array([73, 78, 70, 79, 73, 83, 70, 84, 4, 0, 0, 0, 70, 70, 0, 0]); // INFO/ISFT
    const customWav = new Uint8Array(12 + 24 + 8 + listBody.length + 8 + pcmData.byteLength);
    customWav.set(baseWav.subarray(0, 36), 0); // RIFF..fmt (24 bytes at 12..36)
    const dv = new DataView(customWav.buffer);
    dv.setUint32(4, customWav.length - 8, true);
    customWav.set([76, 73, 83, 84], 36); // LIST
    dv.setUint32(40, listBody.length, true);
    customWav.set(listBody, 44);
    const dataHdr = 44 + listBody.length;
    customWav.set([100, 97, 116, 97], dataHdr); // data
    dv.setUint32(dataHdr + 4, pcmData.byteLength, true);
    customWav.set(new Uint8Array(pcmData), dataHdr + 8);

    const parsed = parsePcmWavBytes(customWav);
    expect(parsed).not.toBeNull();
    expect(parsed!.sampleRate).toBe(22050);
    expect(parsed!.channels[0].length).toBe(sampleCount);
    expect(parsed!.channels[0][10]).toBeGreaterThan(0.25);

    const mixedBlob = mixStereoTracksToWavBlob(
      [
        {
          channels: parsed!.channels,
          sampleRate: parsed!.sampleRate,
          startSec: 0.25,
          durationSec: 0.5,
          trimInSec: 0,
          speed: 1,
          volume: 0.8,
          fadeInSec: 0,
          fadeOutSec: 0,
        },
      ],
      1.0,
      44100
    );
    const reparsed = parsePcmWavBytes(new Uint8Array(await mixedBlob.arrayBuffer()));
    expect(reparsed).not.toBeNull();
    expect(reparsed!.sampleRate).toBe(44100);
    // Samples before 0.25s should remain silent; samples shortly after 0.25s should be non-zero
    expect(Math.abs(reparsed!.channels[0][100]!)).toBe(0);
    expect(Math.abs(reparsed!.channels[0][Math.round(0.251 * 44100)]!)).toBeGreaterThan(0.1);
  });

  it('mixes unmuted video and audio tracks and muxes audio streams into both MP4 and WebM exports', async () => {
    const execCalls: string[][] = [];
    const writtenFiles = new Map<string, Uint8Array>();
    const sampleWavBytes = new Uint8Array(await createSilentWavBlob(0.5, 44100).arrayBuffer());
    // Write a non-zero sample into the sample WAV data so mixSegments receives audible frames
    new DataView(sampleWavBytes.buffer).setInt16(44, 12000, true);

    const mockFfmpeg = {
      loaded: true,
      writeFile: vi.fn(async (name: string, data: Uint8Array | string) => {
        writtenFiles.set(name, typeof data === 'string' ? new TextEncoder().encode(data) : data);
      }),
      exec: vi.fn(async (args: string[]) => {
        execCalls.push(args);
        return 0;
      }),
      readFile: vi.fn(async (name: string) => {
        if (name.startsWith('aud_')) return sampleWavBytes;
        return new Uint8Array([0, 0, 0, 1, 2, 3]);
      }),
      terminate: vi.fn(),
    };
    const ensureSpy = vi.spyOn(LazyFFmpegClient.prototype, 'ensureLoaded').mockResolvedValue(mockFfmpeg as never);

    const pool = new EngineWorkerPool(1);
    const persistence = new PersistenceService();
    const cache = new MediaMemoryCache();
    const powerMonitor = new PowerAndVisibilityMonitor();
    const exportEngine = new ExportEngine({ workerPool: pool, persistence, cache, powerMonitor });
    const caps = detectEnvironmentCapabilitiesSync();

    try {
      const photoItem: MediaItem = {
        ...makeVideoItem('ph-1'),
        name: 'intro.png',
        kind: 'photo',
        mimeType: 'image/png',
        hasAudio: false,
        durationSec: null,
      };
      const videoItem = makeVideoItem('vid-2');
      const musicItem: MediaItem = {
        ...makeVideoItem('aud-1'),
        name: 'bg.wav',
        kind: 'audio',
        mimeType: 'audio/wav',
        durationSec: 4,
      };
      cache.putOriginal(photoItem.id, new Blob(['png'], { type: 'image/png' }));
      cache.putOriginal(videoItem.id, new Blob(['mp4'], { type: 'video/mp4' }));
      cache.putOriginal(musicItem.id, new Blob(['wav'], { type: 'audio/wav' }));

      let project = createEmptyProject({ mode: 'video', name: 'Mux Check' });
      const r1 = addClipToProject(project, photoItem, { startSec: 0 });
      const r2 = addClipToProject(r1.project, videoItem, { startSec: 5 });
      const r3 = addClipToProject(r2.project, musicItem, { startSec: 0 });
      project = r3.project;

      const mediaMap = { [photoItem.id]: photoItem, [videoItem.id]: videoItem, [musicItem.id]: musicItem };
      const noopEvents = { onJobUpdated: () => {}, onHistoryUpdated: () => {} };

      const mp4Cfg = { ...createDefaultExportConfig('video'), format: 'mp4' as const, width: 640, height: 360 };
      const mp4Job = await exportEngine.startExport(project, mediaMap, mp4Cfg, caps, noopEvents);
      expect(mp4Job.status).toBe('completed');
      expect(writtenFiles.has('mix.wav')).toBe(true);
      expect(execCalls.some((a) => a.includes('-an') && a.some((x) => x.startsWith('seg_')))).toBe(true);
      expect(execCalls.some((a) => a.includes('-c:a') && a.includes('aac') && a.includes('final_export.mp4'))).toBe(true);

      execCalls.length = 0;
      const webmCfg = { ...mp4Cfg, format: 'webm' as const };
      const webmJob = await exportEngine.startExport(project, mediaMap, webmCfg, caps, noopEvents);
      expect(webmJob.status).toBe('completed');
      expect(ensureSpy).toHaveBeenLastCalledWith(true, expect.any(Function), expect.any(AbortSignal));
      expect(
        execCalls.some(
          (a) =>
            a.includes('-c:v') &&
            a.includes('libvpx') &&
            a.includes('-c:a') &&
            a.includes('libvorbis') &&
            a.includes('final_export.webm')
        )
      ).toBe(true);
    } finally {
      exportEngine.dispose();
      pool.dispose();
      cache.clearAll();
    }
  });
});
