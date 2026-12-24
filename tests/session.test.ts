import assert from 'node:assert/strict';
import test from 'node:test';
import { LocalSession } from '../src/app/session/localSession.ts';
import { createPreviewConfig } from '../src/content/catalog/preview.ts';
import type { Command, CommandController, MatchSnapshot } from '../src/core/contracts.ts';
import { previewKernel } from '../src/core/previewKernel.ts';
import { nextRandom } from '../src/core/random.ts';
import { replayToTick } from '../src/core/replay.ts';
import type { TickScheduler } from '../src/platform/tickScheduler.ts';

class ManualClock implements TickScheduler {
  callback: (() => void) | undefined;
  start(callback: () => void): () => void {
    assert.equal(this.callback, undefined);
    this.callback = callback;
    return () => { if (this.callback === callback) this.callback = undefined; };
  }
  step(n = 1) { for (let i = 0; i < n; i++) this.callback?.(); }
}
const command: Command = { actorId: 'player', tick: 1, seq: 1, kind: 'boost' };
function setup(durationTicks = 120) {
  const clock = new ManualClock();
  const session = new LocalSession(previewKernel, clock);
  const config = { ...createPreviewConfig('test'), durationTicks };
  return { clock, session, config };
}
test('subscription, start, both skills and deterministic replay', () => {
  const { clock, session, config } = setup();
  const snapshots: MatchSnapshot[] = [];
  const unsubscribe = session.subscribeSnapshot(snapshot => snapshots.push(snapshot));
  session.start(config);
  assert.equal(snapshots[0]?.events[0]?.kind, 'started');
  assert.deepEqual(session.sendCommand(command), { status: 'queued' });
  assert.deepEqual(session.sendCommand({ ...command, seq: 2, kind: 'shield' }), { status: 'queued' });
  clock.step();
  assert.equal(snapshots[1]?.events.length, 2);
  assert.equal(snapshots[1]?.events[1]?.kind, 'commandAccepted');
  clock.step(6);
  const replay = session.getReplay()!;
  assert.deepEqual(replayToTick(previewKernel, replay, 7), session.getSnapshot()!.state);
  assert.equal(session.getSnapshot()?.state.result, null);
  assert.equal(session.getSnapshot()?.state.actors[0]?.energy, 100);
  assert.ok(Object.isFrozen(session.getSnapshot()?.state.actors[0]?.position));
  unsubscribe();
  clock.step();
  assert.equal(snapshots.length, 8);
  session.close();
  assert.equal(clock.callback, undefined);
});
test('transport rejects unknown actors, wrong target ticks and duplicate sequence', () => {
  const { clock, session, config } = setup();
  assert.deepEqual(session.sendCommand(command), { status: 'rejected', reason: 'not-running' });
  session.start(config);
  assert.deepEqual(session.sendCommand({ ...command, actorId: 'ghost' }), { status: 'rejected', reason: 'unknown-actor' });
  assert.deepEqual(session.sendCommand({ ...command, tick: 2 }), { status: 'rejected', reason: 'invalid-tick' });
  assert.deepEqual(session.sendCommand(command), { status: 'queued' });
  assert.deepEqual(session.sendCommand(command), { status: 'rejected', reason: 'invalid-sequence' });
  clock.step();
  assert.deepEqual(session.sendCommand({ ...command, tick: 2 }), { status: 'rejected', reason: 'invalid-sequence' });
  session.close();
});
test('pause, resume, duration boundary and restart/close do not leak callbacks', () => {
  const { clock, session, config } = setup(3);
  session.start(config);
  clock.step();
  session.setPaused(true);
  clock.step(2);
  assert.equal(session.getSnapshot()?.state.tick, 1);
  assert.deepEqual(session.sendCommand({ ...command, tick: 2 }), { status: 'rejected', reason: 'not-running' });
  session.setPaused(false);
  clock.step(4);
  assert.equal(session.getSnapshot()?.state.tick, 3);
  assert.equal(clock.callback, undefined);
  assert.equal(session.getSnapshot()?.state.result, null); // no fabricated preview game result
  session.start(config);
  assert.equal(session.getSnapshot()?.state.tick, 0);
  session.close();
  session.close();
  assert.equal(clock.callback, undefined);
});
test('optional pure controller uses the same queue and records its commands for replay', () => {
  const clock = new ManualClock();
  const ai: CommandController = {
    commandsForTick: state => [{ actorId: 'rival', kind: 'shield', seq: state.tick + 1, tick: state.tick + 1 }],
  };
  const session = new LocalSession(previewKernel, clock, [ai]);
  session.start(createPreviewConfig('ai'));
  session.sendCommand(command);
  clock.step(3);
  assert.equal(session.getReplay()?.commands.length, 4);
  assert.deepEqual(replayToTick(previewKernel, session.getReplay()!, 3), session.getSnapshot()?.state);
  session.close();
});
test('explicit PRNG state produces the same bounded output sequence', () => {
  const sequence = (seed: number) => {
    const values = [];
    for (let i = 0; i < 16; i++) {
      const step = nextRandom(seed);
      seed = step.state;
      assert.ok(step.value >= 0 && step.value < 1);
      values.push(step.value);
    }
    return values;
  };
  assert.deepEqual(sequence(42), sequence(42));
  assert.notDeepEqual(sequence(42), sequence(43));
});
