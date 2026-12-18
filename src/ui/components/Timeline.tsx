import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  Film,
  Flag,
  LocateFixed,
  Lock,
  Magnet,
  Maximize2,
  MoreHorizontal,
  Music,
  Plus,
  Scissors,
  SlidersHorizontal,
  Trash2,
  Type,
  Unlock,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  can,
  clampTrim,
  clipOverlapsAt,
  dispatch,
  formatTimecode,
  getClipDurationSec,
  getPlayheadSnapshot,
  pixelsToTime,
  snapTime,
  subscribePlayhead,
  timeToPixels,
  useCapabilities,
  useMediaLibrary,
  useProject,
  useSelection,
  useSettings,
  type Clip,
  type MediaItem,
  type Track,
} from '@api';
import { Button } from './ui/Button';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { Dialog } from './ui/Dialog';
import { Menu, type MenuItemDef } from './ui/Menu';
import { Sheet } from './ui/Sheet';
import { TextInput } from './ui/TextInput';

function IsolatedHeaderTimecode({ fps }: { fps: number }): React.ReactElement {
  const [tc, setTc] = useState(() => formatTimecode(getPlayheadSnapshot().currentTimeSec, fps));
  useEffect(() => {
    return subscribePlayhead((s) => {
      setTc(formatTimecode(s.currentTimeSec, fps));
    });
  }, [fps]);
  return (
    <span className="tabular-tc" style={{ fontSize: '12px', fontWeight: 600 }}>
      {tc}
    </span>
  );
}

export interface TimelineProps {
  isMobile: boolean;
  isLandscapeCompact: boolean;
  onOpenLibrary: () => void;
  onOpenInspector: () => void;
  onNotify?: (kind: 'success' | 'error' | 'info', msg: string) => void;
  onCopyClips?: (ids: string[]) => void;
  clipboardClipIds?: string[];
}

