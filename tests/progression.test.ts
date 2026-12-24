import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { MatchEvent, MatchResult } from '../src/core/contracts.ts';
import type { SaveV2 } from '../src/persistence/contracts.ts';
import { SAVE_SCHEMA_VERSION } from '../src/persistence/contracts.ts';
import {
  INITIAL_SCRAP, PARTS, REWARD_SCHEDULE, STARTER_LOADOUT, calculateVehicleStats, getStage,
  validateLoadout,
} from '../src/content/catalog/index.ts';
import {
  buildFromSave, createInitialSave, equip, getUpgradeQuote, progression, selectDriver, setVehicleColor,
  settle, upgrade, vehicleLevelFor,
} from '../src/progression/index.ts';
import type { Settlement } from '../src/progression/index.ts';

type ResultKind = 'win' | 'loss' | 'draw';
function fixture(matchId: string, stage: number, kind: ResultKind, extra: readonly MatchEvent[] = []): Settlement {
  const result: MatchResult = {
    matchId, outcome: kind === 'draw' ? 'draw' : 'win',
    winnerActorId: kind === 'draw' ? null : kind === 'win' ? 'player' : 'rival',
    reason: 'durability', finishedTick: 1200,
  };
  return { result, stage, playerActorId: 'player', events: [...extra, { kind: 'ended', tick: result.finishedTick, result }] };
}
function completed(save: SaveV2, id: string, kind: ResultKind = 'loss') {
  const result = settle(save, fixture(id, save.progress.stage, kind));
  assert.ok(result.ok);
  return result;
}
function lose(save: SaveV2, count: number): SaveV2 {
  for (let i = 0; i < count; i++) save = completed(save, 'loss-' + (save.progress.playedMatches + 1)).save;
  return save;
}

test('fresh versioned saves are independent, serializable, legal and own every equipped part', () => {
  const save = createInitialSave();
  const second = createInitialSave();
  assert.equal(save.schemaVersion, SAVE_SCHEMA_VERSION);
  assert.equal(save.scrap, INITIAL_SCRAP);
  assert.equal(save.progress.stage, 1);
  assert.equal(save.vehicle.driverId, 'hammy');
  assert.deepEqual(save.vehicle.equipped, STARTER_LOADOUT);
  assert.notEqual(save.vehicle.equipped, second.vehicle.equipped);
  assert.notEqual(save.vehicle.ownedParts, second.vehicle.ownedParts);
  assert.deepEqual(JSON.parse(JSON.stringify(save)), save);
  assert.ok(validateLoadout(save.vehicle.equipped).ok);
  assert.deepEqual(calculateVehicleStats(buildFromSave(save)), { durability: 102, mobility: 50, impact: 48, energy: 100 });
});

test('equip validates unknown IDs, ownership, slot and total budget; failure does not mutate save', () => {
  const initial = createInitialSave();
  assert.deepEqual(equip(initial, 'chassis', 'missing'), { ok: false, reason: 'invalid-part' });
  assert.deepEqual(equip(initial, 'chassis', 'tires-balanced'), { ok: false, reason: 'wrong-slot' });
  assert.deepEqual(equip(initial, 'chassis', 'chassis-light'), { ok: false, reason: 'not-owned' });
  assert.deepEqual(equip(initial, 'chassis', 'chassis-balanced'), { ok: true, save: initial });
  let save = lose(initial, 3);
  const first = equip(save, 'tires', 'tires-swift');
  assert.ok(first.ok); save = first.save;
  const second = equip(save, 'bumper', 'bumper-cushion');
  assert.ok(second.ok); save = second.save;
  const before = structuredClone(save);
  assert.deepEqual(equip(save, 'power', 'power-sprint'), { ok: false, reason: 'over-budget' });
  assert.deepEqual(save, before);
  const neutral = equip(save, 'tires', 'tires-balanced');
  assert.ok(neutral.ok);
  const third = equip(neutral.save, 'power', 'power-sprint');
  assert.ok(third.ok);
  assert.equal(third.save.scrap, save.scrap);
  assert.ok(validateLoadout(third.save.vehicle.equipped).ok);
  assert.deepEqual(initial, createInitialSave());
});

