import { resolveEffectiveAdjustments } from '../project-model/presets';
import type { Adjustments, Overlay, TransformConfig } from '../project-model/types';

export function computeAspectDimensions(
  srcW: number,
  srcH: number,
  maxDim: number
): { width: number; height: number } {
  if (srcW <= 0 || srcH <= 0) return { width: 1, height: 1 };
  const largest = Math.max(srcW, srcH);
  if (largest <= maxDim) return { width: Math.round(srcW), height: Math.round(srcH) };
  const scale = maxDim / largest;
  return {
    width: Math.max(1, Math.round(srcW * scale)),
    height: Math.max(1, Math.round(srcH * scale)),
  };
}

export function getTransformedDimensions(
  srcWidth: number,
  srcHeight: number,
  transform: TransformConfig,
  maxCanvasDim: number
): { width: number; height: number } {
  const cropW = transform.crop ? Math.max(1, Math.round(srcWidth * transform.crop.width)) : srcWidth;
  const cropH = transform.crop ? Math.max(1, Math.round(srcHeight * transform.crop.height)) : srcHeight;

  let outW = transform.resizeWidth && transform.resizeWidth > 0 ? transform.resizeWidth : cropW;
  let outH = transform.resizeHeight && transform.resizeHeight > 0 ? transform.resizeHeight : cropH;

  const rad = ((transform.rotateDeg % 360) + 360) % 360;
  if (rad === 90 || rad === 270) {
    const tmp = outW;
    outW = outH;
    outH = tmp;
  }

  return computeAspectDimensions(outW, outH, maxCanvasDim);
}

export function hasNonDefaultAdjustments(adj: Adjustments): boolean {
  const eff = resolveEffectiveAdjustments(adj);
  return (
    eff.exposure !== 0 ||
    eff.brightness !== 0 ||
    eff.contrast !== 0 ||
    eff.highlights !== 0 ||
    eff.shadows !== 0 ||
    eff.saturation !== 0 ||
    eff.blur !== 0 ||
    eff.sharpen !== 0
  );
}

let sharpenScratch: Uint8ClampedArray | null = null;

export function applyAdjustmentsToCanvas(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  width: number,
  height: number,
  adjustments: Adjustments
): void {
  const eff = resolveEffectiveAdjustments(adjustments);
  const needsPixelPass =
    eff.highlights !== 0 || eff.shadows !== 0 || eff.sharpen !== 0;

  if (!needsPixelPass) {
    return;
  }

  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;
  const highlightsAdj = eff.highlights / 100;
  const shadowsAdj = eff.shadows / 100;

  if (highlightsAdj !== 0 || shadowsAdj !== 0) {
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i]!;
      const g = data[i + 1]!;
      const b = data[i + 2]!;
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;

      let delta = 0;
      if (lum > 0.5 && highlightsAdj !== 0) {
        const w = (lum - 0.5) * 2;
        delta += highlightsAdj * w * 64;
      }
      if (lum < 0.5 && shadowsAdj !== 0) {
        const w = (0.5 - lum) * 2;
        delta += shadowsAdj * w * 64;
      }

      if (delta !== 0) {
        data[i] = clampByte(r + delta);
        data[i + 1] = clampByte(g + delta);
        data[i + 2] = clampByte(b + delta);
      }
    }
  }

  if (eff.sharpen > 0 && width > 2 && height > 2) {
    const amount = (eff.sharpen / 100) * 0.85;
    if (!sharpenScratch || sharpenScratch.length < data.length) {
      sharpenScratch = new Uint8ClampedArray(data.length);
    }
    const src = sharpenScratch;
    src.set(data);
    const rowStride = width * 4;
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const idx = y * rowStride + x * 4;
        for (let c = 0; c < 3; c++) {
          const center = src[idx + c]!;
          const neighbors =
            (src[idx - 4 + c]! +
              src[idx + 4 + c]! +
              src[idx - rowStride + c]! +
              src[idx + rowStride + c]!) *
            0.25;
          data[idx + c] = clampByte(center + (center - neighbors) * amount);
        }
      }
    }
  }

  ctx.putImageData(imageData, 0, 0);
}

const filterStringCache = new WeakMap<Adjustments, string>();

