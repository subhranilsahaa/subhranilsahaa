import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider, createFixtureApiRuntime, type EditorApiRuntime } from '@api';
import EditorUI from '../../src/ui/index';

describe('Prompt 2: HomeScreen Hero & Onboarding', () => {
  const origMatchMedia = window.matchMedia;
  const origInnerWidth = window.innerWidth;
  const origInnerHeight = window.innerHeight;
  let activeRuntime: EditorApiRuntime | null = null;

  beforeEach(() => {
    localStorage.clear();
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
    window.matchMedia = origMatchMedia;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: origInnerWidth });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: origInnerHeight });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    window.history.replaceState({}, '', '/');
  });

  it('shows HomeScreen on empty project initial launch and hides on loaded project', () => {
    activeRuntime = createFixtureApiRuntime('empty');
    render(
      <ApiProvider runtime={activeRuntime}>
        <EditorUI />
      </ApiProvider>
    );
    expect(screen.queryByTestId('home-screen')).not.toBeNull();
    cleanup();
    activeRuntime.dispose();

    activeRuntime = createFixtureApiRuntime('loaded-video-small');
    render(
      <ApiProvider runtime={activeRuntime}>
        <EditorUI />
      </ApiProvider>
    );
    expect(screen.queryByTestId('home-screen')).toBeNull();
    expect(screen.queryByTestId('desktop-shell')).not.toBeNull();
  });

  it('lets the user return to HomeScreen via the Home button without losing project edits', async () => {
    activeRuntime = createFixtureApiRuntime('loaded-video-small');
    render(
      <ApiProvider runtime={activeRuntime}>
        <EditorUI />
      </ApiProvider>
    );

    await act(async () => {
      await activeRuntime!.dispatch({ id: 'renameProject', args: { name: 'Edited Cut' } });
    });

    expect(screen.queryByTestId('home-screen')).toBeNull();
    fireEvent.click(screen.getByTestId('topbar-home-btn'));

    expect(screen.queryByTestId('home-screen')).not.toBeNull();
    expect(screen.getAllByRole('button', { name: /Back to editor/i }).length).toBeGreaterThanOrEqual(1);
    expect(activeRuntime.getProject().name).toBe('Edited Cut');

    fireEvent.click(screen.getByTestId('home-skip-btn'));
    expect(screen.queryByTestId('home-screen')).toBeNull();
    expect(activeRuntime.getProject().name).toBe('Edited Cut');
  });

  it('persists "Don\'t show again" to localStorage and handles throwing Storage cleanly', () => {
    activeRuntime = createFixtureApiRuntime('empty');
    render(
      <ApiProvider runtime={activeRuntime}>
        <EditorUI />
      </ApiProvider>
    );

    const checkbox = screen.getByRole('checkbox', {
      name: /Don't show this welcome screen again on startup/i,
    }) as HTMLInputElement;
    expect(checkbox.checked).toBe(false);
    fireEvent.click(checkbox);
    expect(localStorage.getItem('frame-skip-hero')).toBe('1');

    cleanup();
    render(
      <ApiProvider runtime={activeRuntime}>
        <EditorUI />
      </ApiProvider>
    );
    expect(screen.queryByTestId('home-screen')).toBeNull();

    cleanup();
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });

    expect(() => {
      render(
        <ApiProvider runtime={activeRuntime!}>
          <EditorUI />
        </ApiProvider>
      );
    }).not.toThrow();

    expect(screen.queryByTestId('home-screen')).not.toBeNull();
    const fallbackCheckbox = screen.getByRole('checkbox', {
      name: /Don't show this welcome screen again on startup/i,
    });
    expect(() => fireEvent.click(fallbackCheckbox)).not.toThrow();
  });

  it('clicking a mode card sets editor mode and transitions to editor', async () => {
    activeRuntime = createFixtureApiRuntime('empty');
    render(
      <ApiProvider runtime={activeRuntime}>
        <EditorUI />
      </ApiProvider>
    );

    await act(async () => {
      fireEvent.click(screen.getByTestId('home-mode-card-photo'));
    });

    await waitFor(() => {
      expect(activeRuntime!.getProject().mode).toBe('photo');
      expect(screen.queryByTestId('home-screen')).toBeNull();
    });
  });

  it('renders Recent projects cards and opens the selected saved project', async () => {
    activeRuntime = createFixtureApiRuntime('empty');
    render(
      <ApiProvider runtime={activeRuntime}>
        <EditorUI />
      </ApiProvider>
    );

    await waitFor(() => {
      expect(screen.queryByTestId('home-recent-projects-grid')).not.toBeNull();
    });

    const savedList = activeRuntime.getSavedProjects();
    expect(savedList.length).toBeGreaterThan(0);
    const firstSaved = savedList[0]!;
    const openBtn = screen.getByTestId(`home-open-project-${firstSaved.id}`);

    await act(async () => {
      fireEvent.click(openBtn);
    });

    await waitFor(() => {
      expect(screen.queryByTestId('home-screen')).toBeNull();
    });
  });

  it('supports drag-over and drop on Home dropzone to switch to best-fit mode and import files', async () => {
    activeRuntime = createFixtureApiRuntime('empty');
    const dispatchSpy = vi.spyOn(activeRuntime, 'dispatch');
    render(
      <ApiProvider runtime={activeRuntime}>
        <EditorUI />
      </ApiProvider>
    );

    const dropzone = screen.getByTestId('home-dropzone');
    const photoFile = new File(['img-bytes'], 'vacation.png', { type: 'image/png' });

    fireEvent.dragOver(dropzone, { dataTransfer: { files: [photoFile] } });
    await act(async () => {
      fireEvent.drop(dropzone, { dataTransfer: { files: [photoFile] } });
    });

    await waitFor(() => {
      expect(dispatchSpy).toHaveBeenCalledWith({ id: 'setEditorMode', args: { mode: 'photo' } });
      expect(dispatchSpy).toHaveBeenCalledWith({ id: 'importFiles', args: { files: [photoFile] } });
      expect(screen.queryByTestId('home-screen')).toBeNull();
    });
  });

  it('respects prefers-reduced-motion and pauses hero visual when document is hidden', async () => {
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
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

    const root = screen.getByTestId('main-editor-ui');
    expect(root.getAttribute('data-reduce-motion')).toBe('false');

    await act(async () => {
      await activeRuntime!.dispatch({ id: 'updateSettings', args: { patch: { reduceMotion: true } } });
    });
    expect(screen.getByTestId('main-editor-ui').getAttribute('data-reduce-motion')).toBe('true');

    const visual = screen.getByTestId('hero-preview-visual');
    expect(visual.getAttribute('data-hero-paused')).toBe('false');

    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });

    expect(screen.getByTestId('hero-preview-visual').getAttribute('data-hero-paused')).toBe('true');
  });
});
