import type { DriverId, PartId } from '../../core/contracts.ts';
import { STARTER_LOADOUT, getPart } from './parts.ts';

export const INITIAL_SCRAP = 0;
export const INITIAL_DRIVER_ID: DriverId = 'hammy';
export const INITIAL_DRIVER_IDS: readonly DriverId[] = Object.freeze(['hammy']);
export const INITIAL_PART_IDS: readonly PartId[] = Object.freeze(Object.values(STARTER_LOADOUT));

/** Progression prices and milestone data, not settlement logic. A04 owns writes and match deduplication. */
export const UPGRADE_COSTS = Object.freeze([12, 24, 40, 60]);
export const REWARD_SCHEDULE = Object.freeze({
  completion: 12,
  winBonus: 8,
  drawBonus: 4,
  firstStageClearBonus: 8,
});
export type PartUnlockMilestone = Readonly<{ playedMatches: number; partId: PartId }>;
export const PART_UNLOCKS: readonly PartUnlockMilestone[] = Object.freeze([
  { playedMatches: 1, partId: 'tires-swift' },
  { playedMatches: 2, partId: 'bumper-cushion' },
  { playedMatches: 3, partId: 'power-sprint' },
  { playedMatches: 5, partId: 'chassis-sturdy' },
  { playedMatches: 7, partId: 'bumper-spring' },
  { playedMatches: 9, partId: 'power-endurance' },
  { playedMatches: 12, partId: 'chassis-light' },
  { playedMatches: 15, partId: 'tires-grippy' },
].map(entry => Object.freeze(entry)));
export const DRIVER_UNLOCKS = Object.freeze([{ playedMatches: 4, driverId: 'rusty' } as const]);
export const WORKSHOP_MILESTONES = Object.freeze([
  Object.freeze({ playedMatches: 0, stage: 1 as const, name: '旧工具台' }),
  Object.freeze({ playedMatches: 5, stage: 2 as const, name: '零件架' }),
  Object.freeze({ playedMatches: 12, stage: 3 as const, name: '喷漆台' }),
]);

export function upgradeCost(partId: PartId, currentLevel: number): number | undefined {
  const part = getPart(partId);
  if (!part || !Number.isInteger(currentLevel) || currentLevel < 1 || currentLevel >= part.maxLevel) return undefined;
  return UPGRADE_COSTS[currentLevel - 1];
}
/** This returns all eligible IDs; A04 compares against already-owned IDs and grants only missing ones. */
export function eligiblePartIds(playedMatches: number): readonly PartId[] {
  return [...INITIAL_PART_IDS, ...PART_UNLOCKS.filter(entry => entry.playedMatches <= playedMatches).map(entry => entry.partId)];
}
export function eligibleDriverIds(playedMatches: number): readonly DriverId[] {
  return [...INITIAL_DRIVER_IDS, ...DRIVER_UNLOCKS.filter(entry => entry.playedMatches <= playedMatches).map(entry => entry.driverId)];
}
export function workshopStageFor(playedMatches: number): 1 | 2 | 3 {
  return playedMatches >= WORKSHOP_MILESTONES[2]!.playedMatches ? 3
    : playedMatches >= WORKSHOP_MILESTONES[1]!.playedMatches ? 2 : 1;
}
