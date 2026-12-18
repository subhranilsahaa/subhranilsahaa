import type { Clip, CropRect, Project, StageGeometry, StageRect } from './types';

export function timeToPixels(timeSec: number, pixelsPerSecond: number): number {
  return Math.max(0, timeSec) * Math.max(1, pixelsPerSecond);
}

export function pixelsToTime(px: number, pixelsPerSecond: number): number {
  return Math.max(0, px) / Math.max(1, pixelsPerSecond);
}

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

export function getClipEffectiveDuration(clip: Pick<Clip, 'trimInSec' | 'trimOutSec' | 'speed'>): number {
  const raw = Math.max(0.05, clip.trimOutSec - clip.trimInSec);
  const speed = Math.max(0.1, clip.speed || 1);
  return raw / speed;
}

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
    const clipEnd = clip.startSec + getClipEffectiveDuration(clip);
    if (startSec < clipEnd - eps && endSec > clip.startSec + eps) {
      conflictingClipIds.push(clip.id);
    }
  }
  return {
    overlaps: conflictingClipIds.length > 0,
    conflictingClipIds,
  };
}

export function clampTrim(
  clip: Pick<Clip, 'trimInSec' | 'trimOutSec' | 'sourceDurationSec'>,
  edge: 'in' | 'out',
  proposedTimeSec: number,
  minDurationSec = 0.1
): { timeSec: number; clamped: boolean } {
  const minDur = Math.max(0.05, minDurationSec);
  if (edge === 'in') {
    const minAllowed = 0;
    const maxAllowed = Math.max(0, clip.trimOutSec - minDur);
    const clampedVal = Math.max(minAllowed, Math.min(maxAllowed, proposedTimeSec));
    return { timeSec: clampedVal, clamped: Math.abs(clampedVal - proposedTimeSec) > 1e-6 };
  }
  const minAllowed = Math.min(clip.sourceDurationSec, clip.trimInSec + minDur);
  const maxAllowed = Math.max(minAllowed, clip.sourceDurationSec);
  const clampedVal = Math.max(minAllowed, Math.min(maxAllowed, proposedTimeSec));
  return { timeSec: clampedVal, clamped: Math.abs(clampedVal - proposedTimeSec) > 1e-6 };
}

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

export function recomputeProjectDuration(project: Project): number {
  let maxEnd = 0;
  for (const clip of Object.values(project.clipsById)) {
    const end = clip.startSec + getClipEffectiveDuration(clip);
    if (end > maxEnd) maxEnd = end;
  }
  for (const overlay of Object.values(project.overlaysById)) {
    if (overlay.targetKind === 'timeline') {
      const end = overlay.startSec + overlay.durationSec;
      if (end > maxEnd) maxEnd = end;
    }
  }
  return Math.max(1, Number(maxEnd.toFixed(3)));
}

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
