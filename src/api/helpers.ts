import type { Clip, CropRect, StageGeometry, StageRect } from './types';

/**
 * Converts a timeline timestamp in seconds to horizontal pixel offset.
 * @remarks Pure layout-independent helper; updates nothing.
 * @example
 * ```ts
 * const x = timeToPixels(2.5, 60); // 150
 * ```
 */
export function timeToPixels(timeSec: number, pixelsPerSecond: number): number {
  return Math.max(0, timeSec) * Math.max(1, pixelsPerSecond);
}

/**
 * Converts a horizontal pixel offset on the timeline to time in seconds.
 * @remarks Pure layout-independent helper; updates nothing.
 * @example
 * ```ts
 * const t = pixelsToTime(150, 60); // 2.5
 * ```
 */
export function pixelsToTime(px: number, pixelsPerSecond: number): number {
  return Math.max(0, px) / Math.max(1, pixelsPerSecond);
}

/**
 * Snaps a candidate timeline time to the nearest target within a pixel threshold.
 * @remarks Use 8 px on desktop and 16 px on touch devices regardless of zoom.
 * @example
 * ```ts
 * const res = snapTime(2.04, [0, 2.0, 5.0], 8, 60);
 * // { snappedTimeSec: 2.0, snappedToSec: 2.0, snapped: true }
 * ```
 */
export function snapTime(
  timeSec: number,
  candidatesSec: readonly number[],
  thresholdPx: number,
  pixelsPerSecond: number
): { snappedTimeSec: number; snappedToSec: number | null; snapped: boolean } {
  const thresholdSec = thresholdPx / Math.max(1, pixelsPerSecond);
  let bestDelta = Infinity;
  let bestCandidate: number | null = null;
  for (const cand of candidatesSec) {
    const delta = Math.abs(timeSec - cand);
    if (delta <= thresholdSec && delta < bestDelta) {
      bestDelta = delta;
      bestCandidate = cand;
    }
  }
  if (bestCandidate !== null) {
    return { snappedTimeSec: bestCandidate, snappedToSec: bestCandidate, snapped: true };
  }
  return { snappedTimeSec: timeSec, snappedToSec: null, snapped: false };
}

/**
 * Computes effective timeline duration of a clip taking trim points and speed into account.
 * @remarks Pure helper; updates nothing.
 * @example
 * ```ts
 * const sec = getClipDurationSec(clip);
 * ```
 */
export function getClipDurationSec(
  clip: Pick<Clip, 'trimInSec' | 'trimOutSec' | 'speed'>
): number {
  const raw = Math.max(0.05, clip.trimOutSec - clip.trimInSec);
  const speed = Math.max(0.1, clip.speed || 1);
  return raw / speed;
}

/**
 * Checks whether placing a clip at `startSec` with `durationSec` overlaps any existing clip on the same track.
 * @remarks Pure helper used to show insert indicators before dropping a clip.
 * @example
 * ```ts
 * const check = clipOverlapsAt(trackClips, 3.0, 2.0, draggedClipId);
 * ```
 */
export function clipOverlapsAt(
  clipsInTrack: readonly Clip[],
  startSec: number,
  durationSec: number,
  excludeClipId?: string
): { overlaps: boolean; conflictingClipIds: string[] } {
  const endSec = startSec + Math.max(0.01, durationSec);
  const conflictingClipIds: string[] = [];
  const eps = 1e-4;
  for (const clip of clipsInTrack) {
    if (excludeClipId && clip.id === excludeClipId) continue;
    const clipEnd = clip.startSec + getClipDurationSec(clip);
    if (startSec < clipEnd - eps && endSec > clip.startSec + eps) {
      conflictingClipIds.push(clip.id);
    }
  }
  return {
    overlaps: conflictingClipIds.length > 0,
    conflictingClipIds,
  };
}

/**
 * Clamps a proposed trim-in or trim-out timestamp within valid source bounds and minimum clip length.
 * @remarks Pure helper for trim handle drag feedback.
 * @example
 * ```ts
 * const clamped = clampTrim(clip, 'in', -0.5);
 * ```
 */
export function clampTrim(
  clip: Pick<Clip, 'trimInSec' | 'trimOutSec' | 'sourceDurationSec'>,
  edge: 'in' | 'out',
  proposedTimeSec: number,
  minDurationSec = 0.1
): { timeSec: number; clamped: boolean } {
  const minDur = Math.max(0.05, minDurationSec);
  if (edge === 'in') {
    const maxAllowed = Math.max(0, clip.trimOutSec - minDur);
    const val = Math.max(0, Math.min(maxAllowed, proposedTimeSec));
    return { timeSec: val, clamped: Math.abs(val - proposedTimeSec) > 1e-6 };
  }
  const minAllowed = Math.min(clip.sourceDurationSec, clip.trimInSec + minDur);
  const maxAllowed = Math.max(minAllowed, clip.sourceDurationSec);
  const val = Math.max(minAllowed, Math.min(maxAllowed, proposedTimeSec));
  return { timeSec: val, clamped: Math.abs(val - proposedTimeSec) > 1e-6 };
}

