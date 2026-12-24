import type { ActorId, CommandController, SkillKind } from './contracts.ts';
import { KART_RULES } from './kartKernel.ts';

/**
 * A01 neutral controller for repeatable testing and first integration only.
 * A02 supplies distinct catalog AI styles through the same command contract.
 */
export function createBaselineAiController(actorId: ActorId): CommandController {
  return {
    commandsForTick(state) {
      if (state.status !== 'running') return [];
      const a = state.actors.find(actor => actor.actorId === actorId);
      const b = state.actors.find(actor => actor.actorId !== actorId);
      if (!a || !b) return [];
      const tick = state.tick + 1;
      const dx = b.position.x - a.position.x;
      const dy = b.position.y - a.position.y;
      const distance = Math.hypot(dx, dy);
      const approach = distance > 0
        ? ((a.velocity.x - b.velocity.x) * dx + (a.velocity.y - b.velocity.y) * dy) / distance
        : 0;
      const ready = (skill: SkillKind) => tick >= a.cooldownUntil[skill] && a.energy >= KART_RULES[skill].energyCost;
      let kind: SkillKind | null = null;
      if (distance <= KART_RULES.radius * 2 + 40 && approach > 35 && ready('shield')) kind = 'shield';
      else if (distance >= KART_RULES.radius * 2 + 80 && tick >= a.boostUntil && ready('boost')) kind = 'boost';
      return kind ? [{ actorId, tick, seq: a.lastCommandSeq + 1, kind }] : [];
    },
  };
}
