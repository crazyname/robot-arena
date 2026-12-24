import { CONTENT_VERSION } from '../core/contracts.ts';
import type { DriverId, MatchEvent, MatchResult, PartId, PartSlot } from '../core/contracts.ts';
import { SAVE_SCHEMA_VERSION } from '../persistence/contracts.ts';
import type { OwnedPart, SaveV2 } from '../persistence/contracts.ts';
import {
  INITIAL_DRIVER_ID, INITIAL_DRIVER_IDS, INITIAL_PART_IDS, INITIAL_SCRAP, REWARD_SCHEDULE,
  STARTER_LOADOUT, WORKSHOP_ARENA, eligibleDriverIds, eligiblePartIds, getDriver, getPart, getStage,
  upgradeCost, validateLoadout, workshopStageFor,
} from '../content/catalog/index.ts';
import type { VehicleBuild } from '../content/catalog/index.ts';
import type { ProgressChange, Progression, Settlement, SettlementChange, UpgradeQuote } from './contracts.ts';

/** New saves use A02 IDs only. Persistence owns load, migration and recovery of this serializable shape. */
export function createInitialSave(): SaveV2 {
  return {
    schemaVersion: SAVE_SCHEMA_VERSION, contentVersion: CONTENT_VERSION,
    progress: { stage: 1, playedMatches: 0, wins: 0, completedStageIds: [] },
    scrap: INITIAL_SCRAP,
    vehicle: {
      level: 1, driverId: INITIAL_DRIVER_ID, color: 'blue',
      ownedParts: INITIAL_PART_IDS.map(partId => ({ partId, level: 1 })),
      equipped: { ...STARTER_LOADOUT },
    },
    unlocks: {
      drivers: [...INITIAL_DRIVER_IDS], arenas: [WORKSHOP_ARENA.id], workshopStage: 1, cosmetics: [],
    },
    settings: { muted: false, volume: 0.8, reducedMotion: false },
    settledMatchIds: [],
  };
}

/** Convert save ownership/levels into A02's sole stat calculation interface. */
export function buildFromSave(save: SaveV2): VehicleBuild {
  const equipped = { ...save.vehicle.equipped };
  return {
    equipped, driverId: save.vehicle.driverId,
    levels: Object.fromEntries(save.vehicle.ownedParts.map(part => [part.partId, part.level])),
  };
}

/** Aggregate collection progress only, never an additional combat-stat multiplier. */
export function vehicleLevelFor(ownedParts: readonly OwnedPart[]): number {
  return 1 + ownedParts.reduce((level, part) => level + part.level - 1, 0);
}

export function getUpgradeQuote(save: SaveV2, partId: PartId): UpgradeQuote {
  const definition = getPart(partId);
  if (!definition) return { available: false, reason: 'invalid-part' };
  const part = save.vehicle.ownedParts.find(candidate => candidate.partId === partId);
  if (!part) return { available: false, reason: 'not-owned' };
  if (!Number.isInteger(part.level) || part.level < 1 || part.level > definition.maxLevel) {
    return { available: false, reason: 'invalid-part' };
  }
  if (part.level === definition.maxLevel) return { available: false, reason: 'max-level' };
  const cost = upgradeCost(partId, part.level);
  if (cost === undefined) return { available: false, reason: 'invalid-part' };
  if (save.scrap < cost) return { available: false, reason: 'insufficient-scrap' };
  return { available: true, cost, nextLevel: part.level + 1 };
}

export function equip(save: SaveV2, slot: PartSlot, partId: PartId): ProgressChange {
  const part = getPart(partId);
  if (!part) return { ok: false, reason: 'invalid-part' };
  if (part.slot !== slot) return { ok: false, reason: 'wrong-slot' };
  if (!save.vehicle.ownedParts.some(candidate => candidate.partId === partId)) return { ok: false, reason: 'not-owned' };
  const equipped = { ...save.vehicle.equipped, [slot]: partId };
  const validity = validateLoadout(equipped);
  if (!validity.ok) return {
    ok: false,
    reason: validity.reason === 'unknown-part' ? 'invalid-part' : validity.reason,
  };
  if (save.vehicle.equipped[slot] === partId) return { ok: true, save };
  return { ok: true, save: { ...save, vehicle: { ...save.vehicle, equipped } } };
}

