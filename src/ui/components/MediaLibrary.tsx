import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckSquare,
  Film,
  Grid,
  GripVertical,
  Image as ImageIcon,
  Link2,
  List,
  Music,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  dispatch,
  formatTimecode,
  useMediaLibrary,
  useProject,
  useSelection,
  type MediaItem,
} from '@api';
import { Button } from './ui/Button';
import { startMediaTouchDrag } from './mediaDrag';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { ProgressBar } from './ui/Controls';
import { EmptyState } from './ui/Card';
import { Select } from './ui/Select';
import { Sheet } from './ui/Sheet';
import { TextInput } from './ui/TextInput';

export interface MediaLibraryProps {
  isMobile: boolean;
  onTriggerImport: () => void;
  onCloseMobileSheet?: () => void;
  onNotify?: (kind: 'success' | 'error' | 'info', msg: string) => void;
}

function acceptForKind(kind: MediaItem['kind']): string {
  if (kind === 'photo') return 'image/*';
  if (kind === 'audio') return 'audio/*';
  if (kind === 'video') return 'video/*';
  return 'image/*,video/*,audio/*';
}

function formatStatusChip(item: MediaItem): string | null {
  if (item.status === 'ready') return null;
  if (item.status === 'preparing_proxy') return `Preparing ${item.progress}%`;
  if (item.status === 'decoding') return `Decoding ${item.progress}%`;
  if (item.status === 'missing') return 'Missing';
  if (item.status === 'unsupported') return 'Unsupported';
  if (item.status === 'error') return 'Error';
  return item.status;
}

