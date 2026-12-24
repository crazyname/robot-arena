import { PRESETS, STARTER_LOADOUT, createStageMatchConfig, partLevelsFor } from '../content/catalog/index.ts';
import type { MatchConfig, MatchEvent, MatchState, SkillKind } from '../core/contracts.ts';
import { KART_RULES } from '../core/kartKernel.ts';
import { buildFromSave } from '../progression/index.ts';
import type { SaveV2 } from '../persistence/contracts.ts';

export const FIRST_STAGE = 1;
export const PLAYER_ID = 'player';
export const RIVAL_ID = 'rival';
export function createM1Config(matchId: string, stage = FIRST_STAGE): MatchConfig {
  return createStageMatchConfig({
    matchId, stage, playerId: 'local-player', playerColor: 'blue',
    build: { driverId: PRESETS.starter.driverId, equipped: STARTER_LOADOUT, levels: partLevelsFor(STARTER_LOADOUT) },
  });
}

export function createSavedMatchConfig(save: SaveV2, matchId: string): MatchConfig {
  return createStageMatchConfig({
    matchId, stage: save.progress.stage, playerId: 'local-player',
    playerColor: save.vehicle.color, build: buildFromSave(save),
  });
}

export type SkillReadiness = Readonly<{ available: boolean; cooldownTicks: number; active: boolean; affordable: boolean }>;
export function skillReadiness(state: MatchState, kind: SkillKind): SkillReadiness {
  const actor = state.actors.find(item => item.actorId === PLAYER_ID)!;
  const tick = state.tick + 1;
  const cooldownTicks = Math.max(0, actor.cooldownUntil[kind] - tick);
  const active = tick < (kind === 'boost' ? actor.boostUntil : actor.shieldUntil);
  const affordable = actor.energy >= KART_RULES[kind].energyCost;
  return { available: state.status === 'running' && cooldownTicks === 0 && affordable, cooldownTicks, active, affordable };
}

/** Read-only tutorial cue from the visible, authoritative match state. Never auto-presses a skill. */
export type TimingCue = 'shield' | 'boost' | 'wait';
export function timingCue(state: MatchState): TimingCue {
  if (state.status !== 'running') return 'wait';
  const a = state.actors.find(item => item.actorId === PLAYER_ID)!;
  const b = state.actors.find(item => item.actorId === RIVAL_ID)!;
  const dx = b.position.x - a.position.x;
  const dy = b.position.y - a.position.y;
  const distance = Math.hypot(dx, dy);
  const relative = distance > 0 ? ((a.velocity.x - b.velocity.x) * dx + (a.velocity.y - b.velocity.y) * dy) / distance : 0;
  const gap = Math.max(0, distance - KART_RULES.radius * 2);
  // Open a preparation window early enough for a casual 300–500 ms reaction.
  // Do not require the precise short interval from the M1 prototype.
  const approaching = relative > 6;
  const timeToContact = gap / Math.max(relative, 22);
  if (approaching && timeToContact <= 1.32 && skillReadiness(state, 'shield').available) return 'shield';
  // Offer boost during useful separation/turnaround and early pursuit, not a
  // fleeting exact ETA threshold. The actual rule still controls energy/effects.
  if (gap >= 30 && (!approaching || timeToContact > 1.05) &&
      skillReadiness(state, 'boost').available) return 'boost';
  return 'wait';
}

export type MatchMetrics = {
  contacts: number; heavyContacts: number; boosts: number; shields: number; blocks: number;
};
export function newMatchMetrics(): MatchMetrics {
  return { contacts: 0, heavyContacts: 0, boosts: 0, shields: 0, blocks: 0 };
}
export function takeMatchEvents(metrics: MatchMetrics, events: readonly MatchEvent[]): void {
  for (const event of events) {
    if (event.kind === 'contact') { metrics.contacts++; if (event.intensity === 'heavy') metrics.heavyContacts++; }
    if (event.kind === 'skillUsed' && event.actorId === PLAYER_ID) {
      if (event.skill === 'boost') metrics.boosts++; else metrics.shields++;
    }
    if (event.kind === 'shieldBlocked' && event.actorId === PLAYER_ID) metrics.blocks++;
  }
}
