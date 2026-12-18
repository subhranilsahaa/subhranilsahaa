import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiProvider,
  COMMAND_REGISTRY,
  createFixtureApiRuntime,
  type CommandId,
  type EditorApiRuntime,
} from '@api';
import EditorUI from '../../src/ui/index';

describe('Prompt 1 UI & Accessibility Behaviors', () => {
  const origMatchMedia = window.matchMedia;
  const origInnerWidth = window.innerWidth;
  const origInnerHeight = window.innerHeight;
  let activeRuntime: EditorApiRuntime | null = null;

  beforeEach(() => {
    localStorage.clear();
    window.matchMedia = origMatchMedia;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1440 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 900 });
    if (typeof Element !== 'undefined' && !Element.prototype.scrollIntoView) {
      Element.prototype.scrollIntoView = () => {};
    }
    if (typeof Element !== 'undefined' && !Element.prototype.scrollTo) {
      Element.prototype.scrollTo = () => {};
    }
  });

  afterEach(() => {
    cleanup();
    activeRuntime?.dispose();
    activeRuntime = null;
    vi.restoreAllMocks();
    vi.useRealTimers();
    window.matchMedia = origMatchMedia;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: origInnerWidth });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: origInnerHeight });
  });

  it('triggers every shortcut declared in COMMAND_REGISTRY cleanly in live UI runtime', async () => {
    const commandsWithShortcuts = (Object.keys(COMMAND_REGISTRY) as CommandId[]).filter(
      (id) => COMMAND_REGISTRY[id].shortcut !== null
    );

    const testedIds = new Set<CommandId>([
      'importFiles',
      'saveProject',
      'splitAtPlayhead',
      'duplicateSelection',
      'deleteSelection',
      'clearSelection',
      'setTimelineZoom',
      'addMarker',
      'stepFrame',
      'play',
      'pause',
      'togglePlayPause',
      'setSpeed',
      'setInPoint',
      'setOutPoint',
      'undo',
      'redo',
      'startExport',
    ]);
    const unaccounted = commandsWithShortcuts.filter((id) => !testedIds.has(id));
    expect(unaccounted).toEqual([]);

    activeRuntime = createFixtureApiRuntime('loaded-video-small');
    const dispatchSpy = vi.spyOn(activeRuntime, 'dispatch');
    const inputClickSpy = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});

    render(
      <ApiProvider runtime={activeRuntime}>
        <EditorUI />
      </ApiProvider>
    );

    // Move playhead into middle of first clip so Split works, then trigger global shortcuts
    await act(async () => {
      await activeRuntime!.dispatch({ id: 'setPlayhead', args: { timeSec: 2 } });
    });

    // Mod+Wheel on a clip inside the timeline lane dispatches setTimelineZoom (before Delete!)
    const firstClip = screen.getByTestId('timeline-clip-fx-vclip-1');
    fireEvent.wheel(firstClip, { deltaY: -120, ctrlKey: true, clientX: 400 });
    expect(dispatchSpy).toHaveBeenCalledWith(expect.objectContaining({ id: 'setTimelineZoom' }));

    await act(async () => {
      fireEvent.keyDown(window, { key: 'i', ctrlKey: true });
      fireEvent.keyDown(window, { key: 's', ctrlKey: true });
      fireEvent.keyDown(window, { key: ' ' });
      fireEvent.keyDown(window, { key: 'k' });
      fireEvent.keyDown(window, { key: 'ArrowRight' });
      fireEvent.keyDown(window, { key: 'i' });
      fireEvent.keyDown(window, { key: 'o' });
      fireEvent.keyDown(window, { key: 'm' });
      fireEvent.keyDown(window, { key: 's' });
      fireEvent.keyDown(window, { key: 'd', ctrlKey: true });
      fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
      fireEvent.keyDown(window, { key: 'Z', ctrlKey: true, shiftKey: true });
      fireEvent.keyDown(window, { key: 'Delete' });
      fireEvent.keyDown(window, { key: 'Escape' });
    });

    expect(inputClickSpy).toHaveBeenCalled();
    expect(dispatchSpy).toHaveBeenCalledWith({ id: 'saveProject' });
    expect(dispatchSpy).toHaveBeenCalledWith({ id: 'togglePlayPause' });
    expect(dispatchSpy).toHaveBeenCalledWith({ id: 'setSpeed', args: { rate: 1 } });
    expect(dispatchSpy).toHaveBeenCalledWith({ id: 'stepFrame', args: { frames: 1 } });
    expect(dispatchSpy).toHaveBeenCalledWith({ id: 'setInPoint' });
    expect(dispatchSpy).toHaveBeenCalledWith({ id: 'setOutPoint' });
    expect(dispatchSpy).toHaveBeenCalledWith(expect.objectContaining({ id: 'addMarker' }));
    expect(dispatchSpy).toHaveBeenCalledWith({ id: 'splitAtPlayhead' });
    expect(dispatchSpy).toHaveBeenCalledWith({ id: 'duplicateSelection' });
    expect(dispatchSpy).toHaveBeenCalledWith({ id: 'undo' });
    expect(dispatchSpy).toHaveBeenCalledWith({ id: 'redo' });
    expect(dispatchSpy).toHaveBeenCalledWith({ id: 'deleteSelection' });
    expect(dispatchSpy).toHaveBeenCalledWith({ id: 'clearSelection' });

    // Mod+E opens Export dialog
    fireEvent.keyDown(window, { key: 'e', ctrlKey: true });
    expect(screen.queryByTestId('export-panel-content')).not.toBeNull();
    fireEvent.keyDown(window, { key: 'Escape' });
  });

  it('gates editor shortcuts cleanly behind modals, form fields, sliders, and modifier guards', async () => {
    activeRuntime = createFixtureApiRuntime('loaded-video-small');
    const dispatchSpy = vi.spyOn(activeRuntime, 'dispatch');
    render(
      <ApiProvider runtime={activeRuntime}>
        <EditorUI />
      </ApiProvider>
    );

    // Trigger '?' to open Keyboard Shortcuts Reference modal
    fireEvent.keyDown(window, { key: '?', shiftKey: true });
    expect(screen.queryByRole('dialog', { name: 'Keyboard Shortcuts' })).not.toBeNull();

    const markerCallsBeforeModal = dispatchSpy.mock.calls.filter(
      ([cmd]) => cmd.id === 'addMarker'
    ).length;

    // Pressing 'm' or ' ' while dialog is open must NOT fire timeline shortcuts
    fireEvent.keyDown(window, { key: 'm' });
    fireEvent.keyDown(window, { key: ' ' });
    expect(
      dispatchSpy.mock.calls.filter(([cmd]) => cmd.id === 'addMarker').length
    ).toBe(markerCallsBeforeModal);
    expect(
      dispatchSpy.mock.calls.filter(([cmd]) => cmd.id === 'togglePlayPause').length
    ).toBe(0);

    // Close shortcuts modal via Escape
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Keyboard Shortcuts' })).toBeNull();
    });

    // Modifier guard: Alt+I / Shift+I must not dispatch setInPoint
    fireEvent.keyDown(window, { key: 'i', altKey: true });
    fireEvent.keyDown(window, { key: 'i', shiftKey: true });
    expect(dispatchSpy.mock.calls.filter(([cmd]) => cmd.id === 'setInPoint').length).toBe(0);

    // Input/Slider focus guard: keydown originating on an <input> or role="slider" is ignored
    const searchInput = screen.getByPlaceholderText(/Search media/i);
    fireEvent.keyDown(searchInput, { key: 'm', bubbles: true });
    expect(
      dispatchSpy.mock.calls.filter(([cmd]) => cmd.id === 'addMarker').length
    ).toBe(markerCallsBeforeModal);

    const trimSliders = screen.getAllByRole('slider');
    expect(trimSliders.length).toBeGreaterThan(0);
    fireEvent.keyDown(trimSliders[0]!, { key: ' ', bubbles: true });
    expect(dispatchSpy.mock.calls.filter(([cmd]) => cmd.id === 'togglePlayPause').length).toBe(0);

    // Active global bindings: M, [, ], Mod+D, Ctrl+Y, Escape
    await act(async () => {
      fireEvent.keyDown(window, { key: '[' });
      fireEvent.keyDown(window, { key: ']' });
      fireEvent.keyDown(window, { key: 'y', ctrlKey: true });
    });

    expect(dispatchSpy).toHaveBeenCalledWith(expect.objectContaining({ id: 'setInPoint' }));
    expect(dispatchSpy).toHaveBeenCalledWith(expect.objectContaining({ id: 'setOutPoint' }));
    expect(dispatchSpy).toHaveBeenCalledWith(expect.objectContaining({ id: 'redo' }));
  });

  it('CommandPaletteModal hides internal commands, supports fuzzy search + click/Enter execution, shows disabled reasons, and resets query', async () => {
    activeRuntime = createFixtureApiRuntime('loaded-video-small');
    const dispatchSpy = vi.spyOn(activeRuntime, 'dispatch');
    render(
      <ApiProvider runtime={activeRuntime}>
        <EditorUI />
      </ApiProvider>
    );

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const paletteInput = screen.getByPlaceholderText('Search commands or shortcuts...');
    expect(paletteInput).not.toBeNull();

    // Internal plumbing commands are excluded when userFacing === false
    expect(screen.queryByText(/Enter scrubbing mode/i)).toBeNull();
    expect(screen.queryByText(/Update scrub position/i)).toBeNull();
    expect(screen.queryByText(/Moves playhead to an exact timestamp/i)).toBeNull();
    expect(screen.queryByText(/Updates stage pan offset/i)).toBeNull();

    // Split is disabled at playhead 0 -> shows can() reason inline in palette
    fireEvent.change(paletteInput, { target: { value: 'Split' } });
    expect(screen.queryByText(/Move playhead inside the selected clip to split/i)).not.toBeNull();

    // Search for Save Project and run via Enter
    fireEvent.change(paletteInput, { target: { value: 'Save Project' } });
    const saveRow = screen.getByRole('option', { name: /Save Project/i });
    expect(saveRow).not.toBeNull();

    await act(async () => {
      fireEvent.keyDown(paletteInput, { key: 'Enter' });
    });

    await waitFor(() => {
      expect(dispatchSpy).toHaveBeenCalledWith(expect.objectContaining({ id: 'saveProject' }));
      expect(screen.queryByPlaceholderText('Search commands or shortcuts...')).toBeNull();
    });

    // Reopening resets search query and supports direct row click
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const reopenedInput = screen.getByPlaceholderText(
      'Search commands or shortcuts...'
    ) as HTMLInputElement;
    expect(reopenedInput.value).toBe('');

    fireEvent.change(reopenedInput, { target: { value: 'Duplicate Selection' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('option', { name: /Duplicate Selection/i }));
    });
    expect(dispatchSpy).toHaveBeenCalledWith(expect.objectContaining({ id: 'duplicateSelection' }));
  });

  it('shows dirty state in toolbar and prompts to Save/Discard/Cancel when starting a New project while dirty', async () => {
    activeRuntime = createFixtureApiRuntime('loaded-video-small');
    render(
      <ApiProvider runtime={activeRuntime}>
        <EditorUI />
      </ApiProvider>
    );

    await act(async () => {
      await activeRuntime!.dispatch({ id: 'renameProject', args: { name: 'Dirty Edit Cut' } });
    });
    expect(activeRuntime.getProject().dirty).toBe(true);

    // Save button & dirty dot in TopBar show unsaved indicator
    expect(screen.getByTestId('project-dirty-dot')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Save project' })).not.toBeNull();

    // Open Project menu -> Project dialog
    fireEvent.click(screen.getByRole('button', { name: /Dirty Edit Cut/i }));
    const renameInput = screen.getByLabelText('Project title') as HTMLInputElement;
    expect(renameInput.value).toBe('Dirty Edit Cut');

    // Reject whitespace-only rename cleanly
    fireEvent.change(renameInput, { target: { value: '   ' } });
    expect(screen.queryByText('Project name cannot be empty.')).not.toBeNull();
    expect((screen.getByRole('button', { name: 'Rename' }) as HTMLButtonElement).disabled).toBe(true);
    expect(activeRuntime.getProject().name).toBe('Dirty Edit Cut');

    // Clicking New Empty Project while dirty opens unsaved changes confirmation
    fireEvent.click(screen.getByRole('button', { name: /New Empty Project/i }));
    expect(screen.queryByText('Unsaved Changes')).not.toBeNull();

    // Cancel keeps current project intact
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(activeRuntime.getProject().name).toBe('Dirty Edit Cut');

    // Discard switches cleanly
    fireEvent.click(screen.getByRole('button', { name: /New Empty Project/i }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Discard Changes' }));
    });
    await waitFor(() => {
      expect(activeRuntime!.getProject().name).not.toBe('Dirty Edit Cut');
    });
  });

  it('validates export filenames, hides Quality for lossless PNG, and exposes Original size preset in Photo mode', async () => {
    activeRuntime = createFixtureApiRuntime('loaded-photo');
    render(
      <ApiProvider runtime={activeRuntime}>
        <EditorUI />
      </ApiProvider>
    );

    fireEvent.click(screen.getByTestId('topbar-export-btn'));
    expect(screen.queryByTestId('export-panel-content')).not.toBeNull();

    // Original resolution preset appears in Photo mode
    const resSelect = screen.getByLabelText('Export resolution') as HTMLSelectElement;
    const optionValues = Array.from(resSelect.options).map((o) => o.value);
    expect(optionValues).toContain('original');

    // PNG format is lossless -> Quality slider hidden
    const formatSelect = screen.getByLabelText('Export format') as HTMLSelectElement;
    expect(formatSelect.value).toBe('png');
    expect(screen.queryByText(/full fidelity/i)).not.toBeNull();
    expect(screen.queryByRole('slider', { name: /Quality/i })).toBeNull();

    // Switching to JPG reveals Quality slider
    await act(async () => {
      fireEvent.change(formatSelect, { target: { value: 'jpg' } });
    });
    expect(screen.queryByText(/full fidelity/i)).toBeNull();

    // Filename strips illegal characters and prevents double extension
    const filenameInput = screen.getByLabelText('Export filename') as HTMLInputElement;
    await act(async () => {
      fireEvent.change(filenameInput, { target: { value: 'my<bad>:shot?.jpg' } });
    });
    expect(activeRuntime.getExport().config.filename).toBe('mybadshot');

    await act(async () => {
      fireEvent.change(filenameInput, { target: { value: '///' } });
    });
    expect(screen.queryByText('Enter a valid output filename.')).not.toBeNull();
  });

  it('supports touch long-press multi-select in MediaLibrary without trailing click toggling it back off', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 });
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('pointer: coarse'),
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }));

    activeRuntime = createFixtureApiRuntime('loaded-video-small');
    render(
      <ApiProvider runtime={activeRuntime}>
        <EditorUI />
      </ApiProvider>
    );

    vi.useFakeTimers();

    // Open mobile Media Library sheet from bottom tool bar ('Media')
    fireEvent.click(screen.getByRole('button', { name: 'Media' }));

    const mediaListbox = screen.getByRole('listbox', { name: 'Imported media items' });
    const mediaTiles = within(mediaListbox).getAllByRole('option');
    expect(mediaTiles.length).toBeGreaterThan(0);
    const firstTile = mediaTiles[0]!;

    // Hold pointer for > 520ms to trigger long-press multi-select
    fireEvent.pointerDown(firstTile, { pointerId: 1, button: 0, pointerType: 'touch' });
    act(() => {
      vi.advanceTimersByTime(600);
    });
    fireEvent.pointerUp(firstTile, { pointerId: 1, button: 0, pointerType: 'touch' });

    // Synthetic click immediately after pointerUp must NOT toggle the selected item off
    fireEvent.click(firstTile);

    expect(screen.queryByText(/selected/i)).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeNull();
  });

  it('adds editable "Your text" overlay, allows typography edits, keyboard nudge, and deletion', async () => {
    activeRuntime = createFixtureApiRuntime('loaded-photo');
    render(
      <ApiProvider runtime={activeRuntime}>
        <EditorUI />
      </ApiProvider>
    );

    const initialOverlayCount = Object.keys(activeRuntime.getProject().overlaysById).length;

    // Click Add Text button inside right inspector Overlays section
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add Text' }));
    });

    await waitFor(() => {
      expect(Object.keys(activeRuntime!.getProject().overlaysById).length).toBe(initialOverlayCount + 1);
    });
    const overlays = Object.values(activeRuntime.getProject().overlaysById);
    const overlay = overlays.find((o) => o.text === 'Your text')!;
    expect(overlay).toBeDefined();
    expect(activeRuntime.getSelection().itemType).toBe('overlay');

    // Inspector opens overlay controls -> update text content via Textarea
    const textInput = screen.getByLabelText('Overlay text content') as HTMLTextAreaElement;
    await act(async () => {
      fireEvent.change(textInput, { target: { value: 'Sunset Frame' } });
    });
    expect(activeRuntime.getProject().overlaysById[overlay.id]!.text).toBe('Sunset Frame');

    // Stage overlay bounding box responds to ArrowRight nudge and Delete key
    const overlayBoxes = screen.getAllByRole('button', { name: 'Select text overlay' });
    const stageOverlay =
      overlayBoxes.find((el) => el.textContent?.includes('Sunset Frame')) ??
      overlayBoxes[overlayBoxes.length - 1]!;
    const startX = activeRuntime.getProject().overlaysById[overlay.id]!.x;
    await act(async () => {
      fireEvent.keyDown(stageOverlay, { key: 'ArrowRight' });
    });
    expect(activeRuntime.getProject().overlaysById[overlay.id]!.x).toBeGreaterThan(startX);

    await act(async () => {
      fireEvent.keyDown(stageOverlay, { key: 'Delete' });
    });
    expect(Object.keys(activeRuntime.getProject().overlaysById).length).toBe(initialOverlayCount);
  });

  it('invokes hidden file input click synchronously when stage empty-state Browse files / Choose from device button receives pointerdown -> click', async () => {
    localStorage.setItem('frame-skip-hero', '1');
    const clickSpy = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
    const setPointerCaptureMock = vi.fn();
    const origSetPointerCapture = HTMLElement.prototype.setPointerCapture;
    HTMLElement.prototype.setPointerCapture = setPointerCaptureMock;

    try {
      // Desktop mode: button reads "Browse files"
      activeRuntime = createFixtureApiRuntime('empty');
      render(
        <ApiProvider runtime={activeRuntime}>
          <EditorUI />
        </ApiProvider>
      );

      const browseBtn = screen.getByTestId('stage-import-btn');
      expect(browseBtn.textContent).toContain('Browse files');
      fireEvent.pointerDown(browseBtn, { pointerId: 1, button: 0, clientX: 120, clientY: 120 });
      expect(setPointerCaptureMock).not.toHaveBeenCalled();
      fireEvent.pointerUp(browseBtn, { pointerId: 1, button: 0, clientX: 120, clientY: 120 });
      fireEvent.click(browseBtn);
      expect(clickSpy).toHaveBeenCalledTimes(1);

      cleanup();
      activeRuntime.dispose();

      // Touch mobile mode (390x844): button reads "Choose from device"
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 });
      window.matchMedia = vi.fn().mockImplementation((query: string) => ({
        matches: query.includes('pointer: coarse'),
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }));

      activeRuntime = createFixtureApiRuntime('empty');
      render(
        <ApiProvider runtime={activeRuntime}>
          <EditorUI />
        </ApiProvider>
      );

      const touchBtn = screen.getByTestId('stage-import-btn');
      expect(touchBtn.textContent).toContain('Choose from device');
      fireEvent.pointerDown(touchBtn, { pointerId: 2, pointerType: 'touch', clientX: 80, clientY: 80 });
      expect(setPointerCaptureMock).not.toHaveBeenCalled();
      fireEvent.pointerUp(touchBtn, { pointerId: 2, pointerType: 'touch', clientX: 80, clientY: 80 });
      fireEvent.click(touchBtn);
      expect(clickSpy).toHaveBeenCalledTimes(2);
    } finally {
      HTMLElement.prototype.setPointerCapture = origSetPointerCapture;
    }
  });

  it('keeps Sheet media search input focus across parent re-renders and import state updates', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 });
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('pointer: coarse'),
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }));

    activeRuntime = createFixtureApiRuntime('loaded-video-small');
    render(
      <ApiProvider runtime={activeRuntime}>
        <EditorUI />
      </ApiProvider>
    );

    fireEvent.click(screen.getByTestId('mobile-tool-media'));
    const searchInput = screen.getByLabelText('Search media library') as HTMLInputElement;
    searchInput.focus();
    expect(document.activeElement).toBe(searchInput);

    await act(async () => {
      fireEvent.change(searchInput, { target: { value: 'tone' } });
    });
    expect(document.activeElement).toBe(searchInput);

    // Simulate concurrent media import + mode/rename parent re-render changing Sheet onClose identity
    await act(async () => {
      await activeRuntime!.dispatch({
        id: 'importFiles',
        args: { files: [new File(['png'], 'extra.png', { type: 'image/png' })] },
      });
      await activeRuntime!.dispatch({ id: 'renameProject', args: { name: 'Mobile Re-render Check' } });
    });

    expect(screen.queryByTestId('mobile-sheet-panel')).not.toBeNull();
    expect(document.activeElement).toBe(searchInput);
    expect(searchInput.value).toBe('tone');
  });
});
