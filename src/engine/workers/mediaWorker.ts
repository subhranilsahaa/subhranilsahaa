import * as Comlink from 'comlink';
import {
  computeAspectDimensions,
  computeFastChecksum,
  getTransformedDimensions,
  renderOverlaysToContext,
  renderTransformedMediaToContext,
} from './imageProcessing';
import type { Adjustments, Overlay, TransformConfig } from '../project-model/types';

export interface PhotoProxyWorkerResult {
  width: number;
  height: number;
  proxyBlob: Blob;
  thumbnailDataUrl: string;
}

export interface PhotoExportWorkerInput {
  blob: Blob;
  adjustments: Adjustments;
  transform: TransformConfig;
  overlays: Overlay[];
  overlayBlobs: Array<{ mediaId: string; blob: Blob }>;
  format: 'png' | 'jpg' | 'webp';
  quality: number;
  maxCanvasDim: number;
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return `data:${blob.type || 'image/png'};base64,${btoa(binary)}`;
}

const workerApi = {
  async computeChecksum(buffer: ArrayBuffer): Promise<string> {
    return computeFastChecksum(buffer);
  },

  async computeWaveformPeaks(samples: Float32Array, bucketCount: number): Promise<number[]> {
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
  },

  async createPhotoProxy(
    blob: Blob,
    maxProxyDim: number,
    thumbSize: number,
    maxCanvasDim: number
  ): Promise<PhotoProxyWorkerResult> {
    if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas === 'undefined') {
      throw new Error('OffscreenCanvas or createImageBitmap unavailable in worker');
    }
    const bitmap = await createImageBitmap(blob);
    try {
      const proxyDims = computeAspectDimensions(
        bitmap.width,
        bitmap.height,
        Math.min(maxProxyDim, maxCanvasDim)
      );
      const proxyCanvas = new OffscreenCanvas(proxyDims.width, proxyDims.height);
      const pCtx = proxyCanvas.getContext('2d');
      if (!pCtx) throw new Error('Unable to acquire OffscreenCanvas 2D context');
      pCtx.drawImage(bitmap, 0, 0, proxyDims.width, proxyDims.height);
      const proxyBlob = await proxyCanvas.convertToBlob({ type: 'image/webp', quality: 0.88 });

      const thumbDims = computeAspectDimensions(bitmap.width, bitmap.height, thumbSize);
      const thumbCanvas = new OffscreenCanvas(thumbDims.width, thumbDims.height);
      const tCtx = thumbCanvas.getContext('2d');
      if (!tCtx) throw new Error('Unable to acquire thumbnail OffscreenCanvas 2D context');
      tCtx.drawImage(bitmap, 0, 0, thumbDims.width, thumbDims.height);
      const thumbBlob = await thumbCanvas.convertToBlob({ type: 'image/webp', quality: 0.78 });
      const thumbnailDataUrl = await blobToDataUrl(thumbBlob);

      return {
        width: bitmap.width,
        height: bitmap.height,
        proxyBlob,
        thumbnailDataUrl,
      };
    } finally {
      bitmap.close();
    }
  },

  async exportPhoto(input: PhotoExportWorkerInput): Promise<{ blob: Blob; width: number; height: number }> {
    if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas === 'undefined') {
      throw new Error('OffscreenCanvas unavailable in worker');
    }
    const bitmap = await createImageBitmap(input.blob);
    const overlayMap = new Map<string, ImageBitmap>();
    try {
      for (const entry of input.overlayBlobs) {
        const ob = await createImageBitmap(entry.blob);
        overlayMap.set(entry.mediaId, ob);
      }

      const dims = getTransformedDimensions(
        bitmap.width,
        bitmap.height,
        input.transform,
        input.maxCanvasDim
      );
      const canvas = new OffscreenCanvas(dims.width, dims.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Unable to acquire export OffscreenCanvas 2D context');

      renderTransformedMediaToContext(
        ctx,
        bitmap,
        bitmap.width,
        bitmap.height,
        dims.width,
        dims.height,
        input.transform,
        input.adjustments,
        true
      );
      renderOverlaysToContext(ctx, input.overlays, 0, 0, dims.width, dims.height, overlayMap);

      const mime =
        input.format === 'jpg'
          ? 'image/jpeg'
          : input.format === 'webp'
            ? 'image/webp'
            : 'image/png';
      const outBlob = await canvas.convertToBlob({
        type: mime,
        quality: Math.max(0.1, Math.min(1, input.quality / 100)),
      });
      return { blob: outBlob, width: dims.width, height: dims.height };
    } finally {
      bitmap.close();
      for (const ob of overlayMap.values()) ob.close();
    }
  },
};

export type MediaWorkerApi = typeof workerApi;

Comlink.expose(workerApi);
