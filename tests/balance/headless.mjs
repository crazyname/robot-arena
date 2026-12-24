/**
 * Reproduce A02 balance screening on a checkout containing A01 + A02 + A04.
 * Node >=22: node --experimental-strip-types tests/balance/headless.mjs dev|holdout|chain
 * Results are JSON on stdout. Development seeds were fixed before retuning;
 * held-out seeds below were fixed before any retune and not used to choose it.
 * This is a virtual game simulation with synthetic policies, not user testing.
 */
import { kartKernel, KART_RULES } from '../../src/core/kartKernel.ts';
import { createBaselineAiController } from '../../src/core/baselineController.ts';
import { createCatalogAiController, createStageMatchConfig, STARTER_LOADOUT } from '../../src/content/catalog/index.ts';
import { createInitialSave, buildFromSave, settle, equip, getUpgradeQuote, upgrade } from '../../src/progression/index.ts';
import assert from 'node:assert/strict';

export const DEV_SEEDS = Object.freeze([40101, 40102, 40103, 40104, 40105]);
export const HOLDOUT_SEEDS = Object.freeze([502111, 502129, 502153, 502181, 502213, 502237, 502261, 502277, 502303, 502319]);
export const STYLES = Object.freeze(['steady', 'aggressive', 'nimble']);
export const POLICIES = Object.freeze(['passive', 'periodic', 'timed']);

export function simulate(config, policy) {
  const localAi = createCatalogAiController();
  const timed = createBaselineAiController('player');
  let state = kartKernel.initialize(config);
  const events = [];
  let rejected = 0;
  let accepted = 0;
  let playerRejected = 0;
  while (state.status === 'running' && state.tick < config.durationTicks) {
    let player = [];
    if (policy === 'timed') {
      player = timed.commandsForTick(state);
    } else if (policy === 'periodic') {
      const tick = state.tick + 1;
      const actor = state.actors[0];
      const skill = tick % 210 === 120 ? 'shield' : tick % 180 === 60 ? 'boost' : null;
      if (skill && tick >= actor.cooldownUntil[skill] && actor.energy >= KART_RULES[skill].energyCost) {
        player = [{ actorId: 'player', tick, seq: tick, kind: skill }];
      }
    }
    const step = kartKernel.step(state, [...player, ...localAi.commandsForTick(state)]);
    state = step.state;
    events.push(...step.events);
    rejected += step.events.filter(event => event.kind === 'commandRejected' && event.command.actorId === 'rival').length;
    accepted += step.events.filter(event => event.kind === 'commandAccepted' && event.command.actorId === 'rival').length;
    playerRejected += step.events.filter(event => event.kind === 'commandRejected' && event.command.actorId === 'player').length;
  }
  assert.ok(state.result, 'Every simulated match must terminate');
  const playerFinalRatio = state.actors[0].durability / state.actors[0].maxDurability;
  const rivalFinalRatio = state.actors[1].durability / state.actors[1].maxDurability;
  return {
    result: state.result, events, rejected, accepted, playerRejected, seconds: state.tick / 60,
    playerFinalRatio, rivalFinalRatio,
    outcome: state.result.outcome === 'draw' ? 'draw' : state.result.winnerActorId === 'player' ? 'win' : 'loss',
  };
}
// Retain the original upper-middle convention for even-sized sets.
const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