export function upgrade(save: SaveV2, partId: PartId): ProgressChange {
  const quote = getUpgradeQuote(save, partId);
  if (!quote.available) return { ok: false, reason: quote.reason };
  const ownedParts = save.vehicle.ownedParts.map(part =>
    part.partId === partId ? { partId, level: quote.nextLevel } : part);
  return {
    ok: true, save: {
      ...save, scrap: save.scrap - quote.cost,
      vehicle: { ...save.vehicle, ownedParts, level: vehicleLevelFor(ownedParts) },
    },
  };
}

/** The driver must have been unlocked; no arbitrary IDs or combat multiplier are introduced. */
export function selectDriver(save: SaveV2, driverId: DriverId): ProgressChange {
  if (!getDriver(driverId) || !save.unlocks.drivers.includes(driverId)) return { ok: false, reason: 'not-owned' };
  if (save.vehicle.driverId === driverId) return { ok: true, save };
  return { ok: true, save: { ...save, vehicle: { ...save.vehicle, driverId } } };
}

export function setVehicleColor(save: SaveV2, color: SaveV2['vehicle']['color']): SaveV2 {
  return (color !== 'blue' && color !== 'orange') || color === save.vehicle.color
    ? save : { ...save, vehicle: { ...save.vehicle, color } };
}

function sameResult(a: MatchResult, b: MatchResult): boolean {
  return Boolean(a && b) && a.matchId === b.matchId && a.outcome === b.outcome && a.winnerActorId === b.winnerActorId
    && a.reason === b.reason && a.finishedTick === b.finishedTick;
}
function validSettlement(settlement: Settlement): boolean {
  const { result, playerActorId, stage, events } = settlement;
  if (!result || typeof result.matchId !== 'string' || !result.matchId.trim()
    || typeof playerActorId !== 'string' || !playerActorId.trim() || !Array.isArray(events)
    || !Number.isSafeInteger(stage) || stage < 1
    || !Number.isSafeInteger(result.finishedTick) || result.finishedTick < 1
    || result.finishedTick > getStage(stage).durationTicks
    || (result.reason !== 'durability' && result.reason !== 'timeout')
    || (result.outcome !== 'win' && result.outcome !== 'draw')) return false;
  const duration = getStage(stage).durationTicks;
  if (events.some(event => !event || typeof event !== 'object' || !Number.isSafeInteger(event.tick)
    || event.tick < 0 || event.tick > result.finishedTick)) return false;
  if (result.reason === 'timeout' && result.finishedTick !== duration) return false;
  if (result.outcome === 'draw' && result.winnerActorId !== null) return false;
  if (result.outcome === 'win' && (typeof result.winnerActorId !== 'string' || !result.winnerActorId.trim())) return false;
  const endings = events.filter(event => event.kind === 'ended');
  return endings.length === 1 && endings[0]!.tick === result.finishedTick && sameResult(endings[0]!.result, result);
}

