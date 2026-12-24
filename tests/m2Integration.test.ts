import assert from 'node:assert/strict';
import test from 'node:test';
import { createSavedMatchConfig, newMatchMetrics, skillReadiness, takeMatchEvents, timingCue } from '../src/app/matchFlow.ts';
import { createCatalogAiController, validateLoadout } from '../src/content/catalog/index.ts';
import type { Command, MatchEvent, SkillKind } from '../src/core/contracts.ts';
import { TICK_RATE } from '../src/core/contracts.ts';
import { kartKernel } from '../src/core/kartKernel.ts';
import { replayToTick } from '../src/core/replay.ts';
import type { SaveV2 } from '../src/persistence/contracts.ts';
import { LocalSaveStore, isSaveV2 } from '../src/persistence/localSaveStore.ts';
import { createInitialSave, equip, getUpgradeQuote, settle, upgrade } from '../src/progression/index.ts';

function actualRound(save: SaveV2, matchId: string, delayTicks: number | null) {
  const config = createSavedMatchConfig(save, matchId);
  let state = kartKernel.initialize(config);
  const events: MatchEvent[] = [];
  const commands: Command[] = [];
  const metrics = newMatchMetrics();
  const ai = createCatalogAiController();
  let seq = 0;
  let pending: { tick: number; kind: SkillKind } | null = null;
  while (state.status === 'running') {
    const tick = state.tick + 1;
    const input = [...ai.commandsForTick(state)];
    if (delayTicks !== null && !pending && tick % 6 === 0) {
      const cue = timingCue(state);
      if (cue !== 'wait') pending = { tick: tick + delayTicks, kind: cue };
    }
    if (pending && tick >= pending.tick) {
      if (skillReadiness(state, pending.kind).available) input.push({ actorId: 'player', tick, seq: ++seq, kind: pending.kind });
      pending = null;
    }
    commands.push(...input);
    const step = kartKernel.step(state, input);
    state = step.state;
    events.push(...step.events);
    takeMatchEvents(metrics, step.events);
  }
  assert.deepEqual(replayToTick(kartKernel, {config,commands}), state);
  assert.ok(state.result);
  return { settlement: { result: state.result!, stage: save.progress.stage, playerActorId:'player',events }, metrics, commands };
}

test('wider public cue permits normal 300–500ms response and actual shield blocks', () => {
  const results = [18,24,30].map(delay => {
    const r = actualRound(createInitialSave(),'delay-'+delay,delay);
    assert.ok(r.metrics.boosts > 0 && r.metrics.shields > 0 && r.metrics.blocks > 0);
    return {reactionMs:delay*1000/TICK_RATE,winner:r.settlement.result.winnerActorId,metrics:r.metrics};
  });
  console.log('M2 delayed cue measurements:',JSON.stringify(results));
});

test('20 complete actual catalog matches grow the real ledger with persistent saves, three legal loadouts, failure recovery and no duplicate rewards', () => {
  const data = new Map<string,string>();
  const storage = { getItem:(key:string)=>data.get(key)??null, setItem:(key:string,value:string)=>{data.set(key,value);} };
  let save = createInitialSave();
  let earned = 0, spent = 0, upgrades = 0, wins = 0, losses = 0, draws = 0;
  const loadouts = new Set<string>();
  const rows = [];
  for (let round = 1; round <= 20; round++) {
    const stage = save.progress.stage;
    loadouts.add(JSON.stringify(save.vehicle.equipped));
    const played = actualRound(save,'actual-round-'+round,round%4===1?null:24);
    const change = settle(save,played.settlement);
    assert.ok(change.ok);
    const result = played.settlement.result;
    const win = result.winnerActorId === 'player';
    if(win) wins++; else if(result.outcome==='draw') draws++; else losses++;
    earned += change.reward.scrap;
    save = change.save;
    assert.equal(save.progress.stage, stage + (win?1:0));
    assert.deepEqual(settle(save,played.settlement),{ok:false,reason:'already-settled'});
    if (round === 1) {
      const swap = equip(save,'tires','tires-swift'); assert.ok(swap.ok); if(swap.ok) save=swap.save;
    } else if (round === 2) {
      const swap = equip(save,'bumper','bumper-cushion'); assert.ok(swap.ok); if(swap.ok) save=swap.save;
    }
    // Purchase one available upgrade per completed round using the only authoritative quote.
    for (const part of Object.values(save.vehicle.equipped).sort((a,b)=>
      save.vehicle.ownedParts.find(p=>p.partId===a)!.level-save.vehicle.ownedParts.find(p=>p.partId===b)!.level)) {
      const quote=getUpgradeQuote(save,part);
      if(!quote.available) continue;
      const purchase=upgrade(save,part); assert.ok(purchase.ok);
      if(purchase.ok){save=purchase.save;spent+=quote.cost;upgrades++;}
      break;
    }
    assert.ok(validateLoadout(save.vehicle.equipped).ok);
    assert.ok(isSaveV2(save));
    assert.equal(save.scrap, earned-spent);
    const store = new LocalSaveStore(storage);
    assert.deepEqual(store.write(save),{ok:true});
    assert.deepEqual(new LocalSaveStore(storage).load().save,save);
    rows.push({round,stage,winner:result.winnerActorId,reward:change.reward.scrap,scrap:save.scrap,vehicleLevel:save.vehicle.level});
  }
  assert.equal(save.progress.playedMatches,20);
  assert.equal(save.unlocks.workshopStage,3);
  assert.equal(save.vehicle.ownedParts.length,12);
  assert.equal(save.unlocks.drivers.length,2);
  assert.ok(loadouts.size>=3 && upgrades>=5);
  assert.ok(losses>0); // failure never stalls resource growth
  console.log('M2 actual twenty-round ledger:',JSON.stringify({rounds:20,wins,losses,draws,earned,spent,scrap:save.scrap,upgrades,
    legalLoadouts:loadouts.size,finalStage:save.progress.stage,workshop:save.unlocks.workshopStage,ownedParts:save.vehicle.ownedParts.length,rows}));
});
