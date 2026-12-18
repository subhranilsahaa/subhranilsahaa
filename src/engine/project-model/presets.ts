import type { Adjustments } from './types';

export interface PresetDefinition {
  id: string;
  label: string;
  adjustments: Partial<Omit<Adjustments, 'presetId'>>;
}

export const FILTER_PRESETS: Record<string, PresetDefinition> = {
  none: {
    id: 'none',
    label: 'Original',
    adjustments: {},
  },
  vivid: {
    id: 'vivid',
    label: 'Vivid',
    adjustments: {
      contrast: 18,
      saturation: 28,
      sharpen: 15,
      highlights: 8,
    },
  },
  warm: {
    id: 'warm',
    label: 'Warm',
    adjustments: {
      exposure: 8,
      brightness: 6,
      saturation: 16,
      shadows: 12,
    },
  },
  cool: {
    id: 'cool',
    label: 'Cool',
    adjustments: {
      contrast: 10,
      saturation: -14,
      highlights: -10,
    },
  },
  'bw-classic': {
    id: 'bw-classic',
    label: 'B&W Classic',
    adjustments: {
      saturation: -100,
      contrast: 26,
      sharpen: 10,
    },
  },
  cinematic: {
    id: 'cinematic',
    label: 'Cinematic',
    adjustments: {
      contrast: 22,
      highlights: -18,
      shadows: 14,
      saturation: -12,
    },
  },
  fade: {
    id: 'fade',
    label: 'Soft Fade',
    adjustments: {
      contrast: -16,
      brightness: 10,
      shadows: 24,
      saturation: -20,
    },
  },
};

export function resolveEffectiveAdjustments(adj: Adjustments): Adjustments {
  const preset = adj.presetId ? FILTER_PRESETS[adj.presetId] : undefined;
  if (!preset) return adj;
  const weight = Math.max(0, Math.min(1, (adj.presetIntensity ?? 100) / 100));
  return {
    exposure: clampNum(adj.exposure + (preset.adjustments.exposure ?? 0) * weight, -100, 100),
    brightness: clampNum(adj.brightness + (preset.adjustments.brightness ?? 0) * weight, -100, 100),
    contrast: clampNum(adj.contrast + (preset.adjustments.contrast ?? 0) * weight, -100, 100),
    highlights: clampNum(adj.highlights + (preset.adjustments.highlights ?? 0) * weight, -100, 100),
    shadows: clampNum(adj.shadows + (preset.adjustments.shadows ?? 0) * weight, -100, 100),
    saturation: clampNum(adj.saturation + (preset.adjustments.saturation ?? 0) * weight, -100, 100),
    blur: clampNum(adj.blur + (preset.adjustments.blur ?? 0) * weight, 0, 40),
    sharpen: clampNum(adj.sharpen + (preset.adjustments.sharpen ?? 0) * weight, 0, 100),
    presetId: adj.presetId,
    presetIntensity: adj.presetIntensity ?? 100,
  };
}

function clampNum(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}
