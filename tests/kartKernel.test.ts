import assert from 'node:assert/strict';
import test from 'node:test';
import { LocalSession } from '../src/app/session/localSession.ts';
import { createPreviewConfig } from '../src/content/catalog/preview.ts';
import type { ActorState, Command, CommandController, MatchEvent, MatchState, Replay } from '../src/core/contracts.ts';
import { TICK_RATE } from '../src/core/contracts.ts';
import { createBaselineAiController } from '../src/core/baselineController.ts';
import { kartKernel, KART_RULES } from '../src/core/kartKernel.ts';
import { replayToTick } from '../src/core/replay.ts';
import type { TickScheduler } from '../src/platform/tickScheduler.ts';

const initial = (seed = 1, durationTicks = 9000) => kartKernel.initialize({
  ...createPreviewConfig('rules-test', seed), durationTicks,
});
const cmd = (tick: number, seq: number, kind: Command['kind'] = 'boost', actorId = 'player'): Command =>
  ({ tick, seq, kind, actorId });
const eventKinds = (events: readonly MatchEvent[]) => events.map(x => x.kind);
const rejection = (events: readonly MatchEvent[]) => events.filter(e => e.kind === 'commandRejected').map(e => e.reason);
const replaceActor = (state: MatchState, index: number, change: Partial<ActorState>): MatchState =>
  ({ ...state, actors: state.actors.map((a, i) => i === index ? { ...a, ...change } : a) });
function contactState(shield = false): MatchState {
  let s = initial();
  s = replaceActor(s, 0, { position: { x: 180 - KART_RULES.radius - 0.5, y: 215 }, velocity: { x: 65, y: 0 }, heading: 0,
    shieldUntil: shield ? 60 : 0 });
  s = replaceActor(s, 1, { position: { x: 180 + KART_RULES.radius + 0.5, y: 215 }, velocity: { x: -65, y: 0 }, heading: Math.PI });
  return s;
}

test('seeded initialization is reproducible, distinct seeds vary positions, step is pure', () => {
  const one = initial(123);
  assert.deepEqual(one, initial(123));
  assert.notDeepEqual(one.actors.map(a => a.position), initial(124).actors.map(a => a.position));
  const old = structuredClone(one);
  const next = kartKernel.step(one, []);
  assert.deepEqual(one, old);
  assert.equal(next.state.tick, 1);
  assert.notDeepEqual(next.state.actors[0]?.position, one.actors[0]?.position);
  assert.equal(next.state.actors[0]?.lastCommandSeq, 0);
});

test('boost/shield use real resource and windows; duplicate, cooldown and malformed input rejected', () => {
  const g = initial();
  const used = kartKernel.step(g, [cmd(1, 1), cmd(1, 2, 'shield')]);
  const player = used.state.actors[0]!;
  assert.equal(player.energy, 100 - KART_RULES.boost.energyCost - KART_RULES.shield.energyCost);
  assert.equal(player.lastCommandSeq, 2);
  assert.equal(player.boostUntil, 1 + KART_RULES.boost.durationTicks);
  assert.equal(player.shieldUntil, 1 + KART_RULES.shield.durationTicks);
  assert.equal(player.cooldownUntil.boost, 1 + KART_RULES.boost.cooldownTicks);
  assert.equal(player.cooldownUntil.shield, 1 + KART_RULES.shield.cooldownTicks);
  assert.equal(used.events.filter(e => e.kind === 'skillUsed').length, 2);
  assert.ok(Math.hypot(player.velocity.x, player.velocity.y) > Math.hypot(kartKernel.step(g, []).state.actors[0]!.velocity.x, kartKernel.step(g, []).state.actors[0]!.velocity.y));
  const invalid = kartKernel.step(used.state, [
    cmd(2, 1), cmd(2, 3), cmd(3, 5),
    cmd(2, 4, 'shield', 'missing'), { ...cmd(2, 4), kind: 'invalid' as Command['kind'] },
  ]);
  assert.deepEqual(rejection(invalid.events).sort(), ['cooldown','invalid-kind','invalid-sequence','invalid-tick','unknown-actor'].sort());
  assert.equal(invalid.state.actors[0]?.lastCommandSeq, 3);
  assert.equal(invalid.events.filter(e => e.kind === 'skillUsed').length, 0);
});