export function MediaLibrary({
  isMobile,
  onTriggerImport,
  onCloseMobileSheet,
  onNotify,
}: MediaLibraryProps): React.ReactElement {
  const media = useMediaLibrary();
  const project = useProject();
  const musicInputRef = useRef<HTMLInputElement>(null);
  const selection = useSelection();

  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [confirmDeleteItems, setConfirmDeleteItems] = useState<MediaItem[] | null>(null);
  const [confirmClearCache, setConfirmClearCache] = useState(false);
  const [mobileItemAction, setMobileItemAction] = useState<MediaItem | null>(null);
  const [multiSelectIds, setMultiSelectIds] = useState<string[]>([]);
  const [relinkTarget, setRelinkTarget] = useState<MediaItem | null>(null);

  const relinkInputRef = useRef<HTMLInputElement | null>(null);
  const relinkTargetRef = useRef<MediaItem | null>(null);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressTriggeredRef = useRef(false);

  const usedInProjectCount = (items: MediaItem[]) => {
    const idSet = new Set(items.map((i) => i.id));
    return Object.values(project.clipsById).filter((c) => idSet.has(c.mediaId)).length;
  };

  const renderTypeIcon = (kind: MediaItem['kind']) => {
    if (kind === 'photo') return <ImageIcon size={16} aria-hidden="true" />;
    if (kind === 'audio') return <Music size={16} aria-hidden="true" />;
    return <Film size={16} aria-hidden="true" />;
  };

  const statusColor = (status: MediaItem['status']): string => {
    if (status === 'unsupported' || status === 'missing' || status === 'error') {
      return 'var(--status-destructive)';
    }
    return 'var(--status-warning)';
  };

  const addOrOpenItem = (item: MediaItem) => {
    if (item.status !== 'ready') return;
    const isPhotoOpen = item.kind === 'photo' && project.mode === 'photo';
    const isMusic = item.kind === 'audio' && project.mode === 'video';
    void dispatch({
      id: isPhotoOpen ? 'setActivePhotoMedia' : isMusic ? 'addMusicToTimeline' : 'addClipToTimeline',
      args: { mediaId: item.id },
    }).then((r) => {
      if (!r.ok) onNotify?.('error', r.message);
    });
  };

  const toggleMultiId = (id: string) => {
    setMultiSelectIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handlePrimaryItemActivate = (item: MediaItem) => {
    if (longPressTriggeredRef.current) {
      longPressTriggeredRef.current = false;
      return;
    }
    if (multiSelectIds.length > 0) {
      toggleMultiId(item.id);
      return;
    }
    void dispatch({
      id: 'selectItems',
      args: { ids: [item.id], itemType: item.kind === 'photo' ? 'photo' : 'media' },
    });
    if (isMobile) {
      setMobileItemAction(item);
    }
  };

  const triggerRelinkFor = (item: MediaItem) => {
    relinkTargetRef.current = item;
    setRelinkTarget(item);
    const input = relinkInputRef.current;
    if (input) {
      input.accept = acceptForKind(item.kind);
      input.click();
    }
  };

  const readyFiltered = media.filteredItems.filter((i) => i.status === 'ready');
  const selectedBulkItems = media.items.filter((i) => multiSelectIds.includes(i.id));
  const hasFiltersActive = Boolean(media.search.trim()) || media.filter !== 'all';

  return (
    <div
      data-testid="media-library-panel"
      style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: '10px', minHeight: 0 }}
    >
      <input
        ref={relinkInputRef}
        type="file"
        tabIndex={-1}
        aria-hidden="true"
        accept={relinkTarget ? acceptForKind(relinkTarget.kind) : 'image/*,video/*,audio/*'}
        aria-label="Choose local file to relink missing media"
        className="ui-file-input-hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          const targetId = relinkTargetRef.current?.id ?? relinkTarget?.id ?? media.missingMediaIds[0];
          e.target.value = '';
          if (f && targetId) {
            void dispatch({ id: 'relinkMedia', args: { mediaId: targetId, file: f } }).then((r) => {
              onNotify?.(
                r.ok ? 'success' : 'error',
                r.ok ? `Relinked "${f.name}"` : r.message
              );
            });
          }
          relinkTargetRef.current = null;
          setRelinkTarget(null);
        }}
      />

      <input
        ref={musicInputRef}
        type="file"
        tabIndex={-1}
        aria-hidden="true"
        accept="audio/*"
        aria-label="Choose an audio file to add as music"
        className="ui-file-input-hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          void dispatch({ id: 'importFiles', args: { files: [f] } }).then((imp) => {
            const items = imp.ok && Array.isArray(imp.data) ? (imp.data as MediaItem[]) : [];
            const audio = items.find((i) => i.kind === 'audio' && i.status === 'ready');
            if (!audio) {
              onNotify?.('error', imp.ok ? imp.message ?? 'That audio file could not be imported.' : imp.message);
              return;
            }
            void dispatch({ id: 'addMusicToTimeline', args: { mediaId: audio.id } }).then((r) => {
              onNotify?.(r.ok ? 'success' : 'error', r.ok ? `Added "${audio.name}" as music` : r.message);
            });
          });
        }}
      />

      {isMobile && readyFiltered.length > 0 ? (
        <p style={{ margin: 0, fontSize: '12px', color: 'var(--text-secondary)' }}>
          Drag the handle on a clip onto the timeline or preview to add it. Drop audio on the preview to add it as music.
        </p>
      ) : null}

      {/* Top Action & View Controls */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
        <Button variant="primary" size="sm" onClick={onTriggerImport} style={{ flex: 1 }}>
          <Upload size={14} aria-hidden="true" /> Import Media
        </Button>
        {project.mode === 'video' && !isMobile ? (
          <Button
            variant="secondary"
            size="sm"
            aria-label="Add music from an audio file"
            title="Import an audio file and add it as background music"
            onClick={() => musicInputRef.current?.click()}
          >
            <Music size={14} aria-hidden="true" /> Add Music
          </Button>
        ) : null}
        {readyFiltered.length > 0 ? (
          <Button
            variant={multiSelectIds.length > 0 ? 'primary' : 'ghost'}
            size="icon"
            aria-label={multiSelectIds.length > 0 ? 'Exit selection mode' : 'Select multiple media items'}
            title="Select multiple items"
            onClick={() =>
              setMultiSelectIds((prev) =>
                prev.length > 0 ? [] : readyFiltered[0] ? [readyFiltered[0].id] : []
              )
            }
          >
            <CheckSquare size={16} aria-hidden="true" />
          </Button>
        ) : null}
        <Button
          variant="ghost"
          size="icon"
          aria-label={viewMode === 'grid' ? 'Switch to list view' : 'Switch to grid view'}
          onClick={() => setViewMode((v) => (v === 'grid' ? 'list' : 'grid'))}
        >
          {viewMode === 'grid' ? <List size={16} aria-hidden="true" /> : <Grid size={16} aria-hidden="true" />}
        </Button>
      </div>

      {/* Bulk Multi-Select Bar */}
      {multiSelectIds.length > 0 ? (
        <div
          data-testid="media-bulk-bar"
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: '6px',
            padding: '6px 8px',
            borderRadius: 'var(--radius-panel)',
            backgroundColor: 'var(--accent-soft)',
            border: '1px solid var(--accent-bright)',
            fontSize: '0.75rem',
          }}
        >
          <strong style={{ marginRight: 'auto' }}>{multiSelectIds.length} selected</strong>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setMultiSelectIds(media.filteredItems.map((i) => i.id))}
          >
            Select all
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={!selectedBulkItems.some((i) => i.status === 'ready')}
            onClick={() => {
              const toAdd = selectedBulkItems.filter((i) => i.status === 'ready');
              for (const item of toAdd) {
                addOrOpenItem(item);
              }
              setMultiSelectIds([]);
              onCloseMobileSheet?.();
            }}
          >
            Add
          </Button>
          <Button
            variant="destructive"
            size="sm"
            onClick={() => setConfirmDeleteItems(selectedBulkItems)}
          >
            Delete
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Cancel selection"
            onClick={() => setMultiSelectIds([])}
          >
            <X size={14} aria-hidden="true" />
          </Button>
        </div>
      ) : null}

      {/* Missing media relink prompt */}
      {media.missingMediaIds.length > 0 ? (
        <div
          role="alert"
          style={{
            padding: '8px 10px',
            borderRadius: 'var(--radius-panel)',
            border: '1px solid var(--status-warning)',
            backgroundColor: 'color-mix(in oklab, var(--status-warning) 16%, transparent)',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
            fontSize: '0.75rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <AlertTriangle size={14} color="var(--status-warning)" aria-hidden="true" />
            <strong>{media.missingMediaIds.length} missing media file(s)</strong>
          </div>
          {media.missingMediaIds.slice(0, 3).map((mid) => {
            const item = media.items.find((i) => i.id === mid);
            if (!item) return null;
            return (
              <div key={mid} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.name}</span>
                <Button size="sm" variant="secondary" onClick={() => triggerRelinkFor(item)}>
                  <Link2 size={12} aria-hidden="true" /> Relink
                </Button>
              </div>
            );
          })}
        </div>
      ) : null}

      {/* Search + Filter + Sort */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        <TextInput
          type="search"
          aria-label="Search media library"
          placeholder="Search media..."
          value={media.search}
          onClear={() => void dispatch({ id: 'setMediaSearch', args: { query: '' } })}
          onChange={(e) => void dispatch({ id: 'setMediaSearch', args: { query: e.target.value } })}
        />
        <div style={{ display: 'flex', gap: '6px' }}>
          <div style={{ flex: 1 }}>
            <Select
              aria-label="Filter media by type"
              value={media.filter}
              onChange={(e) =>
                void dispatch({
                  id: 'setMediaFilter',
                  args: { filter: e.target.value as 'all' | 'photo' | 'video' | 'audio' },
                })
              }
              options={[
                { value: 'all', label: 'All Types' },
                { value: 'photo', label: 'Photos' },
                { value: 'video', label: 'Videos' },
                { value: 'audio', label: 'Audio' },
              ]}
            />
          </div>
          <div style={{ flex: 1 }}>
            <Select
              aria-label="Sort media"
              value={media.sortBy}
              onChange={(e) =>
                void dispatch({
                  id: 'setMediaSort',
                  args: { sortBy: e.target.value as 'name' | 'dateImported' | 'duration' },
                })
              }
              options={[
                { value: 'dateImported', label: 'Date' },
                { value: 'name', label: 'Name' },
                { value: 'duration', label: 'Duration' },
              ]}
            />
          </div>
        </div>
      </div>

      {/* Media Items List / Grid */}
      <div
        role="listbox"
        aria-label="Imported media items"
        aria-multiselectable={multiSelectIds.length > 0}
        className="ui-scroll"
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          display: viewMode === 'grid' ? 'grid' : 'flex',
          gridTemplateColumns: viewMode === 'grid' ? 'repeat(auto-fill, minmax(112px, 1fr))' : undefined,
          flexDirection: viewMode === 'list' ? 'column' : undefined,
          alignContent: 'start',
          gap: '8px',
        }}
      >
        {media.filteredItems.length === 0 ? (
          <div style={{ gridColumn: '1 / -1' }}>
            {hasFiltersActive && media.items.length > 0 ? (
              <EmptyState
                title="No matching media"
                description="No imported files match your current search or filter."
                action={
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      void dispatch({ id: 'setMediaSearch', args: { query: '' } });
                      void dispatch({ id: 'setMediaFilter', args: { filter: 'all' } });
                    }}
                  >
                    Reset Filters
                  </Button>
                }
              />
            ) : (
              <EmptyState
                title="Media library is empty"
                description="Import local photos, videos, or audio files. Files stay on your device."
                action={
                  <Button size="sm" variant="primary" onClick={onTriggerImport}>
                    <Upload size={14} aria-hidden="true" /> Import Media
                  </Button>
                }
              />
            )}
          </div>
        ) : (
          media.filteredItems.map((item) => {
            const isSelected = selection.selectedIds.includes(item.id) || multiSelectIds.includes(item.id);
            const chip = formatStatusChip(item);
            return (
              <div
                key={item.id}
                role="option"
                tabIndex={0}
                aria-selected={isSelected}
                aria-label={`${item.name}${chip ? ` (${chip})` : ''}`}
                draggable={item.status === 'ready'}
                onDragStart={(e) => {
                  e.dataTransfer.setData('application/x-frame-media-id', item.id);
                }}
                onPointerDown={() => {
                  longPressTriggeredRef.current = false;
                  if (isMobile) {
                    longPressTimer.current = setTimeout(() => {
                      longPressTriggeredRef.current = true;
                      toggleMultiId(item.id);
                    }, 450);
                  }
                }}
                onPointerUp={() => {
                  if (longPressTimer.current) {
                    clearTimeout(longPressTimer.current);
                    longPressTimer.current = null;
                  }
                }}
                onPointerCancel={() => {
                  if (longPressTimer.current) {
                    clearTimeout(longPressTimer.current);
                    longPressTimer.current = null;
                  }
                }}
                onDoubleClick={() => addOrOpenItem(item)}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return;
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (isSelected) {
                      addOrOpenItem(item);
                    } else {
                      handlePrimaryItemActivate(item);
                    }
                  } else if (e.key === ' ') {
                    e.preventDefault();
                    toggleMultiId(item.id);
                  } else if (e.key === 'Delete' || e.key === 'Backspace') {
                    e.preventDefault();
                    setConfirmDeleteItems([item]);
                  }
                }}
                onClick={() => handlePrimaryItemActivate(item)}
                style={{
                  display: 'flex',
                  flexDirection: viewMode === 'grid' ? 'column' : 'row',
                  alignItems: viewMode === 'list' ? 'center' : 'stretch',
                  gap: '6px',
                  padding: '6px',
                  borderRadius: 'var(--radius-panel)',
                  backgroundColor: 'var(--surface-sunken)',
                  border: `1px solid ${isSelected ? 'var(--accent-bright)' : 'var(--border-subtle)'}`,
                  cursor: 'pointer',
                  position: 'relative',
                }}
              >
                {isMobile && item.status === 'ready' ? (
                  <span
                    role="button"
                    aria-label={`Drag ${item.name} onto the timeline or preview`}
                    data-testid={`media-drag-handle-${item.id}`}
                    onPointerDown={(e) => startMediaTouchDrag(item, e, { mode: project.mode, onNotify })}
                    onClick={(e) => e.stopPropagation()}
                    style={{
                      position: 'absolute',
                      top: '4px',
                      right: '4px',
                      zIndex: 2,
                      width: '36px',
                      height: '36px',
                      display: 'grid',
                      placeItems: 'center',
                      borderRadius: '999px',
                      touchAction: 'none',
                      cursor: 'grab',
                      color: 'var(--text-primary)',
                      backgroundColor: 'color-mix(in oklab, var(--surface-raised) 85%, transparent)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    <GripVertical size={16} aria-hidden="true" />
                  </span>
                ) : null}
                <div
                  style={{
                    width: viewMode === 'grid' ? '100%' : '64px',
                    height: viewMode === 'grid' ? '68px' : '42px',
                    borderRadius: '4px',
                    backgroundColor: 'var(--surface-base)',
                    overflow: 'hidden',
                    position: 'relative',
                    display: 'grid',
                    placeItems: 'center',
                    flexShrink: 0,
                  }}
                >
                  {item.thumbnailDataUrl ? (
                    <img
                      src={item.thumbnailDataUrl}
                      alt={item.name}
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    />
                  ) : (
                    renderTypeIcon(item.kind)
                  )}
                  {chip ? (
                    <span
                      style={{
                        position: 'absolute',
                        top: '4px',
                        left: '4px',
                        fontSize: 'var(--text-xs, 0.6875rem)',
                        padding: '1px 5px',
                        borderRadius: '4px',
                        backgroundColor: 'rgba(0,0,0,0.78)',
                        color: statusColor(item.status),
                        fontWeight: 600,
                      }}
                    >
                      {chip}
                    </span>
                  ) : null}
                </div>

                <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '2px' }}>
                  <div
                    title={item.name}
                    style={{
                      fontSize: 'var(--text-sm, 0.75rem)',
                      fontWeight: 500,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {item.name}
                  </div>
                  <div className="tabular-tc" style={{ fontSize: 'var(--text-xs, 0.6875rem)', color: 'var(--text-muted)' }}>
                    {item.durationSec !== null ? formatTimecode(item.durationSec, project.fps, false) : ''}
                    {item.width ? ` ${item.width}×${item.height}` : ''}
                  </div>
                  {item.status === 'decoding' || item.status === 'preparing_proxy' ? (
                    <ProgressBar value={item.progress} />
                  ) : null}
                  {item.unsupportedReason ? (
                    <span style={{ fontSize: 'var(--text-xs, 0.6875rem)', color: 'var(--status-destructive)' }}>
                      {item.unsupportedReason}
                    </span>
                  ) : null}
                </div>

                {!isMobile ? (
                  <div style={{ display: 'flex', gap: '4px', justifyContent: 'space-between' }}>
                    {item.status === 'missing' ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          triggerRelinkFor(item);
                        }}
                      >
                        <Link2 size={12} aria-hidden="true" /> Relink
                      </Button>
                    ) : (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={item.status !== 'ready'}
                        disabledReason={item.unsupportedReason ?? 'Media is still preparing'}
                        onClick={(e) => {
                          e.stopPropagation();
                          addOrOpenItem(item);
                        }}
                      >
                        <Plus size={12} aria-hidden="true" />{' '}
                        {item.kind === 'photo' && project.mode === 'photo' ? 'Open' : 'Add'}
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove ${item.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setConfirmDeleteItems([item]);
                      }}
                    >
                      <Trash2 size={13} color="var(--status-destructive)" aria-hidden="true" />
                    </Button>
                  </div>
                ) : null}
              </div>
            );
          })
        )}
      </div>

      {/* Local Storage Summary & Clear Cache */}
      <div
        style={{
          borderTop: '1px solid var(--border-subtle)',
          paddingTop: '8px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          fontSize: 'var(--text-xs, 0.6875rem)',
          color: 'var(--text-muted)',
        }}
      >
        <span className="tabular-tc" title="Total original files + cached thumbnails/proxies stored locally">
          {(media.totalStorageBytes / (1024 * 1024)).toFixed(1)} MB stored locally
        </span>
        <Button
          variant="ghost"
          size="sm"
          disabled={media.derivedCacheBytes === 0}
          disabledReason="No temporary cache to clear"
          onClick={() => setConfirmClearCache(true)}
          title="Delete derived thumbnails, proxies, and waveforms while keeping original files"
        >
          Clear Cache ({(media.derivedCacheBytes / (1024 * 1024)).toFixed(1)} MB)
        </Button>
      </div>

      {/* Delete Media Confirm */}
      <ConfirmDialog
        open={Boolean(confirmDeleteItems && confirmDeleteItems.length > 0)}
        onClose={() => setConfirmDeleteItems(null)}
        isMobile={isMobile}
        title={confirmDeleteItems && confirmDeleteItems.length > 1 ? `Delete ${confirmDeleteItems.length} Media Items` : 'Delete Media'}
        message={
          confirmDeleteItems
            ? `Remove ${confirmDeleteItems.length === 1 ? `"${confirmDeleteItems[0]!.name}"` : `${confirmDeleteItems.length} items`} from local storage?${
                usedInProjectCount(confirmDeleteItems) > 0
                  ? ` ${usedInProjectCount(confirmDeleteItems)} linked timeline clip(s) will also be removed.`
                  : ' Original media will be permanently deleted from this device.'
              }`
            : ''
        }
        confirmLabel={confirmDeleteItems && confirmDeleteItems.length > 1 ? `Delete ${confirmDeleteItems.length} items` : 'Delete media'}
        confirmVariant="destructive"
        onConfirm={() => {
          const list = confirmDeleteItems ?? [];
          for (const target of list) {
            void dispatch({
              id: 'removeMedia',
              args: { mediaId: target.id, removeLinkedClips: true },
            });
          }
          setMultiSelectIds([]);
          onNotify?.('info', `Removed ${list.length} media item(s)`);
        }}
      />

      {/* Clear Derived Cache Confirm */}
      <ConfirmDialog
        open={confirmClearCache}
        onClose={() => setConfirmClearCache(false)}
        isMobile={isMobile}
        title="Clear Temporary Cache"
        message={`Clear ${(media.derivedCacheBytes / (1024 * 1024)).toFixed(1)} MB of thumbnails, proxies, and waveforms? Original imported files and project edits will remain intact.`}
        confirmLabel="Clear Cache"
        onConfirm={() => {
          const mb = (media.derivedCacheBytes / (1024 * 1024)).toFixed(1);
          void dispatch({ id: 'clearDerivedCache' }).then((r) => {
            onNotify?.(r.ok ? 'success' : 'error', r.ok ? `Cleared ${mb} MB cache` : r.message);
          });
        }}
      />

      {/* Mobile Item Action Sheet */}
      {isMobile ? (
        <Sheet
          open={Boolean(mobileItemAction)}
          onClose={() => setMobileItemAction(null)}
          title={mobileItemAction?.name ?? 'Media Actions'}
          initialSnap="peek"
        >
          {mobileItemAction ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {mobileItemAction.status === 'missing' ? (
                <Button
                  variant="primary"
                  onClick={() => {
                    const target = mobileItemAction;
                    setMobileItemAction(null);
                    triggerRelinkFor(target);
                  }}
                >
                  <Link2 size={16} aria-hidden="true" /> Relink Original File
                </Button>
              ) : (
                <Button
                  variant="primary"
                  disabled={mobileItemAction.status !== 'ready'}
                  onClick={() => {
                    void dispatch({
                      id:
                        mobileItemAction.kind === 'audio' && project.mode === 'video'
                          ? 'addMusicToTimeline'
                          : 'addClipToTimeline',
                      args: { mediaId: mobileItemAction.id },
                    });
                    setMobileItemAction(null);
                    onCloseMobileSheet?.();
                  }}
                >
                  {mobileItemAction.kind === 'audio' && project.mode === 'video' ? 'Add as Music' : 'Add to Timeline'}
                </Button>
              )}
              {mobileItemAction.kind === 'photo' && mobileItemAction.status === 'ready' ? (
                <Button
                  variant="secondary"
                  onClick={() => {
                    void dispatch({ id: 'setEditorMode', args: { mode: 'photo' } });
                    void dispatch({ id: 'setActivePhotoMedia', args: { mediaId: mobileItemAction.id } });
                    setMobileItemAction(null);
                    onCloseMobileSheet?.();
                  }}
                >
                  Open in Photo Editor
                </Button>
              ) : null}
              <Button
                variant="destructive"
                onClick={() => {
                  const target = mobileItemAction;
                  setMobileItemAction(null);
                  setConfirmDeleteItems([target]);
                }}
              >
                Delete Media
              </Button>
            </div>
          ) : null}
        </Sheet>
      ) : null}
    </div>
  );
}