export function Timeline({
  isMobile,
  isLandscapeCompact,
  onOpenLibrary,
  onOpenInspector,
  onNotify,
  onCopyClips,
  clipboardClipIds = [],
}: TimelineProps): React.ReactElement {
  const project = useProject();
  const selection = useSelection();
  const settings = useSettings();
  const media = useMediaLibrary();
  const capabilities = useCapabilities();

  const pps = settings.timelinePixelsPerSecond;
  const headerColWidth = isMobile ? 42 : 160;
  const [headersCollapsed, setHeadersCollapsed] = useState(false);
  const effectiveHeaderW = isMobile ? 42 : headersCollapsed ? 48 : headerColWidth;

  const lanesScrollRef = useRef<HTMLDivElement | null>(null);
  const playheadLineRef = useRef<HTMLDivElement | null>(null);
  const trackLaneRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const programmaticScrollRef = useRef(false);
  const mobileScrollActiveRef = useRef(false);
  const mobileScrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [snapGuideX, setSnapGuideX] = useState<number | null>(null);
  const [dragBadgeText, setDragBadgeText] = useState<string | null>(null);
  const [overlapWarning, setOverlapWarning] = useState<boolean>(false);
  const [hoverTargetTrackId, setHoverTargetTrackId] = useState<string | null>(null);
  const [blockingClipIds, setBlockingClipIds] = useState<string[]>([]);
  const [dropPreview, setDropPreview] = useState<{ trackId: string; timeSec: number; blocked: boolean } | null>(null);
  const [touchMoveMode, setTouchMoveMode] = useState(false);
  const [touchMultiSelect, setTouchMultiSelect] = useState(false);
  const [showMobileOverflow, setShowMobileOverflow] = useState(false);
  const [trackSheetId, setTrackSheetId] = useState<string | null>(null);
  const [trackMenuState, setTrackMenuState] = useState<{ trackId: string; el: HTMLElement } | null>(null);
  const [renameTrackState, setRenameTrackState] = useState<{ trackId: string; name: string } | null>(null);
  const [deleteTrackConfirm, setDeleteTrackConfirm] = useState<Track | null>(null);
  const [editingMarkerId, setEditingMarkerId] = useState<string | null>(null);
  const [editingMarkerLabel, setEditingMarkerLabel] = useState('');
  const [clipMenuClipId, setClipMenuClipId] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; clipId: string } | null>(null);
  const [marqueeRect, setMarqueeRect] = useState<{ startX: number; startY: number; curX: number; curY: number } | null>(null);
  const activeTouchPointsRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStateRef = useRef<{ startDist: number; startPps: number; anchorSec: number; anchorOffsetX: number } | null>(null);
  const touchPressTimerRef = useRef<{ timer: ReturnType<typeof setTimeout>; startX: number; startY: number } | null>(null);

  const clearTouchPressTimer = () => {
    if (touchPressTimerRef.current) {
      clearTimeout(touchPressTimerRef.current.timer);
      touchPressTimerRef.current = null;
    }
  };

  const dragStateRef = useRef<{
    kind: 'scrub' | 'move' | 'trim-in' | 'trim-out' | 'marker' | 'in-handle' | 'out-handle' | 'marquee' | null;
    clipId?: string;
    markerId?: string;
    startClientX: number;
    startClientY?: number;
    origStartSec: number;
    origTrimIn: number;
    origTrimOut: number;
    origTrackId?: string;
    altPressed?: boolean;
    origClips?: Array<{ clipId: string; origStartSec: number; trackId: string }>;
  }>({ kind: null, startClientX: 0, startClientY: 0, origStartSec: 0, origTrimIn: 0, origTrimOut: 0 });

  const mediaItems = media.items;
  const mediaMap = useMemo(() => {
    const map = new Map<string, MediaItem>();
    for (const item of mediaItems) map.set(item.id, item);
    return map;
  }, [mediaItems]);

  // Direct DOM playhead movement without React re-renders + desktop auto-follow
  useEffect(() => {
    const updateLine = (timeSec: number) => {
      const x = timeToPixels(timeSec, pps);
      if (playheadLineRef.current && !isMobile) {
        playheadLineRef.current.style.transform = `translate3d(${x}px, 0, 0)`;
        if (lanesScrollRef.current && settings.followPlayhead !== false && dragStateRef.current.kind !== 'scrub') {
          const el = lanesScrollRef.current;
          const viewLeft = el.scrollLeft;
          const viewRight = viewLeft + el.clientWidth;
          if (x > viewRight - 36 || x < viewLeft) {
            el.scrollLeft = Math.max(0, x - el.clientWidth * 0.25);
          }
        }
      }
      if (lanesScrollRef.current && isMobile && !mobileScrollActiveRef.current) {
        programmaticScrollRef.current = true;
        lanesScrollRef.current.scrollLeft = Math.max(0, x);
        requestAnimationFrame(() => {
          programmaticScrollRef.current = false;
        });
      }
    };
    updateLine(getPlayheadSnapshot().currentTimeSec);
    return subscribePlayhead((state) => updateLine(state.currentTimeSec));
  }, [pps, isMobile, settings.followPlayhead]);

  useEffect(() => {
    return () => {
      if (mobileScrollTimerRef.current) {
        clearTimeout(mobileScrollTimerRef.current);
      }
      if (touchPressTimerRef.current) {
        clearTimeout(touchPressTimerRef.current.timer);
        touchPressTimerRef.current = null;
      }
    };
  }, []);

  const visibleTracks = useMemo(() => {
    const all = project.trackOrder
      .map((id) => project.tracksById[id])
      .filter((t): t is Track => Boolean(t));
    if (project.mode === 'audio') {
      return all.filter((t) => t.kind === 'audio');
    }
    if (isLandscapeCompact) {
      return all.slice(0, 1);
    }
    return all;
  }, [project.trackOrder, project.tracksById, project.mode, isLandscapeCompact]);

  const videoTracks = visibleTracks.filter((t) => t.kind !== 'audio');
  const audioTracks = visibleTracks.filter((t) => t.kind === 'audio');
  const orderedSections = [...videoTracks, ...audioTracks];

  const totalWidthPx = Math.max(640, Math.round(timeToPixels(Math.max(project.durationSec + 5, 15), pps)));

  const minTickPx = isMobile ? 88 : 52;
  const tickIntervalSec = [0.5, 1, 2, 5, 10, 15, 30].find((s) => s * pps >= minTickPx) ?? 30;
  const ticks = useMemo(() => {
    const arr: number[] = [];
    const maxSec = Math.ceil(pixelsToTime(totalWidthPx, pps));
    for (let t = 0; t <= maxSec; t += tickIntervalSec) {
      arr.push(Number(t.toFixed(2)));
    }
    return arr;
  }, [totalWidthPx, pps, tickIntervalSec]);

  const staticSnapCandidates = useMemo(() => {
    const cands = [0, ...project.markers.map((m) => m.timeSec)];
    for (const c of Object.values(project.clipsById)) {
      cands.push(c.startSec, c.startSec + getClipDurationSec(c));
    }
    return cands;
  }, [project.clipsById, project.markers]);

  const handleRulerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!lanesScrollRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left + lanesScrollRef.current.scrollLeft - (isMobile ? lanesScrollRef.current.clientWidth / 2 : 0);
    const t = pixelsToTime(Math.max(0, x), pps);
    dragStateRef.current = { kind: 'scrub', startClientX: e.clientX, startClientY: e.clientY, origStartSec: t, origTrimIn: 0, origTrimOut: 0 };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    void dispatch({ id: 'beginScrub', args: { timeSec: t } });
  };

  const handleRulerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const ds = dragStateRef.current;
    if (!lanesScrollRef.current) return;
    if (ds.kind === 'marker' && ds.markerId) {
      const rect = e.currentTarget.getBoundingClientRect();
      const x = e.clientX - rect.left + lanesScrollRef.current.scrollLeft - (isMobile ? lanesScrollRef.current.clientWidth / 2 : 0);
      const t = pixelsToTime(Math.max(0, x), pps);
      void dispatch({ id: 'updateMarker', args: { markerId: ds.markerId, timeSec: t, coalesce: true } });
      return;
    }
    if (ds.kind === 'in-handle') {
      const rect = e.currentTarget.getBoundingClientRect();
      const x = e.clientX - rect.left + lanesScrollRef.current.scrollLeft - (isMobile ? lanesScrollRef.current.clientWidth / 2 : 0);
      const t = pixelsToTime(Math.max(0, x), pps);
      void dispatch({ id: 'setInPoint', args: { timeSec: t } });
      return;
    }
    if (ds.kind === 'out-handle') {
      const rect = e.currentTarget.getBoundingClientRect();
      const x = e.clientX - rect.left + lanesScrollRef.current.scrollLeft - (isMobile ? lanesScrollRef.current.clientWidth / 2 : 0);
      const t = pixelsToTime(Math.max(0, x), pps);
      void dispatch({ id: 'setOutPoint', args: { timeSec: t } });
      return;
    }
    if (ds.kind !== 'scrub') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left + lanesScrollRef.current.scrollLeft - (isMobile ? lanesScrollRef.current.clientWidth / 2 : 0);
    const t = pixelsToTime(Math.max(0, x), pps);
    void dispatch({ id: 'scrubTo', args: { timeSec: t } });
  };

  const handleRulerPointerUp = () => {
    const k = dragStateRef.current.kind;
    if (k === 'scrub') {
      dragStateRef.current.kind = null;
      void dispatch({ id: 'endScrub' });
    } else if (k === 'marker' || k === 'in-handle' || k === 'out-handle') {
      dragStateRef.current.kind = null;
      dragStateRef.current.markerId = undefined;
    }
  };

  const handleClipPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (touchPressTimerRef.current) {
      const dist = Math.hypot(e.clientX - touchPressTimerRef.current.startX, e.clientY - touchPressTimerRef.current.startY);
      if (dist >= 8) {
        clearTouchPressTimer();
      }
    }
    const ds = dragStateRef.current;
    if (!ds.kind || !ds.clipId || ds.kind === 'scrub') return;
    const clip = project.clipsById[ds.clipId];
    if (!clip) return;
    const deltaSec = (e.clientX - ds.startClientX) / Math.max(1, pps);

    if (ds.kind === 'move') {
      const candidates = [...staticSnapCandidates, getPlayheadSnapshot().currentTimeSec];
      let nextStart = Math.max(0, ds.origStartSec + deltaSec);
      if (settings.snapping && !e.altKey && !ds.altPressed) {
        const threshold = isMobile ? 16 : 8;
        const snap = snapTime(nextStart, candidates, threshold, pps);
        nextStart = snap.snappedTimeSec;
        setSnapGuideX(snap.snapped && snap.snappedToSec !== null ? timeToPixels(snap.snappedToSec, pps) : null);
      } else {
        setSnapGuideX(null);
      }

      const clipIsAudio = clip.kind === 'audio' || clip.kind === 'music';
      const movedGroup = ds.origClips && ds.origClips.length > 1 ? ds.origClips : null;
      let targetTrackId = clip.trackId;
      if (!movedGroup) {
        for (const candTrack of orderedSections) {
          const candIsAudio = candTrack.kind === 'audio';
          if (candIsAudio !== clipIsAudio || candTrack.locked) continue;
          const laneEl = trackLaneRefs.current[candTrack.id];
          if (!laneEl) continue;
          const r = laneEl.getBoundingClientRect();
          if (e.clientY >= r.top && e.clientY <= r.bottom) {
            targetTrackId = candTrack.id;
            break;
          }
        }
      }
      setHoverTargetTrackId(targetTrackId !== clip.trackId ? targetTrackId : null);

      const appliedDelta = nextStart - ds.origStartSec;
      const itemsToMove = movedGroup
        ? movedGroup.map((m) => ({
            clipId: m.clipId,
            trackId: m.trackId,
            nextStartSec: Math.max(0, m.origStartSec + appliedDelta),
          }))
        : [{ clipId: clip.id, trackId: targetTrackId, nextStartSec: nextStart }];

      const draggedIds = new Set(itemsToMove.map((it) => it.clipId));
      const blockers: string[] = [];
      for (const item of itemsToMove) {
        const targetClip = project.clipsById[item.clipId];
        const targetTrack = project.tracksById[item.trackId];
        if (!targetClip || !targetTrack) continue;
        const otherClips = targetTrack.clipIds
          .filter((id) => !draggedIds.has(id))
          .map((id) => project.clipsById[id])
          .filter((c): c is Clip => Boolean(c));
        const ov = clipOverlapsAt(otherClips, item.nextStartSec, getClipDurationSec(targetClip), item.clipId);
        if (ov.overlaps && ov.conflictingClipIds.length > 0) {
          blockers.push(...ov.conflictingClipIds);
        }
      }

      setBlockingClipIds(blockers);
      setOverlapWarning(blockers.length > 0);
      setDragBadgeText(`${formatTimecode(nextStart, project.fps)}`);
      if (blockers.length === 0) {
        for (const item of itemsToMove) {
          const origTrack = project.clipsById[item.clipId]?.trackId;
          void dispatch({
            id: 'moveClip',
            args: {
              clipId: item.clipId,
              trackId: item.trackId !== origTrack ? item.trackId : undefined,
              startSec: item.nextStartSec,
              ignoreSnap: true,
              coalesce: true,
            },
          });
        }
      }
    } else if (ds.kind === 'trim-in') {
      const clamped = clampTrim(clip, 'in', ds.origTrimIn + deltaSec);
      setDragBadgeText(`Dur ${(clip.trimOutSec - clamped.timeSec).toFixed(2)}s`);
      void dispatch({ id: 'trimClip', args: { clipId: clip.id, edge: 'in', newTimeSec: clamped.timeSec, coalesce: true } });
    } else if (ds.kind === 'trim-out') {
      const clamped = clampTrim(clip, 'out', ds.origTrimOut + deltaSec);
      setDragBadgeText(`Dur ${(clamped.timeSec - clip.trimInSec).toFixed(2)}s`);
      void dispatch({ id: 'trimClip', args: { clipId: clip.id, edge: 'out', newTimeSec: clamped.timeSec, coalesce: true } });
    }
  };

  const handleClipPointerUp = () => {
    clearTouchPressTimer();
    dragStateRef.current.kind = null;
    dragStateRef.current.origClips = undefined;
    setSnapGuideX(null);
    setDragBadgeText(null);
    setOverlapWarning(false);
    setHoverTargetTrackId(null);
    setBlockingClipIds([]);
  };

  const handleDropOnTrack = (e: React.DragEvent<HTMLDivElement>, track: Track) => {
    e.preventDefault();
    setDropPreview(null);
    const mediaId = e.dataTransfer.getData('application/x-frame-media-id');
    if (!mediaId) return;
    if (track.locked) {
      onNotify?.('error', `Track "${track.name}" is locked.`);
      return;
    }
    const m = mediaMap.get(mediaId);
    if (m) {
      const clipIsAudio = m.kind === 'audio';
      if (clipIsAudio !== (track.kind === 'audio')) {
        onNotify?.('error', `Cannot drop ${m.kind} media onto a ${track.kind} track.`);
        return;
      }
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const startSec = pixelsToTime(Math.max(0, e.clientX - rect.left), pps);
    void dispatch({ id: 'addClipToTimeline', args: { mediaId, trackId: track.id, startSec } }).then((res) => {
      if (!res.ok) onNotify?.('error', res.message);
    });
  };

  const clipColorVar = (kind: Clip['kind']): string => {
    if (kind === 'audio') return 'var(--clip-audio)';
    if (kind === 'music') return 'var(--clip-music)';
    if (kind === 'photo') return 'var(--clip-photo)';
    return 'var(--clip-video)';
  };

  const hasClips = Object.keys(project.clipsById).length > 0;
  const splitCheck = can('splitAtPlayhead');
  const activeTrackSheet = trackSheetId ? project.tracksById[trackSheetId] : undefined;
  const activeClipMenu = clipMenuClipId ? project.clipsById[clipMenuClipId] : undefined;

  return (
    <section
      data-testid="timeline-region"
      aria-label="Timeline"
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        minHeight: 0,
        backgroundColor: 'var(--surface-base)',
        position: 'relative',
      }}
      onClick={() => {
        if (contextMenu) setContextMenu(null);
      }}
    >
      {/* Timeline Header */}
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          minHeight: isMobile ? '44px' : '36px',
          padding: '4px 10px',
          backgroundColor: 'var(--surface-raised)',
          borderBottom: '1px solid var(--border-subtle)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <IsolatedHeaderTimecode fps={project.fps} />
          {!isMobile ? (
            <>
              <Button
                variant={settings.snapping ? 'primary' : 'ghost'}
                size="sm"
                aria-label="Toggle timeline snapping"
                aria-pressed={settings.snapping}
                onClick={() => void dispatch({ id: 'setSnapping', args: { enabled: !settings.snapping } })}
              >
                <Magnet size={14} aria-hidden="true" /> Snap
              </Button>
              <Button
                variant={settings.rippleMode ? 'primary' : 'ghost'}
                size="sm"
                aria-label="Toggle ripple mode"
                aria-pressed={settings.rippleMode}
                onClick={() => void dispatch({ id: 'setRippleMode', args: { enabled: !settings.rippleMode } })}
              >
                Ripple
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={!splitCheck.enabled}
                disabledReason={splitCheck.reason}
                aria-label="Split selected clip at playhead"
                onClick={() => void dispatch({ id: 'splitAtPlayhead' })}
              >
                <Scissors size={14} aria-hidden="true" /> Split
              </Button>
              <Button
                variant="ghost"
                size="sm"
                aria-label="Add marker at playhead"
                title="Add marker (M)"
                onClick={() => void dispatch({ id: 'addMarker', args: {} })}
              >
                <Flag size={14} aria-hidden="true" /> Marker
              </Button>
              {project.inPointSec !== null || project.outPointSec !== null ? (
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label="Clear in and out range"
                  title="Clear In/Out range"
                  onClick={() => void dispatch({ id: 'clearInOut' })}
                >
                  Clear I/O
                </Button>
              ) : null}
              <Button
                variant="ghost"
                size="sm"
                aria-label="Add track"
                onClick={() => void dispatch({ id: 'addTrack', args: { kind: project.mode === 'audio' ? 'audio' : 'video' } })}
              >
                <Plus size={14} aria-hidden="true" /> Track
              </Button>
              <Button
                variant={settings.followPlayhead !== false ? 'primary' : 'ghost'}
                size="icon"
                aria-label="Auto-follow playhead"
                aria-pressed={settings.followPlayhead !== false}
                title="Follow playhead during playback"
                onClick={() =>
                  void dispatch({
                    id: 'updateSettings',
                    args: { patch: { followPlayhead: settings.followPlayhead === false } },
                  })
                }
              >
                <LocateFixed size={14} aria-hidden="true" />
              </Button>
            </>
          ) : (
            <Button
              variant={touchMoveMode ? 'primary' : 'ghost'}
              size="sm"
              aria-pressed={touchMoveMode}
              onClick={() => setTouchMoveMode((v) => !v)}
            >
              {touchMoveMode ? 'Move: On' : 'Move'}
            </Button>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          {!isMobile ? (
            <>
              <input
                type="range"
                aria-label="Timeline zoom"
                className="ui-range"
                min={15}
                max={240}
                value={pps}
                style={{ width: '96px' }}
                onChange={(e) =>
                  void dispatch({ id: 'setTimelineZoom', args: { pixelsPerSecond: Number(e.target.value) } })
                }
              />
              <Button
                variant="ghost"
                size="icon"
                aria-label="Fit timeline to project"
                title="Fit project in view"
                onClick={() => {
                  const availWidth = lanesScrollRef.current?.clientWidth
                    ? Math.max(200, lanesScrollRef.current.clientWidth - 40)
                    : 520;
                  void dispatch({
                    id: 'setTimelineZoom',
                    args: {
                      pixelsPerSecond: Math.max(
                        15,
                        Math.min(240, Math.round(availWidth / Math.max(1, project.durationSec)))
                      ),
                    },
                  });
                }}
              >
                <Maximize2 size={14} aria-hidden="true" />
              </Button>
            </>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Zoom out timeline"
                disabled={pps <= 15}
                onClick={() =>
                  void dispatch({ id: 'setTimelineZoom', args: { pixelsPerSecond: Math.max(15, Math.round(pps * 0.75)) } })
                }
              >
                <ZoomOut size={18} aria-hidden="true" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Zoom in timeline"
                disabled={pps >= 240}
                onClick={() =>
                  void dispatch({ id: 'setTimelineZoom', args: { pixelsPerSecond: Math.min(240, Math.round(pps * 1.35)) } })
                }
              >
                <ZoomIn size={18} aria-hidden="true" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Timeline options"
                onClick={() => setShowMobileOverflow((s) => !s)}
              >
                <MoreHorizontal size={18} aria-hidden="true" />
              </Button>
            </div>
          )}
        </div>
      </header>

      {/* Main Split: Track Headers + Scrollable Lanes */}
      {!hasClips && visibleTracks.length === 0 ? (
        <div
          data-testid="timeline-empty-state"
          style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
            padding: '16px',
            color: 'var(--text-muted)',
          }}
        >
          <p style={{ margin: 0, fontSize: '13px' }}>
            {isMobile ? 'Tap Add to timeline to begin editing.' : 'Drag media from the library onto a track.'}
          </p>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', justifyContent: 'center' }}>
            <Button size="sm" variant="secondary" onClick={onOpenLibrary}>
              Add Media from Library
            </Button>
            {project.mode === 'video' ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => void dispatch({ id: 'addTextOverlay', args: { text: 'Your text' } })}
              >
                <Type size={14} aria-hidden="true" /> Add Text
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void dispatch({ id: 'addTrack', args: { kind: 'video' } })}
            >
              <Plus size={14} aria-hidden="true" /> Add Track
            </Button>
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flex: 1, minHeight: 0, position: 'relative' }}>
          {/* Track Headers Column */}
          <div
            style={{
              width: `${effectiveHeaderW}px`,
              flexShrink: 0,
              backgroundColor: 'var(--surface-raised)',
              borderRight: '1px solid var(--border-subtle)',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            <div
              style={{
                height: isMobile ? '44px' : '26px',
                borderBottom: '1px solid var(--border-subtle)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: isMobile ? 'center' : 'space-between',
                padding: '0 6px',
              }}
            >
              {!isMobile ? (
                <button
                  type="button"
                  onClick={() => setHeadersCollapsed((c) => !c)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--text-muted)',
                    fontSize: '11px',
                    cursor: 'pointer',
                  }}
                >
                  {headersCollapsed ? 'Tracks' : 'Collapse'}
                </button>
              ) : null}
            </div>
            <div className="ui-scroll" style={{ flex: 1, overflowY: 'auto' }}>
              {orderedSections.map((track, idx) => {
                const isFirstAudio = track.kind === 'audio' && idx > 0 && orderedSections[idx - 1]?.kind !== 'audio';
                return (
                  <div
                    key={track.id}
                    style={{
                      height: `${Math.max(isMobile ? 52 : 44, track.height)}px`,
                      borderTop: isFirstAudio ? '2px solid var(--border-strong)' : 'none',
                      borderBottom: '1px solid var(--border-subtle)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: isMobile ? 'center' : 'space-between',
                      padding: isMobile ? '2px' : '4px 8px',
                      gap: '4px',
                      opacity: track.visible ? 1 : 0.5,
                    }}
                  >
                    {isMobile ? (
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`${track.name} track settings`}
                        onClick={() => setTrackSheetId(track.id)}
                      >
                        {track.kind === 'audio' ? <Music size={16} aria-hidden="true" /> : <Film size={16} aria-hidden="true" />}
                      </Button>
                    ) : (
                      <>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px', minWidth: 0, flex: 1 }}>
                          {track.kind === 'audio' ? (
                            <Music size={14} color="var(--text-muted)" aria-hidden="true" />
                          ) : (
                            <Film size={14} color="var(--text-muted)" aria-hidden="true" />
                          )}
                          {!headersCollapsed ? (
                            <span style={{ fontSize: '12px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {track.name}
                            </span>
                          ) : null}
                        </div>
                        {!headersCollapsed ? (
                          <div style={{ display: 'flex', gap: '2px' }}>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={track.visible ? `Hide ${track.name}` : `Show ${track.name}`}
                              onClick={() =>
                                void dispatch({
                                  id: 'setTrackFlag',
                                  args: { trackId: track.id, flag: 'visible', value: !track.visible },
                                })
                              }
                            >
                              {track.visible ? <Eye size={13} aria-hidden="true" /> : <EyeOff size={13} aria-hidden="true" />}
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={track.muted ? `Unmute ${track.name}` : `Mute ${track.name}`}
                              onClick={() =>
                                void dispatch({
                                  id: 'setTrackFlag',
                                  args: { trackId: track.id, flag: 'muted', value: !track.muted },
                                })
                              }
                            >
                              {track.muted ? <VolumeX size={13} color="var(--status-warning)" aria-hidden="true" /> : <Volume2 size={13} aria-hidden="true" />}
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={track.locked ? `Unlock ${track.name}` : `Lock ${track.name}`}
                              onClick={() =>
                                void dispatch({
                                  id: 'setTrackFlag',
                                  args: { trackId: track.id, flag: 'locked', value: !track.locked },
                                })
                              }
                            >
                              {track.locked ? <Lock size={13} color="var(--status-warning)" aria-hidden="true" /> : <Unlock size={13} aria-hidden="true" />}
                            </Button>
                            {track.kind === 'audio' ? (
                              <Button
                                variant={track.solo ? 'primary' : 'ghost'}
                                size="icon"
                                aria-label={track.solo ? `Unsolo ${track.name}` : `Solo ${track.name}`}
                                aria-pressed={Boolean(track.solo)}
                                title="Solo track"
                                onClick={() =>
                                  void dispatch({
                                    id: 'setTrackFlag',
                                    args: { trackId: track.id, flag: 'solo', value: !track.solo },
                                  })
                                }
                              >
                                <span style={{ fontSize: '11px', fontWeight: 700 }}>S</span>
                              </Button>
                            ) : null}
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`Manage ${track.name}`}
                              aria-haspopup="menu"
                              onClick={(e) => setTrackMenuState({ trackId: track.id, el: e.currentTarget })}
                            >
                              <MoreHorizontal size={13} aria-hidden="true" />
                            </Button>
                          </div>
                        ) : null}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Scrollable Ruler + Track Lanes */}
          <div
            ref={lanesScrollRef}
            className="ui-scroll"
            onPointerDownCapture={(e) => {
              if (e.pointerType !== 'touch') return;
              activeTouchPointsRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
              if (activeTouchPointsRef.current.size === 2 && lanesScrollRef.current) {
                const pts = Array.from(activeTouchPointsRef.current.values());
                const p0 = pts[0]!;
                const p1 = pts[1]!;
                const dist = Math.hypot(p1.x - p0.x, p1.y - p0.y);
                const midX = (p0.x + p1.x) / 2;
                const el = lanesScrollRef.current;
                const rect = el.getBoundingClientRect();
                const offsetX = midX - rect.left;
                const anchorSec = pixelsToTime(Math.max(0, offsetX + el.scrollLeft), pps);
                pinchStateRef.current = { startDist: Math.max(12, dist), startPps: pps, anchorSec, anchorOffsetX: offsetX };
                clearTouchPressTimer();
                if (dragStateRef.current.kind === 'move') {
                  dragStateRef.current.kind = null;
                }
              }
            }}
            onPointerMoveCapture={(e) => {
              if (e.pointerType !== 'touch' || !activeTouchPointsRef.current.has(e.pointerId)) return;
              activeTouchPointsRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
              if (activeTouchPointsRef.current.size === 2 && pinchStateRef.current && lanesScrollRef.current) {
                const pts = Array.from(activeTouchPointsRef.current.values());
                const p0 = pts[0]!;
                const p1 = pts[1]!;
                const dist = Math.hypot(p1.x - p0.x, p1.y - p0.y);
                const scale = dist / pinchStateRef.current.startDist;
                const nextPps = Math.max(15, Math.min(240, Math.round(pinchStateRef.current.startPps * scale)));
                const anchor = pinchStateRef.current;
                if (nextPps !== pps) {
                  void dispatch({ id: 'setTimelineZoom', args: { pixelsPerSecond: nextPps } }).then(() => {
                    if (lanesScrollRef.current) {
                      lanesScrollRef.current.scrollLeft = Math.max(
                        0,
                        timeToPixels(anchor.anchorSec, nextPps) - anchor.anchorOffsetX
                      );
                    }
                  });
                }
              }
            }}
            onPointerUpCapture={(e) => {
              if (e.pointerType !== 'touch') return;
              activeTouchPointsRef.current.delete(e.pointerId);
              if (activeTouchPointsRef.current.size < 2) pinchStateRef.current = null;
            }}
            onPointerCancelCapture={(e) => {
              if (e.pointerType !== 'touch') return;
              activeTouchPointsRef.current.delete(e.pointerId);
              if (activeTouchPointsRef.current.size < 2) pinchStateRef.current = null;
            }}
            onScroll={(e) => {
              if (!isMobile || programmaticScrollRef.current || dragStateRef.current.kind === 'scrub') return;
              const t = pixelsToTime(Math.max(0, e.currentTarget.scrollLeft), pps);
              if (!mobileScrollActiveRef.current) {
                mobileScrollActiveRef.current = true;
                void dispatch({ id: 'beginScrub', args: { timeSec: t } });
              } else {
                void dispatch({ id: 'scrubTo', args: { timeSec: t } });
              }
              if (mobileScrollTimerRef.current) {
                clearTimeout(mobileScrollTimerRef.current);
              }
              mobileScrollTimerRef.current = setTimeout(() => {
                mobileScrollActiveRef.current = false;
                void dispatch({ id: 'endScrub' });
              }, 140);
            }}
            onWheel={(e) => {
              if ((e.ctrlKey || e.metaKey) && lanesScrollRef.current) {
                e.preventDefault();
                const el = lanesScrollRef.current;
                const rect = el.getBoundingClientRect();
                const offsetX = e.clientX - rect.left;
                const anchorSec = pixelsToTime(offsetX + el.scrollLeft, pps);
                const delta = e.deltaY < 0 ? 12 : -12;
                const nextPps = Math.max(15, Math.min(240, pps + delta));
                void dispatch({
                  id: 'setTimelineZoom',
                  args: { pixelsPerSecond: nextPps },
                }).then(() => {
                  if (lanesScrollRef.current) {
                    lanesScrollRef.current.scrollLeft = Math.max(0, timeToPixels(anchorSec, nextPps) - offsetX);
                  }
                });
              }
            }}
            style={{
              flex: 1,
              overflow: 'auto',
              backgroundColor: 'var(--surface-sunken)',
              position: 'relative',
            }}
          >
            <div
              style={{
                width: `${totalWidthPx}px`,
                minWidth: '100%',
                position: 'relative',
                paddingLeft: isMobile ? '50%' : '0',
                paddingRight: isMobile ? '50%' : '0',
              }}
            >
              {/* Time Ruler */}
              <div
                data-testid="timeline-ruler"
                onPointerDown={handleRulerPointerDown}
                onPointerMove={handleRulerPointerMove}
                onPointerUp={handleRulerPointerUp}
                style={{
                  height: isMobile ? '44px' : '26px',
                  position: 'sticky',
                  top: 0,
                  zIndex: 15,
                  backgroundColor: 'var(--surface-raised)',
                  borderBottom: '1px solid var(--border-subtle)',
                  cursor: 'ew-resize',
                  touchAction: 'none',
                }}
              >
                {ticks.map((t) => (
                  <div
                    key={t}
                    style={{
                      position: 'absolute',
                      left: `${timeToPixels(t, pps)}px`,
                      top: 0,
                      bottom: 0,
                      borderLeft: '1px solid var(--border-subtle)',
                      paddingLeft: '4px',
                      fontSize: 'var(--text-xs, 11px)',
                      color: 'var(--text-muted)',
                    }}
                    className="tabular-tc"
                  >
                    {formatTimecode(t, project.fps, false)}
                  </div>
                ))}

                {/* In / Out Handles on Ruler */}
                {project.inPointSec !== null ? (
                  <button
                    type="button"
                    aria-label={`In point ${formatTimecode(project.inPointSec, project.fps, false)}`}
                    title="Drag to adjust In point"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      dragStateRef.current = { kind: 'in-handle', startClientX: e.clientX, origStartSec: project.inPointSec ?? 0, origTrimIn: 0, origTrimOut: 0 };
                      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                    }}
                    style={{
                      position: 'absolute',
                      left: `${timeToPixels(project.inPointSec, pps)}px`,
                      top: isMobile ? 0 : undefined,
                      bottom: 0,
                      transform: 'translateX(-50%)',
                      minWidth: isMobile ? '44px' : '14px',
                      minHeight: isMobile ? '44px' : '16px',
                      display: 'inline-flex',
                      alignItems: isMobile ? 'center' : 'flex-end',
                      justifyContent: 'center',
                      padding: 0,
                      border: 'none',
                      background: 'transparent',
                      cursor: 'ew-resize',
                    }}
                  >
                    <span
                      style={{
                        width: '12px',
                        height: '16px',
                        borderRadius: '2px',
                        backgroundColor: 'var(--status-success)',
                        color: '#000',
                        fontSize: '9px',
                        fontWeight: 800,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      I
                    </span>
                  </button>
                ) : null}

                {project.outPointSec !== null ? (
                  <button
                    type="button"
                    aria-label={`Out point ${formatTimecode(project.outPointSec, project.fps, false)}`}
                    title="Drag to adjust Out point"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      dragStateRef.current = { kind: 'out-handle', startClientX: e.clientX, origStartSec: project.outPointSec ?? 0, origTrimIn: 0, origTrimOut: 0 };
                      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                    }}
                    style={{
                      position: 'absolute',
                      left: `${timeToPixels(project.outPointSec, pps)}px`,
                      top: isMobile ? 0 : undefined,
                      bottom: 0,
                      transform: 'translateX(-50%)',
                      minWidth: isMobile ? '44px' : '14px',
                      minHeight: isMobile ? '44px' : '16px',
                      display: 'inline-flex',
                      alignItems: isMobile ? 'center' : 'flex-end',
                      justifyContent: 'center',
                      padding: 0,
                      border: 'none',
                      background: 'transparent',
                      cursor: 'ew-resize',
                    }}
                  >
                    <span
                      style={{
                        width: '12px',
                        height: '16px',
                        borderRadius: '2px',
                        backgroundColor: 'var(--status-warning)',
                        color: '#000',
                        fontSize: '9px',
                        fontWeight: 800,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      O
                    </span>
                  </button>
                ) : null}

                {/* Timeline Markers */}
                {project.markers.map((mk) => (
                  <div
                    key={mk.id}
                    style={{
                      position: 'absolute',
                      left: `${timeToPixels(mk.timeSec, pps)}px`,
                      top: '2px',
                      zIndex: 20,
                    }}
                    onPointerDown={(e) => e.stopPropagation()}
                  >
                    {editingMarkerId === mk.id ? (
                      <input
                        type="text"
                        autoFocus
                        aria-label="Rename marker"
                        value={editingMarkerLabel}
                        onChange={(e) => setEditingMarkerLabel(e.target.value)}
                        onKeyDown={(e) => {
                          e.stopPropagation();
                          if (e.key === 'Enter') {
                            void dispatch({ id: 'updateMarker', args: { markerId: mk.id, label: editingMarkerLabel } });
                            setEditingMarkerId(null);
                          } else if (e.key === 'Escape') {
                            setEditingMarkerId(null);
                          }
                        }}
                        onBlur={() => {
                          void dispatch({ id: 'updateMarker', args: { markerId: mk.id, label: editingMarkerLabel } });
                          setEditingMarkerId(null);
                        }}
                        style={{
                          width: '90px',
                          fontSize: 'var(--text-input, 0.8125rem)',
                          padding: '1px 4px',
                          borderRadius: '3px',
                          border: '1px solid var(--accent-bright)',
                          backgroundColor: 'var(--surface-elevated)',
                          color: 'var(--text-primary)',
                        }}
                      />
                    ) : (
                      <button
                        type="button"
                        aria-label={`Marker ${mk.label} at ${formatTimecode(mk.timeSec, project.fps, false)}`}
                        title={`${mk.label} (click seek, double-click rename, Delete remove)`}
                        onClick={(e) => {
                          e.stopPropagation();
                          void dispatch({ id: 'setPlayhead', args: { timeSec: mk.timeSec } });
                        }}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          setEditingMarkerId(mk.id);
                          setEditingMarkerLabel(mk.label);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Delete' || e.key === 'Backspace') {
                            e.preventDefault();
                            e.stopPropagation();
                            void dispatch({ id: 'removeMarker', args: { markerId: mk.id } });
                          }
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          void dispatch({ id: 'removeMarker', args: { markerId: mk.id } });
                        }}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          dragStateRef.current = {
                            kind: 'marker',
                            markerId: mk.id,
                            startClientX: e.clientX,
                            origStartSec: mk.timeSec,
                            origTrimIn: 0,
                            origTrimOut: 0,
                          };
                        }}
                        style={{
                          minWidth: isMobile ? '44px' : undefined,
                          minHeight: isMobile ? '44px' : undefined,
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          padding: isMobile ? '0 4px' : '1px 4px',
                          borderRadius: '3px',
                          border: '1px solid var(--border-strong)',
                          backgroundColor: 'var(--accent)',
                          color: 'var(--accent-fg)',
                          fontSize: 'var(--text-xs, 11px)',
                          cursor: 'pointer',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {mk.label}
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {/* Shaded In/Out Range Band across Tracks */}
              {project.inPointSec !== null || project.outPointSec !== null ? (() => {
                const startBand = Math.min(project.inPointSec ?? 0, project.outPointSec ?? project.durationSec);
                const endBand = Math.max(project.inPointSec ?? 0, project.outPointSec ?? project.durationSec);
                const leftBand = timeToPixels(startBand, pps);
                const widthBand = Math.max(2, timeToPixels(endBand - startBand, pps));
                return (
                  <div
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      left: `${leftBand}px`,
                      width: `${widthBand}px`,
                      top: '26px',
                      bottom: 0,
                      backgroundColor: 'color-mix(in oklab, var(--accent) 12%, transparent)',
                      borderLeft: '1px solid var(--status-success)',
                      borderRight: '1px solid var(--status-warning)',
                      pointerEvents: 'none',
                      zIndex: 3,
                    }}
                  />
                );
              })() : null}

              {/* Empty Lane Marquee & Click-to-Seek Layer */}
              <div
                onPointerDown={(e) => {
                  if (e.target !== e.currentTarget || isMobile) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const sx = e.clientX - rect.left;
                  const sy = e.clientY - rect.top;
                  dragStateRef.current = {
                    kind: 'marquee',
                    startClientX: sx,
                    startClientY: sy,
                    origStartSec: 0,
                    origTrimIn: 0,
                    origTrimOut: 0,
                  };
                  setMarqueeRect({ startX: sx, startY: sy, curX: sx, curY: sy });
                  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                }}
                onPointerMove={(e) => {
                  if (dragStateRef.current.kind !== 'marquee') return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  setMarqueeRect((prev) =>
                    prev
                      ? { ...prev, curX: e.clientX - rect.left, curY: e.clientY - rect.top }
                      : null
                  );
                }}
                onPointerUp={(e) => {
                  if (dragStateRef.current.kind !== 'marquee') return;
                  dragStateRef.current.kind = null;
                  const m = marqueeRect;
                  setMarqueeRect(null);
                  if (!m) return;
                  const movedPx = Math.hypot(m.curX - m.startX, m.curY - m.startY);
                  if (movedPx < 5) {
                    const clickSec = pixelsToTime(Math.max(0, m.startX), pps);
                    void dispatch({ id: 'setPlayhead', args: { timeSec: clickSec } });
                    return;
                  }
                  const minX = Math.min(m.startX, m.curX);
                  const maxX = Math.max(m.startX, m.curX);
                  const minY = Math.min(m.startY, m.curY);
                  const maxY = Math.max(m.startY, m.curY);
                  const picked: string[] = [];
                  let yCursor = 0;
                  for (const tr of orderedSections) {
                    const th = Math.max(isMobile ? 52 : 44, tr.height);
                    if (yCursor + th >= minY && yCursor <= maxY) {
                      for (const cid of tr.clipIds) {
                        const c = project.clipsById[cid];
                        if (!c) continue;
                        const cl = timeToPixels(c.startSec, pps);
                        const cr = cl + Math.max(24, timeToPixels(getClipDurationSec(c), pps));
                        if (cr >= minX && cl <= maxX) {
                          picked.push(cid);
                        }
                      }
                    }
                    yCursor += th;
                  }
                  if (picked.length > 0) {
                    void dispatch({ id: 'selectItems', args: { ids: picked, itemType: 'clip' } });
                  } else if (!e.shiftKey) {
                    void dispatch({ id: 'clearSelection' });
                  }
                }}
                style={{
                  position: 'absolute',
                  left: 0,
                  right: 0,
                  top: '26px',
                  bottom: 0,
                  zIndex: 1,
                }}
              >
                {marqueeRect ? (
                  <div
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      left: `${Math.min(marqueeRect.startX, marqueeRect.curX)}px`,
                      top: `${Math.min(marqueeRect.startY, marqueeRect.curY)}px`,
                      width: `${Math.abs(marqueeRect.curX - marqueeRect.startX)}px`,
                      height: `${Math.abs(marqueeRect.curY - marqueeRect.startY)}px`,
                      border: '1px solid var(--accent-bright)',
                      backgroundColor: 'var(--accent-soft)',
                      pointerEvents: 'none',
                      zIndex: 28,
                    }}
                  />
                ) : null}
              </div>

              {/* Snap Guide Line */}
              {snapGuideX !== null ? (
                <div
                  style={{
                    position: 'absolute',
                    left: `${snapGuideX}px`,
                    top: 0,
                    bottom: 0,
                    width: '1px',
                    backgroundColor: 'var(--status-warning)',
                    zIndex: 25,
                    pointerEvents: 'none',
                  }}
                />
              ) : null}

              {/* Drag / Trim Live Badge */}
              {dragBadgeText ? (
                <div
                  style={{
                    position: 'fixed',
                    top: '60px',
                    left: '50%',
                    transform: 'translateX(-50%)',
                    zIndex: 45,
                    padding: '4px 10px',
                    borderRadius: 'var(--radius-control)',
                    backgroundColor: overlapWarning ? 'var(--status-destructive)' : 'var(--surface-elevated)',
                    border: '1px solid var(--border-strong)',
                    fontSize: '12px',
                  }}
                  className="tabular-tc"
                >
                  {overlapWarning ? 'Overlap blocked' : dragBadgeText}
                </div>
              ) : null}

              {/* Tracks */}
              {orderedSections.map((track, idx) => {
                const isFirstAudio = track.kind === 'audio' && idx > 0 && orderedSections[idx - 1]?.kind !== 'audio';
                const dimmed = !track.visible || track.muted || track.locked;
                const isDropTargetTrack = hoverTargetTrackId === track.id;
                return (
                  <div
                    key={track.id}
                    ref={(el) => {
                      trackLaneRefs.current[track.id] = el;
                    }}
                    data-testid={`timeline-lane-${track.id}`}
                    data-track-drop-id={track.id}
                    data-track-kind={track.kind}
                    data-pps={pps}
                    onDragOver={(e) => {
                      e.preventDefault();
                      const rect = e.currentTarget.getBoundingClientRect();
                      const t = pixelsToTime(Math.max(0, e.clientX - rect.left), pps);
                      setDropPreview({ trackId: track.id, timeSec: t, blocked: track.locked });
                    }}
                    onDragLeave={() => setDropPreview(null)}
                    onDrop={(e) => handleDropOnTrack(e, track)}
                    style={{
                      position: 'relative',
                      zIndex: 4,
                      height: `${Math.max(isMobile ? 52 : 44, track.height)}px`,
                      borderTop: isFirstAudio ? '2px solid var(--border-strong)' : 'none',
                      borderBottom: '1px solid var(--border-subtle)',
                      backgroundColor:
                        dropPreview?.trackId === track.id
                          ? dropPreview.blocked
                            ? 'color-mix(in oklab, var(--status-destructive) 14%, transparent)'
                            : 'color-mix(in oklab, var(--accent) 16%, transparent)'
                          : isDropTargetTrack
                            ? 'color-mix(in oklab, var(--accent) 14%, transparent)'
                            : 'transparent',
                      outline:
                        dropPreview?.trackId === track.id || isDropTargetTrack
                          ? `1px dashed ${dropPreview?.blocked ? 'var(--status-destructive)' : 'var(--accent)'}`
                          : 'none',
                      outlineOffset: '-1px',
                      opacity: dimmed ? 0.6 : 1,
                    }}
                  >
                    {dropPreview?.trackId === track.id ? (
                      <div
                        className="tabular-tc"
                        style={{
                          position: 'absolute',
                          left: `${timeToPixels(dropPreview.timeSec, pps)}px`,
                          top: '2px',
                          bottom: '2px',
                          borderLeft: `2px solid ${dropPreview.blocked ? 'var(--status-destructive)' : 'var(--accent-bright)'}`,
                          paddingLeft: '4px',
                          fontSize: 'var(--text-xs, 11px)',
                          color: 'var(--text-primary)',
                          pointerEvents: 'none',
                          zIndex: 20,
                        }}
                      >
                        {dropPreview.blocked ? 'Locked' : formatTimecode(dropPreview.timeSec, project.fps, false)}
                      </div>
                    ) : null}
                    {track.clipIds.map((cid) => {
                      const clip = project.clipsById[cid];
                      if (!clip) return null;
                      const dur = getClipDurationSec(clip);
                      const leftPx = timeToPixels(clip.startSec, pps);
                      const widthPx = Math.max(24, timeToPixels(dur, pps));
                      const isSelected = selection.selectedIds.includes(cid);
                      const isBlocking = blockingClipIds.includes(cid);
                      const mediaItem = mediaMap.get(clip.mediaId);
                      const showThumbStrip =
                        capabilities.effectiveTier === 'A' ||
                        (capabilities.effectiveTier === 'B' && widthPx > 80) ||
                        isSelected;

                      return (
                        <div
                          key={cid}
                          className="timeline-clip"
                          data-selected={isSelected ? 'true' : 'false'}
                          role="button"
                          tabIndex={0}
                          aria-label={`${clip.name}, ${dur.toFixed(1)} seconds`}
                          title={`${clip.name} • In ${clip.trimInSec.toFixed(1)}s • Out ${clip.trimOutSec.toFixed(1)}s • Dur ${dur.toFixed(1)}s`}
                          aria-selected={isSelected}
                          data-testid={`timeline-clip-${cid}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (e.shiftKey && selection.itemType === 'clip' && selection.primaryId) {
                              const sortedAll = Object.values(project.clipsById).sort((a, b) => a.startSec - b.startSec);
                              const i1 = sortedAll.findIndex((c) => c.id === selection.primaryId);
                              const i2 = sortedAll.findIndex((c) => c.id === cid);
                              if (i1 >= 0 && i2 >= 0) {
                                const rangeIds = sortedAll
                                  .slice(Math.min(i1, i2), Math.max(i1, i2) + 1)
                                  .map((c) => c.id);
                                void dispatch({ id: 'selectItems', args: { ids: rangeIds, itemType: 'clip' } });
                                return;
                              }
                            }
                            void dispatch({
                              id: 'selectItems',
                              args: {
                                ids: [cid],
                                itemType: 'clip',
                                mode: e.metaKey || e.ctrlKey || touchMultiSelect ? 'toggle' : 'replace',
                              },
                            });
                          }}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            setContextMenu({ x: e.clientX, y: e.clientY, clipId: cid });
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              void dispatch({ id: 'selectItems', args: { ids: [cid], itemType: 'clip' } });
                            } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !track.locked) {
                              e.preventDefault();
                              const dir = e.key === 'ArrowRight' ? 1 : -1;
                              if (e.shiftKey) {
                                const clamped = clampTrim(clip, 'out', clip.trimOutSec + dir * 0.25);
                                void dispatch({ id: 'trimClip', args: { clipId: cid, edge: 'out', newTimeSec: clamped.timeSec } });
                              } else {
                                void dispatch({ id: 'moveClip', args: { clipId: cid, startSec: Math.max(0, clip.startSec + dir * 0.25), ignoreSnap: true } });
                              }
                            }
                          }}
                          onPointerDown={(e) => {
                            if (track.locked) return;
                            const startDrag = (captureEl?: HTMLElement, pointerId?: number) => {
                              const groupIds =
                                selection.itemType === 'clip' &&
                                selection.selectedIds.includes(cid) &&
                                selection.selectedIds.length > 1
                                  ? selection.selectedIds
                                  : [cid];
                              const origClips = groupIds
                                .map((id) => project.clipsById[id])
                                .filter((c): c is Clip => Boolean(c))
                                .filter((c) => !project.tracksById[c.trackId]?.locked)
                                .map((c) => ({ clipId: c.id, origStartSec: c.startSec, trackId: c.trackId }));
                              dragStateRef.current = {
                                kind: 'move',
                                clipId: cid,
                                startClientX: e.clientX,
                                startClientY: e.clientY,
                                origStartSec: clip.startSec,
                                origTrimIn: clip.trimInSec,
                                origTrimOut: clip.trimOutSec,
                                origTrackId: clip.trackId,
                                altPressed: e.altKey,
                                origClips,
                              };
                              if (captureEl && pointerId !== undefined) {
                                try {
                                  captureEl.setPointerCapture(pointerId);
                                } catch {
                                  // pointer already ended
                                }
                              }
                            };
                            if (isMobile && e.pointerType === 'touch' && !touchMoveMode) {
                              if (!isSelected) return;
                              clearTouchPressTimer();
                              const targetEl = e.currentTarget as HTMLElement;
                              const pid = e.pointerId;
                              touchPressTimerRef.current = {
                                startX: e.clientX,
                                startY: e.clientY,
                                timer: setTimeout(() => {
                                  touchPressTimerRef.current = null;
                                  if (activeTouchPointsRef.current.size < 2 && dragStateRef.current.kind === null) {
                                    setDragBadgeText('Drag to move');
                                    startDrag(targetEl, pid);
                                  }
                                }, 150),
                              };
                              return;
                            }
                            e.stopPropagation();
                            startDrag(e.currentTarget as HTMLElement, e.pointerId);
                          }}
                          onPointerMove={handleClipPointerMove}
                          onPointerUp={handleClipPointerUp}
                          onPointerCancel={handleClipPointerUp}
                          style={{
                            position: 'absolute',
                            left: `${leftPx}px`,
                            top: '4px',
                            bottom: '4px',
                            width: `${widthPx}px`,
                            backgroundColor: clipColorVar(clip.kind),
                            border: isBlocking
                              ? '2px solid var(--status-destructive)'
                              : isSelected
                                ? '2px solid var(--accent)'
                                : '1px solid var(--border-strong)',
                            borderRadius: 'var(--radius-control)',
                            overflow: 'hidden',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: isSelected ? (isMobile ? '0 18px' : '0 12px') : '0 8px',
                            cursor: track.locked ? 'not-allowed' : 'grab',
                            userSelect: 'none',
                            touchAction: touchMoveMode ? 'none' : 'pan-x pan-y',
                          }}
                        >
                          {showThumbStrip && mediaItem?.thumbnailDataUrl && clip.kind !== 'audio' ? (
                            <img
                              src={mediaItem.thumbnailDataUrl}
                              alt=""
                              aria-hidden="true"
                              style={{
                                position: 'absolute',
                                inset: 0,
                                width: '100%',
                                height: '100%',
                                objectFit: 'cover',
                                opacity: 0.22,
                                pointerEvents: 'none',
                              }}
                            />
                          ) : null}

                          <span
                            style={{
                              position: 'relative',
                              zIndex: 2,
                              fontSize: '0.75rem',
                              fontWeight: 600,
                              color: 'var(--text-primary)',
                              backgroundColor: 'color-mix(in oklab, var(--surface-raised) 88%, transparent)',
                              border: '1px solid var(--border-subtle)',
                              borderRadius: '4px',
                              padding: '1px 6px',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              maxWidth: '100%',
                              minWidth: 0,
                            }}
                          >
                            {clip.name}
                          </span>

                          {isMobile && isSelected ? (
                            <button
                              type="button"
                              aria-label={`Clip actions for ${clip.name}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setClipMenuClipId(cid);
                              }}
                              style={{
                                position: 'relative',
                                zIndex: 4,
                                background: 'var(--surface-elevated)',
                                border: '1px solid var(--border-strong)',
                                borderRadius: '4px',
                                color: 'var(--text-primary)',
                                padding: '2px',
                                minWidth: 'var(--target-size)',
                                minHeight: 'var(--target-size)',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                              }}
                            >
                              <MoreHorizontal size={16} aria-hidden="true" />
                            </button>
                          ) : null}

                          {/* Left & Right Trim Handles (hover or selection) */}
                          {!track.locked ? (
                            <>
                              <div
                                className="timeline-trim-handle"
                                role="slider"
                                tabIndex={isSelected ? 0 : -1}
                                aria-label="Trim clip start"
                                aria-valuemin={0}
                                aria-valuemax={Number(clip.trimOutSec.toFixed(2))}
                                aria-valuenow={Number(clip.trimInSec.toFixed(2))}
                                aria-valuetext={`${clip.trimInSec.toFixed(2)} seconds`}
                                title="Drag to trim clip start"
                                onKeyDown={(e) => {
                                  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    const dir = e.key === 'ArrowRight' ? 1 : -1;
                                    const step = e.shiftKey ? 0.5 : 0.1;
                                    const clamped = clampTrim(clip, 'in', clip.trimInSec + dir * step);
                                    void dispatch({ id: 'trimClip', args: { clipId: cid, edge: 'in', newTimeSec: clamped.timeSec } });
                                  }
                                }}
                                onPointerDown={(e) => {
                                  e.stopPropagation();
                                  dragStateRef.current = {
                                    kind: 'trim-in',
                                    clipId: cid,
                                    startClientX: e.clientX,
                                    origStartSec: clip.startSec,
                                    origTrimIn: clip.trimInSec,
                                    origTrimOut: clip.trimOutSec,
                                  };
                                  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                                }}
                                onPointerMove={handleClipPointerMove}
                                onPointerUp={handleClipPointerUp}
                                style={{
                                  position: 'absolute',
                                  left: 0,
                                  top: 0,
                                  bottom: 0,
                                  width: isMobile ? '44px' : '12px',
                                  minWidth: isMobile ? '44px' : undefined,
                                  minHeight: isMobile ? '44px' : undefined,
                                  display: 'flex',
                                  justifyContent: 'flex-start',
                                  backgroundColor: isMobile ? 'transparent' : 'var(--accent)',
                                  cursor: 'ew-resize',
                                  zIndex: 5,
                                  touchAction: 'none',
                                }}
                              >
                                {isMobile ? (
                                  <span
                                    aria-hidden="true"
                                    style={{
                                      width: '10px',
                                      height: '100%',
                                      backgroundColor: 'var(--accent)',
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                    }}
                                  >
                                    <span style={{ width: '2px', height: '16px', borderRadius: '1px', backgroundColor: '#fff' }} />
                                  </span>
                                ) : null}
                              </div>
                              <div
                                className="timeline-trim-handle"
                                role="slider"
                                tabIndex={isSelected ? 0 : -1}
                                aria-label="Trim clip end"
                                aria-valuemin={Number(clip.trimInSec.toFixed(2))}
                                aria-valuemax={Number(clip.sourceDurationSec.toFixed(2))}
                                aria-valuenow={Number(clip.trimOutSec.toFixed(2))}
                                aria-valuetext={`${clip.trimOutSec.toFixed(2)} seconds`}
                                title="Drag to trim clip end"
                                onKeyDown={(e) => {
                                  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    const dir = e.key === 'ArrowRight' ? 1 : -1;
                                    const step = e.shiftKey ? 0.5 : 0.1;
                                    const clamped = clampTrim(clip, 'out', clip.trimOutSec + dir * step);
                                    void dispatch({ id: 'trimClip', args: { clipId: cid, edge: 'out', newTimeSec: clamped.timeSec } });
                                  }
                                }}
                                onPointerDown={(e) => {
                                  e.stopPropagation();
                                  dragStateRef.current = {
                                    kind: 'trim-out',
                                    clipId: cid,
                                    startClientX: e.clientX,
                                    origStartSec: clip.startSec,
                                    origTrimIn: clip.trimInSec,
                                    origTrimOut: clip.trimOutSec,
                                  };
                                  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                                }}
                                onPointerMove={handleClipPointerMove}
                                onPointerUp={handleClipPointerUp}
                                style={{
                                  position: 'absolute',
                                  right: 0,
                                  top: 0,
                                  bottom: 0,
                                  width: isMobile ? '44px' : '12px',
                                  minWidth: isMobile ? '44px' : undefined,
                                  minHeight: isMobile ? '44px' : undefined,
                                  display: 'flex',
                                  justifyContent: 'flex-end',
                                  backgroundColor: isMobile ? 'transparent' : 'var(--accent)',
                                  cursor: 'ew-resize',
                                  zIndex: 6,
                                  touchAction: 'none',
                                }}
                              >
                                {isMobile ? (
                                  <span
                                    aria-hidden="true"
                                    style={{
                                      width: '10px',
                                      height: '100%',
                                      backgroundColor: 'var(--accent)',
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                    }}
                                  >
                                    <span style={{ width: '2px', height: '16px', borderRadius: '1px', backgroundColor: '#fff' }} />
                                  </span>
                                ) : null}
                              </div>
                            </>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                );
              })}

              {/* Desktop Moving Playhead Line (no CSS transition) */}
              {!isMobile ? (
                <div
                  ref={playheadLineRef}
                  data-testid="timeline-playhead"
                  style={{
                    position: 'absolute',
                    top: 0,
                    bottom: 0,
                    left: 0,
                    width: '2px',
                    backgroundColor: 'var(--accent)',
                    pointerEvents: 'none',
                    zIndex: 30,
                  }}
                >
                  <div
                    style={{
                      width: '12px',
                      height: '12px',
                      marginLeft: '-5px',
                      backgroundColor: 'var(--accent)',
                      borderRadius: '2px',
                    }}
                  />
                </div>
              ) : null}
            </div>
          </div>

          {/* Mobile Center-Fixed Playhead Overlay */}
          {isMobile ? (
            <div
              data-testid="mobile-fixed-playhead"
              style={{
                position: 'absolute',
                left: `calc(${effectiveHeaderW}px + (100% - ${effectiveHeaderW}px) / 2)`,
                top: 0,
                bottom: 0,
                width: '2px',
                backgroundColor: 'var(--accent)',
                pointerEvents: 'none',
                zIndex: 30,
              }}
            />
          ) : null}
        </div>
      )}

      {/* Desktop Right-Click Context Menu */}
      <Menu
        open={Boolean(contextMenu)}
        onClose={() => setContextMenu(null)}
        anchorPoint={contextMenu ? { x: contextMenu.x, y: contextMenu.y } : null}
        ariaLabel="Clip context menu"
        items={((): MenuItemDef[] => {
          if (!contextMenu) return [];
          const ctxClip = project.clipsById[contextMenu.clipId];
          const detachCheck = can('detachAudioFromClip');
          const splitCmd = can('splitAtPlayhead');
          return [
            {
              id: 'split',
              label: 'Split at Playhead',
              icon: <Scissors size={14} aria-hidden="true" />,
              shortcut: 'S',
              disabled: !splitCmd.enabled,
              disabledReason: splitCmd.reason,
              onSelect: () => {
                void dispatch({ id: 'splitAtPlayhead', args: { clipId: contextMenu.clipId } });
                setContextMenu(null);
              },
            },
            {
              id: 'copy-clip',
              label: 'Copy Clip',
              icon: <Copy size={14} aria-hidden="true" />,
              shortcut: 'Mod+C',
              onSelect: () => {
                onCopyClips?.([contextMenu.clipId]);
                setContextMenu(null);
              },
            },
            {
              id: 'paste-playhead',
              label: 'Paste at Playhead',
              icon: <Copy size={14} aria-hidden="true" />,
              shortcut: 'Mod+V',
              disabled: clipboardClipIds.length === 0,
              disabledReason: 'Copy a clip first',
              onSelect: () => {
                const tNow = getPlayheadSnapshot().currentTimeSec;
                void dispatch({ id: 'selectItems', args: { ids: clipboardClipIds, itemType: 'clip' } }).then(() =>
                  dispatch({ id: 'duplicateSelection', args: { startSec: tNow } })
                );
                setContextMenu(null);
              },
            },
            {
              id: 'duplicate',
              label: 'Duplicate at Playhead',
              icon: <Copy size={14} aria-hidden="true" />,
              shortcut: 'Mod+D',
              onSelect: () => {
                const tNow = getPlayheadSnapshot().currentTimeSec;
                void dispatch({ id: 'selectItems', args: { ids: [contextMenu.clipId], itemType: 'clip' } });
                void dispatch({ id: 'duplicateSelection', args: { startSec: tNow } });
                setContextMenu(null);
              },
            },
            {
              id: 'speed-toggle',
              label: ctxClip?.speed === 1.5 ? 'Speed: Normal (1x)' : 'Speed: 1.5x',
              onSelect: () => {
                if (ctxClip) {
                  void dispatch({
                    id: 'setClipProperty',
                    args: { clipId: ctxClip.id, property: 'speed', value: ctxClip.speed === 1.5 ? 1 : 1.5 },
                  });
                }
                setContextMenu(null);
              },
            },
            {
              id: 'add-marker-here',
              label: 'Add Marker Here',
              icon: <Flag size={14} aria-hidden="true" />,
              shortcut: 'M',
              onSelect: () => {
                void dispatch({ id: 'addMarker', args: { timeSec: getPlayheadSnapshot().currentTimeSec } });
                setContextMenu(null);
              },
            },
            {
              id: 'select-track-clips',
              label: 'Select All on Track',
              onSelect: () => {
                if (ctxClip) {
                  const tr = project.tracksById[ctxClip.trackId];
                  if (tr && tr.clipIds.length > 0) {
                    void dispatch({ id: 'selectItems', args: { ids: tr.clipIds, itemType: 'clip' } });
                  }
                }
                setContextMenu(null);
              },
            },
            {
              id: 'mute-clip',
              label: ctxClip?.muted ? 'Unmute Clip' : 'Mute Clip',
              icon: ctxClip?.muted ? <Volume2 size={14} aria-hidden="true" /> : <VolumeX size={14} aria-hidden="true" />,
              onSelect: () => {
                if (ctxClip) {
                  void dispatch({
                    id: 'setClipProperty',
                    args: { clipId: ctxClip.id, property: 'muted', value: !ctxClip.muted },
                  });
                }
                setContextMenu(null);
              },
            },
            {
              id: 'detach',
              label: 'Detach Audio',
              icon: <Music size={14} aria-hidden="true" />,
              disabled: !detachCheck.enabled,
              disabledReason: detachCheck.reason,
              onSelect: () => {
                void dispatch({ id: 'detachAudioFromClip', args: { clipId: contextMenu.clipId } });
                setContextMenu(null);
              },
            },
            {
              id: 'props',
              label: 'Properties',
              icon: <SlidersHorizontal size={14} aria-hidden="true" />,
              onSelect: () => {
                void dispatch({ id: 'selectItems', args: { ids: [contextMenu.clipId], itemType: 'clip' } });
                onOpenInspector();
                setContextMenu(null);
              },
            },
            {
              id: 'delete',
              label: 'Delete Clip',
              icon: <Trash2 size={14} aria-hidden="true" />,
              shortcut: 'Delete',
              destructive: true,
              onSelect: () => {
                void dispatch({ id: 'selectItems', args: { ids: [contextMenu.clipId], itemType: 'clip' } });
                void dispatch({ id: 'deleteSelection' }).then((r) => {
                  if (r.ok && onNotify) {
                    onNotify('info', 'Deleted clip (Undo with Cmd/Ctrl+Z)');
                  }
                });
                setContextMenu(null);
              },
            },
          ];
        })()}
      />

      {/* Mobile Timeline Overflow Dialog/Sheet */}
      <Sheet open={showMobileOverflow} onClose={() => setShowMobileOverflow(false)} title="Timeline Options" initialSnap="peek">
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div style={{ display: 'flex', gap: '8px' }}>
            <Button
              variant="secondary"
              style={{ flex: 1 }}
              disabled={pps <= 15}
              onClick={() => {
                void dispatch({ id: 'setTimelineZoom', args: { pixelsPerSecond: Math.max(15, Math.round(pps * 0.75)) } });
              }}
            >
              Zoom Out
            </Button>
            <Button
              variant="secondary"
              style={{ flex: 1 }}
              disabled={pps >= 240}
              onClick={() => {
                void dispatch({ id: 'setTimelineZoom', args: { pixelsPerSecond: Math.min(240, Math.round(pps * 1.35)) } });
              }}
            >
              Zoom In
            </Button>
          </div>
          <Button
            variant="secondary"
            onClick={() => {
              const availWidth = lanesScrollRef.current?.clientWidth
                ? Math.max(180, lanesScrollRef.current.clientWidth - 24)
                : 320;
              void dispatch({
                id: 'setTimelineZoom',
                args: { pixelsPerSecond: Math.max(15, Math.min(240, Math.round(availWidth / Math.max(1, project.durationSec)))) },
              });
              setShowMobileOverflow(false);
            }}
          >
            Zoom to Fit Project
          </Button>
          <Button
            variant={touchMultiSelect ? 'primary' : 'secondary'}
            onClick={() => {
              setTouchMultiSelect((v) => !v);
              setShowMobileOverflow(false);
            }}
          >
            Multi-select: {touchMultiSelect ? 'On' : 'Off'}
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              void dispatch({ id: 'addTrack', args: { kind: 'video' } });
              setShowMobileOverflow(false);
            }}
          >
            Add Video Track
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              void dispatch({ id: 'addTrack', args: { kind: 'audio' } });
              setShowMobileOverflow(false);
            }}
          >
            Add Audio Track
          </Button>
        </div>
      </Sheet>

      {/* Mobile Track Header Sheet */}
      <Sheet
        open={Boolean(activeTrackSheet)}
        onClose={() => setTrackSheetId(null)}
        title={activeTrackSheet ? `Track: ${activeTrackSheet.name}` : 'Track'}
        initialSnap="peek"
      >
        {activeTrackSheet ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <Button
              variant="secondary"
              onClick={() =>
                void dispatch({
                  id: 'setTrackFlag',
                  args: { trackId: activeTrackSheet.id, flag: 'visible', value: !activeTrackSheet.visible },
                })
              }
            >
              {activeTrackSheet.visible ? 'Hide Track' : 'Show Track'}
            </Button>
            <Button
              variant="secondary"
              onClick={() =>
                void dispatch({
                  id: 'setTrackFlag',
                  args: { trackId: activeTrackSheet.id, flag: 'muted', value: !activeTrackSheet.muted },
                })
              }
            >
              {activeTrackSheet.muted ? 'Unmute Track' : 'Mute Track'}
            </Button>
            <Button
              variant="secondary"
              onClick={() =>
                void dispatch({
                  id: 'setTrackFlag',
                  args: { trackId: activeTrackSheet.id, flag: 'locked', value: !activeTrackSheet.locked },
                })
              }
            >
              {activeTrackSheet.locked ? 'Unlock Track' : 'Lock Track'}
            </Button>
            {activeTrackSheet.kind === 'audio' ? (
              <Button
                variant={activeTrackSheet.solo ? 'primary' : 'secondary'}
                onClick={() =>
                  void dispatch({
                    id: 'setTrackFlag',
                    args: { trackId: activeTrackSheet.id, flag: 'solo', value: !activeTrackSheet.solo },
                  })
                }
              >
                {activeTrackSheet.solo ? 'Unsolo Audio Track' : 'Solo Audio Track'}
              </Button>
            ) : null}
            <Button
              variant="secondary"
              onClick={() => {
                setRenameTrackState({ trackId: activeTrackSheet.id, name: activeTrackSheet.name });
                setTrackSheetId(null);
              }}
            >
              <Edit3 size={16} aria-hidden="true" /> Rename Track
            </Button>
            <div style={{ display: 'flex', gap: '6px' }}>
              <Button
                variant="secondary"
                style={{ flex: 1 }}
                onClick={() => void dispatch({ id: 'reorderTrack', args: { trackId: activeTrackSheet.id, direction: 'up' } })}
              >
                <ArrowUp size={16} aria-hidden="true" /> Up
              </Button>
              <Button
                variant="secondary"
                style={{ flex: 1 }}
                onClick={() => void dispatch({ id: 'reorderTrack', args: { trackId: activeTrackSheet.id, direction: 'down' } })}
              >
                <ArrowDown size={16} aria-hidden="true" /> Down
              </Button>
            </div>
            <div style={{ display: 'flex', gap: '6px' }}>
              {(
                [
                  { label: 'S', h: 48 },
                  { label: 'M', h: 72 },
                  { label: 'L', h: 112 },
                ] as const
              ).map((sz) => (
                <Button
                  key={sz.label}
                  variant={activeTrackSheet.height === sz.h ? 'primary' : 'secondary'}
                  style={{ flex: 1 }}
                  onClick={() => void dispatch({ id: 'setTrackHeight', args: { trackId: activeTrackSheet.id, height: sz.h } })}
                >
                  Height {sz.label}
                </Button>
              ))}
            </div>
            <Button
              variant="destructive"
              disabled={!can('removeTrack').enabled}
              onClick={() => {
                if (activeTrackSheet.clipIds.length > 0) {
                  setDeleteTrackConfirm(activeTrackSheet);
                } else {
                  void dispatch({ id: 'removeTrack', args: { trackId: activeTrackSheet.id } });
                }
                setTrackSheetId(null);
              }}
            >
              <Trash2 size={16} aria-hidden="true" /> Delete Track
            </Button>
          </div>
        ) : null}
      </Sheet>

      {/* Desktop Track Header Menu */}
      <Menu
        open={Boolean(trackMenuState)}
        onClose={() => setTrackMenuState(null)}
        anchorEl={trackMenuState?.el ?? null}
        ariaLabel="Track management menu"
        items={((): MenuItemDef[] => {
          if (!trackMenuState) return [];
          const tr = project.tracksById[trackMenuState.trackId];
          if (!tr) return [];
          return [
            {
              id: 'rename-track',
              label: 'Rename Track',
              icon: <Edit3 size={14} aria-hidden="true" />,
              onSelect: () => {
                setRenameTrackState({ trackId: tr.id, name: tr.name });
                setTrackMenuState(null);
              },
            },
            {
              id: 'move-up',
              label: 'Move Track Up',
              icon: <ArrowUp size={14} aria-hidden="true" />,
              onSelect: () => {
                void dispatch({ id: 'reorderTrack', args: { trackId: tr.id, direction: 'up' } });
                setTrackMenuState(null);
              },
            },
            {
              id: 'move-down',
              label: 'Move Track Down',
              icon: <ArrowDown size={14} aria-hidden="true" />,
              onSelect: () => {
                void dispatch({ id: 'reorderTrack', args: { trackId: tr.id, direction: 'down' } });
                setTrackMenuState(null);
              },
            },
            {
              id: 'h-small',
              label: 'Height: Small (48px)',
              onSelect: () => {
                void dispatch({ id: 'setTrackHeight', args: { trackId: tr.id, height: 48 } });
                setTrackMenuState(null);
              },
            },
            {
              id: 'h-med',
              label: 'Height: Medium (72px)',
              onSelect: () => {
                void dispatch({ id: 'setTrackHeight', args: { trackId: tr.id, height: 72 } });
                setTrackMenuState(null);
              },
            },
            {
              id: 'h-lg',
              label: 'Height: Large (112px)',
              onSelect: () => {
                void dispatch({ id: 'setTrackHeight', args: { trackId: tr.id, height: 112 } });
                setTrackMenuState(null);
              },
            },
            ...(tr.kind === 'audio'
              ? [
                  {
                    id: 'solo-track',
                    label: tr.solo ? 'Unsolo Audio Track' : 'Solo Audio Track',
                    onSelect: () => {
                      void dispatch({ id: 'setTrackFlag', args: { trackId: tr.id, flag: 'solo', value: !tr.solo } });
                      setTrackMenuState(null);
                    },
                  },
                ]
              : []),
            {
              id: 'delete-track',
              label: 'Delete Track',
              icon: <Trash2 size={14} aria-hidden="true" />,
              destructive: true,
              disabled: !can('removeTrack').enabled,
              disabledReason: can('removeTrack').reason,
              onSelect: () => {
                setTrackMenuState(null);
                if (tr.clipIds.length > 0) {
                  setDeleteTrackConfirm(tr);
                } else {
                  void dispatch({ id: 'removeTrack', args: { trackId: tr.id } });
                }
              },
            },
          ];
        })()}
      />

      {/* Track Rename Dialog */}
      <Dialog
        open={Boolean(renameTrackState)}
        onClose={() => setRenameTrackState(null)}
        title="Rename Track"
        maxWidth="360px"
      >
        {renameTrackState ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const clean = renameTrackState.name.trim();
              if (clean) {
                void dispatch({ id: 'renameTrack', args: { trackId: renameTrackState.trackId, name: clean } });
                setRenameTrackState(null);
              }
            }}
            style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}
          >
            <TextInput
              label="Track Name"
              autoFocus
              value={renameTrackState.name}
              onChange={(e) => setRenameTrackState({ ...renameTrackState, name: e.target.value })}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <Button variant="ghost" onClick={() => setRenameTrackState(null)}>
                Cancel
              </Button>
              <Button variant="primary" type="submit" disabled={!renameTrackState.name.trim()}>
                Save Name
              </Button>
            </div>
          </form>
        ) : null}
      </Dialog>

      {/* Delete Track Confirmation (when track contains clips) */}
      <ConfirmDialog
        open={Boolean(deleteTrackConfirm)}
        title="Delete track?"
        message={
          deleteTrackConfirm
            ? `Track "${deleteTrackConfirm.name}" has ${deleteTrackConfirm.clipIds.length} clip(s). Deleting the track removes all of its clips.`
            : ''
        }
        confirmLabel="Delete track"
        confirmVariant="destructive"
        isMobile={isMobile}
        onClose={() => setDeleteTrackConfirm(null)}
        onConfirm={() => {
          if (deleteTrackConfirm) {
            void dispatch({ id: 'removeTrack', args: { trackId: deleteTrackConfirm.id } });
          }
          setDeleteTrackConfirm(null);
        }}
      />

      {/* Mobile Clip Context Sheet */}
      <Sheet
        open={Boolean(activeClipMenu)}
        onClose={() => setClipMenuClipId(null)}
        title={activeClipMenu ? activeClipMenu.name : 'Clip Actions'}
        initialSnap="half"
      >
        {activeClipMenu ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <Button
              variant="destructive"
              onClick={() => {
                void dispatch({ id: 'deleteSelection' });
                setClipMenuClipId(null);
              }}
            >
              <Trash2 size={16} aria-hidden="true" /> Delete clip
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                void dispatch({ id: 'splitAtPlayhead', args: { clipId: activeClipMenu.id } });
                setClipMenuClipId(null);
              }}
            >
              <Scissors size={16} aria-hidden="true" /> Split at playhead
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                void dispatch({ id: 'duplicateSelection' });
                setClipMenuClipId(null);
              }}
            >
              <Copy size={16} aria-hidden="true" /> Duplicate clip
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                void dispatch({
                  id: 'setClipProperty',
                  args: { clipId: activeClipMenu.id, property: 'muted', value: !activeClipMenu.muted },
                });
                setClipMenuClipId(null);
              }}
            >
              {activeClipMenu.muted ? 'Unmute clip' : 'Mute clip'}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                onOpenInspector();
                setClipMenuClipId(null);
              }}
            >
              <SlidersHorizontal size={16} aria-hidden="true" /> Edit properties
            </Button>
          </div>
        ) : null}
      </Sheet>

    </section>
  );
}
