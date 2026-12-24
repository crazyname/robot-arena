import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONTENT_VERSION, PART_SLOTS, RULE_VERSION } from '../src/core/contracts.ts';
import type { AiStyle, EquippedParts, MatchState, VehicleStats } from '../src/core/contracts.ts';
import { previewKernel } from '../src/core/previewKernel.ts';
import {
  AI_STYLES, ARENAS, DRIVERS, FIRST_TEN_STAGES, INITIAL_PART_IDS, LEVEL_MULTIPLIERS,
  LOADOUT_BUDGET, PARTS, PART_UNLOCKS, PRESETS, REWARD_SCHEDULE, STARTER_LOADOUT, STAT_CAPS,
  UPGRADE_COSTS, V2_CATALOG, calculateVehicleStats, createCatalogAiController, createStageMatchConfig,
  eligibleDriverIds, eligiblePartIds, getPart, getStage, partLevelsFor, upgradeCost, validateLoadout,
  workshopStageFor,
} from '../src/content/catalog/index.ts';

const STAT_KEYS = ['durability', 'mobility', 'impact', 'energy'] as const;
const starterBuild = { equipped: STARTER_LOADOUT, driverId: 'hammy', levels: {} };
function isDominant(a: VehicleStats, b: VehicleStats): boolean {
  return STAT_KEYS.every(key => a[key] >= b[key]) && STAT_KEYS.some(key => a[key] > b[key]);
}

test('catalog has exactly 12 unique parts (3 per slot), safe visual keys and two minor driver passives', () => {
  assert.equal(V2_CATALOG.contentVersion, CONTENT_VERSION);
  assert.equal(PARTS.length, 12);
  assert.equal(new Set(PARTS.map(part => part.id)).size, 12);
  assert.equal(new Set(PARTS.map(part => part.visualKey)).size, 12);
  for (const slot of PART_SLOTS) {
    const parts = PARTS.filter(p => p.slot === slot);
    assert.equal(parts.length, 3);
    for (const part of parts) {
      assert.match(part.visualKey, /^[a-z]+-[a-z]+$/);
      assert.equal(part.maxLevel, 5);
      assert.ok(STAT_KEYS.every(key => part.stats[key] > 0));
    }
  }
  assert.deepEqual(DRIVERS.map(d => d.id), ['hammy', 'rusty']);
  for (const driver of DRIVERS) {
    assert.ok(STAT_KEYS.every(key => Math.abs(driver.statsModifier[key]) <= 2));
    assert.equal(STAT_KEYS.reduce((sum, key) => sum + driver.statsModifier[key], 0), 0);
  }
});

test('each specialist has two gains and two losses against its balanced part and no same-cost dominance', () => {
  for (const slot of PART_SLOTS) {
    const neutral = getPart(STARTER_LOADOUT[slot])!;
    const options = PARTS.filter(part => part.slot === slot);
    for (const part of options) {
      if (part.id !== neutral.id) {
        assert.equal(STAT_KEYS.filter(key => part.stats[key] > neutral.stats[key]).length, 2);
        assert.equal(STAT_KEYS.filter(key => part.stats[key] < neutral.stats[key]).length, 2);
      }
      for (const other of options.filter(candidate => candidate.id !== part.id && candidate.budget === part.budget)) {
        assert.equal(isDominant(part.stats, other.stats), false);
      }
    }
  }
});

test('all 81 slot combinations have expected budget legality; presets are distinct, bounded and non-dominant', () => {
  const slotParts = PART_SLOTS.map(slot => PARTS.filter(part => part.slot === slot));
  let legal = 0; let invalid = 0;
  for (const chassis of slotParts[0]!) for (const tires of slotParts[1]!)
  for (const bumper of slotParts[2]!) for (const power of slotParts[3]!) {
    const equipped: EquippedParts = { chassis: chassis.id, tires: tires.id, bumper: bumper.id, power: power.id };
    const budget = chassis.budget + tires.budget + bumper.budget + power.budget;
    const result = validateLoadout(equipped);
    assert.equal(result.ok, budget <= LOADOUT_BUDGET);
    if (result.ok) {
      legal++;
      assert.equal(result.budget, budget);
      assert.equal(result.remaining, LOADOUT_BUDGET - budget);
    } else {
      invalid++;
      assert.equal(result.reason, 'over-budget');
    }
  }
  assert.equal(legal, 33);
  assert.equal(invalid, 48);
  assert.deepEqual(validateLoadout({ ...STARTER_LOADOUT, chassis: 'missing' }),
    { ok: false, reason: 'unknown-part', slot: 'chassis', partId: 'missing' });
  assert.deepEqual(validateLoadout({ ...STARTER_LOADOUT, chassis: 'tires-balanced' }),
    { ok: false, reason: 'wrong-slot', slot: 'chassis', partId: 'tires-balanced' });
  assert.throws(() => calculateVehicleStats({ ...starterBuild, equipped: { ...STARTER_LOADOUT, chassis: 'missing' } }));
  assert.equal(new Set(Object.values(PRESETS).map(p => JSON.stringify(p.equipped))).size, 4);
  const values = Object.values(PRESETS).map(preset => {
    const valid = validateLoadout(preset.equipped);
    assert.ok(valid.ok);
    assert.equal(valid.budget, preset.id === 'starter' ? 12 : 14);
    return calculateVehicleStats({ ...preset, levels: {} });
  });
  for (let i = 0; i < values.length; i++) {
    for (let j = 0; j < values.length; j++) {
      if (i !== j) assert.equal(isDominant(values[i]!, values[j]!), false);
    }
  }
});

