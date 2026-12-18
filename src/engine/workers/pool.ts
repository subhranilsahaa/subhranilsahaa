import * as Comlink from 'comlink';
import type { MediaWorkerApi, PhotoExportWorkerInput, PhotoProxyWorkerResult } from './mediaWorker';
import { computeFastChecksum } from './imageProcessing';

const SAMPLE_SLICE_BYTES = 1024 * 1024;
const MAX_FULL_CHECKSUM_BYTES = SAMPLE_SLICE_BYTES * 3;
const CHECKSUM_TIMEOUT_MS = 15_000;
const WAVEFORM_TIMEOUT_MS = 15_000;
const PHOTO_PROXY_TIMEOUT_MS = 30_000;

interface QueuedTask<T> {
  run: () => Promise<T>;
  resolve: (value: T) => void;
  reject: (err: unknown) => void;
  signal?: AbortSignal;
}

interface WorkerEntry {
  raw: Worker;
  proxy: Comlink.Remote<MediaWorkerApi>;
  dead: boolean;
  onFatalListeners: Set<(err: Error) => void>;
}

async function sampleBlobForChecksum(blob: Blob): Promise<ArrayBuffer> {
  const size = Math.max(0, blob.size || 0);
  if (size <= MAX_FULL_CHECKSUM_BYTES) {
    const data = new Uint8Array(await blob.arrayBuffer());
    const out = new Uint8Array(8 + data.byteLength);
    new DataView(out.buffer).setFloat64(0, size);
    out.set(data, 8);
    return out.buffer;
  }

  const midStart = Math.max(0, Math.floor(size / 2) - Math.floor(SAMPLE_SLICE_BYTES / 2));
  const lastStart = Math.max(0, size - SAMPLE_SLICE_BYTES);
  const [headBuf, midBuf, tailBuf] = await Promise.all([
    blob.slice(0, SAMPLE_SLICE_BYTES).arrayBuffer(),
    blob.slice(midStart, midStart + SAMPLE_SLICE_BYTES).arrayBuffer(),
    blob.slice(lastStart, size).arrayBuffer(),
  ]);

  const head = new Uint8Array(headBuf);
  const mid = new Uint8Array(midBuf);
  const tail = new Uint8Array(tailBuf);
  const out = new Uint8Array(8 + head.byteLength + mid.byteLength + tail.byteLength);
  new DataView(out.buffer).setFloat64(0, size);
  let offset = 8;
  out.set(head, offset);
  offset += head.byteLength;
  out.set(mid, offset);
  offset += mid.byteLength;
  out.set(tail, offset);
  return out.buffer;
}

export class EngineWorkerPool {
  private maxWorkers: number;
  private paused = false;
  private running = 0;
  private queue: Array<QueuedTask<unknown>> = [];
  private workers: WorkerEntry[] = [];
  private rrIndex = 0;
  private pauseWaiters: Array<() => void> = [];

  constructor(maxWorkers = 2) {
    this.maxWorkers = Math.max(1, maxWorkers);
  }

  setMaxWorkers(count: number): void {
    this.maxWorkers = Math.max(1, count);
    while (this.workers.length > this.maxWorkers) {
      const removed = this.workers.pop();
      if (removed) this.retireWorker(removed);
    }
    this.drain();
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (!paused) {
      const waiters = this.pauseWaiters.splice(0);
      for (const w of waiters) w();
      this.drain();
    }
  }

  isPaused(): boolean {
    return this.paused;
  }

  private retireWorker(entry: WorkerEntry, fatalErr?: Error): void {
    entry.dead = true;
    this.workers = this.workers.filter((w) => w !== entry);
    try {
      entry.raw.terminate();
    } catch {
      // ignore
    }
    if (fatalErr) {
      for (const cb of entry.onFatalListeners) {
        cb(fatalErr);
      }
      entry.onFatalListeners.clear();
    }
  }

  private getWorkerEntry(): WorkerEntry | null {
    if (typeof Worker === 'undefined') return null;
    try {
      this.workers = this.workers.filter((w) => !w.dead);
      if (this.workers.length < this.maxWorkers) {
        const raw = new Worker(new URL('./mediaWorker.ts', import.meta.url), {
          type: 'module',
        });
        const proxy = Comlink.wrap<MediaWorkerApi>(raw);
        const entry: WorkerEntry = {
          raw,
          proxy,
          dead: false,
          onFatalListeners: new Set(),
        };
        const onFail = (reason: string) => {
          this.retireWorker(entry, new Error(reason));
        };
        raw.addEventListener('error', (ev) => {
          onFail(ev.message || 'Worker script error');
        });
        raw.addEventListener('messageerror', () => {
          onFail('Worker message deserialization error');
        });
        this.workers.push(entry);
        return entry;
      }
      if (this.workers.length === 0) return null;
      const entry = this.workers[this.rrIndex % this.workers.length]!;
      this.rrIndex += 1;
      return entry;
    } catch {
      return null;
    }
  }

