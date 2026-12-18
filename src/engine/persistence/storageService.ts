import {
  getFrameDatabase,
  type StoredDerivedCacheRecord,
  type StoredExportRecord,
  type StoredMediaRef,
  type StoredOriginalMediaRecord,
  type StoredProjectRecord,
  type StoredSettingsRecord,
} from './db';
import type { EditorMode, ExportJob, MediaItem, Project } from '../project-model/types';

export interface StorageUsageSummary {
  originalsBytes: number;
  derivedCacheBytes: number;
  totalBytes: number;
}

export class PersistenceService {
  private memoryProjects = new Map<string, StoredProjectRecord>();
  private memoryOriginals = new Map<string, StoredOriginalMediaRecord>();
  private memoryDerived = new Map<string, StoredDerivedCacheRecord>();
  private memoryExports = new Map<string, StoredExportRecord>();
  private memorySettings: StoredSettingsRecord | null = null;

  async saveProject(project: Project, mediaItems: MediaItem[]): Promise<void> {
    const mediaRefs: StoredMediaRef[] = mediaItems.map((m) => ({
      id: m.id,
      name: m.name,
      kind: m.kind,
      mimeType: m.mimeType,
      sizeBytes: m.sizeBytes,
      checksum: m.checksum,
      width: m.width,
      height: m.height,
      durationSec: m.durationSec,
      fps: m.fps,
      hasAudio: m.hasAudio,
    }));

    const record: StoredProjectRecord = {
      id: project.id,
      name: project.name,
      updatedAt: Date.now(),
      project: structuredClone({ ...project, dirty: false, lastSavedAt: Date.now() }),
      mediaRefs,
    };

    const db = getFrameDatabase();
    if (!db) {
      this.memoryProjects.set(record.id, record);
      return;
    }
    await db.projects.put(record);
  }

  async loadProject(projectId: string): Promise<StoredProjectRecord | null> {
    const db = getFrameDatabase();
    if (!db) {
      return this.memoryProjects.get(projectId) ?? null;
    }
    return (await db.projects.get(projectId)) ?? null;
  }

  async listProjects(): Promise<
    Array<{
      id: string;
      name: string;
      updatedAt: number;
      mode?: EditorMode;
      durationSec?: number;
      sizeBytes?: number;
      thumbnailDataUrl?: string | null;
    }>
  > {
    const db = getFrameDatabase();
    if (!db) {
      return Array.from(this.memoryProjects.values())
        .map((p) => {
          const thumbId =
            p.project.activePhotoMediaId ??
            p.mediaRefs.find((m) => m.kind !== 'audio')?.id;
          const derived = thumbId ? this.memoryDerived.get(thumbId) : undefined;
          const refsBytes = p.mediaRefs.reduce((acc, m) => acc + (m.sizeBytes || 0), 0);
          return {
            id: p.id,
            name: p.name,
            updatedAt: p.updatedAt,
            mode: p.project.mode,
            durationSec: p.project.durationSec,
            sizeBytes: refsBytes + JSON.stringify(p.project).length,
            thumbnailDataUrl: derived?.thumbnailDataUrl ?? null,
          };
        })
        .sort((a, b) => b.updatedAt - a.updatedAt);
    }
    const rows = await db.projects.orderBy('updatedAt').reverse().toArray();
    const out = [];
    for (const p of rows) {
      const thumbId =
        p.project.activePhotoMediaId ??
        p.mediaRefs.find((m) => m.kind !== 'audio')?.id;
      const derived = thumbId ? await db.derivedCache.get(thumbId) : undefined;
      const refsBytes = p.mediaRefs.reduce((acc, m) => acc + (m.sizeBytes || 0), 0);
      out.push({
        id: p.id,
        name: p.name,
        updatedAt: p.updatedAt,
        mode: p.project.mode,
        durationSec: p.project.durationSec,
        sizeBytes: refsBytes + JSON.stringify(p.project).length,
        thumbnailDataUrl: derived?.thumbnailDataUrl ?? null,
      });
    }
    return out;
  }

  async deleteProject(projectId: string): Promise<void> {
    const db = getFrameDatabase();
    if (!db) {
      this.memoryProjects.delete(projectId);
      return;
    }
    await db.projects.delete(projectId);
  }

  async saveOriginalMedia(item: MediaItem, blob: Blob): Promise<void> {
    const record: StoredOriginalMediaRecord = {
      id: item.id,
      name: item.name,
      kind: item.kind,
      mimeType: item.mimeType,
      sizeBytes: item.sizeBytes,
      checksum: item.checksum,
      width: item.width,
      height: item.height,
      durationSec: item.durationSec,
      fps: item.fps,
      hasAudio: item.hasAudio,
      importedAt: item.importedAt,
      blob,
    };

    const db = getFrameDatabase();
    if (!db) {
      this.memoryOriginals.set(record.id, record);
      return;
    }
    await db.mediaFiles.put(record);
  }

  async updateMediaMetadata(item: MediaItem): Promise<void> {
    const patch = {
      name: item.name,
      kind: item.kind,
      mimeType: item.mimeType,
      sizeBytes: item.sizeBytes,
      checksum: item.checksum,
      width: item.width,
      height: item.height,
      durationSec: item.durationSec,
      fps: item.fps,
      hasAudio: item.hasAudio,
    };
    const db = getFrameDatabase();
    if (!db) {
      const existing = this.memoryOriginals.get(item.id);
      if (existing) {
        this.memoryOriginals.set(item.id, { ...existing, ...patch });
      }
      return;
    }
    await db.mediaFiles.update(item.id, patch);
  }

