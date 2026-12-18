import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Columns2,
  Crop,
  Eye,
  FlipHorizontal,
  Grid3X3,
  Hand,
  Maximize,
  Maximize2,
  Minimize,
  MoreHorizontal,
  Pause,
  Play,
  RefreshCw,
  Repeat,
  RotateCw,
  Upload,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
} from 'lucide-react';
import {
  attachPreview,
  can,
  containerPointToNormalizedMedia,
  containerRectToNormalizedCrop,
  dispatch,
  formatTimecode,
  normalizedCropToContainerRect,
  usePlayhead,
  usePreviewStatus,
  useProcessing,
  useProject,
  useSelection,
  useSettings,
  useStageGeometry,
  type CropAspectRatio,
  type CropRect,
  type ProjectAspect,
} from '@api';
import { Button } from './ui/Button';
import { EmptyState } from './ui/Card';
import { ProgressBar } from './ui/Controls';
import { Menu } from './ui/Menu';
import { useModalOpen } from './ui/ModalContext';
import { Select } from './ui/Select';

function IsolatedTimecode({ fps, durationSec }: { fps: number; durationSec: number }): React.ReactElement {
  const playhead = usePlayhead();
  return (
    <span className="tabular-tc" style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
      {formatTimecode(playhead.currentTimeSec, fps)} / {formatTimecode(durationSec, fps)}
    </span>
  );
}

function IsolatedPlayControls({ mode, isVeryNarrow }: { mode: string; isVeryNarrow: boolean }): React.ReactElement {
  const playhead = usePlayhead();
  const playCheck = can('play');
  const isDisabled = mode === 'photo' || !playCheck.enabled;
  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
      <Button
        variant="secondary"
        size="icon"
        data-testid="stage-play-pause"
        aria-label={playhead.isPlaying ? 'Pause' : 'Play'}
        disabled={isDisabled}
        disabledReason={playCheck.reason}
        onClick={() => void dispatch({ id: 'togglePlayPause' })}
      >
        {playhead.isPlaying ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
      </Button>
      {mode !== 'photo' && !isVeryNarrow ? (
        <select
          aria-label="Playback speed"
          value={String(playhead.playbackRate)}
          onChange={(e) => void dispatch({ id: 'setSpeed', args: { rate: Number(e.target.value) } })}
          style={{
            minHeight: 'var(--target-size)',
            backgroundColor: 'var(--surface-sunken)',
            color: 'var(--text-primary)',
            border: '1px solid var(--border-subtle)',
            borderRadius: 'var(--radius-control)',
            fontSize: '12px',
            padding: '2px 4px',
          }}
        >
          <option value="0.5">0.5x</option>
          <option value="1">1x</option>
          <option value="1.5">1.5x</option>
          <option value="2">2x</option>
        </select>
      ) : null}
    </div>
  );
}

export interface PreviewStageProps {
  isMobile: boolean;
  isVeryNarrow: boolean;
  cropMode: boolean;
  onSetCropMode: (open: boolean) => void;
  onTriggerImport: () => void;
  onNotify?: (kind: 'success' | 'error' | 'info', message: string) => void;
  stageContainerRef?: React.RefObject<HTMLElement | null>;
}

const ASPECT_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'auto', label: 'Auto' },
  { value: '16:9', label: '16:9' },
  { value: '9:16', label: '9:16' },
  { value: '1:1', label: '1:1' },
  { value: '4:3', label: '4:3' },
  { value: '3:4', label: '3:4' },
  { value: '4:5', label: '4:5' },
  { value: '21:9', label: '21:9' },
];

const CROP_RATIOS: Array<{ id: CropAspectRatio; label: string; ratio: number | null }> = [
  { id: 'free', label: 'Free', ratio: null },
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: '4:3', label: '4:3', ratio: 4 / 3 },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
  { id: '9:16', label: '9:16', ratio: 9 / 16 },
  { id: 'original', label: 'Orig', ratio: null },
];

function getTargetCropRatio(
  aspect: CropAspectRatio,
  mediaRect: { width: number; height: number }
): number | null {
  if (aspect === 'free') return null;
  if (aspect === 'original') {
    return mediaRect.height > 0 ? mediaRect.width / mediaRect.height : 1;
  }
  const preset = CROP_RATIOS.find((r) => r.id === aspect);
  return preset?.ratio ?? null;
}

