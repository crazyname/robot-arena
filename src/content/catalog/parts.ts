import { CONTENT_VERSION, PART_SLOTS } from '../../core/contracts.ts';
import type { DriverId, EquippedParts, PartId, PartSlot, VehicleStats } from '../../core/contracts.ts';
import type { Catalog, DriverDefinition, PartDefinition } from './contracts.ts';

/** All values describe fictional game points, not physical parameters. */
const stats = (durability: number, mobility: number, impact: number, energy: number): VehicleStats =>
  Object.freeze({ durability, mobility, impact, energy });
const part = (
  slot: PartSlot, suffix: string, name: string, description: string, budget: number,
  values: VehicleStats,
): PartDefinition => {
  const id = slot + '-' + suffix;
  return Object.freeze({ id, slot, name, description, visualKey: id, budget, stats: values, maxLevel: 5 });
};
export const LOADOUT_BUDGET = 14;
export const STAT_CAPS = stats(150, 80, 80, 150);
export const LEVEL_MULTIPLIERS = Object.freeze([1, 1.10, 1.17, 1.22, 1.25]);

export const PARTS: readonly PartDefinition[] = Object.freeze([
  part('chassis', 'balanced', '标准底盘', '四项均衡，适合初次上场。', 3, stats(38, 12, 8, 20)),
  part('chassis', 'light', '轻巧底盘', '提高机动、能量，降低耐久、冲击。', 4, stats(30, 20, 6, 24)),
  part('chassis', 'sturdy', '稳固底盘', '提高耐久、冲击，降低机动、能量。', 4, stats(48, 6, 12, 15)),
  part('tires', 'balanced', '标准轮胎', '兼顾机动和其他属性。', 3, stats(15, 20, 10, 15)),
  part('tires', 'swift', '轻快轮胎', '提高机动、能量，降低耐久、冲击。', 4, stats(11, 28, 6, 18)),
  part('tires', 'grippy', '稳重轮胎', '提高耐久、冲击，降低机动、能量。', 4, stats(20, 14, 15, 12)),
  part('bumper', 'balanced', '标准保险杠', '均衡防护与碰撞反馈。', 3, stats(30, 7, 20, 10)),
  part('bumper', 'cushion', '软垫保险杠', '提高耐久、能量，降低机动、冲击。', 4, stats(38, 5, 15, 14)),
  part('bumper', 'spring', '弹弹保险杠', '提高机动、冲击，降低耐久、能量。', 4, stats(24, 10, 27, 6)),
  part('power', 'balanced', '标准动力盒', '能量充足，四项取舍较少。', 3, stats(17, 11, 12, 55)),
  part('power', 'sprint', '冲刺动力盒', '提高机动、冲击，降低耐久、能量。', 4, stats(12, 16, 18, 49)),
  part('power', 'endurance', '长续动力盒', '提高耐久、能量，降低机动、冲击。', 4, stats(20, 8, 9, 64)),
]);
function driver(id: DriverId, name: string, statsModifier: VehicleStats): DriverDefinition {
  return Object.freeze({
    id, name, portraitKey: 'portrait-' + id, driverVisualKey: 'driver-' + id, statsModifier,
  });
}
export const DRIVERS: readonly DriverDefinition[] = Object.freeze([
  driver('hammy', '哈米', stats(2, 0, -2, 0)),
  driver('rusty', '鲁斯蒂', stats(-2, 0, 2, 0)),
]);
export const V2_CATALOG: Catalog = Object.freeze({ contentVersion: CONTENT_VERSION, parts: PARTS, drivers: DRIVERS });

const partsById = new Map(PARTS.map(p => [p.id, p]));
const driversById = new Map(DRIVERS.map(d => [d.id, d]));
export function getPart(id: PartId): PartDefinition | undefined { return partsById.get(id); }
export function getDriver(id: DriverId): DriverDefinition | undefined { return driversById.get(id); }

