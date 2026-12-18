import { useEffect, useRef } from 'react';
import { dispatch, getPlayheadSnapshot, useProject, useSelection } from '@api';
import { useModalOpen } from '../components/ui/ModalContext';

export interface ShortcutActions {
  onOpenExport: () => void;
  onTriggerImport: () => void;
  onOpenCommandPalette: () => void;
  onOpenShortcutsHelp?: () => void;
  onCloseCropMode?: () => void;
  onToggleFullscreen?: () => void;
  onFitTimeline?: () => void;
  onZoomTimeline?: (deltaPps: number) => void;
  onDuplicateClipboard?: () => void;
  onCopyClips?: () => void;
  onPasteClips?: () => void;
  onNotify: (kind: 'success' | 'error' | 'info', msg: string) => void;
}

const INTERACTIVE_ROLES = new Set([
  'slider',
  'textbox',
  'combobox',
  'menuitem',
  'tab',
  'spinbutton',
  'searchbox',
]);

function isTextOrInteractiveTarget(target: EventTarget | null, key: string): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) {
    return true;
  }
  const role = target.getAttribute('role');
  if (role && INTERACTIVE_ROLES.has(role)) {
    return true;
  }
  if (key === ' ' || key === 'Enter') {
    if (tag === 'BUTTON' || tag === 'A' || role === 'button') {
      return true;
    }
  }
  return false;
}