test('part multipliers diminish, final stats respect caps, invalid levels fail explicitly', () => {
  let previousIncrement = Infinity;
  for (let i = 1; i < LEVEL_MULTIPLIERS.length; i++) {
    const increment = LEVEL_MULTIPLIERS[i]! - LEVEL_MULTIPLIERS[i - 1]!;
    assert.ok(increment > 0 && increment < previousIncrement);
    previousIncrement = increment;
  }
  for (const preset of Object.values(PRESETS)) {
    let previous = calculateVehicleStats({ ...preset, levels: {} });
    for (let level = 2; level <= 5; level++) {
      const upgraded = calculateVehicleStats({ ...preset, levels: partLevelsFor(preset.equipped, level) });
      for (const key of STAT_KEYS) {
        assert.ok(upgraded[key] >= previous[key]);
        assert.ok(upgraded[key] <= STAT_CAPS[key]);
      }
      previous = upgraded;
    }
  }
  assert.throws(() => calculateVehicleStats({ ...starterBuild, levels: { 'chassis-balanced': 6 } }));
  assert.throws(() => calculateVehicleStats({ ...starterBuild, levels: { 'chassis-balanced': -1 } }));
  assert.throws(() => calculateVehicleStats({ ...starterBuild, driverId: 'missing' }));
});

test('first ten seed stages are fixed; later stage definitions are deterministic, distinct and capped', () => {
  assert.equal(ARENAS.length, 1);
  assert.equal(FIRST_TEN_STAGES.length, 10);
  assert.equal(new Set(FIRST_TEN_STAGES.map(entry => entry.seed)).size, 10);
  for (let n = 1; n <= 1000; n++) {
    const stage = getStage(n);
    assert.deepEqual(stage, getStage(n));
    assert.equal(stage.number, n);
    assert.equal(stage.chapter, Math.floor((n - 1) / 10) + 1);
    assert.equal(stage.chapterGoal, n % 10 === 0);
    assert.ok(stage.rivalLevel >= 1 && stage.rivalLevel <= 5);
    assert.ok(validateLoadout(PRESETS[stage.rivalPreset].equipped).ok);
    assert.ok(AI_STYLES[stage.aiStyle]);
    assert.equal(stage.arenaId, ARENAS[0]!.id);
    assert.equal(stage.seed >>> 0, stage.seed);
  }
  assert.equal(new Set(Array.from({ length: 1000 }, (_, i) => getStage(i + 1).id)).size, 1000);
  const generated = Array.from({ length: 100 }, (_, i) => getStage(i + 11));
  assert.equal(new Set(generated.map(stage => stage.aiStyle)).size, 3);
  assert.equal(new Set(generated.map(stage => stage.rivalPreset)).size, 4);
  assert.equal(getStage(Number.MAX_SAFE_INTEGER).rivalLevel, 5);
  assert.throws(() => getStage(0));
  assert.throws(() => getStage(1.5));
  assert.throws(() => getStage(Number.MAX_SAFE_INTEGER + 1));
});

test('stage match config uses catalog actor stats instead of preview IDs and retains versions', () => {
  for (const stage of [1, 4, 10, 11, 200]) {
    const options = { matchId: 'test-' + stage, stage, playerId: 'local', build: starterBuild };
    const config = createStageMatchConfig(options);
    assert.deepEqual(config, createStageMatchConfig(options));
    assert.equal(config.ruleVersion, RULE_VERSION);
    assert.equal(config.contentVersion, CONTENT_VERSION);
    assert.equal(config.seed, getStage(stage).seed);
    assert.equal(config.arena.id, getStage(stage).arenaId);
    assert.equal(config.actors.length, 2);
    assert.deepEqual(config.actors[0]!.controller, { kind: 'human', playerId: 'local' });
    assert.deepEqual(config.actors[1]!.controller, { kind: 'ai', style: getStage(stage).aiStyle });
    for (const actor of config.actors) {
      assert.ok(validateLoadout(actor.equipped).ok);
      assert.ok(STAT_KEYS.every(key => actor.stats[key] > 0 && actor.stats[key] <= STAT_CAPS[key]));
    }
  }
  const swapped = createStageMatchConfig({ matchId: 'swap', stage: 1, playerId: 'local', build: starterBuild, playerColor: 'orange' });
  assert.equal(swapped.actors[0]!.color, 'orange');
  assert.equal(swapped.actors[1]!.color, 'blue');
});

