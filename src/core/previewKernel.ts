import type { MatchConfig, MatchEvent, MatchState, RuleKernel } from './contracts.ts';

/**
 * A00 transport preview only. No movement, collision, AI, cooldown, energy,
 * result or rewards are implemented here. A01 supplies the real RuleKernel.
 */
export const previewKernel: RuleKernel = {
  execution: 'preview',
  initialize(config: MatchConfig): MatchState {
    return {
      config, tick: 0, status: 'running', rngState: config.seed >>> 0, result: null,
      actors: config.actors.map((actor, index) => ({
        actorId: actor.actorId,
        lastCommandSeq: 0,
        position: { x: config.arena.width * (index === 0 ? 0.27 : 0.73), y: config.arena.height * 0.51 },
        velocity: { x: 0, y: 0 },
        heading: index === 0 ? 0 : Math.PI,
        durability: actor.stats.durability,
        maxDurability: actor.stats.durability,
        energy: actor.stats.energy,
        maxEnergy: actor.stats.energy,
        cooldownUntil: { boost: 0, shield: 0 },
        boostUntil: 0,
        shieldUntil: 0,
      })),
    };
  },
  step(state, commands) {
    if (state.status !== 'running' || state.tick >= state.config.durationTicks) {
      return { state, events: [] };
    }
    const tick = state.tick + 1;
    const events: MatchEvent[] = commands.map(command => ({
      kind: 'commandAccepted', tick, command,
    }));
    return { state: { ...state, tick }, events };
  },
};
