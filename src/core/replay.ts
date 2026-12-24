import type { MatchState, Replay, RuleKernel } from './contracts.ts';

export function compareCommands(a: Replay['commands'][number], b: Replay['commands'][number]): number {
  return a.tick - b.tick || (a.actorId < b.actorId ? -1 : a.actorId > b.actorId ? 1 : a.seq - b.seq);
}

/** Reapply the recorded commands without invoking controllers or using a clock. */
export function replayToTick(kernel: RuleKernel, replay: Replay, targetTick = replay.config.durationTicks): MatchState {
  if (!Number.isInteger(targetTick) || targetTick < 0 || targetTick > replay.config.durationTicks) {
    throw new Error('Invalid replay target tick');
  }
  let state = kernel.initialize(replay.config);
  const commands = [...replay.commands].sort(compareCommands);
  let i = 0;
  while (state.tick < targetTick && state.status === 'running') {
    const nextTick = state.tick + 1;
    const from = i;
    while (i < commands.length && commands[i]!.tick <= nextTick) i++;
    const step = kernel.step(state, commands.slice(from, i).filter(command => command.tick === nextTick));
    if (step.state.tick !== nextTick) throw new Error('Rule kernel did not advance exactly one tick');
    state = step.state;
  }
  return state;
}