  private async runWithTimeout<T>(
    entry: WorkerEntry,
    call: (proxy: Comlink.Remote<MediaWorkerApi>) => Promise<T>,
    timeoutMs: number
  ): Promise<T> {
    if (entry.dead) {
      throw new Error('Worker terminated');
    }
    return new Promise<T>((resolve, reject) => {
      let settled = false;
      const finishErr = (err: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        entry.onFatalListeners.delete(onFatal);
        reject(err);
      };
      const onFatal = (err: Error) => {
        finishErr(err);
      };
      entry.onFatalListeners.add(onFatal);

      const timer = setTimeout(() => {
        const err = new Error(`Worker call timed out after ${timeoutMs}ms`);
        this.retireWorker(entry, err);
        finishErr(err);
      }, timeoutMs);

      call(entry.proxy).then(
        (res) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          entry.onFatalListeners.delete(onFatal);
          resolve(res);
        },
        (err) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          entry.onFatalListeners.delete(onFatal);
          reject(err);
        }
      );
    });
  }

  async enqueue<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    if (signal?.aborted) {
      throw new DOMException('Task aborted', 'AbortError');
    }
    return new Promise<T>((resolve, reject) => {
      this.queue.push({
        run: fn,
        resolve: resolve as (v: unknown) => void,
        reject,
        signal,
      });
      this.drain();
    });
  }

  private drain(): void {
    if (this.paused) return;
    while (this.running < this.maxWorkers && this.queue.length > 0) {
      const task = this.queue.shift()!;
      if (task.signal?.aborted) {
        task.reject(new DOMException('Task aborted', 'AbortError'));
        continue;
      }
      this.running += 1;
      task
        .run()
        .then(task.resolve, task.reject)
        .finally(() => {
          this.running -= 1;
          this.drain();
        });
    }
  }

  async computeChecksum(blob: Blob, signal?: AbortSignal): Promise<string> {
    return this.enqueue(async () => {
      const buf = await sampleBlobForChecksum(blob);
      const entry = this.getWorkerEntry();
      if (entry) {
        try {
          return await this.runWithTimeout(
            entry,
            (proxy) => proxy.computeChecksum(Comlink.transfer(buf, [buf])),
            CHECKSUM_TIMEOUT_MS
          );
        } catch {
          // fallback below if buffer was transferred or worker failed/timed out
        }
      }
      const fallbackBuf = buf.byteLength > 0 ? buf : await sampleBlobForChecksum(blob);
      return computeFastChecksum(fallbackBuf);
    }, signal);
  }

  async computeWaveformPeaks(
    samples: Float32Array,
    bucketCount = 240,
    signal?: AbortSignal
  ): Promise<number[]> {
    return this.enqueue(async () => {
      const entry = this.getWorkerEntry();
      if (entry) {
        try {
          const copy = new Float32Array(samples);
          return await this.runWithTimeout(
            entry,
            (proxy) => proxy.computeWaveformPeaks(Comlink.transfer(copy, [copy.buffer]), bucketCount),
            WAVEFORM_TIMEOUT_MS
          );
        } catch {
          // fallback
        }
      }
      return computePeaksFallback(samples, bucketCount);
    }, signal);
  }

  async createPhotoProxy(
    blob: Blob,
    maxProxyDim: number,
    thumbSize: number,
    maxCanvasDim: number,
    signal?: AbortSignal
  ): Promise<PhotoProxyWorkerResult | null> {
    return this.enqueue(async () => {
      const entry = this.getWorkerEntry();
      if (entry) {
        try {
          return await this.runWithTimeout(
            entry,
            (proxy) => proxy.createPhotoProxy(blob, maxProxyDim, thumbSize, maxCanvasDim),
            PHOTO_PROXY_TIMEOUT_MS
          );
        } catch {
          // Fall through to DOM fallback
        }
      }
      return null;
    }, signal);
  }

  async exportPhoto(
    input: PhotoExportWorkerInput,
    signal?: AbortSignal
  ): Promise<{ blob: Blob; width: number; height: number } | null> {
    return this.enqueue(async () => {
      const entry = this.getWorkerEntry();
      if (entry) {
        try {
          return await this.runWithTimeout(
            entry,
            (proxy) => proxy.exportPhoto(input),
            PHOTO_PROXY_TIMEOUT_MS
          );
        } catch {
          // Fall through to DOM fallback
        }
      }
      return null;
    }, signal);
  }

  dispose(): void {
    for (const w of this.workers) {
      w.dead = true;
      w.onFatalListeners.clear();
      try {
        w.raw.terminate();
      } catch {
        // ignore
      }
    }
    this.workers = [];
    this.queue = [];
  }
}

function computePeaksFallback(samples: Float32Array, bucketCount: number): number[] {
  const count = Math.max(16, Math.min(2000, bucketCount));
  const peaks: number[] = new Array(count).fill(0);
  if (samples.length === 0) return peaks;
  const blockSize = Math.max(1, Math.floor(samples.length / count));
  for (let i = 0; i < count; i++) {
    const start = i * blockSize;
    const end = i === count - 1 ? samples.length : Math.min(samples.length, start + blockSize);
    let maxVal = 0;
    for (let j = start; j < end; j++) {
      const abs = Math.abs(samples[j]!);
      if (abs > maxVal) maxVal = abs;
    }
    peaks[i] = Number(Math.min(1, maxVal).toFixed(4));
  }
  return peaks;
}