export function matrix(seeds) {
  const results = [];
  for (const style of STYLES) for (const policy of POLICIES) {
    const stats = { style, policy, win: 0, loss: 0, draw: 0, rejected: 0, playerRejected: 0, rivalCommands: 0, trials: [] };
    for (const seed of seeds) {
      const initial = createStageMatchConfig({
        matchId: 'sample-' + style + '-' + policy + '-' + seed, stage: 1, playerId: 'p',
        build: { driverId: 'hammy', equipped: STARTER_LOADOUT, levels: {} },
      });
      // Same starter parts and opposite driver passives, varying only opponent style and seed.
      const config = {
        ...initial, seed,
        actors: [initial.actors[0], { ...initial.actors[1], controller: { kind: 'ai', style } }],
      };
      const result = simulate(config, policy);
      stats[result.outcome]++;
      stats.rejected += result.rejected;
      stats.playerRejected += result.playerRejected;
      stats.rivalCommands += result.accepted;
      stats.trials.push({
        seed, outcome: result.outcome, seconds: result.seconds,
        rivalCommands: result.accepted, rivalRejected: result.rejected, playerRejected: result.playerRejected,
        playerFinalRatio: result.playerFinalRatio, rivalFinalRatio: result.rivalFinalRatio,
      });
    }
    results.push({
      ...stats, medianSeconds: median(stats.trials.map(trial => trial.seconds)),
      meanFinalRatioMargin: stats.trials.reduce((sum, trial) => sum + trial.playerFinalRatio - trial.rivalFinalRatio, 0) / stats.trials.length,
    });
  }
  return { seeds, results };
}

export function chain() {
  let save = createInitialSave(), earned = 0, spent = 0, upgrades = 0;
  const outcomes = { win: 0, loss: 0, draw: 0 };
  const trials = [];
  let rejects = 0, playerRejects = 0;
  for (let n = 1; n <= 20; n++) {
    const stage = save.progress.stage;
    const config = createStageMatchConfig({
      matchId: 'actual-' + n, stage, playerId: 'p', build: buildFromSave(save), playerColor: save.vehicle.color,
    });
    const match = simulate(config, 'timed');
    const settlement = { result: match.result, stage, playerActorId: 'player', events: match.events };
    const result = settle(save, settlement);
    assert.ok(result.ok, 'Actual terminal event must settle: ' + JSON.stringify(result));
    earned += result.reward.scrap;
    save = result.save;
    outcomes[match.outcome]++;
    rejects += match.rejected;
    playerRejects += match.playerRejected;
    if (n === 1 || n === 2) {
      const changed = equip(save, n === 1 ? 'tires' : 'bumper', n === 1 ? 'tires-swift' : 'bumper-cushion');
      assert.ok(changed.ok);
      save = changed.save;
    }
    let cost = 0;
    for (const partId of Object.values(save.vehicle.equipped)) {
      const quote = getUpgradeQuote(save, partId);
      if (quote.available) {
        const upgraded = upgrade(save, partId);
        assert.ok(upgraded.ok);
        save = upgraded.save;
        cost = quote.cost;
        spent += cost;
        upgrades++;
        break;
      }
    }
    assert.equal(save.scrap, earned - spent);
    assert.deepEqual(settle(save, settlement), { ok: false, reason: 'already-settled' });
    save = JSON.parse(JSON.stringify(save));
    trials.push({
      match: n, stage, seed: config.seed, outcome: match.outcome, seconds: match.seconds,
      reward: result.reward.scrap, upgradeCost: cost, balance: save.scrap, nextStage: save.progress.stage,
      rivalRejected: match.rejected, playerRejected: match.playerRejected,
      playerFinalRatio: match.playerFinalRatio, rivalFinalRatio: match.rivalFinalRatio,
    });
  }
  const seconds = trials.map(trial => trial.seconds);
  return {
    outcomes, earned, spent, remaining: save.scrap, upgrades,
    ownedParts: save.vehicle.ownedParts.length, workshop: save.unlocks.workshopStage,
    stage: save.progress.stage, rejects, playerRejects,
    medianSeconds: median(seconds), minSeconds: Math.min(...seconds), maxSeconds: Math.max(...seconds),
    trials,
  };
}

const mode = process.argv[2] ?? 'dev';
if (mode === 'dev') console.log(JSON.stringify(matrix(DEV_SEEDS)));
else if (mode === 'holdout') console.log(JSON.stringify(matrix(HOLDOUT_SEEDS)));
else if (mode === 'chain') console.log(JSON.stringify(chain()));
else throw new Error('Choose dev, holdout, or chain');