test('upgrade quote, exact scrap debit, level bounds and cap; no negative balances', () => {
  let save = createInitialSave();
  const id = STARTER_LOADOUT.chassis;
  assert.deepEqual(getUpgradeQuote(save, id), { available: false, reason: 'insufficient-scrap' });
  assert.deepEqual(upgrade(save, id), { ok: false, reason: 'insufficient-scrap' });
  assert.deepEqual(getUpgradeQuote(save, 'missing'), { available: false, reason: 'invalid-part' });
  assert.deepEqual(getUpgradeQuote(save, 'chassis-light'), { available: false, reason: 'not-owned' });
  save = completed(save, 'first-loss').save;
  assert.deepEqual(getUpgradeQuote(save, id), { available: true, cost: 12, nextLevel: 2 });
  const before = structuredClone(save);
  const changed = progression.upgrade(save, id);
  assert.ok(changed.ok);
  assert.equal(changed.save.scrap, 0);
  assert.equal(changed.save.vehicle.level, 2);
  assert.equal(changed.save.vehicle.ownedParts.find(part => part.partId === id)!.level, 2);
  assert.ok(calculateVehicleStats(buildFromSave(changed.save)).durability >
    calculateVehicleStats(buildFromSave(before)).durability);
  assert.deepEqual(save, before);
  save = lose(changed.save, 15);
  for (const expectedCost of [24, 40, 60]) {
    const quote = getUpgradeQuote(save, id);
    assert.ok(quote.available);
    assert.equal(quote.cost, expectedCost);
    const next = upgrade(save, id);
    assert.ok(next.ok);
    assert.equal(next.save.scrap, save.scrap - expectedCost);
    save = next.save;
  }
  assert.equal(save.vehicle.ownedParts.find(part => part.partId === id)!.level, 5);
  assert.equal(save.vehicle.level, 5);
  assert.deepEqual(getUpgradeQuote(save, id), { available: false, reason: 'max-level' });
  assert.deepEqual(upgrade(save, id), { ok: false, reason: 'max-level' });
  assert.ok(save.scrap >= 0);
});

test('settlement win/loss/draw rewards, captured stage, and same-match idempotence', () => {
  let save = createInitialSave();
  const loss = fixture('match-loss', 1, 'loss');
  const first = settle(save, loss);
  assert.ok(first.ok);
  assert.equal(first.reward.scrap, REWARD_SCHEDULE.completion);
  assert.deepEqual(first.reward.unlockedPartIds, ['tires-swift']);
  assert.equal(first.save.progress.stage, 1);
  assert.equal(first.save.progress.playedMatches, 1);
  assert.equal(first.save.progress.wins, 0);
  assert.deepEqual(settle(first.save, loss), { ok: false, reason: 'already-settled' });
  save = first.save;
  const draw = completed(save, 'draw', 'draw');
  assert.equal(draw.reward.scrap, REWARD_SCHEDULE.completion + REWARD_SCHEDULE.drawBonus);
  assert.equal(draw.save.progress.stage, 1);
  save = draw.save;
  const win = fixture('win', 1, 'win');
  const cleared = settle(save, win);
  assert.ok(cleared.ok);
  assert.equal(cleared.reward.scrap, REWARD_SCHEDULE.completion + REWARD_SCHEDULE.winBonus + REWARD_SCHEDULE.firstStageClearBonus);
  assert.equal(cleared.save.progress.stage, 2);
  assert.equal(cleared.save.progress.wins, 1);
  assert.deepEqual(cleared.save.progress.completedStageIds, ['stage-1']);
  assert.deepEqual(settle(cleared.save, win), { ok: false, reason: 'already-settled' });
  assert.deepEqual(settle(cleared.save, fixture('stale', 1, 'win')), { ok: false, reason: 'stale-stage' });
  assert.deepEqual(settle(cleared.save, fixture('future', 3, 'win')), { ok: false, reason: 'stale-stage' });
  assert.equal(cleared.save.scrap, first.reward.scrap + draw.reward.scrap + cleared.reward.scrap);
});