/**
 * Formats seconds into a tabular timecode string (`MM:SS:FF` or `HH:MM:SS:FF`).
 * @remarks Pure formatting helper; pair with `font-variant-numeric: tabular-nums`.
 * @example
 * ```ts
 * const label = formatTimecode(12.5, 30); // "00:12:15"
 * ```
 */
export function formatTimecode(timeSec: number, fps = 30, includeFrames = true): string {
  const safe = Math.max(0, Number.isFinite(timeSec) ? timeSec : 0);
  const totalSeconds = Math.floor(safe);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const frac = safe - totalSeconds;
  const safeFps = Math.max(1, Math.round(fps));
  const frames = Math.min(safeFps - 1, Math.floor(frac * safeFps));

  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  if (!includeFrames) {
    return hours > 0 ? `${String(hours).padStart(2, '0')}:${mm}:${ss}` : `${mm}:${ss}`;
  }
  const ff = String(frames).padStart(2, '0');
  return hours > 0 ? `${String(hours).padStart(2, '0')}:${mm}:${ss}:${ff}` : `${mm}:${ss}:${ff}`;
}

/**
 * Converts a point in preview container CSS pixels to normalized media coordinates (`0..1`).
 * @remarks Use when dragging overlays on top of the preview stage.
 * @example
 * ```ts
 * const norm = containerPointToNormalizedMedia({ x: 200, y: 120 }, geometry);
 * ```
 */
export function containerPointToNormalizedMedia(
  point: { x: number; y: number },
  geometry: StageGeometry
): { x: number; y: number } {
  const { mediaRect } = geometry;
  if (mediaRect.width <= 0 || mediaRect.height <= 0) {
    return { x: 0.5, y: 0.5 };
  }
  return {
    x: clamp01((point.x - mediaRect.x) / mediaRect.width),
    y: clamp01((point.y - mediaRect.y) / mediaRect.height),
  };
}

/**
 * Converts normalized media coordinates (`0..1`) to preview container CSS pixels.
 * @remarks Use for positioning UI handles over the preview canvas.
 * @example
 * ```ts
 * const px = normalizedMediaToContainerPoint({ x: 0.5, y: 0.5 }, geometry);
 * ```
 */
export function normalizedMediaToContainerPoint(
  point: { x: number; y: number },
  geometry: StageGeometry
): { x: number; y: number } {
  const { mediaRect } = geometry;
  return {
    x: mediaRect.x + point.x * mediaRect.width,
    y: mediaRect.y + point.y * mediaRect.height,
  };
}

/**
 * Converts a container-pixel crop rectangle to normalized media crop coordinates (`0..1`).
 * @remarks Pass result directly to `dispatch({ id: 'setCrop', args: { crop } })`.
 * @example
 * ```ts
 * const crop = containerRectToNormalizedCrop(draggedRect, geometry);
 * ```
 */
export function containerRectToNormalizedCrop(
  rect: StageRect,
  geometry: StageGeometry
): CropRect {
  const { mediaRect } = geometry;
  if (mediaRect.width <= 0 || mediaRect.height <= 0) {
    return { x: 0, y: 0, width: 1, height: 1 };
  }
  const x = clamp01((rect.x - mediaRect.x) / mediaRect.width);
  const y = clamp01((rect.y - mediaRect.y) / mediaRect.height);
  const maxW = Math.max(0.05, 1 - x);
  const maxH = Math.max(0.05, 1 - y);
  return {
    x,
    y,
    width: Math.max(0.05, Math.min(maxW, rect.width / mediaRect.width)),
    height: Math.max(0.05, Math.min(maxH, rect.height / mediaRect.height)),
  };
}

/**
 * Converts a normalized media crop rectangle (`0..1`) to container pixel coordinates.
 * @remarks Use when drawing interactive crop corner handles over the stage.
 * @example
 * ```ts
 * const box = normalizedCropToContainerRect(crop, geometry);
 * ```
 */
export function normalizedCropToContainerRect(
  crop: CropRect,
  geometry: StageGeometry
): StageRect {
  const { mediaRect } = geometry;
  return {
    x: mediaRect.x + crop.x * mediaRect.width,
    y: mediaRect.y + crop.y * mediaRect.height,
    width: crop.width * mediaRect.width,
    height: crop.height * mediaRect.height,
  };
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}
