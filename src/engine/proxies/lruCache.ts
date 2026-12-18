export interface CachedMediaEntry {
  mediaId: string;
  originalBlob: Blob;
  proxyBlob: Blob | null;
  objectUrl: string | null;
  proxyObjectUrl: string | null;
  bitmap: ImageBitmap | null;
  audioBuffer: AudioBuffer | null;
  estimatedBytes: number;
  lastUsedAt: number;
}

export class MediaMemoryCache {
  private entries = new Map<string, CachedMediaEntry>();
  private budgetBytes: number;
  private totalBytes = 0;
  private listeners = new Set<() => void>();

  constructor(budgetBytes = 256 * 1024 * 1024) {
    this.budgetBytes = budgetBytes;
  }

  setBudgetBytes(budgetBytes: number): void {
    this.budgetBytes = Math.max(32 * 1024 * 1024, budgetBytes);
    this.evictIfNeeded();
    this.emit();
  }

  getBudgetBytes(): number {
    return this.budgetBytes;
  }

  getUsedBytes(): number {
    return this.totalBytes;
  }

  isMemoryWarning(): boolean {
    return this.totalBytes >= this.budgetBytes * 0.8;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  putOriginal(mediaId: string, originalBlob: Blob, proxyBlob: Blob | null = null): void {
    const existing = this.entries.get(mediaId);
    if (existing) {
      this.releaseEntryResources(existing);
      this.totalBytes -= existing.estimatedBytes;
    }

    const estimatedBytes =
      (originalBlob.size || 0) + (proxyBlob ? proxyBlob.size : 0);

    const entry: CachedMediaEntry = {
      mediaId,
      originalBlob,
      proxyBlob,
      objectUrl: null,
      proxyObjectUrl: null,
      bitmap: null,
      audioBuffer: null,
      estimatedBytes,
      lastUsedAt: Date.now(),
    };
    this.entries.set(mediaId, entry);
    this.totalBytes += estimatedBytes;
    this.evictIfNeeded(mediaId);
    this.emit();
  }

  setProxyBlob(mediaId: string, proxyBlob: Blob): void {
    const entry = this.entries.get(mediaId);
    if (!entry) return;
    if (entry.proxyObjectUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(entry.proxyObjectUrl);
      entry.proxyObjectUrl = null;
    }
    const prevSize = entry.proxyBlob?.size ?? 0;
    entry.proxyBlob = proxyBlob;
    entry.estimatedBytes += proxyBlob.size - prevSize;
    this.totalBytes += proxyBlob.size - prevSize;
    entry.lastUsedAt = Date.now();
    this.evictIfNeeded(mediaId);
    this.emit();
  }

  setBitmap(mediaId: string, bitmap: ImageBitmap): void {
    const entry = this.entries.get(mediaId);
    if (!entry) return;
    if (entry.bitmap) {
      entry.bitmap.close();
    } else {
      const approx = bitmap.width * bitmap.height * 4;
      entry.estimatedBytes += approx;
      this.totalBytes += approx;
    }
    entry.bitmap = bitmap;
    entry.lastUsedAt = Date.now();
    this.evictIfNeeded(mediaId);
    this.emit();
  }

  setAudioBuffer(mediaId: string, audioBuffer: AudioBuffer): void {
    const entry = this.entries.get(mediaId);
    if (!entry) return;
    const approx = audioBuffer.length * audioBuffer.numberOfChannels * 4;
    if (!entry.audioBuffer) {
      entry.estimatedBytes += approx;
      this.totalBytes += approx;
    }
    entry.audioBuffer = audioBuffer;
    entry.lastUsedAt = Date.now();
    this.evictIfNeeded(mediaId);
    this.emit();
  }

  getEntry(mediaId: string): CachedMediaEntry | null {
    const entry = this.entries.get(mediaId);
    if (!entry) return null;
    entry.lastUsedAt = Date.now();
    return entry;
  }

  getPlayableUrl(mediaId: string, preferProxy = true): string | null {
    const entry = this.entries.get(mediaId);
    if (!entry || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
      return null;
    }
    entry.lastUsedAt = Date.now();
    if (preferProxy && entry.proxyBlob) {
      if (!entry.proxyObjectUrl) {
        entry.proxyObjectUrl = URL.createObjectURL(entry.proxyBlob);
      }
      return entry.proxyObjectUrl;
    }
    if (!entry.objectUrl) {
      entry.objectUrl = URL.createObjectURL(entry.originalBlob);
    }
    return entry.objectUrl;
  }

  clearDerivedOnly(): void {
    for (const entry of this.entries.values()) {
      if (entry.proxyObjectUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(entry.proxyObjectUrl);
      }
      entry.proxyObjectUrl = null;
      if (entry.bitmap) {
        entry.bitmap.close();
        entry.bitmap = null;
      }
      entry.audioBuffer = null;
      entry.proxyBlob = null;
      this.totalBytes -= entry.estimatedBytes - entry.originalBlob.size;
      entry.estimatedBytes = entry.originalBlob.size;
    }
    this.totalBytes = Math.max(0, this.totalBytes);
    this.emit();
  }

  remove(mediaId: string): void {
    const entry = this.entries.get(mediaId);
    if (!entry) return;
    this.releaseEntryResources(entry);
    this.totalBytes = Math.max(0, this.totalBytes - entry.estimatedBytes);
    this.entries.delete(mediaId);
    this.emit();
  }

  clearAll(): void {
    for (const entry of this.entries.values()) {
      this.releaseEntryResources(entry);
    }
    this.entries.clear();
    this.totalBytes = 0;
    this.emit();
  }

  private evictIfNeeded(protectMediaId?: string): void {
    if (this.totalBytes <= this.budgetBytes) return;
    const sorted = Array.from(this.entries.values())
      .filter((e) => e.mediaId !== protectMediaId)
      .sort((a, b) => a.lastUsedAt - b.lastUsedAt);

    for (const entry of sorted) {
      if (this.totalBytes <= this.budgetBytes * 0.85) break;
      const freed = this.evictDerivedFromEntry(entry);
      if (freed === 0 && this.totalBytes > this.budgetBytes) {
        this.releaseEntryResources(entry);
        this.totalBytes = Math.max(0, this.totalBytes - entry.estimatedBytes);
        this.entries.delete(entry.mediaId);
      }
    }
  }

  private evictDerivedFromEntry(entry: CachedMediaEntry): number {
    let freed = 0;
    if (entry.bitmap) {
      const approx = entry.bitmap.width * entry.bitmap.height * 4;
      entry.bitmap.close();
      entry.bitmap = null;
      freed += approx;
    }
    if (entry.audioBuffer) {
      const approx = entry.audioBuffer.length * entry.audioBuffer.numberOfChannels * 4;
      entry.audioBuffer = null;
      freed += approx;
    }
    if (entry.proxyObjectUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(entry.proxyObjectUrl);
      entry.proxyObjectUrl = null;
    }
    if (entry.objectUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(entry.objectUrl);
      entry.objectUrl = null;
    }
    entry.estimatedBytes = Math.max(entry.originalBlob.size, entry.estimatedBytes - freed);
    this.totalBytes = Math.max(0, this.totalBytes - freed);
    return freed;
  }

  private releaseEntryResources(entry: CachedMediaEntry): void {
    if (entry.bitmap) {
      entry.bitmap.close();
      entry.bitmap = null;
    }
    entry.audioBuffer = null;
    if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      if (entry.objectUrl) URL.revokeObjectURL(entry.objectUrl);
      if (entry.proxyObjectUrl) URL.revokeObjectURL(entry.proxyObjectUrl);
    }
    entry.objectUrl = null;
    entry.proxyObjectUrl = null;
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}
