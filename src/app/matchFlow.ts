import { PRESETS, STARTER_LOADOUT, createStageMatchConfig, partLevelsFor } from '../content/catalog/index.ts';
import type { MatchConfig, MatchEvent, MatchState, SkillKind } from '../core/contracts.ts';
import { KART_RULES } from '../core/kartKernel.ts';

export const FIRST_STAGE = 1;
export const PLAYER_ID = 'player';
export const RIVAL_ID = 'rival';
export function createM1Config(matchId: string, stage = FIRST_STAGE): MatchConfig {
  return createStageMatchConfig({
    matchId, stage, playerId: 'local-player', playerColor: 'blue',
    build: { driverId: PRESETS.starter.driverId, equipped: STARTER_LOADOUT, levels: partLevelsFor(STARTER_LOADOUT) },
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
  // Shield lasts 1s: offer a readable window before projected contact.
  if (relative > 18 && gap / relative <= 0.83 && skillReadiness(state, 'shield').available) return 'shield';
  // Boost is best after separation, before closing to contact, not while already touching.
  if (relative > 12 && gap >= 42 && gap / relative <= 1.45 &&
      gap / relative > 0.45 && skillReadiness(state, 'boost').available) return 'boost';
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
