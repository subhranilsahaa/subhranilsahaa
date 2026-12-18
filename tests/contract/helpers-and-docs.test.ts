import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import {
  clampTrim,
  clipOverlapsAt,
  containerPointToNormalizedMedia,
  containerRectToNormalizedCrop,
  formatTimecode,
  normalizedCropToContainerRect,
  normalizedMediaToContainerPoint,
  pixelsToTime,
  snapTime,
  timeToPixels,
  type StageGeometry,
} from '@api';

describe('API Pure Helpers & Documentation Contract', () => {
  it('converts time, pixels, snapping, overlaps, trim clamping, and timecode accurately', () => {
    expect(timeToPixels(2.5, 80)).toBe(200);
    expect(pixelsToTime(200, 80)).toBe(2.5);

    const snapped = snapTime(2.05, [0, 2.0, 5.0], 8, 60);
    expect(snapped.snapped).toBe(true);
    expect(snapped.snappedTimeSec).toBe(2.0);

    const notSnapped = snapTime(2.5, [0, 2.0, 5.0], 8, 60);
    expect(notSnapped.snapped).toBe(false);

    const trackClips = [
      {
        id: 'c1',
        trackId: 't1',
        mediaId: 'm1',
        kind: 'video' as const,
        name: 'A',
        startSec: 1,
        trimInSec: 0,
        trimOutSec: 3,
        sourceDurationSec: 5,
        speed: 1,
        volume: 1,
        muted: false,
        fadeInSec: 0,
        fadeOutSec: 0,
        opacity: 1,
        adjustments: {
          exposure: 0,
          brightness: 0,
          contrast: 0,
          highlights: 0,
          shadows: 0,
          saturation: 0,
          blur: 0,
          sharpen: 0,
          presetId: null,
        },
        transform: {
          crop: null,
          cropAspectRatio: 'free' as const,
          rotateDeg: 0,
          flipX: false,
          flipY: false,
          resizeWidth: null,
          resizeHeight: null,
        },
        transitionIn: { type: 'none' as const, durationSec: 0 },
        transitionOut: { type: 'none' as const, durationSec: 0 },
      },
    ];
    expect(clipOverlapsAt(trackClips, 2.5, 2.0).overlaps).toBe(true);
    expect(clipOverlapsAt(trackClips, 4.0, 2.0).overlaps).toBe(false);
    expect(clipOverlapsAt(trackClips, 1.0, 2.0, 'c1').overlaps).toBe(false);

    expect(clampTrim({ trimInSec: 1, trimOutSec: 4, sourceDurationSec: 5 }, 'in', -1).timeSec).toBe(0);
    expect(clampTrim({ trimInSec: 1, trimOutSec: 4, sourceDurationSec: 5 }, 'out', 10).timeSec).toBe(5);
    expect(formatTimecode(65.5, 30)).toBe('01:05:15');
  });

  it('converts container pixels to and from normalized media coordinates', () => {
    const geom: StageGeometry = {
      containerWidth: 800,
      containerHeight: 600,
      mediaRect: { x: 100, y: 100, width: 600, height: 400 },
      cropRect: null,
      overlayBoxes: [],
      zoom: 'fit',
      effectiveZoom: 1,
      panX: 0,
      panY: 0,
      compareMode: 'off',
      compareSplitPosition: 0.5,
      safeAreaGuides: false,
      ruleOfThirdsGuides: false,
    };
    const normPt = containerPointToNormalizedMedia({ x: 400, y: 300 }, geom);
    expect(normPt).toEqual({ x: 0.5, y: 0.5 });
    expect(normalizedMediaToContainerPoint(normPt, geom)).toEqual({ x: 400, y: 300 });

    const normCrop = containerRectToNormalizedCrop({ x: 160, y: 140, width: 300, height: 200 }, geom);
    expect(normCrop.x).toBeCloseTo(0.1);
    expect(normCrop.y).toBeCloseTo(0.1);
    expect(normCrop.width).toBeCloseTo(0.5);
    expect(normCrop.height).toBeCloseTo(0.5);
    expect(normalizedCropToContainerRect(normCrop, geom)).toEqual({ x: 160, y: 140, width: 300, height: 200 });
  });

  it('keeps docs/UI_CONTRACT.md fresh, complete, and under 1500 lines', () => {
    const contractPath = path.join(process.cwd(), 'docs', 'UI_CONTRACT.md');
    expect(fs.existsSync(contractPath)).toBe(true);
    const content = fs.readFileSync(contractPath, 'utf8');
    const lines = content.split('\n');
    expect(lines.length).toBeLessThanOrEqual(1500);

    for (let i = 1; i <= 9; i++) {
      expect(content).toContain(`## ${i}. `);
    }

    const output = execSync('node scripts/generate-ui-contract.mjs --check', { encoding: 'utf8' });
    expect(output).toContain('up to date');
  });
});