export function buildCanvasFilterString(adjustments: Adjustments, previewScale = 1): string {
  // Called every frame for every clip; adjustments objects are replaced (not mutated) on edit.
  if (previewScale === 1) {
    const cached = filterStringCache.get(adjustments);
    if (cached !== undefined) return cached;
    const built = buildCanvasFilterStringUncached(adjustments, 1);
    filterStringCache.set(adjustments, built);
    return built;
  }
  return buildCanvasFilterStringUncached(adjustments, previewScale);
}

function buildCanvasFilterStringUncached(adjustments: Adjustments, previewScale: number): string {
  const eff = resolveEffectiveAdjustments(adjustments);
  const parts: string[] = [];
  const brightnessMult = Math.max(
    0.05,
    (1 + eff.brightness / 100) * Math.pow(2, eff.exposure / 50)
  );
  if (Math.abs(brightnessMult - 1) > 0.005) {
    parts.push(`brightness(${brightnessMult.toFixed(3)})`);
  }
  const contrastMult = Math.max(0.05, 1 + eff.contrast / 100);
  if (Math.abs(contrastMult - 1) > 0.005) {
    parts.push(`contrast(${contrastMult.toFixed(3)})`);
  }
  const satMult = Math.max(0, 1 + eff.saturation / 100);
  if (Math.abs(satMult - 1) > 0.005) {
    parts.push(`saturate(${satMult.toFixed(3)})`);
  }
  if (eff.blur > 0) {
    const px = Math.max(0, eff.blur * previewScale);
    if (px > 0.05) {
      parts.push(`blur(${px.toFixed(2)}px)`);
    }
  }
  return parts.length > 0 ? parts.join(' ') : 'none';
}

export function renderTransformedMediaToContext(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number,
  destWidth: number,
  destHeight: number,
  transform: TransformConfig,
  adjustments: Adjustments | null,
  applyCrop = true,
  fit: 'stretch' | 'contain' = 'stretch'
): void {
  const crop = applyCrop && transform.crop
    ? transform.crop
    : { x: 0, y: 0, width: 1, height: 1 };

  const sx = Math.max(0, Math.round(crop.x * srcWidth));
  const sy = Math.max(0, Math.round(crop.y * srcHeight));
  const sw = Math.max(1, Math.min(srcWidth - sx, Math.round(crop.width * srcWidth)));
  const sh = Math.max(1, Math.min(srcHeight - sy, Math.round(crop.height * srcHeight)));

  ctx.save();
  ctx.clearRect(0, 0, destWidth, destHeight);
  ctx.filter = adjustments ? buildCanvasFilterString(adjustments) : 'none';

  ctx.translate(destWidth / 2, destHeight / 2);
  if (transform.rotateDeg !== 0) {
    ctx.rotate((transform.rotateDeg * Math.PI) / 180);
  }
  ctx.scale(transform.flipX ? -1 : 1, transform.flipY ? -1 : 1);

  const rad = ((transform.rotateDeg % 360) + 360) % 360;
  const drawW = rad === 90 || rad === 270 ? destHeight : destWidth;
  const drawH = rad === 90 || rad === 270 ? destWidth : destHeight;

  if (fit === 'contain') {
    // Preserve the source aspect ratio, letterboxing/pillarboxing inside the frame.
    const scale = Math.min(drawW / sw, drawH / sh);
    const fitW = sw * scale;
    const fitH = sh * scale;
    ctx.drawImage(source, sx, sy, sw, sh, -fitW / 2, -fitH / 2, fitW, fitH);
  } else {
    ctx.drawImage(source, sx, sy, sw, sh, -drawW / 2, -drawH / 2, drawW, drawH);
  }
  ctx.restore();

  if (adjustments) {
    applyAdjustmentsToCanvas(ctx, destWidth, destHeight, adjustments);
  }
}

