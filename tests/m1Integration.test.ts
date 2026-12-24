import assert from 'node:assert/strict';
import test from 'node:test';
import { createM1Config, newMatchMetrics, skillReadiness, takeMatchEvents, timingCue } from '../src/app/matchFlow.ts';
import { createCatalogAiController, STARTER_LOADOUT } from '../src/content/catalog/index.ts';
import type { Command, MatchConfig } from '../src/core/contracts.ts';
import { TICK_RATE } from '../src/core/contracts.ts';
import { kartKernel } from '../src/core/kartKernel.ts';
import { replayToTick } from '../src/core/replay.ts';
type Policy = 'passive' | 'periodic' | 'cue';
function play(config: MatchConfig, policy: Policy) {
  const ai = createCatalogAiController();
  let state = kartKernel.initialize(config);
  let seq = 0;
  const commands: Command[] = [];
  const metrics = newMatchMetrics();
  while (state.status === 'running') {
    const tick = state.tick + 1;
    const input = [...ai.commandsForTick(state)];
    const skill = policy === 'cue' && tick % 16 === 0 ? timingCue(state) :
      policy === 'periodic' && tick % 240 === 1 ? 'boost' :
      policy === 'periodic' && tick % 300 === 95 ? 'shield' : 'wait';
    if (skill !== 'wait' && skillReadiness(state, skill).available)
      input.push({ actorId: 'player', tick, seq: ++seq, kind: skill });
    commands.push(...input);
    const next = kartKernel.step(state, input);
    state = next.state;
    takeMatchEvents(metrics, next.events);
    assert.ok(state.tick <= config.durationTicks);
  }
  assert.deepEqual(replayToTick(kartKernel, { config, commands }), state);
  assert.ok(state.result);
  return { state, metrics, result: state.result! };
}
test('M1 stage1 starter vs actual catalog steady AI rewards timing cues, no free wins', () => {
  const config = createM1Config('first-stage-test');
  assert.deepEqual(config.actors[0]!.equipped, STARTER_LOADOUT);
  assert.equal(config.actors[1]!.controller.kind, 'ai');
  const a = play(config, 'passive'), b = play(config, 'periodic'), c = play(config, 'cue');
  assert.equal(a.result.winnerActorId, 'rival');
  assert.equal(b.result.winnerActorId, 'rival');
  assert.equal(c.result.winnerActorId, 'player');
  assert.ok(c.metrics.blocks > b.metrics.blocks);
  console.log('M1 first-stage policy contrast:', JSON.stringify([a,b,c].map((r,i)=>({
    policy:['passive','periodic','cue'][i], winner:r.result.winnerActorId,seconds:r.result.finishedTick/TICK_RATE,
    playerHP:r.state.actors[0]!.durability,rivalHP:r.state.actors[1]!.durability,metrics:r.metrics,
  }))));
});
test('M1 real catalog stages 1–30 with actual AI complete and replay exactly', () => {
  const stats = Array.from({ length: 30 }, (_, i) => play(createM1Config('catalog-stage-' + (i + 1), i + 1), 'cue'));
  assert.equal(stats.length, 30);
  assert.ok(stats.every(x => x.metrics.contacts > 0));
  console.log('M1 catalog actual-stage replay:', JSON.stringify({
    finished:stats.length, exactReplay:stats.length, playerWins:stats.filter(x=>x.result.winnerActorId==='player').length,
    rivalWins:stats.filter(x=>x.result.winnerActorId==='rival').length, draws:stats.filter(x=>x.result.outcome==='draw').length,
    styles:'actual aggressive/steady/nimble', shortestSeconds:Math.min(...stats.map(x=>x.result.finishedTick/TICK_RATE)),
    longestSeconds:Math.max(...stats.map(x=>x.result.finishedTick/TICK_RATE)),
  }));
});
