import { CONTENT_VERSION, PART_SLOTS } from '../core/contracts.ts';
import { eligibleDriverIds, eligiblePartIds, getDriver, getPart, validateLoadout, workshopStageFor, WORKSHOP_ARENA } from '../content/catalog/index.ts';
import { createInitialSave, vehicleLevelFor } from '../progression/index.ts';
import { SAVE_SCHEMA_VERSION } from './contracts.ts';
import type { LoadSaveResult, SaveStore, SaveV2, SettingsV2, WriteSaveResult } from './contracts.ts';

export const SAVE_KEY = 'toy-kart-arena.save';
export const RECOVERY_KEY = SAVE_KEY + '.recovery';
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}
type RecordValue = Record<string, unknown>;
const isObject = (value: unknown): value is RecordValue => typeof value === 'object' && value !== null && !Array.isArray(value);
const whole = (value: unknown, min = 0): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= min;
const uniqueStrings = (value: unknown): value is string[] => Array.isArray(value) &&
  value.every(item => typeof item === 'string' && item.trim().length > 0) &&
  new Set(value).size === value.length;

function isSettings(value: unknown): value is SettingsV2 {
  return isObject(value) && typeof value.muted === 'boolean' && typeof value.reducedMotion === 'boolean' &&
    typeof value.volume === 'number' && Number.isFinite(value.volume) && value.volume >= 0 && value.volume <= 1;
}

/** Validate the complete persisted V2 shape before it can reach catalog or ledger code. */
export function isSaveV2(value: unknown): value is SaveV2 {
  if (!isObject(value) || value.schemaVersion !== SAVE_SCHEMA_VERSION || value.contentVersion !== CONTENT_VERSION ||
      !whole(value.scrap) || !isObject(value.progress) || !isObject(value.vehicle) || !isObject(value.unlocks) ||
      !isSettings(value.settings) || !uniqueStrings(value.settledMatchIds)) return false;
  const p = value.progress;
  const stage = p.stage;
  const v = value.vehicle;
  const u = value.unlocks;
  const driverIds = u.drivers;
  if (!whole(stage, 1) || !whole(p.playedMatches) || !whole(p.wins) || p.wins > p.playedMatches ||
      stage !== Math.min(Number.MAX_SAFE_INTEGER, p.wins + 1) ||
      !uniqueStrings(p.completedStageIds) || p.completedStageIds.length > p.wins ||
      p.completedStageIds.some(id => !/^stage-[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id.slice(6))) ||
        Number(id.slice(6)) >= stage) ||
      value.settledMatchIds.length !== p.playedMatches) return false;
  if (!whole(v.level, 1) || typeof v.driverId !== 'string' || !getDriver(v.driverId) ||
      (v.color !== 'blue' && v.color !== 'orange') || !Array.isArray(v.ownedParts) || !isObject(v.equipped) ||
      !uniqueStrings(driverIds) || !driverIds.includes(v.driverId) ||
      !uniqueStrings(u.arenas) || u.arenas.length !== 1 || u.arenas[0] !== WORKSHOP_ARENA.id ||
      !uniqueStrings(u.cosmetics) || u.workshopStage !== workshopStageFor(p.playedMatches)) return false;
  const eligibleDrivers = eligibleDriverIds(p.playedMatches);
  if (driverIds.length !== eligibleDrivers.length || eligibleDrivers.some(id => !driverIds.includes(id))) return false;
  const owned = new Map<string, number>();
  for (const part of v.ownedParts) {
    if (!isObject(part) || typeof part.partId !== 'string' || !whole(part.level, 1) ||
        owned.has(part.partId)) return false;
    const def = getPart(part.partId);
    if (!def || part.level > def.maxLevel) return false;
    owned.set(part.partId, part.level);
  }
  const eligible = eligiblePartIds(p.playedMatches);
  if (owned.size !== eligible.length || eligible.some(id => !owned.has(id))) return false;
  const equipped: Record<string, string> = {};
  for (const slot of PART_SLOTS) {
    const id = v.equipped[slot];
    if (typeof id !== 'string' || !owned.has(id)) return false;
    equipped[slot] = id;
  }
  if (!validateLoadout(equipped as SaveV2['vehicle']['equipped']).ok) return false;
  if (v.level !== vehicleLevelFor([...owned].map(([partId, level]) => ({ partId, level })))) return false;
  return true;
}