/** Advice is conditional on recorded public events and actual ownership. No claim of win-rate benefit. */
function suggest(save: SaveV2, playerActorId: string, events: readonly MatchEvent[]): string {
  const owned = (id: PartId) => save.vehicle.ownedParts.some(part => part.partId === id);
  let lowEnergy = 0;
  let coolingDown = 0;
  let shields = 0;
  let damage = 0;
  let heavyContacts = 0;
  for (const event of events) {
    if (event.kind === 'commandRejected' && event.command.actorId === playerActorId) {
      if (event.reason === 'insufficient-energy') lowEnergy++;
      if (event.reason === 'cooldown') coolingDown++;
    }
    if (event.kind === 'shieldBlocked' && event.actorId === playerActorId) shields++;
    if (event.kind === 'durabilityChanged' && event.actorId === playerActorId && event.delta < 0) damage += -event.delta;
    if (event.kind === 'contact' && event.intensity === 'heavy' && event.actors.includes(playerActorId)) heavyContacts++;
  }
  if (lowEnergy) {
    return owned('power-endurance')
      ? '本局有能量不足的技能指令。比较长续动力盒（耐久、能量更高），留意配装预算和机动、冲击的损失。'
      : '本局有能量不足的技能指令。先比较当前动力盒的升级报价，选择适合的技能时机。';
  }
  if (heavyContacts && damage > 0) {
    return owned('bumper-cushion')
      ? '本局发生重碰且耐久下降。比较软垫保险杠（耐久、能量更高），更换前检查预算。'
      : '本局发生重碰且耐久下降。比较当前底盘或保险杠的升级报价。';
  }
  if (coolingDown) return '本局技能尚未冷却时有重复指令。先留意冷却指示，再比较工坊中的升级报价。';
  if (shields) return '本局护盾成功抵消碰撞。保留这个时机，改装前比较耐久与冲击的得失。';
  return '当前记录不足以定位具体失误。查看可用零件与升级报价，每次只改变一项配装以比较下一局。';
}

/**
 * Match ID dedup is checked before stage validation (a successful win can advance the stage).
 * This pure local ledger is not a multiplayer settlement authority.
 */
export function settle(save: SaveV2, settlement: Settlement): SettlementChange {
  const { result } = settlement;
  if (result && typeof result.matchId === 'string' && save.settledMatchIds.includes(result.matchId)) return { ok: false, reason: 'already-settled' };
  if (!validSettlement(settlement)) return { ok: false, reason: 'invalid-settlement' };
  if (settlement.stage !== save.progress.stage) return { ok: false, reason: 'stale-stage' };
  const win = result.outcome === 'win' && result.winnerActorId === settlement.playerActorId;
  const draw = result.outcome === 'draw';
  const stageId = getStage(settlement.stage).id;
  const firstClear = win && !save.progress.completedStageIds.includes(stageId);
  const scrap = REWARD_SCHEDULE.completion + (win ? REWARD_SCHEDULE.winBonus : draw ? REWARD_SCHEDULE.drawBonus : 0)
    + (firstClear ? REWARD_SCHEDULE.firstStageClearBonus : 0);
  const playedMatches = save.progress.playedMatches + 1;
  const wins = save.progress.wins + (win ? 1 : 0);
  const nextScrap = save.scrap + scrap;
  if (![playedMatches, wins, nextScrap].every(Number.isSafeInteger) || nextScrap < 0) {
    return { ok: false, reason: 'invalid-settlement' };
  }
  const ownedIds = new Set(save.vehicle.ownedParts.map(part => part.partId));
  const unlockedPartIds = eligiblePartIds(playedMatches).filter(partId => !ownedIds.has(partId));
  const ownedParts = [...save.vehicle.ownedParts, ...unlockedPartIds.map(partId => ({ partId, level: 1 }))];
  const drivers = [...new Set([...save.unlocks.drivers, ...eligibleDriverIds(playedMatches)])];
  const nextStage = win && settlement.stage < Number.MAX_SAFE_INTEGER ? settlement.stage + 1 : settlement.stage;
  const completedStageIds = firstClear ? [...save.progress.completedStageIds, stageId] : save.progress.completedStageIds;
  const saveAfter: SaveV2 = {
    ...save,
    progress: { stage: nextStage, playedMatches, wins, completedStageIds },
    scrap: nextScrap,
    vehicle: { ...save.vehicle, ownedParts },
    unlocks: { ...save.unlocks, drivers, workshopStage: workshopStageFor(playedMatches) },
    settledMatchIds: [...save.settledMatchIds, result.matchId],
  };
  return {
    ok: true, save: saveAfter,
    reward: { scrap, unlockedPartIds, suggestion: suggest(saveAfter, settlement.playerActorId, settlement.events) },
  };
}

export const progression: Progression = Object.freeze({ getUpgradeQuote, equip, upgrade, settle });
