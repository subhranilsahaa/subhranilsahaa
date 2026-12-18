import React, { useState } from 'react';
import {
  dispatch,
  FILTER_PRESETS_INFO,
  formatTimecode,
  getClipDurationSec,
  timeToPixels,
  useMediaLibrary,
  useProject,
  useSelection,
  useSettings,
  type AdjustmentKey,
} from '@api';
import { CmdButton } from './CmdButton';
import { boxStyle, inputStyle, rowStyle, touchTargetStyle } from './styles';

export function TimelineAndEditPanel({
  onLog,
}: {
  onLog: (msg: string) => void;
}): React.ReactElement {
  const project = useProject();
  const selection = useSelection();
  const media = useMediaLibrary();
  const settings = useSettings();

  const [adjKey, setAdjKey] = useState<AdjustmentKey>('brightness');
  const [adjVal, setAdjVal] = useState(0);
  const [moveStartSec, setMoveStartSec] = useState(0.5);
  const [overlayText, setOverlayText] = useState('Sample Title');
  const [clipVol, setClipVol] = useState(1);

  const selectedClipId =
    selection.itemType === 'clip'
      ? selection.primaryId ?? Object.keys(project.clipsById)[0]
      : Object.keys(project.clipsById)[0];
  const selectedClip = selectedClipId ? project.clipsById[selectedClipId] : undefined;
  const firstTrackId = project.trackOrder[0];
  const firstTrack = firstTrackId ? project.tracksById[firstTrackId] : undefined;
  const firstOverlayId =
    selection.itemType === 'overlay'
      ? selection.primaryId ?? Object.keys(project.overlaysById)[0]
      : Object.keys(project.overlaysById)[0];

  return (
    <div>
      <section data-testid="view-timeline" style={boxStyle}>
        <h2>Timeline ({project.trackOrder.length} tracks, {Object.keys(project.clipsById).length} clips)</h2>
        <div style={rowStyle}>
          <CmdButton id="addTrack" args={{ kind: 'video' }} label="Add Video Track" onResult={onLog} />
          <CmdButton id="removeTrack" args={{ trackId: firstTrackId }} onResult={onLog} />
          <CmdButton id="renameTrack" args={{ trackId: firstTrackId ?? 'track-v1', name: 'Main Video' }} onResult={onLog} />
          <CmdButton id="reorderTrack" args={{ trackId: firstTrackId ?? 'track-v1', direction: 'up' }} onResult={onLog} />
          <CmdButton
            id="setTrackFlag"
            args={{ trackId: firstTrackId, flag: 'muted', value: !firstTrack?.muted }}
            label={firstTrack?.muted ? 'Unmute Track 1' : 'Mute Track 1'}
            onResult={onLog}
          />
          <label>
            Track Height:
            <input
              type="number"
              data-testid="cmd-setTrackHeight"
              min={44}
              max={160}
              value={firstTrack?.height ?? 64}
              style={inputStyle}
              onChange={(e) =>
                void dispatch({
                  id: 'setTrackHeight',
                  args: { trackId: firstTrackId, height: Number(e.target.value) },
                })
              }
            />
          </label>
          <label>
            Zoom (px/s):
            <input
              type="range"
              data-testid="cmd-setTimelineZoom"
              min={15}
              max={240}
              value={settings.timelinePixelsPerSecond}
              style={inputStyle}
              onChange={(e) =>
                void dispatch({
                  id: 'setTimelineZoom',
                  args: { pixelsPerSecond: Number(e.target.value) },
                })
              }
            />
          </label>
        </div>

        <div style={rowStyle}>
          <CmdButton
            id="addClipToTimeline"
            args={{ mediaId: media.items.find((m) => m.status === 'ready')?.id }}
            onResult={onLog}
          />
          <CmdButton
            id="addMusicToTimeline"
            args={{ mediaId: media.items.find((m) => m.kind === 'audio' && m.status === 'ready')?.id }}
            onResult={onLog}
          />
          <input
            type="number"
            step="0.25"
            aria-label="Move clip start seconds"
            value={moveStartSec}
            onChange={(e) => setMoveStartSec(Number(e.target.value))}
            style={inputStyle}
          />
          <CmdButton
            id="moveClip"
            args={{ clipId: selectedClipId, startSec: moveStartSec }}
            onResult={onLog}
          />
          <CmdButton
            id="trimClip"
            args={{ clipId: selectedClipId, edge: 'out', deltaSec: -0.25 }}
            label="Trim Out -0.25s"
            onResult={onLog}
          />
          <CmdButton id="splitAtPlayhead" args={{ clipId: selectedClipId }} onResult={onLog} />
          <CmdButton id="duplicateSelection" args={{}} onResult={onLog} />
          <CmdButton id="deleteSelection" args={{}} onResult={onLog} />
          <CmdButton id="detachAudioFromClip" args={{ clipId: selectedClipId }} onResult={onLog} />
          <CmdButton id="addMarker" args={{ label: 'Marker' }} onResult={onLog} />
          <CmdButton id="updateMarker" args={{ markerId: project.markers[0]?.id ?? 'm1', label: 'Updated Marker' }} onResult={onLog} />
          <CmdButton id="removeMarker" args={{ markerId: project.markers[0]?.id ?? 'm1' }} onResult={onLog} />
        </div>

        <div style={rowStyle}>
          <CmdButton
            id="selectItems"
            args={{
              ids: selectedClipId ? [selectedClipId] : [],
              itemType: selectedClipId ? 'clip' : 'none',
            }}
            label="Select First Clip"
            onResult={onLog}
          />
          <CmdButton id="clearSelection" args={{}} onResult={onLog} />
        </div>

        <div style={{ overflowX: 'auto', border: '1px solid #999', padding: '6px' }}>
          {project.trackOrder.map((tid) => {
            const tr = project.tracksById[tid];
            if (!tr) return null;
            return (
              <div
                key={tid}
                data-testid={`track-${tid}`}
                style={{
                  minHeight: `${tr.height}px`,
                  borderBottom: '1px solid #ddd',
                  padding: '4px',
                  opacity: tr.visible ? 1 : 0.45,
                }}
              >
                <div style={{ fontSize: '12px', marginBottom: '4px' }}>
                  <strong>{tr.name}</strong> ({tr.kind}) | visible:{String(tr.visible)} muted:
                  {String(tr.muted)} locked:{String(tr.locked)}
                </div>
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  {tr.clipIds.map((cid) => {
                    const c = project.clipsById[cid];
                    if (!c) return null;
                    const dur = getClipDurationSec(c);
                    const px = Math.round(timeToPixels(dur, settings.timelinePixelsPerSecond));
                    const isSel = selection.selectedIds.includes(cid);
                    return (
                      <button
                        key={cid}
                        type="button"
                        data-testid={`clip-${cid}`}
                        style={{
                          ...touchTargetStyle,
                          minWidth: `${Math.max(88, Math.min(260, px))}px`,
                          border: isSel ? '2px solid #2563eb' : '1px solid #666',
                        }}
                        onClick={() =>
                          void dispatch({
                            id: 'selectItems',
                            args: { ids: [cid], itemType: 'clip' },
                          })
                        }
                      >
                        {c.name} ({formatTimecode(c.startSec, project.fps)} / {dur.toFixed(1)}s)
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section data-testid="view-adjustments" style={boxStyle}>
        <h2>Adjustments, Transform &amp; Overlays</h2>
        <div style={rowStyle}>
          <label>
            Adjustment:
            <select
              value={adjKey}
              style={inputStyle}
              onChange={(e) => setAdjKey(e.target.value as AdjustmentKey)}
            >
              <option value="exposure">Exposure</option>
              <option value="brightness">Brightness</option>
              <option value="contrast">Contrast</option>
              <option value="highlights">Highlights</option>
              <option value="shadows">Shadows</option>
              <option value="saturation">Saturation</option>
              <option value="blur">Blur</option>
              <option value="sharpen">Sharpen</option>
            </select>
          </label>
          <input
            type="range"
            data-testid="cmd-setAdjustment"
            min={adjKey === 'blur' ? 0 : -100}
            max={adjKey === 'blur' ? 40 : 100}
            value={adjVal}
            style={inputStyle}
            onChange={(e) => {
              const v = Number(e.target.value);
              setAdjVal(v);
              void dispatch({ id: 'setAdjustment', args: { key: adjKey, value: v } });
            }}
          />
          <span>{adjVal}</span>
          <label>
            Preset:
            <select
              data-testid="cmd-applyPreset"
              style={inputStyle}
              onChange={(e) =>
                void dispatch({ id: 'applyPreset', args: { presetId: e.target.value } })
              }
            >
              {FILTER_PRESETS_INFO.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <CmdButton id="resetAdjustments" args={{ section: 'all' }} onResult={onLog} />
        </div>

        <div style={rowStyle}>
          <CmdButton
            id="setCrop"
            args={{ crop: { x: 0.1, y: 0.1, width: 0.8, height: 0.8 }, aspectRatio: '16:9' }}
            label="Apply 16:9 Crop"
            onResult={onLog}
          />
          <CmdButton id="rotateClip" args={{ degrees: 90 }} label="Rotate +90°" onResult={onLog} />
          <CmdButton id="setRotation" args={{ degrees: 15 }} label="Tilt 15°" onResult={onLog} />
          <CmdButton id="flipClip" args={{ axis: 'horizontal' }} label="Flip H" onResult={onLog} />
          <CmdButton
            id="resizeMedia"
            args={{ width: 1280, height: 720 }}
            label="Resize 1280x720"
            onResult={onLog}
          />
          <CmdButton
            id="setTransition"
            args={{ clipId: selectedClipId, edge: 'in', type: 'fade', durationSec: 0.5 }}
            label="Fade In 0.5s"
            onResult={onLog}
          />
        </div>

        <div style={rowStyle}>
          <label>
            Clip Volume:
            <input
              type="number"
              step="0.1"
              min="0"
              max="2"
              value={selectedClip?.volume ?? clipVol}
              style={inputStyle}
              onChange={(e) => setClipVol(Number(e.target.value))}
            />
          </label>
          <CmdButton
            id="setClipProperty"
            args={{ clipId: selectedClipId, property: 'volume', value: clipVol }}
            label="Apply Clip Volume"
            onResult={onLog}
          />
        </div>

        <div data-testid="view-overlays" style={rowStyle}>
          <input
            type="text"
            value={overlayText}
            aria-label="Overlay text"
            onChange={(e) => setOverlayText(e.target.value)}
            style={inputStyle}
          />
          <CmdButton id="addTextOverlay" args={{ text: overlayText }} onResult={onLog} />
          <CmdButton
            id="addImageOverlay"
            args={{ mediaId: media.items.find((m) => m.kind === 'photo')?.id }}
            onResult={onLog}
          />
          <CmdButton
            id="updateOverlay"
            args={{ overlayId: firstOverlayId, patch: { x: 0.45, y: 0.45, scale: 1.1 } }}
            label="Nudge Overlay"
            onResult={onLog}
          />
          <CmdButton id="duplicateOverlay" args={{ overlayId: firstOverlayId }} onResult={onLog} />
          <CmdButton id="removeOverlay" args={{ overlayId: firstOverlayId }} onResult={onLog} />
        </div>
      </section>
    </div>
  );
}
