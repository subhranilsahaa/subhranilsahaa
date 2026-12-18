import React, { useMemo } from 'react';
import { Clock, Film, FolderOpen, Image as ImageIcon, Music } from 'lucide-react';
import { dispatch, useSavedProjects, type EditorMode, type SavedProjectSummary } from '@api';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/Card';

function formatRelativeTime(timestampMs: number): string {
  const diffSec = Math.max(0, Math.round((Date.now() - timestampMs) / 1000));
  if (diffSec < 60) return 'Just now';
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `${min}m ago`;
  const hrs = Math.floor(min / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

function modeIcon(mode?: EditorMode): React.ReactNode {
  if (mode === 'photo') return <ImageIcon size={20} strokeWidth={1.75} aria-hidden="true" />;
  if (mode === 'audio') return <Music size={20} strokeWidth={1.75} aria-hidden="true" />;
  return <Film size={20} strokeWidth={1.75} aria-hidden="true" />;
}

export interface RecentProjectsGridProps {
  onEnterEditor: () => void;
  onSeeAllProjects: () => void;
  onNotify?: (kind: 'success' | 'error' | 'info', msg: string) => void;
}

export function RecentProjectsGrid({
  onEnterEditor,
  onSeeAllProjects,
  onNotify,
}: RecentProjectsGridProps): React.ReactElement {
  const saved = useSavedProjects();

  const recent: SavedProjectSummary[] = useMemo(
    () => [...saved].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 4),
    [saved]
  );

  const handleOpen = async (proj: SavedProjectSummary) => {
    const res = await dispatch({ id: 'openProject', args: { projectId: proj.id } });
    if (res.ok) {
      onEnterEditor();
    } else {
      onNotify?.('error', res.message);
    }
  };

  return (
    <section aria-labelledby="home-recent-heading" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
        <h2 id="home-recent-heading" style={{ margin: 0, fontSize: '1.125rem', fontWeight: 600 }}>
          Recent projects
        </h2>
        {saved.length > 0 ? (
          <Button variant="ghost" size="sm" onClick={onSeeAllProjects}>
            See all ({saved.length})
          </Button>
        ) : null}
      </div>

      {recent.length === 0 ? (
        <div className="home-card" style={{ padding: '16px' }}>
          <EmptyState
            icon={<FolderOpen size={22} strokeWidth={1.75} aria-hidden="true" />}
            title="No saved projects yet"
            description="Projects you save stay in this browser's local storage so you can pick up right where you left off."
            action={
              <Button variant="secondary" size="sm" onClick={onSeeAllProjects}>
                Browse or start a project
              </Button>
            }
          />
        </div>
      ) : (
        <div className="home-recent-grid" data-testid="home-recent-projects-grid">
          {recent.map((proj) => {
            const modeLabel = proj.mode ? proj.mode[0]!.toUpperCase() + proj.mode.slice(1) : 'Video';
            return (
              <div
                key={proj.id}
                className="home-card home-card-interactive"
                style={{
                  padding: '12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                <div
                  style={{
                    height: '88px',
                    borderRadius: 'var(--radius-control)',
                    backgroundColor: 'var(--surface-sunken)',
                    border: '1px solid var(--border-subtle)',
                    overflow: 'hidden',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: 'var(--text-muted)',
                  }}
                >
                  {proj.thumbnailDataUrl ? (
                    <img
                      src={proj.thumbnailDataUrl}
                      alt=""
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    />
                  ) : (
                    modeIcon(proj.mode)
                  )}
                </div>

                <div style={{ minWidth: 0, flex: 1 }}>
                  <div
                    style={{
                      fontWeight: 600,
                      fontSize: '0.875rem',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                    title={proj.name}
                  >
                    {proj.name}
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      marginTop: '4px',
                      fontSize: '0.75rem',
                      color: 'var(--text-muted)',
                    }}
                  >
                    <span>{modeLabel}</span>
                    <span>&bull;</span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                      <Clock size={12} strokeWidth={1.75} aria-hidden="true" />
                      {formatRelativeTime(proj.updatedAt)}
                    </span>
                  </div>
                </div>

                <Button
                  variant="secondary"
                  size="sm"
                  data-testid={`home-open-project-${proj.id}`}
                  onClick={() => void handleOpen(proj)}
                >
                  Open
                </Button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
