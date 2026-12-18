# Frame Media Editor — UI Contract (`@api`)

## 1. Overview

The UI layer (`src/ui/` or `src/ui-placeholder/`) interacts exclusively with `@api` (`src/api/`).
`<ApiProvider>` mounts at the app root and dynamically chooses either the `?fixture=` in-memory mock
or the headless media engine without exposing Workers, FFmpeg, Dexie, WebCodecs, AudioContext, or Blob URLs.
Every user action is dispatched as a typed command through `dispatch(command)` and checked upfront with `can()`.
All project mutations automatically flow through the centralized undo/redo stack inside the engine.
State hooks are strictly split into low-frequency slices (`useProject`, `useMediaLibrary`, `useExport`, etc.)
and isolated high-frequency hooks (`usePlayhead`, `useScrubState`) plus non-React `subscribe*` callbacks.
Preview rendering is owned by the engine via `attachPreview(containerEl, { mode })`.
Pure layout-independent timeline and stage coordinate helpers are provided directly by `@api`.
Never bypass `@api` or import anything from `src/engine/` or `src/app/`.

## 2. Quick Start

```tsx
import React, { useEffect, useRef } from 'react';
import { attachPreview, can, dispatch, usePlayhead, useProject } from '@api';

export default function EditorUI() {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const project = useProject();
  const playhead = usePlayhead();
  const playStatus = can("play");

  useEffect(() => {
    if (!stageRef.current) return;
    return attachPreview(stageRef.current, { mode: project.mode });
  }, [project.mode]);

  return (
    <div>
      <div ref={stageRef} style={{ width: "100%", height: 360 }} />
      <button disabled={!playStatus.enabled} title={playStatus.reason}
        onClick={() => void dispatch({ id: playhead.isPlaying ? "pause" : "play" })}>
        {playhead.isPlaying ? "Pause" : "Play"} ({playhead.currentTimeSec.toFixed(2)}s)
      </button>
    </div>
  );
}
```

## 3. Commands (`dispatch` & `can`)