/** Preview initializer is used only for public state fixtures; tests don't claim gameplay. */
function aiState(style: AiStyle, distance: number, rivalBoostUntil = 0, tick = 23): MatchState {
  const base = createStageMatchConfig({ matchId: 'decision', stage: 1, playerId: 'local', build: starterBuild });
  const config = { ...base, actors: [base.actors[0]!, { ...base.actors[1]!, controller: { kind: 'ai', style } as const }] };
  const state = previewKernel.initialize(config);
  return { ...state, tick, actors: [
    { ...state.actors[0]!, position: { x: 20, y: 20 }, boostUntil: rivalBoostUntil },
    { ...state.actors[1]!, position: { x: 20 + distance, y: 20 }, energy: 90 },
  ] };
}

test('three retuned AI styles retain distinct deterministic decision vectors', () => {
  const controller = createCatalogAiController();
  const decisions = (style: AiStyle, distance: number, boostUntil = 0, tick = 23) =>
    controller.commandsForTick(aiState(style, distance, boostUntil, tick));
  const command = (kind: 'boost' | 'shield', tick = 24) => [{ actorId: 'rival', tick, seq: tick, kind }];
  assert.deepEqual(decisions('aggressive', 120), command('boost'));
  assert.deepEqual(decisions('steady', 120), []);
  assert.deepEqual(decisions('nimble', 120), command('boost'));
  assert.deepEqual(decisions('steady', 95), command('shield'));
  assert.deepEqual(decisions('steady', 95, 0, 11), []);
  assert.deepEqual(decisions('nimble', 95, 0, 11), command('shield', 12));
  assert.deepEqual(decisions('aggressive', 95), []);
  assert.deepEqual(decisions('aggressive', 95, 50), command('shield'));
  assert.deepEqual(decisions('aggressive', 240), command('boost'));
  assert.deepEqual(decisions('nimble', 240), []);
  const vectors = (['aggressive', 'steady', 'nimble'] as const).map(style =>
    [decisions(style, 120), decisions(style, 95, 0, 11), decisions(style, 240)]);
  assert.equal(new Set(vectors.map(vector => JSON.stringify(vector))).size, 3);
  const fixture = aiState('aggressive', 120);
  const before = structuredClone(fixture);
  assert.deepEqual(controller.commandsForTick(fixture), controller.commandsForTick(fixture));
  assert.deepEqual(fixture, before);
});

test('AI avoids low energy, cooldown, already active skill, finished and off-cadence states', () => {
  const controller = createCatalogAiController();
  const base = aiState('aggressive', 120);
  const withActor = (overrides: Partial<MatchState['actors'][number]>): MatchState =>
    ({ ...base, actors: [base.actors[0]!, { ...base.actors[1]!, ...overrides }] });
  assert.deepEqual(controller.commandsForTick(withActor({ energy: 1 })), []);
  assert.deepEqual(controller.commandsForTick(withActor({ cooldownUntil: { boost: 25, shield: 0 } })), []);
  assert.deepEqual(controller.commandsForTick(withActor({ boostUntil: 25 })), []);
  assert.deepEqual(controller.commandsForTick({ ...base, tick: 10 }), []);
  assert.deepEqual(controller.commandsForTick({ ...base, status: 'finished' }), []);
  assert.deepEqual(controller.commandsForTick({ ...base, tick: base.config.durationTicks }), []);
  assert.deepEqual(controller.commandsForTick(withActor({ durability: 0 })), []);
});

test('progression config unlocks all parts even on losses, supports first upgrade after one match, stages milestones', () => {
  assert.equal(INITIAL_PART_IDS.length, 4);
  assert.ok(REWARD_SCHEDULE.completion >= upgradeCost(STARTER_LOADOUT.chassis, 1)!);
  assert.equal(new Set(PART_UNLOCKS.map(entry => entry.partId)).size, 8);
  assert.equal(eligiblePartIds(0).length, 4);
  assert.equal(eligiblePartIds(1).length, 5);
  assert.equal(eligiblePartIds(2).length, 6);
  assert.equal(eligiblePartIds(15).length, 12);
  assert.deepEqual(new Set(eligiblePartIds(20)), new Set(PARTS.map(part => part.id)));
  assert.deepEqual(eligibleDriverIds(0), ['hammy']);
  assert.deepEqual(eligibleDriverIds(4), ['hammy', 'rusty']);
  assert.equal(workshopStageFor(0), 1);
  assert.equal(workshopStageFor(5), 2);
  assert.equal(workshopStageFor(12), 3);
  assert.equal(workshopStageFor(100), 3);
  for (let level = 1; level < 5; level++) assert.equal(upgradeCost(STARTER_LOADOUT.chassis, level), UPGRADE_COSTS[level - 1]);
  assert.equal(upgradeCost(STARTER_LOADOUT.chassis, 5), undefined);
  assert.equal(upgradeCost('missing', 1), undefined);
  assert.equal(upgradeCost(STARTER_LOADOUT.chassis, 0), undefined);
});
