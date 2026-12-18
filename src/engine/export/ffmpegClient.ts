import type { FFmpeg } from '@ffmpeg/ffmpeg';

export class LazyFFmpegClient {
  private instance: FFmpeg | null = null;
  private loadedMultiThread: boolean | null = null;
  private progressHandler: ((ev: { progress: number }) => void) | null = null;

  private bindProgress(ffmpeg: FFmpeg, onProgress?: (progress01: number) => void): void {
    if (this.progressHandler) {
      ffmpeg.off('progress', this.progressHandler);
      this.progressHandler = null;
    }
    if (onProgress) {
      this.progressHandler = ({ progress }) => {
        onProgress(Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0)));
      };
      ffmpeg.on('progress', this.progressHandler);
    }
  }

  async ensureLoaded(
    singleThreaded: boolean,
    onProgress?: (progress01: number) => void,
    signal?: AbortSignal
  ): Promise<FFmpeg> {
    if (signal?.aborted) {
      throw new DOMException('Export cancelled', 'AbortError');
    }

    const wantMt = !singleThreaded;
    if (this.instance && this.instance.loaded && this.loadedMultiThread === wantMt) {
      this.bindProgress(this.instance, onProgress);
      return this.instance;
    }

    if (this.instance) {
      try {
        this.instance.terminate();
      } catch {
        // ignore
      }
      this.instance = null;
      this.progressHandler = null;
      this.loadedMultiThread = null;
    }

    const [{ FFmpeg: FFmpegCtor }, { toBlobURL }] = await Promise.all([
      import('@ffmpeg/ffmpeg'),
      import('@ffmpeg/util'),
    ]);

    const ffmpeg = new FFmpegCtor();
    this.bindProgress(ffmpeg, onProgress);

    const basePath = wantMt ? '/ffmpeg/mt' : '/ffmpeg/st';
    const coreURL = await toBlobURL(`${basePath}/ffmpeg-core.js`, 'text/javascript');
    const wasmURL = await toBlobURL(`${basePath}/ffmpeg-core.wasm`, 'application/wasm');
    const workerURL = wantMt
      ? await toBlobURL(`${basePath}/ffmpeg-core.worker.js`, 'text/javascript')
      : undefined;

    await ffmpeg.load(
      workerURL ? { coreURL, wasmURL, workerURL } : { coreURL, wasmURL },
      { signal }
    );

    this.instance = ffmpeg;
    this.loadedMultiThread = wantMt;
    return ffmpeg;
  }

  terminate(): void {
    if (this.instance) {
      try {
        this.instance.terminate();
      } catch {
        // ignore
      }
      this.instance = null;
      this.loadedMultiThread = null;
      this.progressHandler = null;
    }
  }
}
