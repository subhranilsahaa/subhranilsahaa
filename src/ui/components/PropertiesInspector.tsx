import React, { useMemo, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Copy,
  Crop,
  FlipHorizontal,
  FlipVertical,
  Lock,
  Music,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Trash2,
  Type,
  Unlock,
  X,
} from 'lucide-react';
import {
  can,
  dispatch,
  FILTER_PRESETS_INFO,
  getPresetThumbnails,
  useMediaLibrary,
  useProject,
  useSelection,
  type AdjustmentKey,
  type Overlay,
  type TransitionType,
} from '@api';
import { Button } from './ui/Button';
import { EmptyState } from './ui/Card';
import { AccordionSection, SliderControl, SwitchControl } from './ui/Controls';
import { Select } from './ui/Select';
import { Tabs, type TabItem } from './ui/Tabs';
import { NumberInput, TextInput } from './ui/TextInput';

export type InspectorTab =
  | 'light'
  | 'color'
  | 'detail'
  | 'transform'
  | 'clip'
  | 'audio'
  | 'speed'
  | 'overlays';

export interface PropertiesInspectorProps {
  isMobile: boolean;
  onEnterCropMode: () => void;
  requestedTab?: { key: number; tab: InspectorTab } | null;
  onTriggerImport?: () => void;
  onCloseDrawer?: () => void;
}

const FONT_FAMILIES = [
  { value: 'system-ui, -apple-system, sans-serif', label: 'System Sans' },
  { value: 'Georgia, "Times New Roman", serif', label: 'Editorial Serif' },
  { value: 'ui-monospace, Menlo, Consolas, monospace', label: 'Monospace' },
  { value: 'Impact, "Arial Black", sans-serif', label: 'Display Bold' },
];

const TRANSITION_OPTIONS: Array<{ value: TransitionType; label: string }> = [
  { value: 'none', label: 'None' },
  { value: 'fade', label: 'Fade' },
  { value: 'dissolve', label: 'Cross Dissolve' },
  { value: 'wipe-left', label: 'Wipe Left' },
  { value: 'wipe-right', label: 'Wipe Right' },
  { value: 'wipe-up', label: 'Wipe Up' },
  { value: 'wipe-down', label: 'Wipe Down' },
  { value: 'slide-left', label: 'Slide Left' },
  { value: 'slide-right', label: 'Slide Right' },
  { value: 'slide-up', label: 'Slide Up' },
  { value: 'slide-down', label: 'Slide Down' },
  { value: 'zoom', label: 'Zoom' },
];

function TransitionPreviewGlyph({ type }: { type: TransitionType }): React.ReactElement {
  return (
    <svg width="20" height="14" viewBox="0 0 20 14" aria-hidden="true" style={{ flexShrink: 0 }}>
      <rect x="1" y="1" width="18" height="12" rx="2" fill="var(--surface-sunken)" stroke="var(--border-strong)" />
      {type === 'fade' || type === 'dissolve' ? (
        <rect x="2" y="2" width="16" height="10" rx="1" fill="var(--accent)" fillOpacity="0.55" />
      ) : type === 'zoom' ? (
        <rect x="6" y="4" width="8" height="6" rx="1" fill="var(--accent)" />
      ) : type !== 'none' ? (
        <rect x="2" y="2" width="9" height="10" rx="1" fill="var(--accent)" />
      ) : null}
    </svg>
  );
}