| id | args | effect | undo label | can() reasons | default shortcut |
| --- | --- | --- | --- | --- | --- |
| `importFiles` | `{ files: File[] }` | Imports local files, computes checksums, probes codecs, and builds background proxies. | Not undoable | Always enabled | Mod+I |
| `removeMedia` | `{ mediaId?: string; removeLinkedClips?: boolean }` | Deletes a media item from the local library (and optionally linked clips). | Remove media & clips | No media item selected | — |
| `relinkMedia` | `{ mediaId?: string; file: File }` | Matches a local file against missing media checksum and restores playback. | Not undoable | No missing media item to relink | — |
| `setMediaSearch` | `{ query: string }` | Filters library items by filename query. | Not undoable | Always enabled | — |
| `setMediaFilter` | `{ filter: 'all' \| 'photo' \| 'video' \| 'audio' }` | Filters media library by photo, video, audio, or all. | Not undoable | Always enabled | — |
| `setMediaSort` | `{ sortBy: 'name' \| 'dateImported' \| 'duration'; direction?: 'asc' \| 'desc' }` | Sorts media library by name, import date, or duration. | Not undoable | Always enabled | — |
| `clearDerivedCache` | `Record<string, never>` | Clears derived proxies, thumbnails, and waveforms without deleting original media. | Not undoable | Always enabled | — |
| `newProject` | `{ name?: string; mode?: EditorMode; width?: number; height?: number; fps?: number }` | Creates a fresh empty project and resets history. | Not undoable | Always enabled | — |
| `openProject` | `{ projectId?: string }` | Loads a saved project from IndexedDB and flags any missing local media. | Not undoable | No saved projects found | — |
| `saveProject` | `Record<string, never>` | Persists normalized project state and media checksums to IndexedDB. | Not undoable | Always enabled | Mod+S |
| `renameProject` | `{ name: string }` | Updates the project title. | Rename project | Project name cannot be empty | — |
| `addMusicToTimeline` | `{ mediaId?: string; startSec?: number; fitToVideo?: boolean; volume?: number }` | Places an imported audio file on a dedicated Music track (default at 0s), trims it to the video length with a fade-out, and sets a background volume. | Add music | Import a ready audio file first | — |
| `setProjectAspect` | `{ aspect: ProjectAspect }` | Sets the project canvas aspect ratio (`auto` follows the first clip); clips with a different ratio are letterboxed. | Change aspect ratio | Video mode only | — |
| `duplicateProject` | `{ projectId?: string }` | Creates a copy of a locally saved project in IndexedDB. | Not undoable | No saved projects found | — |
| `deleteProject` | `{ projectId?: string }` | Deletes a project record from local IndexedDB storage. | Not undoable | No saved projects found | — |
| `setEditorMode` | `{ mode: EditorMode }` | Switches between Photo, Video, and Audio workspaces while keeping edits intact. | Not undoable | Always enabled | — |
| `setActivePhotoMedia` | `{ mediaId?: string }` | Selects an imported photo as the active image on the Photo stage. | Not undoable | No photos in media library | — |
| `addTrack` | `{ kind: TrackKind; name?: string }` | Adds a video, audio, or overlay track to the timeline. | Add track | Always enabled | — |
| `removeTrack` | `{ trackId?: string }` | Removes a track and its clips from the timeline. | Remove track | At least one track is required | — |
| `renameTrack` | `{ trackId: string; name: string }` | Updates the display name of a timeline track. | Rename track | No track available | — |
| `reorderTrack` | `{ trackId: string; direction: 'up' \| 'down' }` | Moves a track earlier or later in stacking order. | Reorder track | No track available | — |
| `setTrackFlag` | `{ trackId?: string; flag: 'visible' \| 'muted' \| 'locked' \| 'solo'; value: boolean }` | Toggles track visible, muted, locked, or solo state. | Toggle track flag | No track available | — |
| `setTrackHeight` | `{ trackId?: string; height: number }` | Changes vertical lane height in pixels. | Not undoable | No track available | — |
| `addClipToTimeline` | `{ mediaId?: string; trackId?: string; startSec?: number }` | Places a ready media item onto a compatible unlocked track. | Add clip to timeline | Import ready media before adding to timeline | — |
| `moveClip` | `{ clipId?: string; trackId?: string; startSec: number; ignoreSnap?: boolean; coalesce?: boolean }` | Moves a clip across time or tracks with optional snapping and overlap checks. | Move clip | No clip selected / Track is locked | — |
| `trimClip` | `{ clipId?: string; edge: 'in' \| 'out'; deltaSec?: number; newTimeSec?: number; coalesce?: boolean }` | Adjusts clip in or out trim bounds. | Trim clip | No clip selected / Track is locked | — |
| `splitAtPlayhead` | `{ clipId?: string }` | Splits the selected clip into two clips at the current playhead timestamp. | Split clip | No clip selected / Move playhead inside the selected clip to split | S |
| `duplicateSelection` | `{ startSec?: number }` | Appends a copy of the selected clip on its track. | Duplicate clip | No item selected | Mod+D |
| `deleteSelection` | `Record<string, never>` | Deletes currently selected clips or overlays. | Delete clip | No item selected | Delete |
| `detachAudioFromClip` | `{ clipId?: string }` | Creates a linked audio clip on an audio track and mutes the video clip. | Detach audio from video | No clip selected / Audio detachment requires a video clip | — |
| `selectItems` | `{ ids: string[]; itemType: SelectionType; mode?: 'replace' \| 'toggle' \| 'add' }` | Updates active selection IDs and item type. | Not undoable | Always enabled | — |
| `clearSelection` | `Record<string, never>` | Clears current selection. | Not undoable | Always enabled | Escape |
| `setTimelineZoom` | `{ pixelsPerSecond: number }` | Sets timeline zoom in pixels per second. | Not undoable | Always enabled | Mod+Wheel |
| `addMarker` | `{ timeSec?: number; label?: string }` | Places a snap marker at the playhead or given time. | Add marker | Always enabled | M |
| `updateMarker` | `{ markerId: string; timeSec?: number; label?: string; coalesce?: boolean }` | Moves or renames an existing timeline marker. | Update marker | Marker not found | — |
| `removeMarker` | `{ markerId: string }` | Deletes a marker from the timeline. | Remove marker | Marker not found | — |
| `clearInOut` | `Record<string, never>` | Clears the project in-point and out-point range. | Clear in/out range | Always enabled | — |
| `setClipProperty` | `{ clipId?: string; property: 'volume' \| 'muted' \| 'speed' \| 'fadeInSec' \| 'fadeOutSec' \| 'opacity' \| 'name'; value: number \| boolean \| string; coalesce?: boolean; }` | Updates clip volume, muted, speed, fadeInSec, fadeOutSec, opacity, or name. | Set clip property | No clip selected / Track is locked | — |
| `setAdjustment` | `{ targetId?: string; key: AdjustmentKey; value: number; coalesce?: boolean }` | Sets exposure, brightness, contrast, highlights, shadows, saturation, blur, or sharpen. | Adjust parameter | Select a photo or timeline clip first | — |
| `resetAdjustments` | `{ targetId?: string; section?: 'light' \| 'color' \| 'detail' \| 'transform' \| 'all' }` | Restores one section or all adjustments/transforms back to defaults. | Reset adjustments | Select a photo or timeline clip first | — |
| `applyPreset` | `{ targetId?: string; presetId: string; intensity?: number; coalesce?: boolean }` | Applies a named color filter preset. | Apply preset | Select a photo or timeline clip first | — |
| `setCrop` | `{ targetId?: string; crop: CropRect \| null; aspectRatio?: CropAspectRatio; commit?: boolean }` | Sets normalized crop rectangle and optional aspect ratio lock. | Crop media | Select a photo or timeline clip first | — |
| `rotateClip` | `{ targetId?: string; degrees: number }` | Rotates the active photo or selected clip by degrees. | Rotate media | Select a photo or timeline clip first | — |
| `setRotation` | `{ targetId?: string; degrees: number; coalesce?: boolean }` | Sets exact rotation angle in degrees (-180..180). | Rotate media | Select a photo or timeline clip first | — |
| `flipClip` | `{ targetId?: string; axis: 'horizontal' \| 'vertical' }` | Mirrors the active photo or selected clip horizontally or vertically. | Flip media | Select a photo or timeline clip first | — |
| `resizeMedia` | `{ targetId?: string; width: number; height: number }` | Sets explicit target resize dimensions. | Resize media | Select a photo or timeline clip first | — |
| `setTransition` | `{ clipId?: string; edge: 'in' \| 'out'; type: TransitionType; durationSec: number }` | Configures clip entry or exit transition. | Set transition | No clip selected | — |
| `addTextOverlay` | `{ text: string; startSec?: number; durationSec?: number; x?: number; y?: number; fontSize?: number; fontFamily?: string \| null; fontWeight?: 'normal' \| 'bold' \| number; textAlign?: 'left' \| 'center' \| 'right'; color?: string; backgroundColor?: string \| null; backgroundOpacity?: number; strokeColor?: string \| null; shadowBlur?: number; }` | Adds a text overlay onto the active photo or timeline. | Add text overlay | Always enabled | — |
| `addImageOverlay` | `{ mediaId?: string; startSec?: number; durationSec?: number; x?: number; y?: number; scale?: number; }` | Places an imported image as a floating overlay. | Add image overlay | Import a photo to add an image overlay | — |
| `updateOverlay` | `{ overlayId?: string; coalesce?: boolean; patch: { x?: number; y?: number; scale?: number; rotationDeg?: number; opacity?: number; text?: string; fontSize?: number; fontFamily?: string \| null; fontWeight?: 'normal' \| 'bold' \| number; textAlign?: 'left' \| 'center' \| 'right'; color?: string; backgroundColor?: string \| null; backgroundOpacity?: number; strokeColor?: string \| null; shadowBlur?: number; startSec?: number; durationSec?: number; }; }` | Moves, scales, rotates, or edits an existing overlay. | Update overlay | No overlay selected | — |
| `duplicateOverlay` | `{ overlayId?: string }` | Duplicates the selected text or image overlay. | Duplicate overlay | No overlay selected | — |
| `removeOverlay` | `{ overlayId?: string }` | Deletes an overlay from the project. | Remove overlay | No overlay selected | — |
| `setPlayhead` | `{ timeSec: number }` | Moves playhead to an exact timestamp. | Not undoable | Always enabled | — |
| `stepFrame` | `{ frames: number }` | Steps playhead forward or backward by N frames. | Not undoable | Always enabled | ArrowLeft / ArrowRight |
| `play` | `Record<string, never>` | Starts real-time preview and Web Audio playback. | Not undoable | Playback is for Video and Audio modes | Space |
| `pause` | `Record<string, never>` | Pauses playback. | Not undoable | Playback is for Video and Audio modes | Space |
| `togglePlayPause` | `Record<string, never>` | Toggles playback state. | Not undoable | Playback is for Video and Audio modes | Space |
| `setSpeed` | `{ rate: number }` | Changes transport shuttle speed (including negative reverse playback). | Not undoable | Always enabled | J / K / L |
| `setInPoint` | `{ timeSec?: number }` | Marks project in-point at playhead. | Set in point | Always enabled | I |
| `setOutPoint` | `{ timeSec?: number }` | Marks project out-point at playhead. | Set out point | Always enabled | O |
| `beginScrub` | `{ timeSec: number }` | Enters throttled scrubbing mode. | Not undoable | Always enabled | — |
| `scrubTo` | `{ timeSec: number }` | Updates scrub target position. | Not undoable | Always enabled | — |
| `endScrub` | `Record<string, never>` | Exits scrubbing mode. | Not undoable | Always enabled | — |
| `setStageZoom` | `{ zoom: number \| 'fit' \| 'fill' \| '50%' \| '100%' }` | Sets preview stage zoom (`fit`, `fill`, `50%`, `100%`, or numeric scale). | Not undoable | Always enabled | — |
| `setStagePan` | `{ x: number; y: number }` | Sets stage pan offset in container pixels. | Not undoable | Always enabled | — |
| `setCompareMode` | `{ mode: CompareMode; splitPosition?: number }` | Switches preview between `off`, `hold` original, and `split` divider. | Not undoable | Always enabled | — |
| `setGuides` | `{ safeArea?: boolean; ruleOfThirds?: boolean }` | Shows or hides safe-area and rule-of-thirds overlays. | Not undoable | Always enabled | — |
| `retryPreview` | `Record<string, never>` | Retries preview decoding/rendering after an error. | Not undoable | Always enabled | — |
| `undo` | `Record<string, never>` | Reverts the latest project mutation. | Not undoable | Nothing to undo | Mod+Z |
| `redo` | `Record<string, never>` | Reapplies the latest undone project mutation. | Not undoable | Nothing to redo | Mod+Shift+Z |
| `setPreviewQuality` | `{ quality: PreviewQuality }` | Selects Auto, Draft, or Full preview sharpness. | Not undoable | Always enabled | — |
| `setTierOverride` | `{ tier: TierOverride }` | Overrides detected device tier (`auto`, `A`, `B`, `C`). | Not undoable | Always enabled | — |
| `setTheme` | `{ theme: ThemeSetting }` | Sets UI theme (`system`, `dark`, `light`). | Not undoable | Always enabled | — |
| `setSnapping` | `{ enabled: boolean }` | Enables or disables timeline edge snapping. | Not undoable | Always enabled | — |
| `setRippleMode` | `{ enabled: boolean }` | Toggles ripple vs overwrite editing mode. | Not undoable | Always enabled | — |
| `updateSettings` | `{ patch: { autosaveEnabled?: boolean; autosaveIntervalSec?: number; reduceMotion?: boolean; defaultExportPreset?: string; language?: string; loopPlayback?: boolean; followPlayhead?: boolean; stageMuted?: boolean; stageVolume?: number; }; }` | Updates loop playback, follow playhead, autosave, reduce motion, or stage audio. | Not undoable | Always enabled | — |
| `clearAllLocalData` | `Record<string, never>` | Erases all locally stored projects, media files, exports, and preferences. | Not undoable | Always enabled | — |
| `dismissCapabilityNotice` | `{ noticeId: string }` | Marks a one-time capability notice as dismissed. | Not undoable | Always enabled | — |
| `setExportConfig` | `{ config: Partial<ExportConfig> }` | Updates export format, dimensions, fps, bitrate, quality, or filename. | Not undoable | Always enabled | — |
| `startExport` | `{ config?: Partial<ExportConfig> }` | Snapshots the project and runs local off-thread export using original media. | Not undoable | An export is already in progress / Open media first | Mod+E |
| `cancelExport` | `Record<string, never>` | Cancels the active export job and terminates encoder workers. | Not undoable | No active export to cancel | — |
| `retryExport` | `{ lowerResolution?: boolean }` | Retries the last failed/cancelled export (optionally at lower resolution). | Not undoable | No failed or cancelled export to retry | — |
| `clearExportResult` | `Record<string, never>` | Dismisses the active export job panel. | Not undoable | Always enabled | — |
| `openExportHistoryItem` | `{ jobId?: string }` | Loads a previous export result into the inline export preview. | Not undoable | Export history is empty | — |
| `deleteExportHistoryItem` | `{ jobId?: string }` | Deletes a finished export record from local history. | Not undoable | Export history is empty | — |
| `extractAudio` | `{ mediaId?: string; format: 'wav' \| 'mp3' \| 'aac' \| 'ogg'; bitrateKbps?: number }` | Extracts the audio track of a video via FFmpeg and adds it to the media library. | Not undoable | Import a video file to extract audio | — |