test('malformed or incomplete terminal record never earns reward', () => {
  const save = createInitialSave();
  const valid = fixture('test', 1, 'win');
  const invalid: Settlement[] = [
    { ...valid, stage: 0 },
    { ...valid, playerActorId: '' },
    { ...valid, events: [] },
    { ...valid, events: [...valid.events, ...valid.events] },
    { ...valid, result: { ...valid.result, matchId: '' } },
    { ...valid, result: { ...valid.result, winnerActorId: null } },
    { ...valid, result: { ...valid.result, outcome: 'draw' } },
    { ...valid, result: { ...valid.result, reason: 'timeout' } },
    { ...valid, result: { ...valid.result, finishedTick: 0 } },
    { ...valid, events: [{ kind: 'ended', result: valid.result, tick: 1199 }] },
    { ...valid, result: { ...valid.result, winnerActorId: 'rival' } },
  ];
  for (const settlement of invalid) assert.deepEqual(settle(save, settlement), { ok: false, reason: 'invalid-settlement' });
  assert.deepEqual(save, createInitialSave());
  const timed: MatchResult = { ...valid.result, reason: 'timeout', finishedTick: getStage(1).durationTicks };
  assert.ok(settle(save, { ...valid, result: timed, events: [{ kind: 'ended', tick: timed.finishedTick, result: timed }] }).ok);
});

test('20 all-loss outcomes still produce usable upgrades, all parts, driver and workshop milestones, budget conserved', () => {
  let save = createInitialSave();
  let earned = 0;
  let spent = 0;
  let upgrades = 0;
  const builds = new Set([JSON.stringify(save.vehicle.equipped)]);
  const unlocks = new Set(save.vehicle.ownedParts.map(part => part.partId));
  for (let n = 1; n <= 20; n++) {
    const change = completed(save, 'loss-only-' + n, 'loss');
    earned += change.reward.scrap;
    for (const id of change.reward.unlockedPartIds) {
      assert.equal(unlocks.has(id), false);
      unlocks.add(id);
    }
    save = change.save;
    if (n === 1 || n === 2) {
      const id = n === 1 ? 'tires-swift' : 'bumper-cushion';
      const changed = equip(save, n === 1 ? 'tires' : 'bumper', id);
      assert.ok(changed.ok);
      save = changed.save;
      builds.add(JSON.stringify(save.vehicle.equipped));
    }
    // Buy one next affordable equipped level. A player can keep playing when no quote is affordable.
    for (const id of Object.values(save.vehicle.equipped)) {
      const quote = getUpgradeQuote(save, id);
      if (quote.available) {
        const changed = upgrade(save, id);
        assert.ok(changed.ok);
        spent += quote.cost; upgrades++;
        save = changed.save;
        break;
      }
    }
    assert.equal(save.scrap, earned - spent);
    assert.ok(save.scrap >= 0);
    assert.equal(save.progress.playedMatches, n);
    assert.equal(save.progress.stage, 1);
    assert.equal(save.progress.wins, 0);
    assert.ok(validateLoadout(save.vehicle.equipped).ok);
    const duplicate = settle(save, fixture('loss-only-' + n, 1, 'loss'));
    assert.deepEqual(duplicate, { ok: false, reason: 'already-settled' });
    save = JSON.parse(JSON.stringify(save)) as SaveV2;
  }
  assert.equal(earned, 240);
  assert.equal(save.vehicle.ownedParts.length, PARTS.length);
  assert.deepEqual(save.unlocks.drivers, ['hammy', 'rusty']);
  assert.equal(save.unlocks.workshopStage, 3);
  assert.equal(builds.size, 3);
  assert.ok(upgrades >= 5);
  assert.equal(save.vehicle.level, vehicleLevelFor(save.vehicle.ownedParts));
  const next = completed(save, 'loss-only-21', 'loss');
  assert.equal(next.reward.scrap, 12);
  assert.equal(next.save.progress.playedMatches, 21);
});

