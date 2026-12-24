import type { AiStyle, Command, CommandController, MatchState, SkillKind } from '../../core/contracts.ts';

/** A02 controls skill decisions using public match state. The A01 kernel owns movement and command validity. */
export type AiStyleDefinition = Readonly<{
  id: AiStyle; name: string; description: string;
  decisionPeriod: number;
  boostMinEnergy: number; shieldMinEnergy: number;
  boostMinDistance: number; boostMaxDistance: number;
  shieldDistance: number;
  preferShield: boolean;
  shieldRequiresIncomingBoost: boolean;
}>;
const style = (definition: AiStyleDefinition): AiStyleDefinition => Object.freeze(definition);
export const AI_STYLES: Readonly<Record<AiStyle, AiStyleDefinition>> = Object.freeze({
  aggressive: style({
    id: 'aggressive', name: '进攻型', description: '常主动加速，近距离保护有限。',
    decisionPeriod: 12, boostMinEnergy: 30, shieldMinEnergy: 29,
    boostMinDistance: 0.28, boostMaxDistance: 0.70, shieldDistance: 0.34,
    preferShield: false, shieldRequiresIncomingBoost: true,
  }),
  steady: style({
    id: 'steady', name: '稳健型', description: '优先留能量保护自己，远距离才加速。',
    decisionPeriod: 12, boostMinEnergy: 65, shieldMinEnergy: 28,
    boostMinDistance: 0.52, boostMaxDistance: 1.5, shieldDistance: 0.38,
    preferShield: true, shieldRequiresIncomingBoost: false,
  }),
  nimble: style({
    id: 'nimble', name: '机动型', description: '中距离选择加速，近距离发现对手加速才防护。',
    decisionPeriod: 12, boostMinEnergy: 45, shieldMinEnergy: 32,
    boostMinDistance: 0.42, boostMaxDistance: 0.62, shieldDistance: 0.31,
    preferShield: true, shieldRequiresIncomingBoost: true,
  }),
});
/**
 * Threshold energies are conservative decisions, not skill costs. A01 owns actual
 * costs (baseline 26/22) and legality. Distance uses the virtual arena short side.
 * No RNG consumption, timers, mutable controller state, or direct state edits.
 */
export function createCatalogAiController(): CommandController {
  return {
    commandsForTick(state: MatchState): readonly Command[] {
      if (state.status !== 'running' || state.tick >= state.config.durationTicks) return [];
      const tick = state.tick + 1;
      const scale = Math.min(state.config.arena.width, state.config.arena.height);
      const commands: Command[] = [];
      for (const config of state.config.actors) {
        if (config.controller.kind !== 'ai') continue;
        const behavior = AI_STYLES[config.controller.style];
        if (!behavior || tick % behavior.decisionPeriod !== 0) continue;
        const actor = state.actors.find(candidate => candidate.actorId === config.actorId);
        const rival = state.actors.find(candidate => candidate.actorId !== config.actorId);
        if (!actor || !rival || actor.durability <= 0 || rival.durability <= 0) continue;
        const distance = Math.hypot(actor.position.x - rival.position.x, actor.position.y - rival.position.y) / scale;
        // Public cooldown timestamps refer to simulation ticks, not wall time.
        const boost = tick >= actor.cooldownUntil.boost && tick >= actor.boostUntil &&
          actor.energy >= behavior.boostMinEnergy && distance >= behavior.boostMinDistance && distance <= behavior.boostMaxDistance;
        const shield = tick >= actor.cooldownUntil.shield && tick >= actor.shieldUntil &&
          actor.energy >= behavior.shieldMinEnergy && distance <= behavior.shieldDistance &&
          (!behavior.shieldRequiresIncomingBoost || tick < rival.boostUntil);
        let kind: SkillKind | undefined;
        if (behavior.preferShield) kind = shield ? 'shield' : boost ? 'boost' : undefined;
        else kind = boost ? 'boost' : shield ? 'shield' : undefined;
        if (kind) {
          // At most one command per actor per tick; sequence=tick ensures a strict increase.
          commands.push({ actorId: actor.actorId, tick, seq: tick, kind });
        }
      }
      return commands;
    },
  };
}