export const STARTER_LOADOUT: EquippedParts = Object.freeze({
  chassis: 'chassis-balanced', tires: 'tires-balanced', bumper: 'bumper-balanced', power: 'power-balanced',
});
export type PresetId = 'starter' | 'aggressive' | 'steady' | 'nimble';
export type LoadoutPreset = Readonly<{
  id: PresetId; name: string; driverId: DriverId; equipped: EquippedParts;
  tradeoff: string;
}>;
function preset(
  id: PresetId, name: string, driverId: DriverId, changes: Partial<EquippedParts>, tradeoff: string,
): LoadoutPreset {
  return Object.freeze({ id, name, driverId, equipped: Object.freeze({ ...STARTER_LOADOUT, ...changes }), tradeoff });
}
export const PRESETS: Readonly<Record<PresetId, LoadoutPreset>> = Object.freeze({
  starter: preset('starter', '基础均衡', 'hammy', {}, '耐久与能量充足，保留两点预算。'),
  aggressive: preset('aggressive', '冲刺碰撞', 'rusty', { bumper: 'bumper-spring', power: 'power-sprint' },
    '冲击与机动更高，但耐久、能量更低。'),
  steady: preset('steady', '稳健防守', 'hammy', { chassis: 'chassis-sturdy', bumper: 'bumper-cushion' },
    '耐久更高，但机动及能量略低。'),
  nimble: preset('nimble', '轻巧灵活', 'rusty', { chassis: 'chassis-light', tires: 'tires-swift' },
    '机动与能量更高，但耐久、冲击更低。'),
});

export type LoadoutValidation = Readonly<
  { ok: true; budget: number; remaining: number } |
  { ok: false; reason: 'unknown-part' | 'wrong-slot'; slot: PartSlot; partId: PartId } |
  { ok: false; reason: 'over-budget'; budget: number; limit: number }
>;
export function validateLoadout(equipped: EquippedParts): LoadoutValidation {
  let budget = 0;
  for (const slot of PART_SLOTS) {
    const id = equipped[slot];
    const selected = getPart(id);
    if (!selected) return { ok: false, reason: 'unknown-part', slot, partId: id };
    if (selected.slot !== slot) return { ok: false, reason: 'wrong-slot', slot, partId: id };
    budget += selected.budget;
  }
  return budget > LOADOUT_BUDGET
    ? { ok: false, reason: 'over-budget', budget, limit: LOADOUT_BUDGET }
    : { ok: true, budget, remaining: LOADOUT_BUDGET - budget };
}
export type PartLevels = Readonly<Partial<Record<PartId, number>>>;
export function partLevelsFor(equipped: EquippedParts, level = 1): PartLevels {
  if (!Number.isInteger(level) || level < 1 || level > LEVEL_MULTIPLIERS.length) throw new Error('Invalid part level');
  return Object.fromEntries(PART_SLOTS.map(slot => [equipped[slot], level]));
}
export function getPartStats(partId: PartId, level: number): VehicleStats {
  const definition = getPart(partId);
  if (!definition || !Number.isInteger(level) || level < 1 || level > definition.maxLevel) {
    throw new Error('Invalid part or level: ' + partId + ' @ ' + level);
  }
  const multiplier = LEVEL_MULTIPLIERS[level - 1]!;
  const raw = definition.stats;
  // Do not round each contribution: small gains must survive summation.
  return stats(raw.durability * multiplier, raw.mobility * multiplier, raw.impact * multiplier, raw.energy * multiplier);
}
export type VehicleBuild = Readonly<{
  equipped: EquippedParts;
  driverId: DriverId;
  levels: PartLevels;
}>;
/** Owns the sole catalog stat calculation: one contribution per legal slot, then small driver modifier and cap. */
export function calculateVehicleStats(build: VehicleBuild): VehicleStats {
  const validity = validateLoadout(build.equipped);
  if (!validity.ok) throw new Error('Invalid loadout: ' + validity.reason);
  const driverDefinition = getDriver(build.driverId);
  if (!driverDefinition) throw new Error('Unknown driver: ' + build.driverId);
  const total = { ...driverDefinition.statsModifier };
  for (const slot of PART_SLOTS) {
    const id = build.equipped[slot];
    const values = getPartStats(id, build.levels[id] ?? 1);
    total.durability += values.durability;
    total.mobility += values.mobility;
    total.impact += values.impact;
    total.energy += values.energy;
  }
  return stats(
    Math.min(STAT_CAPS.durability, Math.round(total.durability)),
    Math.min(STAT_CAPS.mobility, Math.round(total.mobility)),
    Math.min(STAT_CAPS.impact, Math.round(total.impact)),
    Math.min(STAT_CAPS.energy, Math.round(total.energy)),
  );
}
