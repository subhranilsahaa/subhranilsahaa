import { describe, expect, it } from 'vitest';
import { COMMAND_REGISTRY, type Command, type CommandId } from '../../src/api/commands';
import { createRealApiRuntime } from '../../src/api/realRuntime';

function makeDummyFile(name: string, type: string, content = 'test-media-bytes'): File {
  return new File([content], name, { type });
}

describe('Real Engine Command Contract', () => {
  it('executes every command in COMMAND_REGISTRY with defined Result and valid undo/redo for mutations', async () => {
    const rt = createRealApiRuntime();

    // Verify disabled reasons when project is empty
    const emptyUndo = rt.can('undo');
    expect(emptyUndo.enabled).toBe(false);
    expect(emptyUndo.reason).toBe('Nothing to undo');

    const emptySplit = rt.can('splitAtPlayhead');
    expect(emptySplit.enabled).toBe(false);
    expect(emptySplit.reason).toBe('No clip selected');

    // Seed real media files (photo, video, audio)
    const photoFile = makeDummyFile('photo.png', 'image/png', 'png-bytes');
    const videoFile = makeDummyFile('clip.mp4', 'video/mp4', 'mp4-bytes');
    const audioFile = makeDummyFile('sound.wav', 'audio/wav', 'wav-bytes');

    const impRes = await rt.dispatch({
      id: 'importFiles',
      args: { files: [photoFile, videoFile, audioFile] },
    });
    expect(impRes.ok).toBe(true);

    const items = rt.getMediaLibrary().items;
    const photoItem = items.find((m) => m.kind === 'photo')!;
    const videoItem = items.find((m) => m.kind === 'video')!;
    const audioItem = items.find((m) => m.kind === 'audio')!;
    expect(photoItem).toBeDefined();
    expect(videoItem).toBeDefined();
    expect(audioItem).toBeDefined();

    // Save baseline project so openProject / deleteProject have targets
    const saveSeed = await rt.dispatch({ id: 'saveProject' });
    expect(saveSeed.ok).toBe(true);
    const savedId = rt.getSavedProjects()[0]!.id;

    // Add video & audio clips so timeline operations have valid targets
    const addVid = await rt.dispatch({
      id: 'addClipToTimeline',
      args: { mediaId: videoItem.id, startSec: 0 },
    });
    expect(addVid.ok).toBe(true);
    const videoClipId = Object.keys(rt.getProject().clipsById)[0]!;

    await rt.dispatch({ id: 'selectItems', args: { ids: [videoClipId], itemType: 'clip' } });

    const executed = new Set<CommandId>();

    async function runAndVerify(cmd: Command) {
      executed.add(cmd.id);
      const meta = COMMAND_REGISTRY[cmd.id];
      const beforeProject = structuredClone(rt.getProject());
      const res = await rt.dispatch(cmd);
      expect(res).toBeDefined();
      expect(typeof res.ok).toBe('boolean');

      if (meta.undoable && res.ok) {
        expect(rt.getHistory().canUndo).toBe(true);
        const afterProject = structuredClone(rt.getProject());
        const undoRes = await rt.dispatch({ id: 'undo' });
        expect(undoRes.ok).toBe(true);
        expect(rt.getProject().clipsById).toEqual(beforeProject.clipsById);
        expect(rt.getProject().tracksById).toEqual(beforeProject.tracksById);
        expect(rt.getProject().name).toEqual(beforeProject.name);
        expect(rt.getProject().overlaysById).toEqual(beforeProject.overlaysById);
        expect(rt.getProject().photoConfigsByMediaId).toEqual(beforeProject.photoConfigsByMediaId);

        const redoRes = await rt.dispatch({ id: 'redo' });
        expect(redoRes.ok).toBe(true);
        expect(rt.getProject().clipsById).toEqual(afterProject.clipsById);
        expect(rt.getProject().tracksById).toEqual(afterProject.tracksById);
        expect(rt.getProject().name).toEqual(afterProject.name);
      }
      return res;
    }

    // Exercise every command systematically
    await runAndVerify({ id: 'setMediaSearch', args: { query: 'photo' } });
    await runAndVerify({ id: 'setMediaSearch', args: { query: '' } });
    await runAndVerify({ id: 'setMediaFilter', args: { filter: 'all' } });
    await runAndVerify({ id: 'setMediaSort', args: { sortBy: 'name', direction: 'asc' } });

    await runAndVerify({ id: 'renameProject', args: { name: 'Contract Test Project' } });
    await runAndVerify({ id: 'setActivePhotoMedia', args: { mediaId: photoItem.id } });
    await runAndVerify({ id: 'addTrack', args: { kind: 'video', name: 'Video 2' } });
    const addedTrackId = rt.getProject().trackOrder.find((id) => id !== 'track-v1' && id !== 'track-a1')!;
    await runAndVerify({ id: 'setTrackHeight', args: { trackId: addedTrackId, height: 72 } });
    await runAndVerify({ id: 'renameTrack', args: { trackId: addedTrackId, name: 'Renamed V2' } });
    await runAndVerify({ id: 'reorderTrack', args: { trackId: addedTrackId, direction: 'up' } });
    await runAndVerify({ id: 'setTrackFlag', args: { trackId: addedTrackId, flag: 'muted', value: true } });
    await runAndVerify({ id: 'removeTrack', args: { trackId: addedTrackId } });

    await runAndVerify({ id: 'setTimelineZoom', args: { pixelsPerSecond: 90 } });
    await runAndVerify({ id: 'addClipToTimeline', args: { mediaId: audioItem.id, startSec: 0 } });
    await runAndVerify({ id: 'moveClip', args: { clipId: videoClipId, startSec: 1.0 } });
    await runAndVerify({ id: 'trimClip', args: { clipId: videoClipId, edge: 'out', deltaSec: -1.0 } });
    await runAndVerify({ id: 'setPlayhead', args: { timeSec: 2.0 } });
    await runAndVerify({ id: 'splitAtPlayhead', args: { clipId: videoClipId } });
    await runAndVerify({ id: 'duplicateSelection' });
    await runAndVerify({ id: 'detachAudioFromClip', args: { clipId: videoClipId } });
    await runAndVerify({ id: 'addMarker', args: { timeSec: 1.5, label: 'Cue' } });
    const addedMarkerId = rt.getProject().markers[0]!.id;
    await runAndVerify({ id: 'updateMarker', args: { markerId: addedMarkerId, timeSec: 2.0, label: 'Renamed Cue' } });
    await runAndVerify({ id: 'removeMarker', args: { markerId: addedMarkerId } });

    await runAndVerify({ id: 'setClipProperty', args: { clipId: videoClipId, property: 'volume', value: 0.75 } });
    await runAndVerify({ id: 'setTransition', args: { clipId: videoClipId, edge: 'in', type: 'fade', durationSec: 0.5 } });

    await runAndVerify({ id: 'setAdjustment', args: { targetId: videoClipId, key: 'contrast', value: 25 } });
    await runAndVerify({ id: 'applyPreset', args: { targetId: videoClipId, presetId: 'vivid', intensity: 80 } });
    await runAndVerify({ id: 'setCrop', args: { targetId: videoClipId, crop: { x: 0.1, y: 0.1, width: 0.8, height: 0.8 }, aspectRatio: '16:9' } });
    await runAndVerify({ id: 'rotateClip', args: { targetId: videoClipId, degrees: 90 } });
    await runAndVerify({ id: 'setRotation', args: { targetId: videoClipId, degrees: 15 } });
    await runAndVerify({ id: 'flipClip', args: { targetId: videoClipId, axis: 'horizontal' } });
    await runAndVerify({ id: 'resizeMedia', args: { targetId: videoClipId, width: 1280, height: 720 } });
    await runAndVerify({ id: 'resetAdjustments', args: { targetId: videoClipId, section: 'all' } });

    await runAndVerify({ id: 'addTextOverlay', args: { text: 'Hello Contract' } });
    const ovId = Object.keys(rt.getProject().overlaysById)[0]!;
    await runAndVerify({ id: 'updateOverlay', args: { overlayId: ovId, patch: { x: 0.4, scale: 1.2 } } });
    await runAndVerify({ id: 'duplicateOverlay', args: { overlayId: ovId } });
    await runAndVerify({ id: 'removeOverlay', args: { overlayId: ovId } });
    await runAndVerify({ id: 'addImageOverlay', args: { mediaId: photoItem.id } });
    const imgOvId = Object.keys(rt.getProject().overlaysById)[0]!;
    await runAndVerify({ id: 'selectItems', args: { ids: [imgOvId], itemType: 'overlay' } });
    await runAndVerify({ id: 'deleteSelection' });

    await runAndVerify({ id: 'stepFrame', args: { frames: 2 } });
    await runAndVerify({ id: 'play' });
    await runAndVerify({ id: 'setSpeed', args: { rate: 1.5 } });
    await runAndVerify({ id: 'pause' });
    await runAndVerify({ id: 'togglePlayPause' });
    await runAndVerify({ id: 'pause' });
    await runAndVerify({ id: 'setInPoint', args: { timeSec: 0.5 } });
    await runAndVerify({ id: 'setOutPoint', args: { timeSec: 4.5 } });
    await runAndVerify({ id: 'clearInOut' });
    await runAndVerify({ id: 'beginScrub', args: { timeSec: 1.0 } });
    await runAndVerify({ id: 'scrubTo', args: { timeSec: 1.5 } });
    await runAndVerify({ id: 'endScrub' });

    await runAndVerify({ id: 'setStageZoom', args: { zoom: '100%' } });
    await runAndVerify({ id: 'setStagePan', args: { x: 10, y: -5 } });
    await runAndVerify({ id: 'setCompareMode', args: { mode: 'split', splitPosition: 0.4 } });
    await runAndVerify({ id: 'setGuides', args: { safeArea: true, ruleOfThirds: true } });
    await runAndVerify({ id: 'retryPreview' });

    await runAndVerify({ id: 'setPreviewQuality', args: { quality: 'draft' } });
    await runAndVerify({ id: 'setTierOverride', args: { tier: 'B' } });
    await runAndVerify({ id: 'setTheme', args: { theme: 'light' } });
    await runAndVerify({ id: 'setSnapping', args: { enabled: false } });
    await runAndVerify({ id: 'setRippleMode', args: { enabled: true } });
    await runAndVerify({ id: 'updateSettings', args: { patch: { loopPlayback: true, followPlayhead: false } } });
    const firstNoticeId = rt.getCapabilities().notes[0]?.id ?? 'single-thread-ffmpeg';
    await runAndVerify({ id: 'dismissCapabilityNotice', args: { noticeId: firstNoticeId } });

    await runAndVerify({ id: 'setEditorMode', args: { mode: 'photo' } });
    await runAndVerify({ id: 'setExportConfig', args: { config: { format: 'png', filename: 'contract-photo' } } });
    const photoExp = await runAndVerify({ id: 'startExport', args: { config: { format: 'png' } } });
    expect(photoExp.ok).toBe(true);
    await runAndVerify({ id: 'openExportHistoryItem' });
    await runAndVerify({ id: 'deleteExportHistoryItem' });
    await runAndVerify({ id: 'clearExportResult' });

    // Trigger cancel/retry/extractAudio/relink/cache/project lifecycle commands cleanly
    await runAndVerify({ id: 'cancelExport' });
    await runAndVerify({ id: 'retryExport', args: { lowerResolution: true } });
    await runAndVerify({ id: 'extractAudio', args: { mediaId: videoItem.id, format: 'wav' } });
    await runAndVerify({ id: 'clearDerivedCache' });
    await runAndVerify({ id: 'clearSelection' });
    await runAndVerify({ id: 'removeMedia', args: { mediaId: audioItem.id, removeLinkedClips: true } });
    await runAndVerify({ id: 'relinkMedia', args: { file: audioFile } });
    await runAndVerify({ id: 'saveProject' });
    await runAndVerify({ id: 'duplicateProject', args: { projectId: savedId } });
    await runAndVerify({ id: 'openProject', args: { projectId: savedId } });
    await runAndVerify({ id: 'deleteProject', args: { projectId: savedId } });
    await runAndVerify({ id: 'newProject', args: { mode: 'video' } });
    await runAndVerify({ id: 'clearAllLocalData' });

    // Ensure undo & redo themselves were executed directly too
    await runAndVerify({ id: 'importFiles', args: { files: [photoFile] } });
    await runAndVerify({ id: 'renameProject', args: { name: 'Before Undo' } });
    executed.add('undo');
    const u = await rt.dispatch({ id: 'undo' });
    expect(u.ok).toBe(true);
    executed.add('redo');
    const r = await rt.dispatch({ id: 'redo' });
    expect(r.ok).toBe(true);

    // Assert 100% of COMMAND_REGISTRY commands were executed in this test
    const allIds = Object.keys(COMMAND_REGISTRY) as CommandId[];
    const missing = allIds.filter((id) => !executed.has(id));
    expect(missing).toEqual([]);

    rt.dispose();
  });
});