## 4. Hooks & Subscriptions

| name | returns | update frequency | example |
| --- | --- | --- | --- |
| `useProject` | `Project` | Low-frequency | `const project = useProject(); return <span>{project.name} ({project.trackOrder.length} tracks)</` |
| `useSelection` | `SelectionState` | Low-frequency | `const { primaryId, itemType } = useSelection();` |
| `useMediaLibrary` | `MediaLibraryState` | Low-frequency | `const { filteredItems, totalStorageBytes, missingMediaIds } = useMediaLibrary();` |
| `useHistory` | `HistoryState` | Low-frequency | `const { canUndo, undoLabel } = useHistory();` |
| `useCapabilities` | `CapabilitiesSnapshot` | Low-frequency | `const { effectiveTier, singleThreadedFfmpeg, notes } = useCapabilities();` |
| `useSettings` | `SettingsState` | Low-frequency | `const { previewQuality, snapping, resolvedTheme } = useSettings();` |
| `useProcessing` | `ProcessingState` | Low-frequency | `const { activeJobs, memoryWarning, qualitySteppedDown } = useProcessing();` |
| `useExport` | `ExportState` | Low-frequency | `const { config, limitations, job, resultFile, history } = useExport();` |
| `useToolsForMode` | `ToolDescriptor[]` | Low-frequency | `const tools = useToolsForMode('video');` |
| `useCanCommand` | `CanResult` | Low-frequency | `const splitStatus = useCanCommand('splitAtPlayhead');` |
| `usePreviewStatus` | `PreviewStatusState` | Low-frequency | `const { status, unsupportedReason, p95FrameTimeMs } = usePreviewStatus();` |
| `useStageGeometry` | `StageGeometry` | Low-frequency | `const geometry = useStageGeometry();` |
| `useSavedProjects` | `SavedProjectSummary[]` | Low-frequency | `const savedProjects = useSavedProjects();` |
| `useLastError` | `{ code: string; message: string; } \| null` | Low-frequency | `const lastError = useLastError();` |
| `useActiveFixture` | `FixtureScenarioName \| null` | Low-frequency | `const fixture = useActiveFixture();` |
| `usePlayhead` | `PlayheadState` | High-frequency (per frame) | `const { currentTimeSec, isPlaying } = usePlayhead();` |
| `useScrubState` | `ScrubState` | High-frequency (per frame) | `const { isScrubbing, scrubTimeSec } = useScrubState();` |
| `subscribePlayhead` | `() => void` | Per-frame callback (no React re-render) | `return subscribePlayhead(({ currentTimeSec }) => { lineEl.style.transform = `translateX(${timeTo` |
| `subscribeScrub` | `() => void` | Per-frame callback (no React re-render) | `return subscribeScrub(({ isScrubbing, scrubTimeSec }) => { ... });` |
| `subscribeStageGeometry` | `() => void` | Per-frame callback (no React re-render) | `return subscribeStageGeometry((geom) => { ... });` |
| `getPlayheadSnapshot` | `PlayheadState` | Synchronous snapshot read | `const t = getPlayheadSnapshot().currentTimeSec;` |
| `getScrubSnapshot` | `ScrubState` | Synchronous snapshot read | `const scrub = getScrubSnapshot();` |
| `getStageGeometrySnapshot` | `StageGeometry` | Synchronous snapshot read | `const geom = getStageGeometrySnapshot();` |

## 5. Types

- **`EditorMode`** (type): Active workspace mode of the editor.
  - `'photo' | 'video' | 'audio'`
- **`MediaKind`** (type): Classification of an imported media asset.
  - `'photo' | 'video' | 'audio' | 'unsupported'`
- **`MediaStatus`** (type): Processing lifecycle status of a media item in the library.
  - `| 'ready' | 'preparing_proxy' | 'decoding' | 'unsupported' | 'missing' | 'error'`
- **`TrackKind`** (type): Kind of timeline track.
  - `'video' | 'audio' | 'overlay'`
- **`ClipKind`** (type): Kind of clip placed on a timeline track.
  - `'video' | 'audio' | 'photo' | 'music'`
- **`SelectionType`** (type): Type of currently selected entity.
  - `'none' | 'media' | 'clip' | 'track' | 'overlay' | 'photo'`
- **`Tier`** (type): Device performance capability tier (`A` = highest, `C` = constrained).
  - `'A' | 'B' | 'C'`
- **`TierOverride`** (type): User preference for capability tier selection (`auto` uses detected tier).
  - `'auto' | Tier`
- **`PreviewQuality`** (type): Interactive preview quality mode.
  - `'auto' | 'draft' | 'full'`
- **`ThemeSetting`** (type): UI theme preference.
  - `'system' | 'dark' | 'light'`
- **`CompareMode`** (type): Before/after comparison display mode on the preview stage.
  - `'off' | 'hold' | 'split'`
- **`ProjectAspect`** (type): Aspect ratio preset for cropping.
  - `'auto' | '16:9' | '9:16' | '1:1' | '4:3' | '3:4' | '4:5' | '21:9'`
- **`CropAspectRatio`** (type): 
  - `'free' | '1:1' | '4:3' | '16:9' | '9:16' | 'original'`
- **`TransitionType`** (type): Clip edge transition style.
  - `| 'none' | 'fade' | 'dissolve' | 'wipe-left' | 'wipe-right' | 'wipe-up' | 'wipe-down' | 'slide-left' | 'slide-right' | 'slide-up' | 'slide-down' | 'zoom'`
- **`AdjustmentKey`** (type): Adjustable image/video color and detail parameter key.
  - `| 'exposure' | 'brightness' | 'contrast' | 'highlights' | 'shadows' | 'saturation' | 'blur' | 'sharpen'`
- **`Adjustments`** (interface): Color, light, and detail adjustments shared between preview and export engines.
  - `exposure: number` — Exposure offset (`-100` to `100`).
  - `brightness: number` — Brightness offset (`-100` to `100`).
  - `contrast: number` — Contrast offset (`-100` to `100`).
  - `highlights: number` — Highlights recovery/boost (`-100` to `100`).
  - `shadows: number` — Shadows lift/crush (`-100` to `100`).
  - `saturation: number` — Saturation offset (`-100` to `100`).
  - `blur: number` — Gaussian blur radius (`0` to `40`).
  - `sharpen: number` — Unsharp mask amount (`0` to `100`).
  - `presetId: string | null` — Active preset identifier or `null`.
  - `presetIntensity?: number` — Preset blend intensity (`0..100`, defaults to `100`).
- **`CropRect`** (interface): Normalized crop rectangle (`0` to `1` relative to source media dimensions).
  - `x: number` — Normalized left edge (`0..1`).
  - `y: number` — Normalized top edge (`0..1`).
  - `width: number` — Normalized width (`0.05..1`).
  - `height: number` — Normalized height (`0.05..1`).
- **`TransformConfig`** (interface): Spatial transformation parameters for a photo or clip.
  - `crop: CropRect | null` — Normalized crop rectangle or `null` when uncropped.
  - `cropAspectRatio: CropAspectRatio` — Active aspect ratio constraint.
  - `rotateDeg: number` — Rotation in degrees.
  - `flipX: boolean` — Horizontal mirror flag.
  - `flipY: boolean` — Vertical mirror flag.
  - `resizeWidth: number | null` — Optional explicit output width.
  - `resizeHeight: number | null` — Optional explicit output height.
- **`TransitionConfig`** (interface): Edge transition configuration for a timeline clip.
  - `type: TransitionType` — Transition style.
  - `durationSec: number` — Transition duration in seconds (`0..3`).
- **`Overlay`** (interface): Text or image overlay placed on a photo or timeline.
  - `id: string` — Unique overlay ID.
  - `kind: 'text' | 'image'` — Overlay type (`text` or `image`).
  - `targetKind: 'photo' | 'timeline'` — Whether overlay belongs to a single photo or the video timeline.
  - `targetMediaId: string | null` — Photo media ID when `targetKind === 'photo'`.
  - `startSec: number` — Timeline start time in seconds.
  - `durationSec: number` — Timeline duration in seconds.
  - `x: number` — Normalized center X position (`0..1`).
  - `y: number` — Normalized center Y position (`0..1`).
  - `scale: number` — Uniform scale multiplier.
  - `rotationDeg: number` — Rotation in degrees.
  - `opacity: number` — Opacity (`0..1`).
  - `text: string | null` — Text content when `kind === 'text'`.
  - `fontSize: number | null` — Base font size in reference pixels.
  - `fontFamily?: string | null` — Optional CSS font-family stack.
  - `fontWeight?: 'normal' | 'bold' | number` — Optional font weight.
  - `textAlign?: 'left' | 'center' | 'right'` — Optional horizontal alignment.
  - `color: string | null` — Foreground CSS color string.
  - `backgroundColor: string | null` — Optional background pill CSS color string.
  - `backgroundOpacity?: number` — Optional background pill opacity (`0..1`).
  - `strokeColor?: string | null` — Optional outline stroke CSS color string (`none` disables).
  - `shadowBlur?: number` — Optional drop shadow blur in reference pixels.
  - `imageMediaId: string | null` — Referenced media ID when `kind === 'image'`.
- **`PhotoEditConfig`** (interface): Saved editing configuration for an individual photo in Photo mode.
  - `mediaId: string` — Associated photo media ID.
  - `adjustments: Adjustments` — Photo color and detail adjustments.
  - `transform: TransformConfig` — Photo crop, rotation, flip, and resize parameters.
- **`Clip`** (interface): Single editable clip on a timeline track.
  - `id: string` — Unique clip ID.
  - `trackId: string` — Parent track ID.
  - `mediaId: string` — Source media ID in the media library.
  - `kind: ClipKind` — Clip category.
  - `name: string` — Display name.
  - `startSec: number` — Timeline start position in seconds.
  - `trimInSec: number` — Source media in-trim offset in seconds.
  - `trimOutSec: number` — Source media out-trim offset in seconds.
  - `sourceDurationSec: number` — Total duration of source media in seconds.
  - `speed: number` — Playback speed multiplier (`0.25..4.0`).
  - `volume: number` — Audio volume multiplier (`0..2.0`).
  - `muted: boolean` — Clip-level mute flag.
  - `fadeInSec: number` — Audio fade-in duration in seconds.
  - `fadeOutSec: number` — Audio fade-out duration in seconds.
  - `opacity: number` — Visual opacity (`0..1`).
  - `adjustments: Adjustments` — Clip color and detail adjustments.
  - `transform: TransformConfig` — Clip spatial transform and crop.
  - `transitionIn: TransitionConfig` — Entry transition configuration.
  - `transitionOut: TransitionConfig` — Exit transition configuration.
- **`Track`** (interface): Timeline track lane containing ordered clip IDs.
  - `id: string` — Unique track ID.
  - `kind: TrackKind` — Track media role.
  - `name: string` — Human-readable track title.
  - `visible: boolean` — Whether visual/audio content on this track is rendered.
  - `muted: boolean` — Whether track is muted.
  - `locked: boolean` — Whether clips on this track are protected from edits.
  - `solo?: boolean` — Optional audio solo flag.
  - `height: number` — Track height in pixels (`>= 44` for touch).
  - `clipIds: string[]` — IDs of clips residing on this track.
- **`TimelineMarker`** (interface): Named timeline marker for snapping and navigation.
  - `id: string` — Unique marker ID.
  - `timeSec: number` — Timeline timestamp in seconds.
  - `label: string` — Marker label.
- **`Project`** (interface): Normalized, serializable project model shared by preview and export engines.
  - `id: string` — Unique project ID.
  - `name: string` — User-editable project title.
  - `mode: EditorMode` — Active editor workspace mode.
  - `width: number` — Project canvas width in pixels.
  - `height: number` — Project canvas height in pixels.
  - `aspect?: ProjectAspect` — Canvas aspect ratio mode; 'auto' follows the first clip on the timeline.
  - `fps: number` — Project timeline frame rate.
  - `durationSec: number` — Computed project timeline duration in seconds.
  - `activePhotoMediaId: string | null` — Currently open photo media ID in Photo mode.
  - `inPointSec: number | null` — Optional range in-point in seconds.
  - `outPointSec: number | null` — Optional range out-point in seconds.
  - `trackOrder: string[]` — Ordered list of track IDs from top to bottom.
  - `tracksById: Record<string, Track>` — Normalized map of tracks keyed by ID.
  - `clipsById: Record<string, Clip>` — Normalized map of clips keyed by ID.
  - `overlaysById: Record<string, Overlay>` — Normalized map of overlays keyed by ID.
  - `photoConfigsByMediaId: Record<string, PhotoEditConfig>` — Per-photo edit settings keyed by media ID.
  - `markers: TimelineMarker[]` — Timeline markers.
  - `createdAt: number` — Creation epoch timestamp (ms).
  - `updatedAt: number` — Last modification epoch timestamp (ms).
  - `dirty: boolean` — Whether unsaved edits exist since last save.
  - `lastSavedAt: number | null` — Epoch timestamp (ms) of last local IndexedDB save, or `null`.
- **`MediaItem`** (interface): Imported local media item metadata and derived preview status.
  - `id: string` — Unique media ID.
  - `name: string` — Original filename.
  - `kind: MediaKind` — Media classification.
  - `mimeType: string` — Detected MIME type.
  - `sizeBytes: number` — File byte size.
  - `checksum: string` — Content checksum used for local relinking.
  - `width: number | null` — Natural pixel width when visual, else `null`.
  - `height: number | null` — Natural pixel height when visual, else `null`.
  - `durationSec: number | null` — Duration in seconds for time-based media, else `null`.
  - `fps: number | null` — Nominal frames per second for video, else `null`.
  - `hasAudio: boolean` — Whether an audio stream exists.
  - `status: MediaStatus` — Proxy/decoding status.
  - `progress: number` — Import/proxy generation progress (`0..100`).
  - `thumbnailDataUrl: string | null` — Generated thumbnail data URL.
  - `thumbnailStripUrls: string[]` — Timeline strip frame data URLs.
  - `waveformPeaks: number[] | null` — Normalized audio amplitude peaks (`0..1`) for waveform visualization.
  - `unsupportedReason: string | null` — End-user explanation when `status === 'unsupported'` or `'missing'`.
  - `suggestedAlternatives: string[]` — Actionable alternatives when format is unsupported.
  - `importedAt: number` — Import timestamp (ms).
- **`ExportConfig`** (interface): Output encoding parameters for export.
  - `format: 'mp4' | 'webm' | 'png' | 'jpg' | 'webp' | 'wav' | 'mp3' | 'aac'` — Output container/image format.
  - `width: number` — Target output width in pixels.
  - `height: number` — Target output height in pixels.
  - `fps: number` — Target frame rate for video export.
  - `quality: number` — Quality percentage (`1..100`).
  - `videoBitrateKbps: number` — Video bitrate in kbps.
  - `audioBitrateKbps: number` — Audio bitrate in kbps.
  - `filename: string` — Base output filename without extension.
  - `resumeSafe: boolean` — Save intermediate state for mobile suspension resilience.
  - `useOriginalSize?: boolean` — Export active photo at its natural transformed dimensions.
  - `range?: 'project' | 'inOut' | 'selection'` — Export timeline span (`project`, `inOut`, or `selection`).
- **`ExportResultFile`** (interface): Metadata describing a completed export output stored in the engine.
  - `jobId: string` — Originating export job ID.
  - `filename: string` — Output filename with extension.
  - `mimeType: string` — Output MIME type.
  - `sizeBytes: number` — Output size in bytes.
  - `durationSec: number | null` — Output duration in seconds, or `null` for photos.
  - `width: number | null` — Output pixel width, or `null` for audio.
  - `height: number | null` — Output pixel height, or `null` for audio.
  - `createdAt: number` — Creation timestamp (ms).
  - `verifiedPlayable: boolean` — Whether the engine reopened and verified the exported media file.
- **`ExportJob`** (interface): Active or historical export job record.
  - `id: string` — Unique job ID.
  - `status: 'idle' | 'running' | 'completed' | 'cancelled' | 'failed'` — Job execution state.
  - `progress: number` — Progress percentage (`0..100`).
  - `stepName: string` — Current processing step description.
  - `estimatedRemainingSec: number | null` — Estimated seconds remaining, or `null`.
  - `errorMessage: string | null` — User-facing failure reason when `status === 'failed'`.
  - `failingStep: string | null` — Step name where failure occurred.
  - `startedAt: number | null` — Start timestamp (ms).
  - `completedAt: number | null` — Completion timestamp (ms).
  - `config: ExportConfig` — Snapshot of export configuration used for this job.
  - `resultFile: ExportResultFile | null` — Verified result metadata once completed.
- **`StageRect`** (interface): Axis-aligned rectangle in stage container CSS pixel coordinates.
  - `x: number` — Left coordinate in container pixels.
  - `y: number` — Top coordinate in container pixels.
  - `width: number` — Rectangle width in container pixels.
  - `height: number` — Rectangle height in container pixels.
- **`OverlayBoxGeometry`** (interface): Computed container-space bounding box for an interactive stage overlay.
  - `overlayId: string` — Referenced overlay ID.
  - `kind: 'text' | 'image'` — Overlay type.
  - `rect: StageRect` — Bounding box in container pixel coordinates.
  - `rotationDeg: number` — Overlay rotation in degrees.
  - `selected: boolean` — Whether the overlay is currently selected.
- **`StageGeometry`** (interface): Container-pixel geometry of the engine-managed preview stage.
  - `containerWidth: number` — Container width in CSS pixels.
  - `containerHeight: number` — Container height in CSS pixels.
  - `mediaRect: StageRect` — Displayed media bounds inside container.
  - `cropRect: StageRect | null` — Active crop rectangle in container coordinates, or `null`.
  - `overlayBoxes: OverlayBoxGeometry[]` — Active overlay handle rectangles.
  - `zoom: number | 'fit' | 'fill'` — Current stage zoom setting.
  - `effectiveZoom: number` — Effective scale factor applied to source dimensions.
  - `panX: number` — Horizontal pan offset in CSS pixels.
  - `panY: number` — Vertical pan offset in CSS pixels.
  - `compareMode: CompareMode` — Before/after comparison mode.
  - `compareSplitPosition: number` — Split divider ratio (`0.05..0.95`).
  - `safeAreaGuides: boolean` — Safe-area guide overlay visibility.
  - `ruleOfThirdsGuides: boolean` — Rule-of-thirds guide overlay visibility.
- **`CapabilityNotice`** (interface): Capability warning or informational notice surfaced once to the user.
  - `id: string` — Stable notice identifier.
  - `severity: 'info' | 'warning'` — Notice severity.
  - `message: string` — Plain-language explanation for the user.
- **`CapabilitiesSnapshot`** (interface): Browser/device capability summary and assigned tier.
  - `tier: Tier` — Hardware-detected tier.
  - `effectiveTier: Tier` — Active tier accounting for `tierOverride`.
  - `webCodecs: boolean` — Whether WebCodecs encode or decode is supported.
  - `webCodecsVideoEncode: boolean` — Whether WebCodecs `VideoEncoder` is usable.
  - `webCodecsVideoDecode: boolean` — Whether WebCodecs `VideoDecoder` is usable.
  - `crossOriginIsolated: boolean` — Whether `crossOriginIsolated` headers are active.
  - `sharedArrayBuffer: boolean` — Whether `SharedArrayBuffer` multi-threading is enabled.
  - `singleThreadedFfmpeg: boolean` — Whether FFmpeg runs in single-threaded fallback mode.
  - `maxWorkers: number` — Worker pool concurrency cap (`1..4`).
  - `hardwareConcurrency: number` — Logical CPU cores reported by browser.
  - `deviceMemoryGb: number | null` — Approximate device RAM in GB, or `null`.
  - `wakeLockSupported: boolean` — Whether Screen Wake Lock API is available.
  - `batteryStatusAvailable: boolean` — Whether Battery Status API is available.
  - `isIosSafari: boolean` — Whether running on iOS Safari with lower canvas memory bounds.
  - `maxCanvasDimension: number` — Max safe canvas side length in pixels.
  - `supportedVideoCodecs: string[]` — Codec capabilities supported for video playback.
  - `supportedAudioCodecs: string[]` — Codec capabilities supported for audio playback.
  - `notes: CapabilityNotice[]` — Active notices not yet dismissed.
  - `dismissedNoticeIds: string[]` — IDs of notices dismissed by the user.
- **`SelectionState`** (interface): Current UI selection state.
  - `selectedIds: string[]` — IDs of all selected items.
  - `itemType: SelectionType` — Type of selected items.
  - `primaryId: string | null` — Primary selected ID, or `null`.
- **`MediaLibraryState`** (interface): Media library view state and derived item list.
  - `items: MediaItem[]` — All imported media items (unfiltered).
  - `filteredItems: MediaItem[]` — Items filtered and sorted according to search/filter/sort settings.
  - `missingMediaIds: string[]` — IDs of media items referenced by opened project that are missing locally.
  - `totalStorageBytes: number` — Total local IndexedDB storage bytes (originals + derived caches).
  - `derivedCacheBytes: number` — Bytes used by derived thumbnails/proxies/waveforms (safe to clear).
  - `search: string` — Active search text query.
  - `filter: 'all' | 'photo' | 'video' | 'audio'` — Active media kind filter.
  - `sortBy: 'name' | 'dateImported' | 'duration'` — Active sort field.
  - `sortDirection: 'asc' | 'desc'` — Active sort direction.
- **`HistoryState`** (interface): Undo/redo stack summary.
  - `canUndo: boolean` — True when at least one undo entry exists.
  - `canRedo: boolean` — True when at least one redo entry exists.
  - `undoLabel: string | null` — Human label for next undo action, e.g. `"Trim clip"`.
  - `redoLabel: string | null` — Human label for next redo action.
  - `undoCount: number` — Number of entries in undo stack.
  - `redoCount: number` — Number of entries in redo stack.
- **`SettingsState`** (interface): User settings state.
  - `theme: ThemeSetting` — Theme preference (`system`, `dark`, `light`).
  - `resolvedTheme: 'dark' | 'light'` — Concrete resolved theme (`dark` or `light`).
  - `previewQuality: PreviewQuality` — Preview quality setting.
  - `tierOverride: TierOverride` — Capability tier override.
  - `snapping: boolean` — Timeline snapping toggle.
  - `rippleMode: boolean` — Timeline ripple edit toggle.
  - `timelinePixelsPerSecond: number` — Timeline horizontal zoom factor in pixels per second.
  - `showSafeAreaGuides: boolean` — Safe-area guide overlay state.
  - `showRuleOfThirdsGuides: boolean` — Rule-of-thirds guide overlay state.
  - `loopPlayback?: boolean` — Loop playback back to start at project end.
  - `followPlayhead?: boolean` — Auto-scroll desktop timeline to follow playhead.
  - `stageMuted?: boolean` — Stage preview audio mute toggle.
  - `stageVolume?: number` — Stage preview master volume (`0..1`).
  - `autosaveEnabled?: boolean` — Periodic local autosave toggle.
  - `autosaveIntervalSec?: number` — Autosave cadence in seconds.
  - `reduceMotion?: boolean` — User reduced-motion UI override.
  - `defaultExportPreset?: string` — Default export preset ID (`1080p`, `reels`, `square`, `original`).
  - `language?: string` — UI locale code placeholder (`en`).
- **`ProcessingState`** (interface): Background worker processing and memory pressure status.
  - `activeJobs: Array<{ id: string; label: string; progress: number }>` — Currently running background tasks (imports, proxies, extractions).
  - `overallProgress: number` — Average progress across active jobs (`0..100`).
  - `memoryUsedBytes: number` — Estimated in-memory cache consumption in bytes.
  - `memoryBudgetBytes: number` — Tier memory budget ceiling in bytes.
  - `memoryWarning: boolean` — True when memory usage exceeds 80% of budget.
  - `qualitySteppedDown: boolean` — True when Auto preview quality stepped down resolution to meet frame budget.
  - `currentEffectivePreviewScale: number` — Current preview canvas resolution scale (`0.5..1`).
  - `wakeLockActive: boolean` — True while Screen Wake Lock is held during export.
  - `pausedForVisibility: boolean` — True when background work is paused because page is hidden.
- **`ExportState`** (interface): Export configuration, active job, limitations, and history state.
  - `config: ExportConfig` — Active export settings.
  - `limitations: string[]` — Honest user-facing limitations for current config and browser.
  - `estimatedSizeBytes: number` — Estimated output file size in bytes.
  - `mobileBatteryWarning: boolean` — Whether to show mobile battery/screen-on advisory.
  - `job: ExportJob | null` — Active or latest export job, or `null`.
  - `resultFile: ExportResultFile | null` — Shortcut to `job?.resultFile ?? null`.
  - `history: ExportJob[]` — Recent completed/failed export history.
- **`PlayheadState`** (interface): High-frequency playback clock state.
  - `currentTimeSec: number` — Current timeline position in seconds.
  - `isPlaying: boolean` — Whether playback is running.
  - `playbackRate: number` — Current playback speed multiplier (negative for reverse J/K/L).
- **`ScrubState`** (interface): High-frequency timeline scrubbing state.
  - `isScrubbing: boolean` — True while user is actively dragging playhead/ruler.
  - `scrubTimeSec: number` — Current scrub target position in seconds.
- **`PreviewStatusState`** (interface): Preview stage health, decoding status, and measured frame-time telemetry.
  - `status: 'empty' | 'loading' | 'ready' | 'unsupported' | 'error'` — Stage state (`empty`, `loading`, `ready`, `unsupported`, `error`).
  - `stepName: string` — Current loading/status label.
  - `progress: number` — Determinate loading progress (`0..100`).
  - `errorMessage: string | null` — Error message when `status === 'error'`.
  - `unsupportedReason: string | null` — Reason text when `status === 'unsupported'`.
  - `suggestedAlternatives: string[]` — Suggested alternative formats when unsupported.
  - `qualitySteppedDown: boolean` — Whether adaptive quality stepped down.
  - `effectivePreviewScale: number` — Current preview scale (`0.5..1`).
  - `lastFrameTimeMs: number` — Duration of most recent preview frame draw (ms).
  - `p50FrameTimeMs: number` — Median frame draw time over recent frames (ms).
  - `p95FrameTimeMs: number` — 95th percentile frame draw time over recent frames (ms).
- **`CanResult`** (interface): Command availability check outcome.
  - `enabled: boolean` — Whether the command can currently run.
  - `reason?: string` — End-user explanation when `enabled === false`.
- **`Result`** (type): Uniform result returned by `dispatch(command)`.
  - `| { ok: true; data?: T; message?: string } | { ok: false; code: string; message: string }`
- **`SavedProjectSummary`** (interface): Summary entry for a locally saved project in IndexedDB.
  - `id: string` — Project ID.
  - `name: string` — Project name.
  - `updatedAt: number` — Last saved timestamp (ms).
  - `mode?: EditorMode` — Primary workspace mode when saved.
  - `durationSec?: number` — Timeline duration in seconds when saved.
  - `sizeBytes?: number` — Estimated local storage footprint in bytes for this saved project.
  - `thumbnailDataUrl?: string | null` — Optional thumbnail preview data URL for cards.
- **`FilterPresetInfo`** (interface): Filter preset metadata entry.
  - `id: string` — Preset ID passed to `applyPreset`.
  - `label: string` — Human-readable preset name.
- **`AttachPreviewOptions`** (interface): Options passed to `attachPreview()`.
  - `mode?: EditorMode` — Optional editor mode context.
  - `cropMode?: boolean` — Whether the UI currently has interactive crop overlay active (shows full uncropped source).
- **`FixtureScenarioName`** (type): Named fixture scenario identifiers activated via `?fixture=<scenario>`.
  - `| 'empty' | 'loaded-photo' | 'loaded-video-small' | 'loaded-video-large' | 'audio-with-waveform' | 'exporting' | 'export-failed' | 'export-done' | 'unsupported-format' | 'low-memory' | 'ios-safari-single-thread'`

## 6. Preview Stage & Pure Helpers

Mount the engine-managed preview canvas with `attachPreview(containerEl, { mode })`.
Read `useStageGeometry()` (or `subscribeStageGeometry`) for `mediaRect`, `cropRect`, and `overlayBoxes` in container CSS pixels.
UI gesture handlers compute drag/pinch deltas and send high-level commands (`setStageZoom`, `setStagePan`, `setCrop`, `updateOverlay`, `setCompareMode`).

| helper / function | signature | purpose | example |
| --- | --- | --- | --- |
| `timeToPixels` | `(timeSec: number, pixelsPerSecond: number): number` | Converts a timeline timestamp in seconds to horizontal pixel offset. | `const x = timeToPixels(2.5, 60); // 150` |
| `pixelsToTime` | `(px: number, pixelsPerSecond: number): number` | Converts a horizontal pixel offset on the timeline to time in seconds. | `const t = pixelsToTime(150, 60); // 2.5` |
| `snapTime` | `(timeSec: number, candidatesSec: readonly number[], thresholdPx: number, pixelsPerSecond: number): { snappedTimeSec: number; snappedToSec: number \| null; snapped: boolean; }` | Snaps a candidate timeline time to the nearest target within a pixel threshold. | `const res = snapTime(2.04, [0, 2.0, 5.0], 8, 60); // { snappedTimeSec: 2.0, snappedToSec: 2.0, s` |
| `getClipDurationSec` | `(clip: Pick<Clip, "trimInSec" \| "trimOutSec" \| "speed">): number` | Computes effective timeline duration of a clip taking trim points and speed into account. | `const sec = getClipDurationSec(clip);` |
| `clipOverlapsAt` | `(clipsInTrack: readonly Clip[], startSec: number, durationSec: number, excludeClipId?: string \| undefined): { overlaps: boolean; conflictingClipIds: string[]; }` | Checks whether placing a clip at `startSec` with `durationSec` overlaps any existing clip on the same track. | `const check = clipOverlapsAt(trackClips, 3.0, 2.0, draggedClipId);` |
| `clampTrim` | `(clip: Pick<Clip, "trimInSec" \| "trimOutSec" \| "sourceDurationSec">, edge: "in" \| "out", proposedTimeSec: number, minDurationSec?: number): { timeSec: number; clamped: boolean; }` | Clamps a proposed trim-in or trim-out timestamp within valid source bounds and minimum clip length. | `const clamped = clampTrim(clip, 'in', -0.5);` |
| `formatTimecode` | `(timeSec: number, fps?: number, includeFrames?: boolean): string` | Formats seconds into a tabular timecode string (`MM:SS:FF` or `HH:MM:SS:FF`). | `const label = formatTimecode(12.5, 30); // "00:12:15"` |
| `containerPointToNormalizedMedia` | `(point: { x: number; y: number; }, geometry: StageGeometry): { x: number; y: number; }` | Converts a point in preview container CSS pixels to normalized media coordinates (`0..1`). | `const norm = containerPointToNormalizedMedia({ x: 200, y: 120 }, geometry);` |
| `normalizedMediaToContainerPoint` | `(point: { x: number; y: number; }, geometry: StageGeometry): { x: number; y: number; }` | Converts normalized media coordinates (`0..1`) to preview container CSS pixels. | `const px = normalizedMediaToContainerPoint({ x: 0.5, y: 0.5 }, geometry);` |
| `containerRectToNormalizedCrop` | `(rect: StageRect, geometry: StageGeometry): CropRect` | Converts a container-pixel crop rectangle to normalized media crop coordinates (`0..1`). | `const crop = containerRectToNormalizedCrop(draggedRect, geometry);` |
| `normalizedCropToContainerRect` | `(crop: CropRect, geometry: StageGeometry): StageRect` | Converts a normalized media crop rectangle (`0..1`) to container pixel coordinates. | `const box = normalizedCropToContainerRect(crop, geometry);` |
| `attachPreview` | `(containerEl: HTMLElement, options?: AttachPreviewOptions \| undefined): () => void` | Mounts the engine-owned preview renderer inside a UI container element. | `useEffect(() => { if (!ref.current) return; return attachPreview(ref.current, { mode: 'video' })` |
| `attachExportPreview` | `(containerEl: HTMLElement, jobId: string): Promise<() => void>` | Mounts an interactive inline preview of a finished export file inside `containerEl`. | `useEffect(() => { if (!el \|\| !resultFile) return; let cleanup: (() => void) \| undefined; attachE` |
| `downloadExportResult` | `(jobId: string, filename: string): Promise<boolean>` | Triggers a local file download for a completed export job. | `await downloadExportResult(resultFile.jobId, resultFile.filename);` |
| `shareExportResult` | `(jobId: string, filename: string): Promise<{ shared: boolean; reason?: string \| undefined; }>` | Shares a completed export file via the Web Share API when available (especially helpful on iOS Safari). | `const res = await shareExportResult(resultFile.jobId, resultFile.filename);` |
| `getPresetThumbnails` | `(): Record<string, string>` | Generates miniature color-preset preview data URLs for the currently active visual target. | `const thumbs = getPresetThumbnails();` |

## 7. Fixtures (`?fixture=<scenario>`)

When `?fixture=<scenario>` is set in the URL, `<ApiProvider>` mounts an in-memory mock implementation and never loads `src/engine/`.

| scenario | what it shows |
| --- | --- |
| `?fixture=empty` | Fresh empty project with zero media items and empty timeline. |
| `?fixture=loaded-photo` | Photo mode with 2 photos, active color adjustments, crop rect, and text overlay. |
| `?fixture=loaded-video-small` | Video mode with 3 clips across video and audio tracks. |
| `?fixture=loaded-video-large` | Stress scenario with 20 clips distributed across 5 video/audio/overlay tracks. |
| `?fixture=audio-with-waveform` | Audio mode with 2 music/voice tracks and generated waveform peak arrays. |
| `?fixture=exporting` | Active mid-progress video export (48%) with wake lock and background indicator. |
| `?fixture=export-failed` | Failed export state naming the failing step and offering lower-resolution retry. |
| `?fixture=export-done` | Completed verified export ready for inline preview, download, and export history. |
| `?fixture=unsupported-format` | Media library and preview stage showing an unsupported HEIC/AVI codec error and alternatives. |
| `?fixture=low-memory` | Low-memory warning active (86% budget) with adaptive preview quality stepped down. |
| `?fixture=ios-safari-single-thread` | Tier B/C iOS Safari simulation: single-threaded FFmpeg, no Wake Lock, 4096px canvas cap. |

## 8. Rules

- Import **only** from `@api`, `react`, `react-dom`, Tailwind CSS, shadcn/ui (`@/components/ui/*`), `lucide-react`, or relative files inside your own UI folder.
- **Never** import from `src/engine/**`, `src/app/**`, `dexie`, `@ffmpeg/*`, `comlink`, `zustand`, or `wavesurfer.js`.
- **Never** instantiate or call `new Worker`, `AudioContext`, `VideoEncoder`, `VideoDecoder`, `URL.createObjectURL`, or `document.createElement("canvas")` directly; use `@api` (`attachPreview`, `attachExportPreview`, `downloadExportResult`, `shareExportResult`).
- Always query `can(commandId, args?)` or `useCanCommand()` / `useToolsForMode()` and display disabled reasons visibly on touch and desktop.
- Run `npm run check:boundaries` and `npm run check:docs` (both run inside `npm run build`).

## 9. Changelog

| date | breaking | summary |
| --- | --- | --- |
| 2026-12-17 | No | Initial `@api` v0.1 contract covering photo, video, audio, multitrack timeline, stage geometry, capabilities, persistence, export, and 11 `?fixture=` scenarios. |