export function PreviewStage({
  isMobile,
  isVeryNarrow,
  cropMode,
  onSetCropMode,
  onTriggerImport,
  onNotify,
  stageContainerRef,
}: PreviewStageProps): React.ReactElement {
  const project = useProject();
  const previewStatus = usePreviewStatus();
  const geometry = useStageGeometry();
  const settings = useSettings();
  const processing = useProcessing();
  const selection = useSelection();
  const { anyModalOpen } = useModalOpen();

  const sectionRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const overlayLayerRef = useRef<HTMLDivElement | null>(null);

  const [pendingCrop, setPendingCrop] = useState<CropRect | null>(null);
  const [cropAspectOverride, setCropAspectOverride] = useState<CropAspectRatio | null>(null);
  const [cropTargetKey, setCropTargetKey] = useState<string>('');
  const [mobileOverflowAnchorEl, setMobileOverflowAnchorEl] = useState<HTMLElement | null>(null);
  const [dragHover, setDragHover] = useState(false);
  const [altDown, setAltDown] = useState(false);
  const [panToolActive, setPanToolActive] = useState(false);
  const [guidesAnchorEl, setGuidesAnchorEl] = useState<HTMLElement | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [editingOverlayId, setEditingOverlayId] = useState<string | null>(null);
  const [editingTextDraft, setEditingTextDraft] = useState('');
  const [overlaySnapLines, setOverlaySnapLines] = useState<{ xNorm: number | null; yNorm: number | null }>({
    xNorm: null,
    yNorm: null,
  });
  const panActive = altDown || panToolActive;

  const activeTargetId =
    project.mode === 'photo' ? project.activePhotoMediaId : selection.primaryId;

  const baseTransform = useMemo(() => {
    if (project.mode === 'photo' && project.activePhotoMediaId) {
      return project.photoConfigsByMediaId[project.activePhotoMediaId]?.transform;
    }
    if (selection.primaryId) {
      return project.clipsById[selection.primaryId]?.transform;
    }
    return undefined;
  }, [project, selection.primaryId]);

  const baseCrop = useMemo<CropRect>(() => {
    if (baseTransform?.crop) {
      return baseTransform.crop;
    }
    return { x: 0.08, y: 0.08, width: 0.84, height: 0.84 };
  }, [baseTransform]);

  const currentTargetKey = `${project.mode}:${activeTargetId ?? 'none'}`;
  const isSameDraftTarget = cropTargetKey === currentTargetKey;
  const draftCrop = isSameDraftTarget && pendingCrop ? pendingCrop : baseCrop;
  const cropAspect: CropAspectRatio =
    (isSameDraftTarget ? cropAspectOverride : null) ?? baseTransform?.cropAspectRatio ?? 'free';

  const activePointers = useRef(new Map<number, { x: number; y: number }>());
  const gestureRef = useRef<{
    type: 'pan' | 'overlay' | 'overlay-resize' | 'overlay-rotate' | 'crop' | null;
    startX: number;
    startY: number;
    moved: boolean;
    overlayId?: string;
    handle?: string;
    initialCrop?: CropRect;
    initialPanX: number;
    initialPanY: number;
    initialPinchDist?: number;
    initialZoom?: number;
    initialScale?: number;
    initialRot?: number;
    centerPx?: { x: number; y: number };
    initDist?: number;
  }>({ type: null, startX: 0, startY: 0, moved: false, initialPanX: 0, initialPanY: 0 });

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    return attachPreview(el, { mode: project.mode, cropMode });
  }, [project.mode, cropMode]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    const isEditableOrInteractive = (target: EventTarget | null, key: string): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) {
        return true;
      }
      const role = target.getAttribute('role');
      if (
        role === 'textbox' ||
        role === 'combobox' ||
        role === 'searchbox' ||
        role === 'spinbutton' ||
        role === 'slider' ||
        role === 'menuitem' ||
        role === 'option'
      ) {
        return true;
      }
      if (key === 'Enter' && (tag === 'BUTTON' || tag === 'A' || role === 'button')) {
        return true;
      }
      return false;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Alt') {
        setAltDown(true);
      }
      if (
        e.key === '\\' &&
        !anyModalOpen &&
        project.mode === 'photo' &&
        !isEditableOrInteractive(e.target, e.key) &&
        !e.repeat
      ) {
        void dispatch({ id: 'setCompareMode', args: { mode: 'hold' } });
      }
      if (cropMode && !anyModalOpen) {
        if (isEditableOrInteractive(e.target, e.key)) {
          return;
        }
        if (e.key === 'Enter') {
          e.preventDefault();
          void dispatch({
            id: 'setCrop',
            args: {
              targetId: activeTargetId ?? undefined,
              crop: draftCrop,
              aspectRatio: cropAspect,
              commit: true,
            },
          });
          setPendingCrop(null);
          setCropAspectOverride(null);
          onSetCropMode(false);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          setPendingCrop(null);
          setCropAspectOverride(null);
          onSetCropMode(false);
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Alt') setAltDown(false);
      if (e.key === '\\' && geometry.compareMode === 'hold') {
        void dispatch({ id: 'setCompareMode', args: { mode: 'off' } });
      }
    };
    const onBlur = () => {
      setAltDown(false);
      if (geometry.compareMode === 'hold') {
        void dispatch({ id: 'setCompareMode', args: { mode: 'off' } });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [cropMode, anyModalOpen, draftCrop, cropAspect, activeTargetId, onSetCropMode, geometry.compareMode, project.mode]);

  const onStageDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragHover(false);
    const files = Array.from(e.dataTransfer.files ?? []);
    if (files.length > 0) {
      void dispatch({ id: 'importFiles', args: { files } }).then((res) => {
        onNotify?.(res.ok ? 'success' : 'error', res.ok ? `Imported ${files.length} file(s)` : res.message);
      });
      return;
    }
    const mediaId = e.dataTransfer.getData('application/x-frame-media-id');
    if (mediaId) {
      void dispatch({
        id: project.mode === 'photo' ? 'setActivePhotoMedia' : 'addClipToTimeline',
        args: { mediaId },
      }).then((res) => {
        if (!res.ok) onNotify?.('error', res.message);
      });
    }
  };

  const isInteractiveStageTarget = (target: EventTarget | null): boolean =>
    target instanceof Element &&
    Boolean(target.closest('button, a, input, select, textarea, [role="button"], [data-no-stage-gesture]'));

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isInteractiveStageTarget(e.target)) return;

    activePointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointers.current.size === 2) {
      const pts = Array.from(activePointers.current.values());
      const dist = Math.hypot(pts[1]!.x - pts[0]!.x, pts[1]!.y - pts[0]!.y);
      gestureRef.current = {
        type: 'pan',
        startX: (pts[0]!.x + pts[1]!.x) / 2,
        startY: (pts[0]!.y + pts[1]!.y) / 2,
        moved: true,
        initialPanX: geometry.panX,
        initialPanY: geometry.panY,
        initialPinchDist: Math.max(10, dist),
        initialZoom: typeof geometry.zoom === 'number' ? geometry.zoom : 1,
      };
      return;
    }

    if (panActive || e.button === 1) {
      gestureRef.current = {
        type: 'pan',
        startX: e.clientX,
        startY: e.clientY,
        moved: false,
        initialPanX: geometry.panX,
        initialPanY: geometry.panY,
      };
    } else {
      gestureRef.current = {
        type: null,
        startX: e.clientX,
        startY: e.clientY,
        moved: false,
        initialPanX: geometry.panX,
        initialPanY: geometry.panY,
      };
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (gestureRef.current.type === null && isInteractiveStageTarget(e.target)) return;
    if (!activePointers.current.has(e.pointerId)) return;
    activePointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    const g = gestureRef.current;
    const distMoved = Math.hypot(e.clientX - g.startX, e.clientY - g.startY);
    if (distMoved > 4) {
      g.moved = true;
      const el = e.currentTarget as HTMLElement;
      if (typeof el.hasPointerCapture === 'function' && !el.hasPointerCapture(e.pointerId)) {
        try {
          el.setPointerCapture(e.pointerId);
        } catch {
          // ignore unsupported synthetic pointer capture
        }
      }
    }

    if (activePointers.current.size === 2 && g.initialPinchDist) {
      const pts = Array.from(activePointers.current.values());
      const dist = Math.hypot(pts[1]!.x - pts[0]!.x, pts[1]!.y - pts[0]!.y);
      const midX = (pts[0]!.x + pts[1]!.x) / 2;
      const midY = (pts[0]!.y + pts[1]!.y) / 2;
      const nextZoom = Math.max(0.25, Math.min(4, (g.initialZoom ?? 1) * (dist / g.initialPinchDist)));
      void dispatch({ id: 'setStageZoom', args: { zoom: Number(nextZoom.toFixed(2)) } });
      void dispatch({
        id: 'setStagePan',
        args: { x: Math.round(g.initialPanX + (midX - g.startX)), y: Math.round(g.initialPanY + (midY - g.startY)) },
      });
      return;
    }

    if (g.type === 'pan') {
      void dispatch({
        id: 'setStagePan',
        args: {
          x: Math.round(g.initialPanX + (e.clientX - g.startX)),
          y: Math.round(g.initialPanY + (e.clientY - g.startY)),
        },
      });
      return;
    }

    if (g.type === 'overlay' && g.overlayId && overlayLayerRef.current) {
      const rect = overlayLayerRef.current.getBoundingClientRect();
      const norm = containerPointToNormalizedMedia(
        { x: e.clientX - rect.left, y: e.clientY - rect.top },
        geometry
      );
      const snapTargets = [0.05, 0.5, 0.95];
      let nextX = norm.x;
      let nextY = norm.y;
      let snapX: number | null = null;
      let snapY: number | null = null;
      for (const st of snapTargets) {
        if (Math.abs(nextX - st) < 0.018) {
          nextX = st;
          snapX = st;
        }
        if (Math.abs(nextY - st) < 0.018) {
          nextY = st;
          snapY = st;
        }
      }
      setOverlaySnapLines({ xNorm: snapX, yNorm: snapY });
      void dispatch({
        id: 'updateOverlay',
        args: { overlayId: g.overlayId, coalesce: true, patch: { x: nextX, y: nextY } },
      });
      return;
    }

    if (g.type === 'overlay-resize' && g.overlayId && g.centerPx && g.initDist && g.initialScale && overlayLayerRef.current) {
      const rect = overlayLayerRef.current.getBoundingClientRect();
      const curDist = Math.max(8, Math.hypot(e.clientX - rect.left - g.centerPx.x, e.clientY - rect.top - g.centerPx.y));
      const nextScale = Number(Math.max(0.3, Math.min(3, g.initialScale * (curDist / g.initDist))).toFixed(2));
      void dispatch({
        id: 'updateOverlay',
        args: { overlayId: g.overlayId, coalesce: true, patch: { scale: nextScale } },
      });
      return;
    }

    if (g.type === 'overlay-rotate' && g.overlayId && g.centerPx && overlayLayerRef.current) {
      const rect = overlayLayerRef.current.getBoundingClientRect();
      const angleRad = Math.atan2(e.clientY - rect.top - g.centerPx.y, e.clientX - rect.left - g.centerPx.x);
      let deg = Math.round((angleRad * 180) / Math.PI + 90);
      if (deg > 180) deg -= 360;
      if (deg < -180) deg += 360;
      for (const snapDeg of [0, 90, -90, 180, -180]) {
        if (Math.abs(deg - snapDeg) <= 4) {
          deg = snapDeg;
          break;
        }
      }
      void dispatch({
        id: 'updateOverlay',
        args: { overlayId: g.overlayId, coalesce: true, patch: { rotationDeg: deg } },
      });
      return;
    }

    if (g.type === 'crop' && g.initialCrop && g.handle && overlayLayerRef.current) {
      const mr = geometry.mediaRect;
      const initRect = normalizedCropToContainerRect(g.initialCrop, geometry);
      const dx = e.clientX - g.startX;
      const dy = e.clientY - g.startY;
      const minSize = 32;
      const mrRight = mr.x + mr.width;
      const mrBottom = mr.y + mr.height;
      const nextRect = { ...initRect };

      if (g.handle === 'move') {
        nextRect.x = Math.max(mr.x, Math.min(mrRight - nextRect.width, initRect.x + dx));
        nextRect.y = Math.max(mr.y, Math.min(mrBottom - nextRect.height, initRect.y + dy));
      } else {
        let left = initRect.x;
        let top = initRect.y;
        let right = initRect.x + initRect.width;
        let bottom = initRect.y + initRect.height;

        if (g.handle.includes('w')) {
          left = Math.max(mr.x, Math.min(right - minSize, initRect.x + dx));
        }
        if (g.handle.includes('e')) {
          right = Math.min(mrRight, Math.max(left + minSize, initRect.x + initRect.width + dx));
        }
        if (g.handle.includes('n')) {
          top = Math.max(mr.y, Math.min(bottom - minSize, initRect.y + dy));
        }
        if (g.handle.includes('s')) {
          bottom = Math.min(mrBottom, Math.max(top + minSize, initRect.y + initRect.height + dy));
        }

        let w = right - left;
        let h = bottom - top;
        const lockedRatio = getTargetCropRatio(cropAspect, mr);
        if (lockedRatio) {
          if (g.handle === 'n' || g.handle === 's') {
            w = Math.max(minSize, h * lockedRatio);
            const cx = (initRect.x + initRect.x + initRect.width) / 2;
            const maxHalf = Math.min(cx - mr.x, mrRight - cx);
            w = Math.min(w, maxHalf * 2);
            h = w / lockedRatio;
            left = cx - w / 2;
            right = cx + w / 2;
            if (g.handle === 'n') top = bottom - h;
            else bottom = top + h;
          } else {
            const availH = g.handle.includes('n') ? bottom - mr.y : mrBottom - top;
            h = Math.max(minSize, w / lockedRatio);
            if (h > availH) {
              h = availH;
              w = h * lockedRatio;
            }
            if (g.handle.includes('w')) left = right - w;
            else right = left + w;
            if (g.handle.includes('n')) top = bottom - h;
            else bottom = top + h;
          }
        }

        nextRect.x = left;
        nextRect.y = top;
        nextRect.width = right - left;
        nextRect.height = bottom - top;
      }

      const normCrop = containerRectToNormalizedCrop(nextRect, geometry);
      setCropTargetKey(currentTargetKey);
      setPendingCrop(normCrop);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = e.currentTarget as HTMLElement;
    if (typeof el.hasPointerCapture === 'function' && el.hasPointerCapture(e.pointerId)) {
      try {
        el.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }
    const wasTracked = activePointers.current.delete(e.pointerId);
    const g = gestureRef.current;
    if (g.type === null && isInteractiveStageTarget(e.target)) {
      return;
    }
    if (
      wasTracked &&
      !g.moved &&
      Math.hypot(e.clientX - g.startX, e.clientY - g.startY) < 8 &&
      g.type === null &&
      isMobile &&
      project.mode !== 'photo' &&
      previewStatus.status === 'ready'
    ) {
      void dispatch({ id: 'togglePlayPause' });
    }
    if (activePointers.current.size === 0) {
      gestureRef.current.type = null;
      setOverlaySnapLines({ xNorm: null, yNorm: null });
    }
  };

  const toggleFullscreen = async () => {
    const target = stageContainerRef?.current ?? sectionRef.current;
    if (!target) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (target.requestFullscreen) {
        await target.requestFullscreen();
      }
    } catch {
      onNotify?.('info', 'Fullscreen mode is unavailable in this browser context.');
    }
  };

  const cropContainerBox = cropMode ? normalizedCropToContainerRect(draftCrop, geometry) : null;
  const canCrop = can('setCrop').enabled;

  const zoomOptions = useMemo(() => {
    const base: Array<{ value: string; label: string }> = [
      { value: 'fit', label: 'Fit' },
      { value: 'fill', label: 'Fill' },
      { value: '50%', label: '50%' },
      { value: '100%', label: '100%' },
      { value: '1.5', label: '150%' },
    ];
    if (
      typeof geometry.zoom === 'number' &&
      geometry.zoom !== 0.5 &&
      geometry.zoom !== 1 &&
      geometry.zoom !== 1.5
    ) {
      base.push({
        value: String(geometry.zoom),
        label: `${Math.round(geometry.zoom * 100)}%`,
      });
    }
    return base;
  }, [geometry.zoom]);

  return (
    <section
      ref={(node) => {
        sectionRef.current = node;
        if (stageContainerRef && 'current' in stageContainerRef) {
          (stageContainerRef as React.MutableRefObject<HTMLElement | null>).current = node;
        }
      }}
      data-testid="preview-stage-region"
      data-media-drop-stage="true"
      aria-label="Preview Stage"
      style={{
        display: 'flex',
        flexDirection: 'column',
        flex: 1,
        height: '100%',
        minHeight: 0,
        backgroundColor: 'var(--surface-sunken)',
        position: 'relative',
      }}
      onDragOver={(e) => {
        e.preventDefault();
        setDragHover(true);
      }}
      onDragLeave={() => setDragHover(false)}
      onDrop={onStageDrop}
    >
      {processing.memoryWarning ? (
        <div
          role="status"
          data-testid="low-memory-banner"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            padding: '6px 12px',
            backgroundColor: 'color-mix(in oklab, var(--status-warning) 20%, var(--surface-raised))',
            borderBottom: '1px solid var(--status-warning)',
            fontSize: '12px',
          }}
        >
          <span>Memory pressure detected ({Math.round((processing.memoryUsedBytes / Math.max(1, processing.memoryBudgetBytes)) * 100)}% budget).</span>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void dispatch({ id: 'setPreviewQuality', args: { quality: 'draft' } })}
          >
            Switch to Draft
          </Button>
        </div>
      ) : null}

      <div
        ref={overlayLayerRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        style={{
          position: 'relative',
          flex: 1,
          minHeight: 0,
          overflow: 'hidden',
          touchAction: 'none',
          cursor: panActive ? 'grab' : 'default',
          border: dragHover ? '2px dashed var(--accent)' : 'none',
        }}
      >
        {/* Engine-owned canvas container */}
        <div
          ref={stageRef}
          data-testid="preview-container"
          style={{ position: 'absolute', inset: 0 }}
        />

        {/* Overlay alignment snap lines */}
        {overlaySnapLines.xNorm !== null ? (
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              left: `${geometry.mediaRect.x + overlaySnapLines.xNorm * geometry.mediaRect.width}px`,
              top: `${geometry.mediaRect.y}px`,
              height: `${geometry.mediaRect.height}px`,
              width: '1px',
              borderLeft: '1px dashed var(--accent-bright)',
              pointerEvents: 'none',
              zIndex: 18,
            }}
          />
        ) : null}
        {overlaySnapLines.yNorm !== null ? (
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              left: `${geometry.mediaRect.x}px`,
              top: `${geometry.mediaRect.y + overlaySnapLines.yNorm * geometry.mediaRect.height}px`,
              width: `${geometry.mediaRect.width}px`,
              height: '1px',
              borderTop: '1px dashed var(--accent-bright)',
              pointerEvents: 'none',
              zIndex: 18,
            }}
          />
        ) : null}

        {/* Interactive Overlay Handles (8 resize + rotate + inline text edit + keyboard nudge) */}
        {!cropMode && previewStatus.status === 'ready'
          ? geometry.overlayBoxes.map((box) => {
              const ov = project.overlaysById[box.overlayId];
              const cx = box.rect.x + box.rect.width / 2;
              const cy = box.rect.y + box.rect.height / 2;
              const isEditingInline = editingOverlayId === box.overlayId;

              if (isEditingInline && ov?.kind === 'text') {
                return (
                  <input
                    key={box.overlayId}
                    type="text"
                    autoFocus
                    aria-label="Edit overlay text inline"
                    value={editingTextDraft}
                    onPointerDown={(e) => e.stopPropagation()}
                    onChange={(e) => setEditingTextDraft(e.target.value)}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === 'Enter') {
                        void dispatch({
                          id: 'updateOverlay',
                          args: { overlayId: ov.id, patch: { text: editingTextDraft } },
                        });
                        setEditingOverlayId(null);
                      } else if (e.key === 'Escape') {
                        setEditingOverlayId(null);
                      }
                    }}
                    onBlur={() => {
                      void dispatch({
                        id: 'updateOverlay',
                        args: { overlayId: ov.id, patch: { text: editingTextDraft } },
                      });
                      setEditingOverlayId(null);
                    }}
                    style={{
                      position: 'absolute',
                      left: `${box.rect.x}px`,
                      top: `${box.rect.y}px`,
                      minWidth: `${Math.max(120, box.rect.width)}px`,
                      height: `${Math.max(32, box.rect.height)}px`,
                      padding: '4px 8px',
                      borderRadius: '4px',
                      border: '2px solid var(--accent-bright)',
                      backgroundColor: 'var(--surface-elevated)',
                      color: 'var(--text-primary)',
                      fontSize: '14px',
                      zIndex: 25,
                    }}
                  />
                );
              }

              return (
                <div
                  key={box.overlayId}
                  role="button"
                  tabIndex={0}
                  aria-label={`Select ${box.kind} overlay`}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    if (ov?.kind === 'text') {
                      setEditingOverlayId(ov.id);
                      setEditingTextDraft(ov.text ?? '');
                    }
                  }}
                  onKeyDown={(e) => {
                    if (!ov) return;
                    const pxStep = e.shiftKey ? 10 : 1;
                    const normStepX = pxStep / Math.max(1, geometry.mediaRect.width);
                    const normStepY = pxStep / Math.max(1, geometry.mediaRect.height);
                    if (e.key === 'ArrowLeft') {
                      e.preventDefault();
                      void dispatch({ id: 'updateOverlay', args: { overlayId: ov.id, coalesce: true, patch: { x: Math.max(0, ov.x - normStepX) } } });
                    } else if (e.key === 'ArrowRight') {
                      e.preventDefault();
                      void dispatch({ id: 'updateOverlay', args: { overlayId: ov.id, coalesce: true, patch: { x: Math.min(1, ov.x + normStepX) } } });
                    } else if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      void dispatch({ id: 'updateOverlay', args: { overlayId: ov.id, coalesce: true, patch: { y: Math.max(0, ov.y - normStepY) } } });
                    } else if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      void dispatch({ id: 'updateOverlay', args: { overlayId: ov.id, coalesce: true, patch: { y: Math.min(1, ov.y + normStepY) } } });
                    } else if (e.key === 'Delete' || e.key === 'Backspace') {
                      e.preventDefault();
                      void dispatch({ id: 'removeOverlay', args: { overlayId: ov.id } });
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      void dispatch({ id: 'clearSelection' });
                    } else if (e.key === 'Enter' && ov.kind === 'text') {
                      e.preventDefault();
                      setEditingOverlayId(ov.id);
                      setEditingTextDraft(ov.text ?? '');
                    }
                  }}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    activePointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
                    overlayLayerRef.current?.setPointerCapture(e.pointerId);
                    void dispatch({ id: 'selectItems', args: { ids: [box.overlayId], itemType: 'overlay' } });
                    gestureRef.current = {
                      type: 'overlay',
                      overlayId: box.overlayId,
                      startX: e.clientX,
                      startY: e.clientY,
                      moved: false,
                      initialPanX: geometry.panX,
                      initialPanY: geometry.panY,
                    };
                  }}
                  style={{
                    position: 'absolute',
                    left: `${box.rect.x}px`,
                    top: `${box.rect.y}px`,
                    width: `${box.rect.width}px`,
                    height: `${box.rect.height}px`,
                    border: box.selected ? '2px solid var(--accent)' : '1px dashed rgba(255,255,255,0.45)',
                    borderRadius: '4px',
                    cursor: 'move',
                    transform: `rotate(${box.rotationDeg}deg)`,
                  }}
                >
                  {box.selected ? (
                    <>
                      {/* Rotate handle above top-center */}
                      <button
                        type="button"
                        aria-label="Rotate overlay"
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          activePointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
                          overlayLayerRef.current?.setPointerCapture(e.pointerId);
                          gestureRef.current = {
                            type: 'overlay-rotate',
                            overlayId: box.overlayId,
                            startX: e.clientX,
                            startY: e.clientY,
                            moved: true,
                            initialPanX: geometry.panX,
                            initialPanY: geometry.panY,
                            initialRot: ov?.rotationDeg ?? 0,
                            centerPx: { x: cx, y: cy },
                          };
                        }}
                        style={{
                          position: 'absolute',
                          left: '50%',
                          top: '-22px',
                          transform: 'translate(-50%, -50%)',
                          width: isMobile ? '44px' : '24px',
                          height: isMobile ? '44px' : '24px',
                          background: 'transparent',
                          border: 'none',
                          display: 'grid',
                          placeItems: 'center',
                          cursor: 'grab',
                          padding: 0,
                        }}
                      >
                        <span
                          style={{
                            width: '16px',
                            height: '16px',
                            borderRadius: '9999px',
                            backgroundColor: 'var(--accent)',
                            border: '2px solid #fff',
                          }}
                        />
                      </button>
                      {['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map((h) => {
                        const pos: React.CSSProperties = {
                          left: h.includes('w') ? '0%' : h.includes('e') ? '100%' : '50%',
                          top: h.includes('n') ? '0%' : h.includes('s') ? '100%' : '50%',
                          transform: 'translate(-50%, -50%)',
                        };
                        return (
                          <button
                            key={h}
                            type="button"
                            aria-label={`Resize overlay ${h}`}
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              if (!overlayLayerRef.current) return;
                              const rect = overlayLayerRef.current.getBoundingClientRect();
                              activePointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
                              overlayLayerRef.current.setPointerCapture(e.pointerId);
                              gestureRef.current = {
                                type: 'overlay-resize',
                                overlayId: box.overlayId,
                                handle: h,
                                startX: e.clientX,
                                startY: e.clientY,
                                moved: true,
                                initialPanX: geometry.panX,
                                initialPanY: geometry.panY,
                                initialScale: ov?.scale ?? 1,
                                centerPx: { x: cx, y: cy },
                                initDist: Math.max(
                                  10,
                                  Math.hypot(e.clientX - rect.left - cx, e.clientY - rect.top - cy)
                                ),
                              };
                            }}
                            style={{
                              position: 'absolute',
                              width: isMobile ? '44px' : '24px',
                              height: isMobile ? '44px' : '24px',
                              background: 'transparent',
                              border: 'none',
                              display: 'grid',
                              placeItems: 'center',
                              cursor: `${h}-resize`,
                              padding: 0,
                              ...pos,
                            }}
                          >
                            <span
                              style={{
                                width: '10px',
                                height: '10px',
                                borderRadius: '2px',
                                backgroundColor: 'var(--accent)',
                                border: '1px solid #fff',
                              }}
                            />
                          </button>
                        );
                      })}
                    </>
                  ) : null}
                </div>
              );
            })
          : null}

        {/* Interactive 8-Handle Crop Box */}
        {cropMode && cropContainerBox ? (
          <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
            <div
              data-testid="crop-frame-box"
              onPointerDown={(e) => {
                e.stopPropagation();
                activePointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
                overlayLayerRef.current?.setPointerCapture(e.pointerId);
                gestureRef.current = {
                  type: 'crop',
                  handle: 'move',
                  initialCrop: draftCrop,
                  startX: e.clientX,
                  startY: e.clientY,
                  moved: false,
                  initialPanX: geometry.panX,
                  initialPanY: geometry.panY,
                };
              }}
              style={{
                position: 'absolute',
                pointerEvents: 'auto',
                left: `${cropContainerBox.x}px`,
                top: `${cropContainerBox.y}px`,
                width: `${cropContainerBox.width}px`,
                height: `${cropContainerBox.height}px`,
                border: '2px solid var(--accent)',
                boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.5)',
                cursor: 'move',
              }}
            >
              {['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map((h) => {
                const pos: React.CSSProperties = {
                  left: h.includes('w') ? '-12px' : h.includes('e') ? 'calc(100% - 12px)' : 'calc(50% - 12px)',
                  top: h.includes('n') ? '-12px' : h.includes('s') ? 'calc(100% - 12px)' : 'calc(50% - 12px)',
                };
                return (
                  <button
                    key={h}
                    type="button"
                    aria-label={`Crop handle ${h}`}
                    onKeyDown={(e) => {
                      const step = e.shiftKey ? 0.05 : 0.01;
                      let { x, y, width, height } = draftCrop;
                      if (e.key === 'ArrowLeft') {
                        e.preventDefault();
                        if (h.includes('w')) { x = Math.max(0, x - step); width = Math.min(1 - x, width + step); }
                        else width = Math.max(0.05, width - step);
                      } else if (e.key === 'ArrowRight') {
                        e.preventDefault();
                        if (h.includes('e')) width = Math.min(1 - x, width + step);
                        else { x = Math.min(1 - 0.05, x + step); width = Math.max(0.05, width - step); }
                      } else if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        if (h.includes('n')) { y = Math.max(0, y - step); height = Math.min(1 - y, height + step); }
                        else height = Math.max(0.05, height - step);
                      } else if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        if (h.includes('s')) height = Math.min(1 - y, height + step);
                        else { y = Math.min(1 - 0.05, y + step); height = Math.max(0.05, height - step); }
                      } else {
                        return;
                      }
                      setCropTargetKey(currentTargetKey);
                      setPendingCrop({ x, y, width, height });
                    }}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      activePointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
                      overlayLayerRef.current?.setPointerCapture(e.pointerId);
                      gestureRef.current = {
                        type: 'crop',
                        handle: h,
                        initialCrop: draftCrop,
                        startX: e.clientX,
                        startY: e.clientY,
                        moved: false,
                        initialPanX: geometry.panX,
                        initialPanY: geometry.panY,
                      };
                    }}
                    style={{
                      position: 'absolute',
                      width: isMobile ? '44px' : '24px',
                      height: isMobile ? '44px' : '24px',
                      marginLeft: isMobile ? '-10px' : '0',
                      marginTop: isMobile ? '-10px' : '0',
                      background: 'transparent',
                      border: 'none',
                      display: 'grid',
                      placeItems: 'center',
                      cursor: `${h}-resize`,
                      ...pos,
                    }}
                  >
                    <span
                      style={{
                        width: '10px',
                        height: '10px',
                        borderRadius: '2px',
                        backgroundColor: 'var(--accent)',
                        border: '1px solid #fff',
                      }}
                    />
                  </button>
                );
              })}
            </div>

            {/* Crop Action Bar */}
            <div
              data-no-stage-gesture="true"
              onPointerDown={(e) => e.stopPropagation()}
              style={{
                position: 'absolute',
                left: '50%',
                bottom: '12px',
                transform: 'translateX(-50%)',
                zIndex: 20,
                pointerEvents: 'auto',
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 10px',
                borderRadius: 'var(--radius-overlay)',
                backgroundColor: 'var(--surface-elevated)',
                border: '1px solid var(--border-strong)',
                boxShadow: 'var(--shadow-overlay)',
                maxWidth: '94%',
              }}
            >
              {CROP_RATIOS.map((r) => (
                <Button
                  key={r.id}
                  size="sm"
                  variant={cropAspect === r.id ? 'primary' : 'ghost'}
                  onClick={() => {
                    setCropTargetKey(currentTargetKey);
                    setCropAspectOverride(r.id);
                    const targetRatio = getTargetCropRatio(r.id, geometry.mediaRect);
                    if (targetRatio && geometry.mediaRect.width > 0 && geometry.mediaRect.height > 0) {
                      const mr = geometry.mediaRect;
                      let boxW = mr.width * 0.84;
                      let boxH = boxW / targetRatio;
                      if (boxH > mr.height * 0.84) {
                        boxH = mr.height * 0.84;
                        boxW = boxH * targetRatio;
                      }
                      const rect = {
                        x: mr.x + (mr.width - boxW) / 2,
                        y: mr.y + (mr.height - boxH) / 2,
                        width: boxW,
                        height: boxH,
                      };
                      setPendingCrop(containerRectToNormalizedCrop(rect, geometry));
                    }
                  }}
                >
                  {r.label}
                </Button>
              ))}
              <Button
                size="icon"
                variant="ghost"
                aria-label="Rotate 90 degrees"
                onClick={() => void dispatch({ id: 'rotateClip', args: { targetId: activeTargetId ?? undefined, degrees: 90 } })}
              >
                <RotateCw size={16} aria-hidden="true" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                aria-label="Flip horizontally"
                onClick={() => void dispatch({ id: 'flipClip', args: { targetId: activeTargetId ?? undefined, axis: 'horizontal' } })}
              >
                <FlipHorizontal size={16} aria-hidden="true" />
              </Button>
              <Button
                size="sm"
                variant="ghost"
                data-testid="crop-cancel-btn"
                aria-label="Cancel crop"
                onClick={() => {
                  setPendingCrop(null);
                  setCropAspectOverride(null);
                  onSetCropMode(false);
                }}
              >
                <X size={16} aria-hidden="true" /> Cancel
              </Button>
              <Button
                size="sm"
                variant="primary"
                data-testid="crop-apply-btn"
                aria-label="Commit crop"
                onClick={() => {
                  void dispatch({
                    id: 'setCrop',
                    args: {
                      targetId: activeTargetId ?? undefined,
                      crop: draftCrop,
                      aspectRatio: cropAspect,
                      commit: true,
                    },
                  });
                  setPendingCrop(null);
                  setCropAspectOverride(null);
                  onSetCropMode(false);
                }}
              >
                <Check size={16} aria-hidden="true" /> Apply
              </Button>
            </div>
          </div>
        ) : null}

        {/* Drag-over Drop Shield */}
        {dragHover ? (
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              inset: '8px',
              border: '2px dashed var(--accent-bright)',
              borderRadius: 'var(--radius-overlay)',
              backgroundColor: 'var(--accent-soft)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              pointerEvents: 'none',
              zIndex: 35,
            }}
          >
            <span
              style={{
                padding: '8px 14px',
                borderRadius: 'var(--radius-control)',
                backgroundColor: 'var(--surface-elevated)',
                border: '1px solid var(--border-strong)',
                fontWeight: 600,
                fontSize: '0.875rem',
              }}
            >
              Drop to import
            </span>
          </div>
        ) : null}

        {/* Empty / Loading / Unsupported / Error overlays */}
        {previewStatus.status === 'empty' ? (
          <div
            data-testid="stage-empty-state"
            data-no-stage-gesture="true"
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '24px',
            }}
          >
            <EmptyState
              icon={<Upload size={26} aria-hidden="true" />}
              title={isMobile ? 'Choose photos, videos or audio' : 'Drop photos, videos or audio here'}
              description="Files stay on this device. No uploads."
              action={
                <Button
                  data-testid="stage-import-btn"
                  variant={isMobile ? 'primary' : 'secondary'}
                  onClick={onTriggerImport}
                >
                  {isMobile ? 'Choose from device' : 'Browse files'}
                </Button>
              }
            />
          </div>
        ) : null}

        {previewStatus.status === 'loading' ? (
          <div
            data-testid="stage-loading-state"
            data-no-stage-gesture="true"
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '12px',
              padding: '24px',
              backgroundColor: 'rgba(0,0,0,0.55)',
            }}
          >
            <div style={{ width: 'min(280px, 80%)' }}>
              <ProgressBar value={previewStatus.progress} label={previewStatus.stepName} />
            </div>
          </div>
        ) : null}

        {previewStatus.status === 'unsupported' ? (
          <div
            data-testid="stage-unsupported-state"
            data-no-stage-gesture="true"
            role="alert"
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '24px',
              textAlign: 'center',
              gap: '8px',
              backgroundColor: 'rgba(0,0,0,0.7)',
            }}
          >
            <strong style={{ fontSize: '14px', color: 'var(--status-warning)' }}>
              Unsupported Media Format
            </strong>
            <p style={{ margin: 0, fontSize: '13px', maxWidth: '420px', color: 'var(--text-secondary)' }}>
              {previewStatus.unsupportedReason}
            </p>
            {previewStatus.suggestedAlternatives.length > 0 ? (
              <p style={{ margin: 0, fontSize: '12px', color: 'var(--text-muted)' }}>
                Try: {previewStatus.suggestedAlternatives.join(' • ')}
              </p>
            ) : null}
          </div>
        ) : null}

        {previewStatus.status === 'error' ? (
          <div
            data-testid="stage-error-state"
            data-no-stage-gesture="true"
            role="alert"
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '24px',
              textAlign: 'center',
              gap: '10px',
              backgroundColor: 'rgba(0,0,0,0.72)',
            }}
          >
            <strong style={{ color: 'var(--status-destructive)' }}>Preview Failed</strong>
            <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-secondary)' }}>
              {previewStatus.errorMessage ?? 'Unable to render frame.'}
            </p>
            <Button variant="secondary" onClick={() => void dispatch({ id: 'retryPreview' })}>
              <RefreshCw size={14} aria-hidden="true" /> Retry
            </Button>
          </div>
        ) : null}
      </div>

      {/* Stage Toolbar */}
      <div
        data-testid="stage-toolbar"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          minHeight: isMobile ? '44px' : '36px',
          padding: '4px 10px',
          backgroundColor: 'var(--surface-raised)',
          borderTop: '1px solid var(--border-subtle)',
          borderBottom: '1px solid var(--border-subtle)',
          position: 'relative',
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <IsolatedPlayControls mode={project.mode} isVeryNarrow={isVeryNarrow} />
          <IsolatedTimecode fps={project.fps} durationSec={project.durationSec} />
          {project.mode !== 'photo' && !isMobile ? (
            <>
              <Button
                variant={settings.loopPlayback ? 'primary' : 'ghost'}
                size="icon"
                aria-label={settings.loopPlayback ? 'Disable loop playback' : 'Enable loop playback'}
                aria-pressed={Boolean(settings.loopPlayback)}
                title="Loop playback"
                onClick={() =>
                  void dispatch({
                    id: 'updateSettings',
                    args: { patch: { loopPlayback: !settings.loopPlayback } },
                  })
                }
              >
                <Repeat size={15} aria-hidden="true" />
              </Button>
              <Button
                variant={settings.stageMuted ? 'secondary' : 'ghost'}
                size="icon"
                aria-label={settings.stageMuted ? 'Unmute stage audio' : 'Mute stage audio'}
                aria-pressed={Boolean(settings.stageMuted)}
                title={settings.stageMuted ? 'Unmute stage audio' : 'Mute stage audio'}
                onClick={() =>
                  void dispatch({
                    id: 'updateSettings',
                    args: { patch: { stageMuted: !settings.stageMuted } },
                  })
                }
              >
                {settings.stageMuted ? <VolumeX size={15} aria-hidden="true" /> : <Volume2 size={15} aria-hidden="true" />}
              </Button>
              {!isVeryNarrow ? (
                <input
                  type="range"
                  aria-label="Stage master volume"
                  className="ui-range"
                  min={0}
                  max={100}
                  value={Math.round((settings.stageVolume ?? 1) * 100)}
                  style={{ width: '58px' }}
                  onChange={(e) =>
                    void dispatch({
                      id: 'updateSettings',
                      args: { patch: { stageVolume: Number(e.target.value) / 100 } },
                    })
                  }
                />
              ) : null}
            </>
          ) : null}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
          {project.mode === 'video' ? (
            <Select
              aria-label="Project aspect ratio"
              inline
              value={project.aspect ?? 'auto'}
              onChange={(e) => {
                void dispatch({ id: 'setProjectAspect', args: { aspect: e.target.value as ProjectAspect } });
              }}
              options={ASPECT_OPTIONS}
            />
          ) : null}
          {!isVeryNarrow ? (
            <>
              <Button
                variant={geometry.zoom === 'fit' ? 'primary' : 'ghost'}
                size="sm"
                aria-label="Zoom fit"
                onClick={() => {
                  void dispatch({ id: 'setStageZoom', args: { zoom: 'fit' } });
                  void dispatch({ id: 'setStagePan', args: { x: 0, y: 0 } });
                }}
              >
                <Maximize2 size={14} aria-hidden="true" />
                {!isMobile ? 'Fit' : null}
              </Button>
              {!isMobile ? (
                <>
                  <Select
                    aria-label="Stage zoom level"
                    inline
                    value={typeof geometry.zoom === 'string' ? geometry.zoom : String(geometry.zoom)}
                    onChange={(e) => {
                      const v = e.target.value;
                      void dispatch({
                        id: 'setStageZoom',
                        args: { zoom: v === 'fit' || v === 'fill' || v === '50%' || v === '100%' ? v : Number(v) },
                      });
                    }}
                    options={zoomOptions}
                  />
                  <Button
                    variant={panToolActive ? 'primary' : 'ghost'}
                    size="icon"
                    aria-label="Toggle pan hand tool"
                    aria-pressed={panToolActive}
                    title="Pan tool (or hold Alt + drag / middle-click)"
                    onClick={() => setPanToolActive((p) => !p)}
                  >
                    <Hand size={16} aria-hidden="true" />
                  </Button>
                </>
              ) : null}
              <Button
                variant={settings.showRuleOfThirdsGuides || settings.showSafeAreaGuides ? 'primary' : 'ghost'}
                size="icon"
                aria-label="Stage guides options"
                aria-haspopup="menu"
                aria-expanded={Boolean(guidesAnchorEl)}
                title="Rule of thirds & safe-area guides"
                onClick={(e) => setGuidesAnchorEl((cur) => (cur ? null : e.currentTarget))}
              >
                <Grid3X3 size={16} aria-hidden="true" />
              </Button>
              <Menu
                open={Boolean(guidesAnchorEl)}
                onClose={() => setGuidesAnchorEl(null)}
                anchorEl={guidesAnchorEl}
                ariaLabel="Stage guides"
                items={[
                  {
                    id: 'thirds',
                    label: `${settings.showRuleOfThirdsGuides ? '✓ ' : ''}Rule of Thirds`,
                    onSelect: () => {
                      void dispatch({
                        id: 'setGuides',
                        args: {
                          ruleOfThirds: !settings.showRuleOfThirdsGuides,
                          safeArea: settings.showSafeAreaGuides,
                        },
                      });
                      setGuidesAnchorEl(null);
                    },
                  },
                  {
                    id: 'safe-area',
                    label: `${settings.showSafeAreaGuides ? '✓ ' : ''}Safe Area Guides`,
                    onSelect: () => {
                      void dispatch({
                        id: 'setGuides',
                        args: {
                          ruleOfThirds: settings.showRuleOfThirdsGuides,
                          safeArea: !settings.showSafeAreaGuides,
                        },
                      });
                      setGuidesAnchorEl(null);
                    },
                  },
                ]}
              />
            </>
          ) : null}

          {project.mode === 'photo' ? (
            <>
              <Button
                variant={geometry.compareMode === 'hold' ? 'primary' : 'ghost'}
                size="sm"
                aria-label="Hold to compare original"
                title="Hold to view original"
                onPointerDown={(e) => {
                  try {
                    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                  } catch {
                    // ignore
                  }
                  void dispatch({ id: 'setCompareMode', args: { mode: 'hold' } });
                }}
                onPointerUp={() => void dispatch({ id: 'setCompareMode', args: { mode: 'off' } })}
                onPointerCancel={() => void dispatch({ id: 'setCompareMode', args: { mode: 'off' } })}
                onPointerLeave={() => {
                  if (geometry.compareMode === 'hold') {
                    void dispatch({ id: 'setCompareMode', args: { mode: 'off' } });
                  }
                }}
                onKeyDown={(e) => {
                  if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
                    void dispatch({ id: 'setCompareMode', args: { mode: 'hold' } });
                  }
                }}
                onKeyUp={(e) => {
                  if (e.key === ' ' || e.key === 'Enter') {
                    void dispatch({ id: 'setCompareMode', args: { mode: 'off' } });
                  }
                }}
              >
                <Eye size={14} aria-hidden="true" />
                {!isVeryNarrow ? 'Hold' : null}
              </Button>
              {!isMobile ? (
                <Button
                  variant={geometry.compareMode === 'split' ? 'primary' : 'ghost'}
                  size="sm"
                  aria-label="Split before and after compare"
                  onClick={() =>
                    void dispatch({
                      id: 'setCompareMode',
                      args: { mode: geometry.compareMode === 'split' ? 'off' : 'split', splitPosition: 0.5 },
                    })
                  }
                >
                  <Columns2 size={14} aria-hidden="true" /> Split
                </Button>
              ) : null}
            </>
          ) : null}

          {!isMobile ? (
            <>
              <Button
                variant={cropMode ? 'primary' : 'ghost'}
                size="sm"
                disabled={!canCrop}
                disabledReason="Select a photo or timeline clip first"
                aria-label="Toggle crop mode"
                onClick={() => onSetCropMode(!cropMode)}
              >
                <Crop size={14} aria-hidden="true" /> Crop
              </Button>
              <Button
                variant={isFullscreen ? 'primary' : 'ghost'}
                size="icon"
                aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen preview'}
                title="Fullscreen preview (F)"
                onClick={() => void toggleFullscreen()}
              >
                {isFullscreen ? <Minimize size={16} aria-hidden="true" /> : <Maximize size={16} aria-hidden="true" />}
              </Button>
            </>
          ) : null}

          {isMobile ? (
            <Button
              variant="ghost"
              size="icon"
              aria-label="More stage options"
              aria-haspopup="menu"
              aria-expanded={Boolean(mobileOverflowAnchorEl)}
              onClick={(e) => setMobileOverflowAnchorEl((cur) => (cur ? null : e.currentTarget))}
            >
              <MoreHorizontal size={18} aria-hidden="true" />
            </Button>
          ) : null}
        </div>

        <Menu
          open={isMobile && Boolean(mobileOverflowAnchorEl)}
          onClose={() => setMobileOverflowAnchorEl(null)}
          anchorEl={mobileOverflowAnchorEl}
          ariaLabel="More stage options"
          items={[
            {
              id: 'zoom-fit-fill',
              label: geometry.zoom === 'fill' ? 'Zoom Fit' : 'Zoom Fill',
              icon: <ZoomIn size={16} aria-hidden="true" />,
              onSelect: () => {
                void dispatch({ id: 'setStageZoom', args: { zoom: geometry.zoom === 'fill' ? 'fit' : 'fill' } });
                setMobileOverflowAnchorEl(null);
              },
            },
            {
              id: 'toggle-thirds',
              label: `${settings.showRuleOfThirdsGuides ? '✓ ' : ''}Rule of Thirds`,
              icon: <Grid3X3 size={16} aria-hidden="true" />,
              onSelect: () => {
                void dispatch({
                  id: 'setGuides',
                  args: {
                    safeArea: settings.showSafeAreaGuides,
                    ruleOfThirds: !settings.showRuleOfThirdsGuides,
                  },
                });
                setMobileOverflowAnchorEl(null);
              },
            },
            {
              id: 'toggle-safe',
              label: `${settings.showSafeAreaGuides ? '✓ ' : ''}Safe Area Guides`,
              icon: <Grid3X3 size={16} aria-hidden="true" />,
              onSelect: () => {
                void dispatch({
                  id: 'setGuides',
                  args: {
                    safeArea: !settings.showSafeAreaGuides,
                    ruleOfThirds: settings.showRuleOfThirdsGuides,
                  },
                });
                setMobileOverflowAnchorEl(null);
              },
            },
            ...(project.mode !== 'photo'
              ? [
                  {
                    id: 'toggle-loop',
                    label: `${settings.loopPlayback ? '✓ ' : ''}Loop Playback`,
                    icon: <Repeat size={16} aria-hidden="true" />,
                    onSelect: () => {
                      void dispatch({
                        id: 'updateSettings',
                        args: { patch: { loopPlayback: !settings.loopPlayback } },
                      });
                      setMobileOverflowAnchorEl(null);
                    },
                  },
                  {
                    id: 'toggle-mute',
                    label: settings.stageMuted ? 'Unmute Stage Audio' : 'Mute Stage Audio',
                    icon: settings.stageMuted ? <VolumeX size={16} aria-hidden="true" /> : <Volume2 size={16} aria-hidden="true" />,
                    onSelect: () => {
                      void dispatch({
                        id: 'updateSettings',
                        args: { patch: { stageMuted: !settings.stageMuted } },
                      });
                      setMobileOverflowAnchorEl(null);
                    },
                  },
                ]
              : [
                  {
                    id: 'split-compare',
                    label: geometry.compareMode === 'split' ? 'Disable Split Compare' : 'Split Compare',
                    icon: <Columns2 size={16} aria-hidden="true" />,
                    onSelect: () => {
                      void dispatch({
                        id: 'setCompareMode',
                        args: { mode: geometry.compareMode === 'split' ? 'off' : 'split', splitPosition: 0.5 },
                      });
                      setMobileOverflowAnchorEl(null);
                    },
                  },
                ]),
          ]}
        />
      </div>
    </section>
  );
}