  async getOriginalMedia(mediaId: string): Promise<StoredOriginalMediaRecord | null> {
    const db = getFrameDatabase();
    if (!db) {
      return this.memoryOriginals.get(mediaId) ?? null;
    }
    return (await db.mediaFiles.get(mediaId)) ?? null;
  }

  async findOriginalByChecksum(checksum: string): Promise<StoredOriginalMediaRecord | null> {
    const db = getFrameDatabase();
    if (!db) {
      for (const rec of this.memoryOriginals.values()) {
        if (rec.checksum === checksum) return rec;
      }
      return null;
    }
    return (await db.mediaFiles.where('checksum').equals(checksum).first()) ?? null;
  }

  async deleteOriginalMedia(mediaId: string): Promise<void> {
    const db = getFrameDatabase();
    if (!db) {
      this.memoryOriginals.delete(mediaId);
      this.memoryDerived.delete(mediaId);
      return;
    }
    await db.transaction('rw', db.mediaFiles, db.derivedCache, async () => {
      await db.mediaFiles.delete(mediaId);
      await db.derivedCache.delete(mediaId);
    });
  }

  async saveDerivedCache(record: StoredDerivedCacheRecord): Promise<void> {
    const db = getFrameDatabase();
    if (!db) {
      this.memoryDerived.set(record.mediaId, record);
      return;
    }
    await db.derivedCache.put(record);
  }

  async getDerivedCache(mediaId: string): Promise<StoredDerivedCacheRecord | null> {
    const db = getFrameDatabase();
    if (!db) {
      return this.memoryDerived.get(mediaId) ?? null;
    }
    return (await db.derivedCache.get(mediaId)) ?? null;
  }

  async clearDerivedCache(): Promise<void> {
    const db = getFrameDatabase();
    if (!db) {
      this.memoryDerived.clear();
      return;
    }
    await db.derivedCache.clear();
  }

  async getStorageUsage(): Promise<StorageUsageSummary> {
    const db = getFrameDatabase();
    if (!db) {
      let originalsBytes = 0;
      for (const r of this.memoryOriginals.values()) originalsBytes += r.sizeBytes;
      let derivedCacheBytes = 0;
      for (const r of this.memoryDerived.values()) derivedCacheBytes += r.sizeBytes;
      return { originalsBytes, derivedCacheBytes, totalBytes: originalsBytes + derivedCacheBytes };
    }
    const originals = await db.mediaFiles.toArray();
    const derived = await db.derivedCache.toArray();
    const originalsBytes = originals.reduce((sum, r) => sum + (r.sizeBytes || 0), 0);
    const derivedCacheBytes = derived.reduce((sum, r) => sum + (r.sizeBytes || 0), 0);
    return {
      originalsBytes,
      derivedCacheBytes,
      totalBytes: originalsBytes + derivedCacheBytes,
    };
  }

  async saveExportRecord(job: ExportJob, blob: Blob | null): Promise<void> {
    const record: StoredExportRecord = {
      id: job.id,
      job: structuredClone(job),
      blob,
      createdAt: job.completedAt ?? Date.now(),
    };
    const db = getFrameDatabase();
    if (!db) {
      this.memoryExports.set(record.id, record);
      return;
    }
    await db.exportHistory.put(record);
  }

  async listExportRecords(limit = 20): Promise<StoredExportRecord[]> {
    const db = getFrameDatabase();
    if (!db) {
      return Array.from(this.memoryExports.values())
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, limit);
    }
    return db.exportHistory.orderBy('createdAt').reverse().limit(limit).toArray();
  }

  async getExportRecord(jobId: string): Promise<StoredExportRecord | null> {
    const db = getFrameDatabase();
    if (!db) {
      return this.memoryExports.get(jobId) ?? null;
    }
    return (await db.exportHistory.get(jobId)) ?? null;
  }

  async deleteExportRecord(jobId: string): Promise<void> {
    const db = getFrameDatabase();
    if (!db) {
      this.memoryExports.delete(jobId);
      return;
    }
    await db.exportHistory.delete(jobId);
  }

  async saveSettings(settings: Omit<StoredSettingsRecord, 'key'>): Promise<void> {
    const record: StoredSettingsRecord = { key: 'user-settings', ...settings };
    const db = getFrameDatabase();
    if (!db) {
      this.memorySettings = record;
      return;
    }
    await db.settings.put(record);
  }

  async loadSettings(): Promise<StoredSettingsRecord | null> {
    const db = getFrameDatabase();
    if (!db) {
      return this.memorySettings;
    }
    return (await db.settings.get('user-settings')) ?? null;
  }

  async clearAllData(): Promise<void> {
    this.memoryProjects.clear();
    this.memoryOriginals.clear();
    this.memoryDerived.clear();
    this.memoryExports.clear();
    this.memorySettings = null;
    const db = getFrameDatabase();
    if (!db) return;
    await db.transaction(
      'rw',
      [db.projects, db.mediaFiles, db.derivedCache, db.exportHistory, db.settings],
      async () => {
        await db.projects.clear();
        await db.mediaFiles.clear();
        await db.derivedCache.clear();
        await db.exportHistory.clear();
        await db.settings.clear();
      }
    );
  }
}
