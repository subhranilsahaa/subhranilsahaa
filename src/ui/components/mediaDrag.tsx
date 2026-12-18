import { useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { dispatch, type EditorMode, type MediaItem } from '@api';

/**
 * Touch-friendly drag-and-drop for media cards.
 * HTML5 drag events do not fire for touch input, so this uses pointer events: a drag starts from a
 * card's grip handle, a ghost chip follows the finger, the bottom sheet fades away so the timeline and
 * stage are visible, and releasing over a timeline lane or the stage adds the media there.
 */

interface DragSnapshot {
  item: MediaItem | null;
  x: number;
  y: number;
  moved: boolean;
}

const IDLE: DragSnapshot = { item: null, x: 0, y: 0, moved: false };
let snapshot: DragSnapshot = IDLE;
const listeners = new Set<() => void>();
let hoverEl: Element | null = null;

function emit(next: DragSnapshot): void {
  snapshot = next;
  for (const l of listeners) l();
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

function setHover(el: Element | null): void {
  if (hoverEl === el) return;
  hoverEl?.removeAttribute('data-drop-over');
  hoverEl = el;
  hoverEl?.setAttribute('data-drop-over', 'true');
}

function findDropTarget(x: number, y: number): { lane: HTMLElement | null; stage: HTMLElement | null } {
  const stack = document.elementsFromPoint(x, y);
  for (const el of stack) {
    const lane = el.closest<HTMLElement>('[data-track-drop-id]');
    if (lane) return { lane, stage: null };
    const stage = el.closest<HTMLElement>('[data-media-drop-stage]');
    if (stage) return { lane: null, stage };
  }
  return { lane: null, stage: null };
}

export interface MediaDragOptions {
  mode: EditorMode;
  onNotify?: (kind: 'success' | 'error' | 'info', message: string) => void;
}

export function startMediaTouchDrag(
  item: MediaItem,
  e: React.PointerEvent<HTMLElement>,
  opts: MediaDragOptions
): void {
  if (item.status !== 'ready' || snapshot.item) return;
  e.stopPropagation();
  const pointerId = e.pointerId;
  const originX = e.clientX;
  const originY = e.clientY;
  try {
    e.currentTarget.setPointerCapture(pointerId);
  } catch {
    // capture is best-effort
  }
  emit({ item, x: originX, y: originY, moved: false });

  const onMove = (ev: PointerEvent) => {
    if (ev.pointerId !== pointerId) return;
    const moved = snapshot.moved || Math.hypot(ev.clientX - originX, ev.clientY - originY) > 6;
    if (moved && !snapshot.moved) document.documentElement.classList.add('media-dragging');
    emit({ item, x: ev.clientX, y: ev.clientY, moved });
    if (moved) {
      const t = findDropTarget(ev.clientX, ev.clientY);
      setHover(t.lane ?? t.stage);
    }
  };

  const finish = (ev: PointerEvent, commit: boolean) => {
    if (ev.pointerId !== pointerId) return;
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
    const wasMoved = snapshot.moved;
    setHover(null);
    document.documentElement.classList.remove('media-dragging');
    emit(IDLE);
    if (!commit || !wasMoved) return;

    const { lane, stage } = findDropTarget(ev.clientX, ev.clientY);
    const notify = opts.onNotify;
    const report = (r: { ok: boolean; message?: string }) => {
      if (!r.ok && r.message) notify?.('error', r.message);
    };

    if (lane) {
      const laneIsAudio = lane.dataset.trackKind === 'audio';
      if ((item.kind === 'audio') !== laneIsAudio) {
        notify?.('error', `Drop ${item.kind} media onto a ${item.kind === 'audio' ? 'audio' : 'video'} track.`);
        return;
      }
      const pps = Math.max(1, Number(lane.dataset.pps) || 1);
      const startSec = Math.max(0, (ev.clientX - lane.getBoundingClientRect().left) / pps);
      void dispatch({
        id: 'addClipToTimeline',
        args: { mediaId: item.id, trackId: lane.dataset.trackDropId, startSec },
      }).then(report);
      return;
    }
    if (stage) {
      if (opts.mode === 'photo') {
        void dispatch({ id: 'setActivePhotoMedia', args: { mediaId: item.id } }).then(report);
      } else if (item.kind === 'audio') {
        void dispatch({ id: 'addMusicToTimeline', args: { mediaId: item.id } }).then(report);
      } else {
        void dispatch({ id: 'addClipToTimeline', args: { mediaId: item.id } }).then(report);
      }
    }
  };
  const onUp = (ev: PointerEvent) => finish(ev, true);
  const onCancel = (ev: PointerEvent) => finish(ev, false);

  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onCancel);
}

/** Floating chip that follows the finger while a media card is being dragged. */
export function MediaDragGhost(): React.ReactPortal | null {
  const snap = useSyncExternalStore(
    subscribe,
    () => snapshot,
    () => IDLE
  );
  if (!snap.item || !snap.moved || typeof document === 'undefined') return null;
  return createPortal(
    <div
      aria-hidden="true"
      data-testid="media-drag-ghost"
      style={{
        position: 'fixed',
        left: snap.x,
        top: snap.y - 36,
        transform: 'translateX(-50%)',
        zIndex: 10000,
        pointerEvents: 'none',
        maxWidth: '60vw',
        padding: '6px 10px',
        borderRadius: '999px',
        fontSize: '12px',
        fontWeight: 600,
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        color: 'var(--text-primary)',
        backgroundColor: 'var(--surface-raised)',
        border: '1px solid var(--accent-bright)',
        boxShadow: '0 6px 20px rgba(0,0,0,0.35)',
      }}
    >
      {snap.item.name}
    </div>,
    document.body
  );
}