export function useEditorShortcuts(actions: ShortcutActions): void {
  const project = useProject();
  const selection = useSelection();
  const { anyModalOpen, cropMode } = useModalOpen();

  const actionsRef = useRef(actions);
  const projectRef = useRef(project);
  const selectionRef = useRef(selection);
  const modalStateRef = useRef({ anyModalOpen, cropMode });

  useEffect(() => {
    actionsRef.current = actions;
    projectRef.current = project;
    selectionRef.current = selection;
    modalStateRef.current = { anyModalOpen, cropMode };
  });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const lower = e.key.toLowerCase();
      const act = actionsRef.current;
      const curProj = projectRef.current;
      const curSel = selectionRef.current;
      const { anyModalOpen: modalOpen, cropMode: inCrop } = modalStateRef.current;

      // Always allow Cmd/Ctrl+K for Command Palette
      if (mod && !e.altKey && lower === 'k') {
        e.preventDefault();
        act.onOpenCommandPalette();
        return;
      }

      // Pause all editor shortcuts while any dialog, sheet, or menu is open
      if (modalOpen) return;

      if (e.key === 'Escape') {
        if (inCrop && act.onCloseCropMode) {
          e.preventDefault();
          act.onCloseCropMode();
          return;
        }
        if (curSel.selectedIds.length > 0) {
          e.preventDefault();
          void dispatch({ id: 'clearSelection' });
        }
        return;
      }

      if (isTextOrInteractiveTarget(e.target, e.key)) return;

      // While crop mode is open, defer stage navigation/Enter/Escape to stage controls cleanly
      if (inCrop) return;

      // Modified shortcuts (Cmd/Ctrl)
      if (mod && !e.altKey) {
        if (lower === 'z') {
          e.preventDefault();
          void dispatch({ id: e.shiftKey ? 'redo' : 'undo' });
          return;
        }
        if (lower === 'y' && !e.shiftKey) {
          e.preventDefault();
          void dispatch({ id: 'redo' });
          return;
        }
        if (lower === 'e') {
          e.preventDefault();
          act.onOpenExport();
          return;
        }
        if (lower === 'i') {
          e.preventDefault();
          act.onTriggerImport();
          return;
        }
        if (lower === 's') {
          e.preventDefault();
          void dispatch({ id: 'saveProject' }).then((r) => {
            act.onNotify(r.ok ? 'success' : 'error', r.ok ? 'Project saved locally' : r.message);
          });
          return;
        }
        if (lower === 'd') {
          e.preventDefault();
          void dispatch({ id: 'duplicateSelection' }).then((r) => {
            if (!r.ok) act.onNotify('info', r.message);
          });
          return;
        }
        if (lower === 'a' && curProj.mode !== 'photo') {
          e.preventDefault();
          const allClipIds = Object.keys(curProj.clipsById);
          if (allClipIds.length > 0) {
            void dispatch({ id: 'selectItems', args: { ids: allClipIds, itemType: 'clip' } });
          }
          return;
        }
        if (lower === 'c' && curProj.mode !== 'photo') {
          e.preventDefault();
          act.onCopyClips?.();
          return;
        }
        if (lower === 'v' && curProj.mode !== 'photo') {
          e.preventDefault();
          act.onPasteClips?.();
          return;
        }
        return;
      }

      // Single-key shortcuts never fire when Ctrl, Meta, or Alt are held
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.key === '?' || (e.key === '/' && e.shiftKey)) {
        e.preventDefault();
        act.onOpenShortcutsHelp?.();
        return;
      }

      if (e.key === ' ') {
        if (curProj.mode !== 'photo') {
          e.preventDefault();
          void dispatch({ id: 'togglePlayPause' });
        }
        return;
      }
      if (e.key === 'ArrowLeft') {
        if (curProj.mode !== 'photo') {
          e.preventDefault();
          void dispatch({ id: 'stepFrame', args: { frames: e.shiftKey ? -10 : -1 } });
        }
        return;
      }
      if (e.key === 'ArrowRight') {
        if (curProj.mode !== 'photo') {
          e.preventDefault();
          void dispatch({ id: 'stepFrame', args: { frames: e.shiftKey ? 10 : 1 } });
        }
        return;
      }
      if (e.key === 'Home') {
        e.preventDefault();
        void dispatch({ id: 'setPlayhead', args: { timeSec: 0 } });
        return;
      }
      if (e.key === 'End') {
        e.preventDefault();
        void dispatch({ id: 'setPlayhead', args: { timeSec: curProj.durationSec } });
        return;
      }

      if (!e.shiftKey) {
        if (lower === 'j') {
          if (curProj.mode !== 'photo') {
            e.preventDefault();
            void dispatch({ id: 'setSpeed', args: { rate: -1 } });
            void dispatch({ id: 'play' });
          }
        } else if (lower === 'k') {
          if (curProj.mode !== 'photo') {
            e.preventDefault();
            void dispatch({ id: 'pause' });
            void dispatch({ id: 'setSpeed', args: { rate: 1 } });
          }
        } else if (lower === 'l') {
          if (curProj.mode !== 'photo') {
            e.preventDefault();
            const snap = getPlayheadSnapshot();
            const nextRate = snap.isPlaying && snap.playbackRate >= 1 ? Math.min(4, snap.playbackRate * 2) : 1;
            void dispatch({ id: 'setSpeed', args: { rate: nextRate } });
            void dispatch({ id: 'play' });
          }
        } else if (lower === 'i' || e.key === '[') {
          if (curProj.mode !== 'photo') {
            e.preventDefault();
            void dispatch({ id: 'setInPoint' });
          }
        } else if (lower === 'o' || e.key === ']') {
          if (curProj.mode !== 'photo') {
            e.preventDefault();
            void dispatch({ id: 'setOutPoint' });
          }
        } else if (lower === 'm') {
          if (curProj.mode !== 'photo') {
            e.preventDefault();
            void dispatch({ id: 'addMarker', args: { label: 'Marker' } }).then((r) => {
              if (r.ok) act.onNotify('info', 'Added marker at playhead');
            });
          }
        } else if (lower === 's') {
          e.preventDefault();
          void dispatch({ id: 'splitAtPlayhead' }).then((r) => {
            if (!r.ok) act.onNotify('info', r.message);
          });
        } else if (lower === 'f') {
          e.preventDefault();
          act.onToggleFullscreen?.();
        } else if (e.key === '-') {
          e.preventDefault();
          act.onZoomTimeline?.(-15);
        } else if (e.key === '\\') {
          e.preventDefault();
          act.onFitTimeline?.();
        } else if (e.key === 'Delete' || e.key === 'Backspace') {
          if (curSel.selectedIds.length > 0) {
            e.preventDefault();
            void dispatch({ id: 'deleteSelection' });
          }
        }
      }
      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        act.onZoomTimeline?.(15);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
