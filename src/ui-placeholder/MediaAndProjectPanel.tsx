import React, { useState } from 'react';
import {
  dispatch,
  formatTimecode,
  useHistory,
  useMediaLibrary,
  useProject,
  useSavedProjects,
  useSelection,
} from '@api';
import { CmdButton } from './CmdButton';
import { boxStyle, inputStyle, rowStyle, touchTargetStyle } from './styles';

export function MediaAndProjectPanel({
  onLog,
}: {
  onLog: (msg: string) => void;
}): React.ReactElement {
  const project = useProject();
  const media = useMediaLibrary();
  const history = useHistory();
  const selection = useSelection();
  const savedProjects = useSavedProjects();
  const [projectNameInput, setProjectNameInput] = useState(project.name);

  const selectedMediaId =
    selection.itemType === 'media' || selection.itemType === 'photo'
      ? selection.primaryId ?? media.filteredItems[0]?.id
      : media.filteredItems[0]?.id;

  return (
    <div>
      <section data-testid="view-project" style={boxStyle}>
        <h2>Project &amp; History</h2>
        <div style={rowStyle}>
          <strong>Name:</strong> <span data-testid="project-name">{project.name}</span>
          <span>Mode: <strong data-testid="project-mode">{project.mode}</strong></span>
          <span>Duration: {formatTimecode(project.durationSec, project.fps)}</span>
          <span>Dirty: {String(project.dirty)}</span>
        </div>

        <div style={rowStyle}>
          <label>
            Mode:{' '}
            <select
              data-testid="cmd-setEditorMode"
              value={project.mode}
              style={inputStyle}
              onChange={(e) =>
                void dispatch({
                  id: 'setEditorMode',
                  args: { mode: e.target.value as 'photo' | 'video' | 'audio' },
                })
              }
            >
              <option value="photo">Photo</option>
              <option value="video">Video</option>
              <option value="audio">Audio</option>
            </select>
          </label>
          <input
            type="text"
            aria-label="Project name input"
            value={projectNameInput}
            onChange={(e) => setProjectNameInput(e.target.value)}
            style={inputStyle}
          />
          <CmdButton
            id="renameProject"
            args={{ name: projectNameInput }}
            onResult={onLog}
          />
        </div>

        <div style={rowStyle}>
          <CmdButton id="newProject" args={{ mode: project.mode }} onResult={onLog} />
          <CmdButton id="saveProject" args={{}} onResult={onLog} />
          <CmdButton
            id="openProject"
            args={{ projectId: savedProjects[0]?.id }}
            onResult={onLog}
          />
          <CmdButton
            id="duplicateProject"
            args={{ projectId: savedProjects[0]?.id }}
            onResult={onLog}
          />
          <CmdButton
            id="deleteProject"
            args={{ projectId: savedProjects[0]?.id }}
            onResult={onLog}
          />
        </div>

        <div data-testid="view-history" style={rowStyle}>
          <CmdButton
            id="undo"
            args={{}}
            label={history.undoLabel ? `Undo: ${history.undoLabel}` : 'Undo'}
            onResult={onLog}
          />
          <CmdButton
            id="redo"
            args={{}}
            label={history.redoLabel ? `Redo: ${history.redoLabel}` : 'Redo'}
            onResult={onLog}
          />
          <span>
            Undo count: {history.undoCount} | Redo count: {history.redoCount}
          </span>
        </div>

        {savedProjects.length > 0 ? (
          <div style={{ fontSize: '12px' }}>
            Saved projects ({savedProjects.length}):{' '}
            {savedProjects.map((p) => (
              <button
                key={p.id}
                type="button"
                style={{ ...touchTargetStyle, marginRight: '6px' }}
                onClick={() => void dispatch({ id: 'openProject', args: { projectId: p.id } })}
              >
                Open: {p.name}
              </button>
            ))}
          </div>
        ) : null}
      </section>

      <section data-testid="view-media-library" style={boxStyle}>
        <h2>Media Library ({media.items.length})</h2>
        <div style={{ fontSize: '13px', marginBottom: '6px' }}>
          Storage used: {(media.totalStorageBytes / 1024).toFixed(1)} KB | Derived cache:{' '}
          {(media.derivedCacheBytes / 1024).toFixed(1)} KB
        </div>

        {media.missingMediaIds.length > 0 ? (
          <div data-testid="view-missing-media" style={{ border: '1px solid #dc2626', padding: '6px', marginBottom: '6px' }}>
            <strong>Missing local media ({media.missingMediaIds.length}):</strong> Select original file to relink:
            <input
              type="file"
              data-testid="cmd-relinkMedia"
              aria-label="Relink missing media"
              style={inputStyle}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  void dispatch({
                    id: 'relinkMedia',
                    args: { mediaId: media.missingMediaIds[0], file },
                  });
                }
              }}
            />
          </div>
        ) : (
          <div style={rowStyle}>
            <label>
              Relink Media:{' '}
              <input
                type="file"
                data-testid="cmd-relinkMedia"
                aria-label="Relink media file"
                style={inputStyle}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    void dispatch({ id: 'relinkMedia', args: { file } }).then((r) =>
                      onLog(r.ok ? 'relinkMedia: ok' : r.message)
                    );
                  }
                }}
              />
            </label>
          </div>
        )}

        <div style={rowStyle}>
          <label>
            Import Files:{' '}
            <input
              type="file"
              multiple
              data-testid="cmd-importFiles"
              accept="image/*,video/*,audio/*,.heic,.avi"
              style={inputStyle}
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                if (files.length > 0) {
                  void dispatch({ id: 'importFiles', args: { files } }).then((r) =>
                    onLog(r.ok ? `Imported ${files.length} file(s)` : r.message)
                  );
                }
              }}
            />
          </label>
          <CmdButton id="clearDerivedCache" args={{}} onResult={onLog} />
        </div>

        <div style={rowStyle}>
          <input
            type="search"
            placeholder="Search media..."
            data-testid="cmd-setMediaSearch"
            value={media.search}
            style={inputStyle}
            onChange={(e) => void dispatch({ id: 'setMediaSearch', args: { query: e.target.value } })}
          />
          <select
            data-testid="cmd-setMediaFilter"
            value={media.filter}
            style={inputStyle}
            onChange={(e) =>
              void dispatch({
                id: 'setMediaFilter',
                args: { filter: e.target.value as 'all' | 'photo' | 'video' | 'audio' },
              })
            }
          >
            <option value="all">All</option>
            <option value="photo">Photo</option>
            <option value="video">Video</option>
            <option value="audio">Audio</option>
          </select>
          <select
            data-testid="cmd-setMediaSort"
            value={media.sortBy}
            style={inputStyle}
            onChange={(e) =>
              void dispatch({
                id: 'setMediaSort',
                args: { sortBy: e.target.value as 'name' | 'dateImported' | 'duration' },
              })
            }
          >
            <option value="dateImported">Date</option>
            <option value="name">Name</option>
            <option value="duration">Duration</option>
          </select>
        </div>

        <div style={rowStyle}>
          <CmdButton
            id="setActivePhotoMedia"
            args={{ mediaId: media.items.find((m) => m.kind === 'photo')?.id }}
            onResult={onLog}
          />
          <CmdButton
            id="removeMedia"
            args={{ mediaId: selectedMediaId, removeLinkedClips: true }}
            onResult={onLog}
          />
        </div>

        <div>
          {media.filteredItems.length === 0 ? (
            <div style={{ fontSize: '13px', color: '#64748b' }}>No media items match filter.</div>
          ) : (
            media.filteredItems.map((item) => (
              <div
                key={item.id}
                data-testid={`media-item-${item.id}`}
                style={{
                  border: '1px solid #ccc',
                  padding: '6px',
                  marginTop: '6px',
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: '8px',
                  alignItems: 'center',
                }}
              >
                {item.thumbnailDataUrl ? (
                  <img
                    src={item.thumbnailDataUrl}
                    alt={item.name}
                    width={64}
                    height={36}
                    style={{ objectFit: 'cover' }}
                  />
                ) : null}
                <div>
                  <div>
                    <strong>{item.name}</strong> ({item.kind}) — status:{' '}
                    <strong>{item.status}</strong> ({item.progress}%)
                  </div>
                  <div style={{ fontSize: '12px' }}>
                    {item.width ? `${item.width}x${item.height}` : ''}{' '}
                    {item.durationSec !== null ? `${item.durationSec.toFixed(1)}s` : ''}
                  </div>
                  {item.unsupportedReason ? (
                    <div style={{ fontSize: '12px', color: '#b91c1c' }}>
                      {item.unsupportedReason} Alternatives: {item.suggestedAlternatives.join(', ')}
                    </div>
                  ) : null}
                </div>
                <button
                  type="button"
                  style={touchTargetStyle}
                  onClick={() =>
                    void dispatch({
                      id: 'selectItems',
                      args: { ids: [item.id], itemType: item.kind === 'photo' ? 'photo' : 'media' },
                    })
                  }
                >
                  Select
                </button>
                <button
                  type="button"
                  style={touchTargetStyle}
                  disabled={item.status !== 'ready'}
                  onClick={() =>
                    void dispatch({
                      id: item.kind === 'photo' && project.mode === 'photo' ? 'setActivePhotoMedia' : 'addClipToTimeline',
                      args: { mediaId: item.id },
                    })
                  }
                >
                  {item.kind === 'photo' && project.mode === 'photo' ? 'Open Photo' : 'Add to Timeline'}
                </button>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
