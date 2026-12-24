import type { ArenaId, DriverId, EquippedParts, MatchId, PartId } from '../core/contracts.ts';

export const SAVE_SCHEMA_VERSION = 2 as const;
export type OwnedPart = Readonly<{ partId: PartId; level: number }>;
export type SettingsV2 = Readonly<{
  muted: boolean;
  volume: number; // 0..1
  reducedMotion: boolean;
}>;
export type SaveV2 = Readonly<{
  schemaVersion: typeof SAVE_SCHEMA_VERSION;
  contentVersion: string;
  progress: Readonly<{
    stage: number;
    playedMatches: number;
    wins: number;
    completedStageIds: readonly string[];
  }>;
  scrap: number;
  vehicle: Readonly<{
    level: number;
    driverId: DriverId;
    color: 'blue' | 'orange';
    ownedParts: readonly OwnedPart[];
    equipped: EquippedParts;
  }>;
  unlocks: Readonly<{
    drivers: readonly DriverId[];
    arenas: readonly ArenaId[];
    workshopStage: 1 | 2 | 3;
    cosmetics: readonly string[];
  }>;
  settings: SettingsV2;
  settledMatchIds: readonly MatchId[];
}>;
export type LoadSaveResult = Readonly<
  { kind: 'loaded' | 'migrated' | 'new'; save: SaveV2 }
  | { kind: 'recovered'; save: SaveV2; reason: 'corrupt' | 'unsupported' | 'unavailable' }
>;
export type WriteSaveResult = Readonly<
  { ok: true } | { ok: false; reason: 'unavailable' | 'quota' }
>;
export interface SaveStore {
  load(): LoadSaveResult;
  write(save: SaveV2): WriteSaveResult;
}
