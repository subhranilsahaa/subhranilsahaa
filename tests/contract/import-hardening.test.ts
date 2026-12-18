import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRealApiRuntime } from '../../src/api/realRuntime';
import { EngineWorkerPool } from '../../src/engine/workers/pool';

describe('A3 Media Import Hardening & Worker Pool Fallbacks', () => {
  const origWorker = globalThis.Worker;

  afterEach(() => {
    vi.restoreAllMocks();
    globalThis.Worker = origWorker;
  });

  it('samples large Blobs cleanly and falls back to main thread when Worker fails', async () => {
    class BrokenWorker {
      onmessage: ((e: MessageEvent) => void) | null = null;
      onerror: ((e: Event) => void) | null = null;
      onmessageerror: ((e: Event) => void) | null = null;
      private listeners = new Map<string, Set<EventListener>>();

      addEventListener(type: string, cb: EventListener) {
        if (!this.listeners.has(type)) this.listeners.set(type, new Set());
        this.listeners.get(type)!.add(cb);
      }

      removeEventListener(type: string, cb: EventListener) {
        this.listeners.get(type)?.delete(cb);
      }

      postMessage() {
        queueMicrotask(() => {
          const ev = new Event('error');
          this.onerror?.(ev);
          for (const cb of this.listeners.get('error') ?? []) cb(ev);
        });
      }

      terminate() {}
    }

    globalThis.Worker = BrokenWorker as unknown as typeof Worker;

    const sliceCalls: Array<[number, number]> = [];
    const fiveHundredMb = 500 * 1024 * 1024;
    const largeFakeBlob = {
      size: fiveHundredMb,
      slice(start = 0, end = fiveHundredMb) {
        sliceCalls.push([start, end]);
        const len = Math.max(0, Math.min(32, end - start));
        const chunk = new Uint8Array(len).fill((start & 0xff) || 7);
        return {
          async arrayBuffer() {
            return chunk.buffer;
          },
        };
      },
      async arrayBuffer() {
        throw new Error('Full 500 MB arrayBuffer read should never be called for large files!');
      },
    } as unknown as Blob;

    const pool = new EngineWorkerPool(1);
    try {
      const checksum = await pool.computeChecksum(largeFakeBlob);
      expect(checksum).toMatch(/^[0-9a-f]{32,}$/);
      // Sampled only 3 slices (head, middle, tail), never reading all 500 MB
      expect(sliceCalls.length).toBe(3);
      expect(sliceCalls[0]).toEqual([0, 1024 * 1024]);
      expect(sliceCalls[2]).toEqual([fiveHundredMb - 1024 * 1024, fiveHundredMb]);
    } finally {
      pool.dispose();
    }
  });

  it('isolates unsupported/corrupt files in a multi-file batch without leaving stuck processing jobs', async () => {
    const rt = createRealApiRuntime();
    try {
      const badHeic = new File(['broken-heic-bytes'], 'vacation.heic', { type: 'image/heic' });
      const badAvi = new File(['RIFF0000AVI '], 'legacy-clip.avi', { type: 'video/x-msvideo' });
      const corruptAudio = new File(['not-valid-wav'], 'corrupt.wav', { type: 'audio/wav' });
      const validPhoto = new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], 'valid.png', {
        type: 'image/png',
      });

      const res = await rt.dispatch({
        id: 'importFiles',
        args: { files: [badHeic, badAvi, corruptAudio, validPhoto] },
      });

      expect(res.ok).toBe(true);
      expect(res.message).toBeDefined();
      expect(rt.getProcessing().activeJobs).toHaveLength(0);

      const items = rt.getMediaLibrary().items;
      expect(items.length).toBe(4);
      const heicItem = items.find((i) => i.name === 'vacation.heic');
      const aviItem = items.find((i) => i.name === 'legacy-clip.avi');
      expect(heicItem?.status).toBe('unsupported');
      expect(aviItem?.status).toBe('unsupported');
      for (const item of items) {
        expect(['ready', 'unsupported', 'error']).toContain(item.status);
      }
    } finally {
      rt.dispose();
    }
  });
});