/**
 * No V1 game was shipped. The historical draft only identified settings/loadout/small progress
 * and did not freeze its economy schema. Preserve any fully valid V2-compatible record marked
 * V1, otherwise migrate only explicitly valid settings (never invent old reward history).
 */
function migrateV1(value: RecordValue): SaveV2 | null {
  const defaults = createInitialSave();
  const raw = value.settings;
  if (!isObject(raw) || typeof raw.muted !== 'boolean' || typeof raw.volume !== 'number' ||
      !Number.isFinite(raw.volume) || raw.volume < 0 || raw.volume > 1 ||
      (raw.reducedMotion !== undefined && typeof raw.reducedMotion !== 'boolean')) return null;
  const settings = { muted: raw.muted, volume: raw.volume, reducedMotion: raw.reducedMotion === true };
  const compatible = { ...value, schemaVersion: SAVE_SCHEMA_VERSION, contentVersion: CONTENT_VERSION, settings };
  return isSaveV2(compatible) ? compatible : { ...defaults, settings };
}
function reasonFor(error: unknown): 'quota' | 'unavailable' {
  return (isObject(error) && (error.name === 'QuotaExceededError' || error.name === 'NS_ERROR_DOM_QUOTA_REACHED')) ||
    (error instanceof Error && error.name === 'QuotaExceededError') ? 'quota' : 'unavailable';
}

export class LocalSaveStore implements SaveStore {
  private recoveryRaw: string | null = null;
  private readonly storage: KeyValueStorage | null;
  constructor(storage: KeyValueStorage | null) { this.storage = storage; }
  load(): LoadSaveResult {
    const fallback = createInitialSave();
    if (!this.storage) return { kind: 'recovered', save: fallback, reason: 'unavailable' };
    let raw: string | null;
    try { raw = this.storage.getItem(SAVE_KEY); }
    catch { return { kind: 'recovered', save: fallback, reason: 'unavailable' }; }
    if (raw === null) return { kind: 'new', save: fallback };
    let parsed: unknown;
    try { parsed = JSON.parse(raw); }
    catch { this.recoveryRaw = raw; return { kind: 'recovered', save: fallback, reason: 'corrupt' }; }
    if (isSaveV2(parsed)) return { kind: 'loaded', save: parsed };
    if (isObject(parsed) && parsed.schemaVersion === 1) {
      const migrated = migrateV1(parsed);
      if (migrated) {
        this.recoveryRaw = raw; // preserve the unmigrated original before the first subsequent write
        return { kind: 'migrated', save: migrated };
      }
    }
    this.recoveryRaw = raw;
    return {
      kind: 'recovered', save: fallback,
      reason: isObject(parsed) && whole(parsed.schemaVersion) &&
        (parsed.schemaVersion !== SAVE_SCHEMA_VERSION || parsed.contentVersion !== CONTENT_VERSION)
        ? 'unsupported' : 'corrupt',
    };
  }
  write(save: SaveV2): WriteSaveResult {
    if (!this.storage || !isSaveV2(save)) return { ok: false, reason: 'unavailable' };
    try {
      if (this.recoveryRaw !== null) {
        // Never overwrite a malformed/unsupported/old source until it has been preserved.
        let key = RECOVERY_KEY;
        let index = 1;
        while (this.storage.getItem(key) !== null && this.storage.getItem(key) !== this.recoveryRaw) {
          key = RECOVERY_KEY + '.' + index++;
        }
        if (this.storage.getItem(key) !== this.recoveryRaw) this.storage.setItem(key, this.recoveryRaw);
        this.recoveryRaw = null;
      }
      this.storage.setItem(SAVE_KEY, JSON.stringify(save));
      return { ok: true };
    } catch (error) { return { ok: false, reason: reasonFor(error) }; }
  }
}
export function createBrowserSaveStore(): SaveStore {
  try { return new LocalSaveStore(globalThis.localStorage); }
  catch { return new LocalSaveStore(null); }
}