test('low energy cannot go negative; cooldown equality allows skill', () => {
  let low = replaceActor(initial(), 0, { energy: 0, maxEnergy: 10 });
  let state = kartKernel.step(low, [cmd(1, 1)]).state;
  assert.ok(state.actors[0]!.energy > 0 && state.actors[0]!.energy < 1);
  assert.equal(state.actors[0]!.lastCommandSeq, 1);
  low = replaceActor(state, 0, { energy: 0, maxEnergy: 10 });
  const denied = kartKernel.step(low, [cmd(2, 2, 'shield')]);
  assert.deepEqual(rejection(denied.events), ['insufficient-energy']);
  assert.equal(denied.state.actors[0]!.energy >= 0, true);
  let ready = replaceActor(initial(), 0, { cooldownUntil: { boost: 1, shield: 0 } });
  const allowed = kartKernel.step(ready, [cmd(1, 1)]);
  assert.ok(eventKinds(allowed.events).includes('skillUsed'));
});

test('actual toy contact separates and rebounds carts, durability changes, shield reduces damage', () => {
  const plain = kartKernel.step(contactState(), []);
  assert.ok(eventKinds(plain.events).includes('contact'));
  assert.equal(plain.events.filter(e => e.kind === 'durabilityChanged').length, 2);
  const [a, b] = plain.state.actors;
  assert.ok(a!.durability < a!.maxDurability && b!.durability < b!.maxDurability);
  assert.ok(a!.velocity.x < 0 && b!.velocity.x > 0);
  assert.ok(Math.hypot(a!.position.x - b!.position.x, a!.position.y - b!.position.y) >= KART_RULES.radius * 2);
  const protectedStep = kartKernel.step(contactState(true), []);
  assert.ok(eventKinds(protectedStep.events).includes('shieldBlocked'));
  assert.ok(protectedStep.state.actors[0]!.durability > a!.durability);
  assert.equal(protectedStep.state.actors[1]!.durability, b!.durability);
});

test('terminal durability, draw, timeout by ratio, and unique end event', () => {
  const one = replaceActor(contactState(), 0, { durability: 0.2 });
  const done = kartKernel.step(one, []);
  assert.equal(done.state.status, 'finished');
  assert.equal(done.state.result?.winnerActorId, 'rival');
  assert.equal(done.state.result?.reason, 'durability');
  assert.equal(done.events.filter(e => e.kind === 'ended').length, 1);
  const after = kartKernel.step(done.state, [cmd(2, 1)]);
  assert.strictEqual(after.state, done.state);
  assert.deepEqual(after.events, []);
  const draw = kartKernel.step(replaceActor(one, 1, { durability: 0.2 }), []);
  assert.equal(draw.state.result?.outcome, 'draw');
  assert.equal(draw.state.result?.winnerActorId, null);
  let timeout = initial(1, 1);
  timeout = replaceActor(timeout, 0, { durability: 80, maxDurability: 100 });
  timeout = replaceActor(timeout, 1, { durability: 90, maxDurability: 150 });
  const timerWin = kartKernel.step(timeout, []);
  assert.equal(timerWin.state.result?.winnerActorId, 'player');
  assert.equal(timerWin.state.result?.reason, 'timeout');
  assert.equal(timerWin.state.result?.finishedTick, 1);
  assert.equal(kartKernel.step(initial(1, 1), []).state.result?.outcome, 'draw');
});

test('config rejects invalid arena or zero durability and wall bound prevents escape', () => {
  assert.throws(() => kartKernel.initialize({ ...createPreviewConfig('bad'), arena: { id: 'bad', width: 30, height: 30 } }));
  const config = createPreviewConfig('bad-stats');
  assert.throws(() => kartKernel.initialize({ ...config,
    actors: config.actors.map(a => ({ ...a, stats: { ...a.stats, durability: 0 } })) }));
  let state = initial();
  state = replaceActor(state, 0, { position: { x: KART_RULES.radius + 0.1, y: 120 }, velocity: { x: -100, y: 0 } });
  const step = kartKernel.step(state, []);
  assert.ok(step.state.actors[0]!.position.x >= KART_RULES.radius);
  assert.ok(step.state.actors[0]!.velocity.x > 0);
});