test('20 mixed outcomes clear generated stages, preserve reward/cost conservation and cannot duplicate', () => {
  let save = createInitialSave();
  let earned = 0;
  let spent = 0;
  let wins = 0;
  for (let n = 1; n <= 20; n++) {
    const kind: ResultKind = n % 5 === 0 ? 'loss' : n % 7 === 0 ? 'draw' : 'win';
    const currentStage = save.progress.stage;
    const settlement = fixture('mixed-' + n, currentStage, kind);
    const change = settle(save, settlement);
    assert.ok(change.ok);
    earned += change.reward.scrap;
    if (kind === 'win') wins++;
    save = change.save;
    assert.equal(save.progress.stage, wins + 1);
    assert.equal(save.progress.completedStageIds.length, wins);
    assert.equal(new Set(save.progress.completedStageIds).size, wins);
    assert.deepEqual(settle(save, settlement), { ok: false, reason: 'already-settled' });
    const id = save.vehicle.equipped.power;
    const quote = getUpgradeQuote(save, id);
    if (quote.available) {
      const next = upgrade(save, id);
      assert.ok(next.ok);
      spent += quote.cost;
      save = next.save;
    }
    assert.equal(save.scrap, earned - spent);
    assert.ok(save.scrap >= 0);
  }
  assert.equal(wins, 14);
  assert.equal(save.progress.stage, 15);
  assert.equal(save.progress.playedMatches, 20);
  assert.equal(earned, 14 * 28 + 4 * 12 + 2 * 16);
  assert.equal(save.settledMatchIds.length, 20);
  assert.deepEqual(getStage(save.progress.stage), getStage(15));
  assert.equal(getStage(save.progress.stage).chapter, 2);
});

test('stage progression remains bounded in effective stats while stages continue', () => {
  let save = createInitialSave();
  for (let n = 1; n <= 100; n++) save = completed(save, 'win-' + n, 'win').save;
  assert.equal(save.progress.stage, 101);
  assert.equal(save.progress.completedStageIds.length, 100);
  assert.equal(getStage(101).rivalLevel, 5);
  assert.equal(getStage(101).chapter, 11);
  assert.equal(save.vehicle.ownedParts.length, 12);
  assert.equal(save.unlocks.workshopStage, 3);
});

test('settlement suggestions refer to recorded player events only; driver unlock and cosmetics are usable', () => {
  let save = lose(createInitialSave(), 8);
  assert.deepEqual(selectDriver(createInitialSave(), 'rusty'), { ok: false, reason: 'not-owned' });
  const selected = selectDriver(save, 'rusty');
  assert.ok(selected.ok);
  assert.equal(selected.save.vehicle.driverId, 'rusty');
  const prior = calculateVehicleStats(buildFromSave(selected.save));
  save = setVehicleColor(selected.save, 'orange');
  assert.equal(save.vehicle.color, 'orange');
  assert.deepEqual(calculateVehicleStats(buildFromSave(save)), prior);
  const event: MatchEvent = {
    kind: 'commandRejected', tick: 25, command: { actorId: 'player', tick: 25, seq: 1, kind: 'boost' },
    reason: 'insufficient-energy',
  };
  const settled = settle(save, fixture('energy-rejection', 1, 'loss', [event]));
  assert.ok(settled.ok);
  assert.match(settled.reward.suggestion, /能量不足.*长续动力盒/);
  const onlyRival: MatchEvent = { ...event, command: { ...event.command, actorId: 'rival' } };
  const fallback = settle(save, fixture('rival-rejection', 1, 'loss', [onlyRival]));
  assert.ok(fallback.ok);
  assert.doesNotMatch(fallback.reward.suggestion, /能量不足/);
  const contacts: MatchEvent[] = [
    { kind: 'contact', tick: 50, intensity: 'heavy', actors: ['player', 'rival'], position: { x: 1, y: 2 } },
    { kind: 'durabilityChanged', tick: 50, actorId: 'player', delta: -14 },
  ];
  const collision = settle(save, fixture('collision', 1, 'loss', contacts));
  assert.ok(collision.ok);
  assert.match(collision.reward.suggestion, /重碰.*软垫保险杠/);
});
