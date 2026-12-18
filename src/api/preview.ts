import { getActiveRuntime } from './runtime';
import type { AttachPreviewOptions } from './types';

export {
  containerPointToNormalizedMedia,
  containerRectToNormalizedCrop,
  normalizedCropToContainerRect,
  normalizedMediaToContainerPoint,
} from './helpers';

/**
 * Mounts the engine-owned preview renderer inside a UI container element.
 * @remarks Returns a cleanup `detach()` function that disposes observers and DOM nodes created by the engine.
 * @example
 * ```tsx
 * useEffect(() => {
 *   if (!ref.current) return;
 *   return attachPreview(ref.current, { mode: 'video' });
 * }, []);
 * ```
 */
export function attachPreview(
  containerEl: HTMLElement,
  options?: AttachPreviewOptions
): () => void {
  return getActiveRuntime().attachPreview(containerEl, options);
}

/**
 * Mounts an interactive inline preview of a finished export file inside `containerEl`.
 * @remarks Keeps Blob URL creation and revocation inside the engine so UI code never handles Blob URLs directly.
 * @example
 * ```tsx
 * useEffect(() => {
 *   if (!el || !resultFile) return;
 *   let cleanup: (() => void) | undefined;
 *   attachExportPreview(el, resultFile.jobId).then((fn) => { cleanup = fn; });
 *   return () => cleanup?.();
 * }, [resultFile?.jobId]);
 * ```
 */
export function attachExportPreview(
  containerEl: HTMLElement,
  jobId: string
): Promise<() => void> {
  return getActiveRuntime().attachExportPreview(containerEl, jobId);
}

/**
 * Triggers a local file download for a completed export job.
 * @remarks Engine manages temporary object URL creation and cleanup.
 * @example
 * ```ts
 * await downloadExportResult(resultFile.jobId, resultFile.filename);
 * ```
 */
export function downloadExportResult(jobId: string, filename: string): Promise<boolean> {
  return getActiveRuntime().downloadExportResult(jobId, filename);
}

/**
 * Shares a completed export file via the Web Share API when available (especially helpful on iOS Safari).
 * @remarks Returns `{ shared: false, reason }` if Web Share with files is unsupported in the current browser.
 * @example
 * ```ts
 * const res = await shareExportResult(resultFile.jobId, resultFile.filename);
 * ```
 */
export function shareExportResult(
  jobId: string,
  filename: string
): Promise<{ shared: boolean; reason?: string }> {
  return getActiveRuntime().shareExportResult(jobId, filename);
}

/**
 * Generates miniature color-preset preview data URLs for the currently active visual target.
 * @remarks Returns a map of preset IDs to encoded thumbnails without exposing raw canvas APIs to UI code.
 * @example
 * ```ts
 * const thumbs = getPresetThumbnails();
 * ```
 */
export function getPresetThumbnails(): Record<string, string> {
  return getActiveRuntime().getPresetThumbnails?.() ?? {};
}