test('real LocalSession commands and replay use the injected game kernel', () => {
  let callback: (() => void) | undefined;
  const scheduler: TickScheduler = {
    start(fn) { callback = fn; return () => { callback = undefined; }; },
  };
  const session = new LocalSession(kartKernel, scheduler, [createBaselineAiController('rival')]);
  session.start(createPreviewConfig('actual-session', 11));
  assert.equal(session.getSnapshot()?.execution, 'rules');
  assert.deepEqual(session.sendCommand(cmd(1, 1)), { status: 'queued' });
  callback?.();
  assert.ok(eventKinds(session.getSnapshot()!.events).includes('skillUsed'));
  for (let i = 0; i < 120; i++) callback?.();
  assert.deepEqual(replayToTick(kartKernel, session.getReplay()!, 121), session.getSnapshot()!.state);
  session.close();
  assert.equal(callback, undefined);
});

test('symmetric passive carts draw; the same timed skills can favor either actor', () => {
  function play(seed: number, sources: readonly CommandController[]) {
    let state = initial(seed);
    while (state.status === 'running') {
      state = kartKernel.step(state, sources.flatMap(source => [...source.commandsForTick(state)])).state;
    }
    return state.result!;
  }
  assert.equal(play(4, []).outcome, 'draw');
  assert.equal(play(4, [createBaselineAiController('player')]).winnerActorId, 'player');
  assert.equal(play(4, [createBaselineAiController('rival')]).winnerActorId, 'rival');
});

test('30 fixed seeds complete with real contacts, legal state, unique result and exact recorded replays', () => {
  const controller = createBaselineAiController('rival');
  const summary: Array<{seed:number;seconds:number;winner:string|null;contacts:number;skills:number;reason:string}> = [];
  for (let seed = 1; seed <= 30; seed++) {
    const config = { ...createPreviewConfig('seed-' + seed, seed), actors: createPreviewConfig('seed-' + seed, seed).actors };
    let state = kartKernel.initialize(config);
    const commands: Command[] = [];
    let contacts = 0; let skills = 0; let ends = 0; let seq = 0;
    while (state.status === 'running') {
      const tick = state.tick + 1;
      const input = [...controller.commandsForTick(state)];
      const a = state.actors[0]!;
      // Player's deterministic test input is separate from game/AI policy.
      const policy = seed % 3;
      const kind = policy !== 2 && tick % 240 === 1
        ? 'boost' : policy !== 0 && tick % 300 === 95 ? 'shield' : null;
      if (kind && tick >= a.cooldownUntil[kind] && a.energy >= KART_RULES[kind].energyCost)
        input.push(cmd(tick, ++seq, kind));
      commands.push(...input);
      const next = kartKernel.step(state, input);
      state = next.state;
      contacts += next.events.filter(e => e.kind === 'contact').length;
      skills += next.events.filter(e => e.kind === 'skillUsed').length;
      ends += next.events.filter(e => e.kind === 'ended').length;
      for (const actor of state.actors) {
        assert.ok(actor.position.x >= KART_RULES.radius - 1e-8 && actor.position.x <= config.arena.width - KART_RULES.radius + 1e-8);
        assert.ok(actor.position.y >= KART_RULES.radius - 1e-8 && actor.position.y <= config.arena.height - KART_RULES.radius + 1e-8);
        assert.ok(Number.isFinite(actor.velocity.x) && Number.isFinite(actor.velocity.y));
        assert.ok(actor.durability >= 0 && actor.durability <= actor.maxDurability);
        assert.ok(actor.energy >= 0 && actor.energy <= actor.maxEnergy);
      }
      assert.ok(state.tick <= config.durationTicks);
    }
    assert.ok(state.result);
    assert.equal(ends, 1);
    assert.ok(contacts > 0 && skills > 0);
    const replay: Replay = { config, commands };
    assert.deepEqual(replayToTick(kartKernel, replay), state, 'seed ' + seed);
    summary.push({seed,seconds:state.tick / TICK_RATE,winner:state.result.winnerActorId,contacts,skills,reason:state.result.reason});
  }
  const durations = summary.map(s => s.seconds).sort((a,b)=>a-b);
  console.log('A01 seed summary:', JSON.stringify({
    runs: summary.length, seconds: { min: durations[0], median: (durations[14]! + durations[15]!) / 2, max: durations[29] },
    contacts: summary.reduce((n,x)=>n+x.contacts,0), skills: summary.reduce((n,x)=>n+x.skills,0),
    outcomes: { player: summary.filter(x=>x.winner==='player').length, rival:summary.filter(x=>x.winner==='rival').length, draw:summary.filter(x=>x.winner===null).length },
    terminal: { durability:summary.filter(x=>x.reason==='durability').length, timeout:summary.filter(x=>x.reason==='timeout').length },
  }));
});
