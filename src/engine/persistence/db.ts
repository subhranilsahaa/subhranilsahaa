import Dexie, { type Table } from 'dexie';
import type { ExportJob, MediaKind, Project, PreviewQuality, ThemeSetting, TierOverride } from '../project-model/types';

export interface StoredProjectRecord {
  id: string;
  name: string;
  updatedAt: number;
  project: Project;
  mediaRefs: StoredMediaRef[];
}

export interface StoredMediaRef {
  id: string;
  name: string;
  kind: MediaKind;
  mimeType: string;
  sizeBytes: number;
  checksum: string;
  width: number | null;
  height: number | null;
  durationSec: number | null;
  fps: number | null;
  hasAudio: boolean;
}

export interface StoredOriginalMediaRecord {
  id: string;
  name: string;
  kind: MediaKind;
  mimeType: string;
  sizeBytes: number;
  checksum: string;
  width: number | null;
  height: number | null;
  durationSec: number | null;
  fps: number | null;
  hasAudio: boolean;
  importedAt: number;
  blob: Blob;
}

export interface StoredDerivedCacheRecord {
  mediaId: string;
  proxyBlob: Blob | null;
  thumbnailDataUrl: string | null;
  thumbnailStripUrls: string[];
  waveformPeaks: number[] | null;
  sizeBytes: number;
  updatedAt: number;
}

export interface StoredExportRecord {
  id: string;
  job: ExportJob;
  blob: Blob | null;
  createdAt: number;
}

export interface StoredSettingsRecord {
  key: 'user-settings';
  theme: ThemeSetting;
  previewQuality: PreviewQuality;
  tierOverride: TierOverride;
  snapping: boolean;
  rippleMode: boolean;
  showSafeAreaGuides: boolean;
  showRuleOfThirdsGuides: boolean;
  loopPlayback?: boolean;
  followPlayhead?: boolean;
  stageMuted?: boolean;
  stageVolume?: number;
  autosaveEnabled?: boolean;
  autosaveIntervalSec?: number;
  reduceMotion?: boolean;
  defaultExportPreset?: string;
  language?: string;
}

export class FrameDatabase extends Dexie {
  projects!: Table<StoredProjectRecord, string>;
  mediaFiles!: Table<StoredOriginalMediaRecord, string>;
  derivedCache!: Table<StoredDerivedCacheRecord, string>;
  exportHistory!: Table<StoredExportRecord, string>;
  settings!: Table<StoredSettingsRecord, string>;

  constructor() {
    super('frame-media-editor-db');
    this.version(1).stores({
      projects: 'id, updatedAt, name',
      mediaFiles: 'id, checksum, importedAt, kind',
      derivedCache: 'mediaId, updatedAt',
      exportHistory: 'id, createdAt',
      settings: 'key',
    });
  }
}

let dbInstance: FrameDatabase | null = null;

export function getFrameDatabase(): FrameDatabase | null {
  if (typeof indexedDB === 'undefined') {
    return null;
  }
  if (!dbInstance) {
    dbInstance = new FrameDatabase();
  }
  return dbInstance;
}