export function renderOverlaysToContext(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  overlays: readonly Overlay[],
  rectX: number,
  rectY: number,
  rectW: number,
  rectH: number,
  overlayImagesByMediaId: ReadonlyMap<string, CanvasImageSource>
): void {
  for (const overlay of overlays) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, overlay.opacity));
    const cx = rectX + overlay.x * rectW;
    const cy = rectY + overlay.y * rectH;
    ctx.translate(cx, cy);
    if (overlay.rotationDeg !== 0) {
      ctx.rotate((overlay.rotationDeg * Math.PI) / 180);
    }
    ctx.scale(overlay.scale, overlay.scale);

    if (overlay.kind === 'text' && overlay.text) {
      const fontSize = Math.max(10, Math.round((overlay.fontSize ?? 32) * (rectH / 720)));
      const weight =
        overlay.fontWeight === 'bold'
          ? '700'
          : overlay.fontWeight === 'normal'
            ? '400'
            : String(overlay.fontWeight ?? 600);
      const family = overlay.fontFamily ?? 'system-ui, -apple-system, sans-serif';
      const align = overlay.textAlign ?? 'center';
      ctx.font = `${weight} ${fontSize}px ${family}`;
      ctx.textAlign = align;
      ctx.textBaseline = 'middle';

      const lines = overlay.text.split('\n');
      const lineHeight = fontSize * 1.25;
      const maxWidth = lines.reduce((m, ln) => Math.max(m, ctx.measureText(ln).width), 0);
      const blockHeight = lines.length * lineHeight;

      if (overlay.backgroundColor) {
        const padX = fontSize * 0.45;
        const padY = fontSize * 0.25;
        const bgX =
          align === 'left'
            ? -padX
            : align === 'right'
              ? -maxWidth - padX
              : -maxWidth / 2 - padX;
        ctx.save();
        ctx.globalAlpha =
          Math.max(0, Math.min(1, overlay.opacity)) *
          Math.max(0, Math.min(1, overlay.backgroundOpacity ?? 0.85));
        ctx.fillStyle = overlay.backgroundColor;
        ctx.fillRect(bgX, -blockHeight / 2 - padY, maxWidth + padX * 2, blockHeight + padY * 2);
        ctx.restore();
      }

      if ((overlay.shadowBlur ?? 0) > 0) {
        ctx.shadowColor = 'rgba(0,0,0,0.65)';
        ctx.shadowBlur = overlay.shadowBlur ?? 0;
        ctx.shadowOffsetY = Math.max(1, (overlay.shadowBlur ?? 0) * 0.25);
      }

      ctx.fillStyle = overlay.color ?? '#ffffff';
      const stroke = overlay.strokeColor === 'none' ? null : (overlay.strokeColor ?? 'rgba(0,0,0,0.45)');
      const startY = -((lines.length - 1) * lineHeight) / 2;
      lines.forEach((line, idx) => {
        const ly = startY + idx * lineHeight;
        if (stroke) {
          ctx.strokeStyle = stroke;
          ctx.lineWidth = Math.max(1, fontSize * 0.08);
          ctx.strokeText(line, 0, ly);
        }
        ctx.fillText(line, 0, ly);
      });
    } else if (overlay.kind === 'image' && overlay.imageMediaId) {
      const img = overlayImagesByMediaId.get(overlay.imageMediaId);
      if (img) {
        const baseW = Math.max(32, rectW * 0.28);
        const rawW = (img as { width?: number }).width || baseW;
        const rawH = (img as { height?: number }).height || baseW;
        const aspect = rawW > 0 ? rawH / rawW : 1;
        const drawW = baseW;
        const drawH = baseW * aspect;
        ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
      }
    }
    ctx.restore();
  }
}

export async function computeFastChecksum(buffer: ArrayBuffer): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    try {
      const hash = await crypto.subtle.digest('SHA-256', buffer);
      const bytes = new Uint8Array(hash);
      return Array.from(bytes)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    } catch {
      // Fallback below
    }
  }
  const view = new Uint8Array(buffer);
  let h1 = 0x811c9dc5;
  const step = Math.max(1, Math.floor(view.length / 4096));
  for (let i = 0; i < view.length; i += step) {
    h1 ^= view[i]!;
    h1 = Math.imul(h1, 0x01000193);
  }
  return `fnv-${(h1 >>> 0).toString(16)}-${view.length}`;
}

function clampByte(n: number): number {
  return n < 0 ? 0 : n > 255 ? 255 : Math.round(n);
}