export function PropertiesInspector({
  isMobile,
  onEnterCropMode,
  requestedTab,
  onTriggerImport,
  onCloseDrawer,
}: PropertiesInspectorProps): React.ReactElement {
  const project = useProject();
  const selection = useSelection();
  const media = useMediaLibrary();

  const [tabOverride, setTabOverride] = useState<{ reqKey: number; tab: InspectorTab } | null>(null);
  const [overlayText, setOverlayText] = useState('Your text');
  const [extractFmt, setExtractFmt] = useState<'wav' | 'mp3' | 'aac'>('wav');
  const [resizeLockAspect, setResizeLockAspect] = useState(true);
  const [hoveredPresetId, setHoveredPresetId] = useState<string | null>(null);

  const activePhotoId = project.mode === 'photo' ? project.activePhotoMediaId : null;
  const activePhotoItem = activePhotoId ? media.items.find((m) => m.id === activePhotoId) : undefined;
  const selectedClip =
    selection.itemType === 'clip' && selection.primaryId
      ? project.clipsById[selection.primaryId]
      : undefined;
  const selectedOverlay =
    selection.itemType === 'overlay' && selection.primaryId
      ? project.overlaysById[selection.primaryId]
      : undefined;

  const targetId = activePhotoId ?? selectedClip?.id;
  const targetMediaItem = activePhotoItem ?? (selectedClip ? media.items.find((m) => m.id === selectedClip.mediaId) : undefined);
  const photoCfg = activePhotoId ? project.photoConfigsByMediaId[activePhotoId] : undefined;
  const adjustments = photoCfg?.adjustments ?? selectedClip?.adjustments;
  const transform = photoCfg?.transform ?? selectedClip?.transform;

  const [resizeDraft, setResizeDraft] = useState<{ key: string; w: number; h: number } | null>(null);
  const resizeKey = `${targetId ?? 'none'}:${transform?.resizeWidth ?? 'auto'}:${transform?.resizeHeight ?? 'auto'}`;
  const defaultW = transform?.resizeWidth ?? targetMediaItem?.width ?? project.width ?? 1280;
  const defaultH = transform?.resizeHeight ?? targetMediaItem?.height ?? project.height ?? 720;
  const resizeW = resizeDraft && resizeDraft.key === resizeKey ? resizeDraft.w : defaultW;
  const resizeH = resizeDraft && resizeDraft.key === resizeKey ? resizeDraft.h : defaultH;

  const defaultTabForMode: InspectorTab =
    selectedOverlay
      ? 'overlays'
      : project.mode === 'audio'
        ? 'audio'
        : project.mode === 'video'
          ? 'clip'
          : 'light';

  const currentTab: InspectorTab =
    tabOverride && (!requestedTab || tabOverride.reqKey === requestedTab.key)
      ? tabOverride.tab
      : requestedTab
        ? requestedTab.tab
        : defaultTabForMode;

  const setActiveTab = (tab: InspectorTab) => {
    setTabOverride({ reqKey: requestedTab?.key ?? 0, tab });
  };

  const presetIdKey = adjustments?.presetId ?? null;
  const presetThumbs = useMemo(() => {
    if (!targetId) return {};
    void presetIdKey;
    return getPresetThumbnails();
  }, [targetId, presetIdKey]);

  const isLightModified = Boolean(
    adjustments &&
      (adjustments.exposure !== 0 ||
        adjustments.brightness !== 0 ||
        adjustments.contrast !== 0 ||
        adjustments.highlights !== 0 ||
        adjustments.shadows !== 0)
  );
  const isColorModified = Boolean(
    adjustments && (adjustments.saturation !== 0 || Boolean(adjustments.presetId))
  );
  const isDetailModified = Boolean(adjustments && (adjustments.blur !== 0 || adjustments.sharpen !== 0));
  const isTransformModified = Boolean(
    transform &&
      (transform.crop !== null ||
        transform.rotateDeg !== 0 ||
        transform.flipX ||
        transform.flipY ||
        transform.resizeWidth !== null)
  );

  const hasAnySelection = Boolean(activePhotoId || selectedClip || selectedOverlay);

  const setAdj = (key: AdjustmentKey, value: number, coalesce?: boolean) => {
    if (!targetId) return;
    void dispatch({ id: 'setAdjustment', args: { targetId, key, value, coalesce } });
  };

  const patchOverlay = (ov: Overlay, patch: Parameters<typeof dispatch>[0] extends { id: 'updateOverlay'; args: infer A } ? A : never, coalesce?: boolean) => {
    void dispatch({
      id: 'updateOverlay',
      args: { overlayId: ov.id, patch: (patch as { patch?: Record<string, unknown> }).patch ?? patch, coalesce } as never,
    });
  };

  const renderTransformSection = () => (
    <AccordionSection
      title="Transform"
      modified={isTransformModified}
      resetDisabled={!isTransformModified || !targetId}
      onReset={() => void dispatch({ id: 'resetAdjustments', args: { targetId: targetId ?? undefined, section: 'transform' } })}
    >
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
        <Button
          variant="secondary"
          size="sm"
          disabled={!can('setCrop').enabled}
          disabledReason={can('setCrop').reason}
          onClick={onEnterCropMode}
        >
          <Crop size={14} aria-hidden="true" /> Crop Frame
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={!targetId}
          aria-label="Rotate -90 degrees"
          onClick={() => void dispatch({ id: 'rotateClip', args: { targetId: targetId ?? undefined, degrees: -90 } })}
        >
          <RotateCcw size={14} aria-hidden="true" /> -90°
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={!targetId}
          aria-label="Rotate +90 degrees"
          onClick={() => void dispatch({ id: 'rotateClip', args: { targetId: targetId ?? undefined, degrees: 90 } })}
        >
          <RotateCw size={14} aria-hidden="true" /> +90°
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={!targetId}
          onClick={() => void dispatch({ id: 'flipClip', args: { targetId: targetId ?? undefined, axis: 'horizontal' } })}
        >
          <FlipHorizontal size={14} aria-hidden="true" /> Flip H
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={!targetId}
          onClick={() => void dispatch({ id: 'flipClip', args: { targetId: targetId ?? undefined, axis: 'vertical' } })}
        >
          <FlipVertical size={14} aria-hidden="true" /> Flip V
        </Button>
      </div>

      <SliderControl
        label="Free Rotation"
        min={-180}
        max={180}
        step={1}
        defaultValue={0}
        unit="°"
        value={transform?.rotateDeg ?? 0}
        disabled={!targetId}
        onChange={(v, coalesce) =>
          void dispatch({
            id: 'setRotation',
            args: { targetId: targetId ?? undefined, degrees: v, coalesce },
          })
        }
      />

      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>Resize Dimensions</span>
          <Button
            variant="ghost"
            size="sm"
            aria-label={resizeLockAspect ? 'Unlock aspect ratio' : 'Lock aspect ratio'}
            onClick={() => setResizeLockAspect((v) => !v)}
          >
            {resizeLockAspect ? <Lock size={12} aria-hidden="true" /> : <Unlock size={12} aria-hidden="true" />}
            {resizeLockAspect ? 'Locked' : 'Free'}
          </Button>
        </div>
        <div style={{ display: 'flex', gap: '6px', alignItems: 'flex-end' }}>
          <div style={{ flex: 1 }}>
            <NumberInput
              label="Width"
              min={16}
              max={8192}
              value={resizeW}
              disabled={!targetId}
              onChange={(e) => {
                const nw = Math.max(16, Math.round(Number(e.target.value) || 16));
                const aspect = defaultH > 0 ? defaultW / defaultH : 16 / 9;
                const nh = resizeLockAspect ? Math.max(16, Math.round(nw / Math.max(0.1, aspect))) : resizeH;
                setResizeDraft({ key: resizeKey, w: nw, h: nh });
              }}
            />
          </div>
          <div style={{ flex: 1 }}>
            <NumberInput
              label="Height"
              min={16}
              max={8192}
              value={resizeH}
              disabled={!targetId}
              onChange={(e) => {
                const nh = Math.max(16, Math.round(Number(e.target.value) || 16));
                const aspect = defaultH > 0 ? defaultW / defaultH : 16 / 9;
                const nw = resizeLockAspect ? Math.max(16, Math.round(nh * aspect)) : resizeW;
                setResizeDraft({ key: resizeKey, w: nw, h: nh });
              }}
            />
          </div>
          <Button
            variant="secondary"
            size="sm"
            disabled={!targetId}
            onClick={() => {
              void dispatch({
                id: 'resizeMedia',
                args: { targetId: targetId ?? undefined, width: resizeW, height: resizeH },
              });
              setResizeDraft(null);
            }}
          >
            Apply
          </Button>
        </div>
      </div>

      {transform?.crop ? (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => void dispatch({ id: 'setCrop', args: { targetId: targetId ?? undefined, crop: null } })}
        >
          Clear Crop
        </Button>
      ) : null}
    </AccordionSection>
  );

  const renderLightSection = () => (
    <AccordionSection
      title="Light"
      modified={isLightModified}
      resetDisabled={!isLightModified || !targetId}
      onReset={() => void dispatch({ id: 'resetAdjustments', args: { targetId: targetId ?? undefined, section: 'light' } })}
    >
      <SliderControl label="Exposure" min={-100} max={100} value={adjustments?.exposure ?? 0} disabled={!targetId} onChange={(v, c) => setAdj('exposure', v, c)} />
      <SliderControl label="Brightness" min={-100} max={100} value={adjustments?.brightness ?? 0} disabled={!targetId} onChange={(v, c) => setAdj('brightness', v, c)} />
      <SliderControl label="Contrast" min={-100} max={100} value={adjustments?.contrast ?? 0} disabled={!targetId} onChange={(v, c) => setAdj('contrast', v, c)} />
      <SliderControl label="Highlights" min={-100} max={100} value={adjustments?.highlights ?? 0} disabled={!targetId} onChange={(v, c) => setAdj('highlights', v, c)} />
      <SliderControl label="Shadows" min={-100} max={100} value={adjustments?.shadows ?? 0} disabled={!targetId} onChange={(v, c) => setAdj('shadows', v, c)} />
    </AccordionSection>
  );

  const renderColorSection = () => (
    <AccordionSection
      title="Color & Presets"
      modified={isColorModified}
      resetDisabled={!isColorModified || !targetId}
      onReset={() => void dispatch({ id: 'resetAdjustments', args: { targetId: targetId ?? undefined, section: 'color' } })}
    >
      <SliderControl label="Saturation" min={-100} max={100} value={adjustments?.saturation ?? 0} disabled={!targetId} onChange={(v, c) => setAdj('saturation', v, c)} />

      {adjustments?.presetId ? (
        <SliderControl
          label="Preset Intensity"
          min={0}
          max={100}
          defaultValue={100}
          unit="%"
          value={adjustments.presetIntensity ?? 100}
          disabled={!targetId}
          onChange={(v, coalesce) =>
            void dispatch({
              id: 'applyPreset',
              args: { targetId: targetId ?? undefined, presetId: adjustments.presetId!, intensity: v, coalesce },
            })
          }
        />
      ) : null}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '6px' }}>
        {FILTER_PRESETS_INFO.map((p) => {
          const active = (adjustments?.presetId ?? 'none') === p.id;
          const thumb = presetThumbs[p.id];
          return (
            <button
              key={p.id}
              type="button"
              disabled={!targetId}
              aria-pressed={active}
              onMouseEnter={() => setHoveredPresetId(p.id)}
              onMouseLeave={() => setHoveredPresetId(null)}
              onClick={() => void dispatch({ id: 'applyPreset', args: { targetId: targetId ?? undefined, presetId: p.id } })}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '4px',
                padding: '6px',
                borderRadius: 'var(--radius-control)',
                border: active
                  ? '2px solid var(--accent)'
                  : hoveredPresetId === p.id
                    ? '1px solid var(--border-strong)'
                    : '1px solid var(--border-subtle)',
                backgroundColor: active ? 'var(--accent-soft)' : 'var(--surface-sunken)',
                color: 'var(--text-primary)',
                cursor: targetId ? 'pointer' : 'not-allowed',
                opacity: targetId ? 1 : 0.48,
                fontSize: '0.75rem',
                minHeight: 'var(--target-size)',
              }}
            >
              {thumb ? (
                <img
                  src={thumb}
                  alt=""
                  style={{ width: '100%', height: '38px', objectFit: 'cover', borderRadius: '4px' }}
                />
              ) : null}
              <span style={{ fontWeight: active ? 600 : 500 }}>{p.label}</span>
            </button>
          );
        })}
      </div>
    </AccordionSection>
  );

  const renderDetailSection = () => (
    <AccordionSection
      title="Detail"
      modified={isDetailModified}
      resetDisabled={!isDetailModified || !targetId}
      onReset={() => void dispatch({ id: 'resetAdjustments', args: { targetId: targetId ?? undefined, section: 'detail' } })}
    >
      <SliderControl label="Sharpen" min={0} max={100} value={adjustments?.sharpen ?? 0} disabled={!targetId} onChange={(v, c) => setAdj('sharpen', v, c)} />
      <SliderControl label="Blur" min={0} max={40} value={adjustments?.blur ?? 0} unit="px" disabled={!targetId} onChange={(v, c) => setAdj('blur', v, c)} />
    </AccordionSection>
  );

  const showExtractAudio =
    project.mode === 'video' &&
    Boolean(selectedClip && selectedClip.kind === 'video' && targetMediaItem?.hasAudio);

  const renderClipAudioCore = (includeTransitions: boolean) => (
    <>
      {selectedClip ? (
        <AccordionSection title="Clip & Audio">
          <SliderControl
            label="Speed"
            min={0.25}
            max={4}
            step={0.05}
            defaultValue={1}
            unit="x"
            value={selectedClip.speed}
            onChange={(v, coalesce) => void dispatch({ id: 'setClipProperty', args: { clipId: selectedClip.id, property: 'speed', value: v, coalesce } })}
          />
          <SliderControl
            label="Volume"
            min={0}
            max={2}
            step={0.05}
            defaultValue={1}
            value={selectedClip.volume}
            onChange={(v, coalesce) => void dispatch({ id: 'setClipProperty', args: { clipId: selectedClip.id, property: 'volume', value: v, coalesce } })}
          />
          <SwitchControl
            label="Mute Clip Audio"
            checked={selectedClip.muted}
            onChange={(v) => void dispatch({ id: 'setClipProperty', args: { clipId: selectedClip.id, property: 'muted', value: v } })}
          />
          <SliderControl
            label="Fade In"
            min={0}
            max={5}
            step={0.1}
            defaultValue={0}
            unit="s"
            value={selectedClip.fadeInSec}
            onChange={(v, coalesce) => void dispatch({ id: 'setClipProperty', args: { clipId: selectedClip.id, property: 'fadeInSec', value: v, coalesce } })}
          />
          <SliderControl
            label="Fade Out"
            min={0}
            max={5}
            step={0.1}
            defaultValue={0}
            unit="s"
            value={selectedClip.fadeOutSec}
            onChange={(v, coalesce) => void dispatch({ id: 'setClipProperty', args: { clipId: selectedClip.id, property: 'fadeOutSec', value: v, coalesce } })}
          />

          {includeTransitions && project.mode === 'video' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', paddingTop: '4px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <TransitionPreviewGlyph type={selectedClip.transitionIn.type} />
                <div style={{ flex: 1 }}>
                  <Select
                    label="Entry Transition"
                    value={selectedClip.transitionIn.type}
                    onChange={(e) =>
                      void dispatch({
                        id: 'setTransition',
                        args: {
                          clipId: selectedClip.id,
                          edge: 'in',
                          type: e.target.value as TransitionType,
                          durationSec: selectedClip.transitionIn.durationSec || 0.5,
                        },
                      })
                    }
                    options={TRANSITION_OPTIONS}
                  />
                </div>
              </div>
              {selectedClip.transitionIn.type !== 'none' ? (
                <SliderControl
                  label="Entry Duration"
                  min={0.1}
                  max={3}
                  step={0.1}
                  defaultValue={0.5}
                  unit="s"
                  value={selectedClip.transitionIn.durationSec || 0.5}
                  onChange={(v) =>
                    void dispatch({
                      id: 'setTransition',
                      args: {
                        clipId: selectedClip.id,
                        edge: 'in',
                        type: selectedClip.transitionIn.type,
                        durationSec: v,
                      },
                    })
                  }
                />
              ) : null}

              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <TransitionPreviewGlyph type={selectedClip.transitionOut.type} />
                <div style={{ flex: 1 }}>
                  <Select
                    label="Exit Transition"
                    value={selectedClip.transitionOut.type}
                    onChange={(e) =>
                      void dispatch({
                        id: 'setTransition',
                        args: {
                          clipId: selectedClip.id,
                          edge: 'out',
                          type: e.target.value as TransitionType,
                          durationSec: selectedClip.transitionOut.durationSec || 0.5,
                        },
                      })
                    }
                    options={TRANSITION_OPTIONS}
                  />
                </div>
              </div>
              {selectedClip.transitionOut.type !== 'none' ? (
                <SliderControl
                  label="Exit Duration"
                  min={0.1}
                  max={3}
                  step={0.1}
                  defaultValue={0.5}
                  unit="s"
                  value={selectedClip.transitionOut.durationSec || 0.5}
                  onChange={(v) =>
                    void dispatch({
                      id: 'setTransition',
                      args: {
                        clipId: selectedClip.id,
                        edge: 'out',
                        type: selectedClip.transitionOut.type,
                        durationSec: v,
                      },
                    })
                  }
                />
              ) : null}
            </div>
          ) : null}
        </AccordionSection>
      ) : null}

      {showExtractAudio ? (
        <AccordionSection title="Extract Audio from Video">
          <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
            <Select
              aria-label="Audio extraction format"
              value={extractFmt}
              onChange={(e) => setExtractFmt(e.target.value as 'wav' | 'mp3' | 'aac')}
              inline
              options={[
                { value: 'wav', label: 'WAV' },
                { value: 'mp3', label: 'MP3' },
                { value: 'aac', label: 'AAC' },
              ]}
            />
            <Button
              variant="secondary"
              size="sm"
              disabled={!can('extractAudio').enabled}
              disabledReason={can('extractAudio').reason}
              onClick={() => void dispatch({ id: 'extractAudio', args: { mediaId: selectedClip?.mediaId, format: extractFmt } })}
            >
              <Music size={14} aria-hidden="true" /> Extract Audio
            </Button>
          </div>
        </AccordionSection>
      ) : null}
    </>
  );

  const renderOverlaysSection = () => (
    <AccordionSection title="Overlays">
      <div style={{ display: 'flex', gap: '6px' }}>
        <div style={{ flex: 1 }}>
          <TextInput
            aria-label="New text overlay label"
            value={overlayText}
            onChange={(e) => setOverlayText(e.target.value)}
          />
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void dispatch({ id: 'addTextOverlay', args: { text: overlayText.trim() || 'Your text' } })}
        >
          <Type size={14} aria-hidden="true" /> Add Text
        </Button>
      </div>
      {media.items.some((m) => m.kind === 'photo' && m.status === 'ready') ? (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => void dispatch({ id: 'addImageOverlay', args: {} })}
        >
          Add Image Overlay
        </Button>
      ) : null}

      {selectedOverlay ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', paddingTop: '6px' }}>
          {selectedOverlay.kind === 'text' ? (
            <>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: 'var(--text-sm, 0.75rem)', color: 'var(--text-secondary)' }}>
                <span>Text Content</span>
                <textarea
                  rows={2}
                  aria-label="Overlay text content"
                  value={selectedOverlay.text ?? ''}
                  onChange={(e) =>
                    void dispatch({
                      id: 'updateOverlay',
                      args: { overlayId: selectedOverlay.id, coalesce: true, patch: { text: e.target.value } },
                    })
                  }
                  style={{
                    width: '100%',
                    padding: '6px 8px',
                    borderRadius: 'var(--radius-control)',
                    border: '1px solid var(--border-subtle)',
                    backgroundColor: 'var(--surface-sunken)',
                    color: 'var(--text-primary)',
                    fontSize: 'var(--text-input, 0.8125rem)',
                    resize: 'vertical',
                  }}
                />
              </label>

              <Select
                label="Font Family"
                value={selectedOverlay.fontFamily ?? FONT_FAMILIES[0]!.value}
                onChange={(e) =>
                  void dispatch({
                    id: 'updateOverlay',
                    args: { overlayId: selectedOverlay.id, patch: { fontFamily: e.target.value } },
                  })
                }
                options={FONT_FAMILIES}
              />

              <SliderControl
                label="Font Size"
                min={12}
                max={140}
                step={1}
                defaultValue={36}
                unit="px"
                value={selectedOverlay.fontSize ?? 36}
                onChange={(v, coalesce) =>
                  void dispatch({
                    id: 'updateOverlay',
                    args: { overlayId: selectedOverlay.id, coalesce, patch: { fontSize: v } },
                  })
                }
              />

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', gap: '4px' }}>
                  <Button
                    size="sm"
                    variant={selectedOverlay.fontWeight === 'bold' ? 'primary' : 'secondary'}
                    aria-pressed={selectedOverlay.fontWeight === 'bold'}
                    onClick={() =>
                      void dispatch({
                        id: 'updateOverlay',
                        args: {
                          overlayId: selectedOverlay.id,
                          patch: { fontWeight: selectedOverlay.fontWeight === 'bold' ? 'normal' : 'bold' },
                        },
                      })
                    }
                  >
                    Bold
                  </Button>
                  {(
                    [
                      { id: 'left', Icon: AlignLeft, label: 'Align left' },
                      { id: 'center', Icon: AlignCenter, label: 'Align center' },
                      { id: 'right', Icon: AlignRight, label: 'Align right' },
                    ] as const
                  ).map(({ id, Icon, label }) => (
                    <Button
                      key={id}
                      size="icon"
                      variant={(selectedOverlay.textAlign ?? 'center') === id ? 'primary' : 'ghost'}
                      aria-label={label}
                      onClick={() =>
                        void dispatch({
                          id: 'updateOverlay',
                          args: { overlayId: selectedOverlay.id, patch: { textAlign: id } },
                        })
                      }
                    >
                      <Icon size={14} aria-hidden="true" />
                    </Button>
                  ))}
                </div>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '12px' }}>
                  <span>Color</span>
                  <input
                    type="color"
                    aria-label="Text color"
                    value={selectedOverlay.color ?? '#ffffff'}
                    onChange={(e) =>
                      void dispatch({
                        id: 'updateOverlay',
                        args: { overlayId: selectedOverlay.id, patch: { color: e.target.value } },
                      })
                    }
                  />
                </label>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px' }}>
                  <input
                    type="checkbox"
                    checked={Boolean(selectedOverlay.backgroundColor)}
                    onChange={(e) =>
                      void dispatch({
                        id: 'updateOverlay',
                        args: {
                          overlayId: selectedOverlay.id,
                          patch: { backgroundColor: e.target.checked ? '#0d1016' : null },
                        },
                      })
                    }
                  />
                  <span>Pill Background</span>
                </label>
                {selectedOverlay.backgroundColor ? (
                  <input
                    type="color"
                    aria-label="Overlay background color"
                    value={selectedOverlay.backgroundColor}
                    onChange={(e) =>
                      void dispatch({
                        id: 'updateOverlay',
                        args: { overlayId: selectedOverlay.id, patch: { backgroundColor: e.target.value } },
                      })
                    }
                  />
                ) : null}
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px' }}>
                  <input
                    type="checkbox"
                    checked={selectedOverlay.strokeColor !== 'none'}
                    onChange={(e) =>
                      void dispatch({
                        id: 'updateOverlay',
                        args: {
                          overlayId: selectedOverlay.id,
                          patch: { strokeColor: e.target.checked ? 'rgba(0,0,0,0.45)' : 'none' },
                        },
                      })
                    }
                  />
                  <span>Outline</span>
                </label>
              </div>

              {selectedOverlay.backgroundColor ? (
                <SliderControl
                  label="Background Opacity"
                  min={10}
                  max={100}
                  defaultValue={85}
                  unit="%"
                  value={Math.round((selectedOverlay.backgroundOpacity ?? 0.85) * 100)}
                  onChange={(v, coalesce) =>
                    void dispatch({
                      id: 'updateOverlay',
                      args: { overlayId: selectedOverlay.id, coalesce, patch: { backgroundOpacity: v / 100 } },
                    })
                  }
                />
              ) : null}

              <SliderControl
                label="Shadow"
                min={0}
                max={24}
                defaultValue={0}
                unit="px"
                value={selectedOverlay.shadowBlur ?? 0}
                onChange={(v, coalesce) =>
                  void dispatch({
                    id: 'updateOverlay',
                    args: { overlayId: selectedOverlay.id, coalesce, patch: { shadowBlur: v } },
                  })
                }
              />
            </>
          ) : null}

          {selectedOverlay.targetKind === 'timeline' ? (
            <div style={{ display: 'flex', gap: '6px' }}>
              <div style={{ flex: 1 }}>
                <NumberInput
                  label="Start (s)"
                  min={0}
                  step={0.1}
                  value={Number(selectedOverlay.startSec.toFixed(2))}
                  onChange={(e) =>
                    void dispatch({
                      id: 'updateOverlay',
                      args: { overlayId: selectedOverlay.id, patch: { startSec: Math.max(0, Number(e.target.value) || 0) } },
                    })
                  }
                />
              </div>
              <div style={{ flex: 1 }}>
                <NumberInput
                  label="Duration (s)"
                  min={0.2}
                  step={0.1}
                  value={Number(selectedOverlay.durationSec.toFixed(2))}
                  onChange={(e) =>
                    void dispatch({
                      id: 'updateOverlay',
                      args: { overlayId: selectedOverlay.id, patch: { durationSec: Math.max(0.2, Number(e.target.value) || 1) } },
                    })
                  }
                />
              </div>
            </div>
          ) : null}

          <SliderControl
            label="Opacity"
            min={5}
            max={100}
            defaultValue={100}
            unit="%"
            value={Math.round(selectedOverlay.opacity * 100)}
            onChange={(v, coalesce) =>
              void dispatch({ id: 'updateOverlay', args: { overlayId: selectedOverlay.id, coalesce, patch: { opacity: v / 100 } } })
            }
          />
          <SliderControl
            label="Overlay Scale"
            min={0.3}
            max={3}
            step={0.05}
            defaultValue={1}
            value={selectedOverlay.scale}
            onChange={(v, coalesce) =>
              void dispatch({ id: 'updateOverlay', args: { overlayId: selectedOverlay.id, coalesce, patch: { scale: v } } })
            }
          />
          <SliderControl
            label="Rotation"
            min={-180}
            max={180}
            step={1}
            defaultValue={0}
            unit="°"
            value={selectedOverlay.rotationDeg}
            onChange={(v, coalesce) =>
              void dispatch({ id: 'updateOverlay', args: { overlayId: selectedOverlay.id, coalesce, patch: { rotationDeg: v } } })
            }
          />
          <div style={{ display: 'flex', gap: '6px' }}>
            <Button
              variant="secondary"
              size="sm"
              style={{ flex: 1 }}
              onClick={() => void dispatch({ id: 'duplicateOverlay', args: { overlayId: selectedOverlay.id } })}
            >
              <Copy size={14} aria-hidden="true" /> Duplicate
            </Button>
            <Button
              variant="destructive"
              size="sm"
              style={{ flex: 1 }}
              onClick={() => void dispatch({ id: 'removeOverlay', args: { overlayId: selectedOverlay.id } })}
            >
              <Trash2 size={14} aria-hidden="true" /> Remove
            </Button>
          </div>
        </div>
      ) : null}
    </AccordionSection>
  );

  void patchOverlay;

  const headerTitle = selectedOverlay
    ? `Overlay (${selectedOverlay.kind === 'text' ? 'Text' : 'Image'})`
    : selectedClip
      ? `Clip: ${selectedClip.name}`
      : activePhotoId
        ? `Photo: ${activePhotoItem?.name ?? 'Photo'}`
        : 'Inspector';

  const emptyStateNode = (
    <div style={{ padding: '12px 0' }}>
      <EmptyState
        icon={<SlidersHorizontal size={22} aria-hidden="true" />}
        title="Nothing selected"
        description={
          project.mode === 'photo'
            ? 'Import or select a photo to adjust exposure, presets, crop, or text overlays.'
            : 'Select a timeline clip or stage overlay to inspect and adjust its properties.'
        }
        action={
          onTriggerImport ? (
            <Button variant="primary" size="sm" onClick={onTriggerImport}>
              Import Media
            </Button>
          ) : undefined
        }
      />
      {project.mode !== 'audio' ? <div style={{ marginTop: '12px' }}>{renderOverlaysSection()}</div> : null}
    </div>
  );

  if (isMobile) {
    const mobileTabs: Array<TabItem<InspectorTab>> =
      project.mode === 'photo'
        ? [
            { id: 'light', label: 'Adjust' },
            { id: 'color', label: 'Filters' },
            { id: 'transform', label: 'Transform' },
            { id: 'overlays', label: 'Text' },
          ]
        : project.mode === 'audio'
          ? [
              { id: 'audio', label: 'Audio' },
              { id: 'clip', label: 'Region' },
              { id: 'speed', label: 'Speed' },
            ]
          : [
              { id: 'clip', label: 'Clip' },
              { id: 'transform', label: 'Crop' },
              { id: 'light', label: 'Light' },
              { id: 'color', label: 'Filters' },
              { id: 'audio', label: 'Audio' },
              { id: 'overlays', label: 'Text' },
            ];

    const safeMobileTab = mobileTabs.some((t) => t.id === currentTab) ? currentTab : mobileTabs[0]!.id;

    return (
      <Tabs<InspectorTab>
        tabs={mobileTabs}
        activeTab={safeMobileTab}
        onChange={setActiveTab}
        ariaLabel="Inspector sections"
      >
        {!hasAnySelection && safeMobileTab !== 'overlays' ? (
          emptyStateNode
        ) : safeMobileTab === 'light' ? (
          <>
            {renderLightSection()}
            {renderDetailSection()}
          </>
        ) : safeMobileTab === 'color' ? (
          renderColorSection()
        ) : safeMobileTab === 'detail' ? (
          renderDetailSection()
        ) : safeMobileTab === 'transform' ? (
          renderTransformSection()
        ) : safeMobileTab === 'overlays' ? (
          renderOverlaysSection()
        ) : safeMobileTab === 'speed' && selectedClip ? (
          <SliderControl
            label="Playback Speed"
            min={0.25}
            max={4}
            step={0.05}
            defaultValue={1}
            unit="x"
            value={selectedClip.speed}
            onChange={(v, c) =>
              void dispatch({ id: 'setClipProperty', args: { clipId: selectedClip.id, property: 'speed', value: v, coalesce: c } })
            }
          />
        ) : (
          renderClipAudioCore(safeMobileTab === 'clip')
        )}
      </Tabs>
    );
  }

  return (
    <div data-testid="properties-inspector" style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div
        style={{
          padding: '8px 12px',
          borderBottom: '1px solid var(--border-subtle)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '6px',
        }}
      >
        <span
          style={{
            fontWeight: 600,
            fontSize: '13px',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {headerTitle}
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
          {targetId ? (
            <Button
              variant="ghost"
              size="sm"
              disabled={!isLightModified && !isColorModified && !isDetailModified && !isTransformModified}
              onClick={() => void dispatch({ id: 'resetAdjustments', args: { targetId, section: 'all' } })}
              title="Reset all adjustments and transforms"
            >
              Reset all
            </Button>
          ) : null}
          {onCloseDrawer ? (
            <Button variant="ghost" size="icon" aria-label="Close inspector drawer" onClick={onCloseDrawer}>
              <X size={16} aria-hidden="true" />
            </Button>
          ) : null}
        </div>
      </div>
      <div className="ui-scroll" style={{ flex: 1, overflowY: 'auto', padding: '10px 12px' }}>
        {!hasAnySelection ? (
          emptyStateNode
        ) : (
          <>
            {project.mode !== 'audio' ? (
              <>
                {renderTransformSection()}
                {renderLightSection()}
                {renderColorSection()}
                {renderDetailSection()}
                {renderOverlaysSection()}
              </>
            ) : null}
            {project.mode !== 'photo' ? renderClipAudioCore(true) : null}
          </>
        )}
      </div>
    </div>
  );
}
