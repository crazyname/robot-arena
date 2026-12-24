import assert from 'node:assert/strict';
import test from 'node:test';
import { createInitialSave } from '../src/progression/index.ts';
import { LocalSaveStore, RECOVERY_KEY, SAVE_KEY, isSaveV2 } from '../src/persistence/localSaveStore.ts';
import type { KeyValueStorage } from '../src/persistence/localSaveStore.ts';

export class MemoryStorage implements KeyValueStorage {
  readonly entries = new Map<string,string>();
  failWrites = false;
  failReads = false;
  getItem(key: string) {
    if (this.failReads) throw new Error('disabled');
    return this.entries.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    if (this.failWrites) throw new DOMException('capacity', 'QuotaExceededError');
    this.entries.set(key, value);
  }
}
test('fresh SaveV2 validates; serialized local save round trip is exact', () => {
  const memory = new MemoryStorage();
  const store = new LocalSaveStore(memory);
  const loaded = store.load();
  assert.equal(loaded.kind, 'new');
  assert.ok(isSaveV2(loaded.save));
  assert.deepEqual(store.write(loaded.save), { ok: true });
  const resumed = new LocalSaveStore(memory).load();
  assert.equal(resumed.kind, 'loaded');
  assert.deepEqual(resumed.save, loaded.save);
});

test('invalid JSON, unknown IDs, bad budget/ownership and negative resources recover safely', () => {
  const invalid = [
    '{invalid JSON',
    JSON.stringify({ ...createInitialSave(), scrap: -1 }),
    JSON.stringify({ ...createInitialSave(), vehicle: { ...createInitialSave().vehicle, driverId: 'missing' } }),
    JSON.stringify({ ...createInitialSave(), vehicle: { ...createInitialSave().vehicle,
      equipped: { ...createInitialSave().vehicle.equipped, tires: 'bumper-balanced' } } }),
    JSON.stringify({ ...createInitialSave(), settledMatchIds: ['fake', 'fake'] }),
    JSON.stringify({ ...createInitialSave(), progress: { ...createInitialSave().progress, stage: 2 } }),
  ];
  for (const raw of invalid) {
    const memory = new MemoryStorage();
    memory.setItem(SAVE_KEY, raw);
    const store = new LocalSaveStore(memory);
    const loaded = store.load();
    assert.equal(loaded.kind, 'recovered');
    if (loaded.kind === 'recovered') assert.equal(loaded.reason, 'corrupt');
    assert.deepEqual(loaded.save, createInitialSave());
    assert.equal(memory.getItem(SAVE_KEY), raw);
    assert.deepEqual(store.write(loaded.save), { ok: true });
    assert.equal(memory.getItem(RECOVERY_KEY), raw);
    assert.ok(isSaveV2(JSON.parse(memory.getItem(SAVE_KEY)!)));
  }
});

test('explicit V1 settings migration does not invent obsolete economy; original kept', () => {
  const memory = new MemoryStorage();
  const legacy = JSON.stringify({ schemaVersion: 1, settings: { volume: .45, muted: true }, robotLoadout: 'history' });
  memory.setItem(SAVE_KEY, legacy);
  const store = new LocalSaveStore(memory);
  const loaded = store.load();
  assert.equal(loaded.kind, 'migrated');
  assert.deepEqual(loaded.save.settings, { volume: .45, muted: true, reducedMotion: false });
  assert.equal(loaded.save.scrap, 0);
  assert.equal(loaded.save.progress.stage, 1);
  assert.deepEqual(store.write(loaded.save), {ok:true});
  assert.equal(memory.getItem(RECOVERY_KEY),legacy);
});

test('unsupported version preserved before any writing, and quota or unavailable store stays playable in memory', () => {
  const memory = new MemoryStorage();
  const previous = '{"schemaVersion":99,"something":"future version"}';
  memory.setItem(SAVE_KEY, previous);
  const store = new LocalSaveStore(memory);
  const loaded = store.load();
  assert.equal(loaded.kind, 'recovered');
  if (loaded.kind === 'recovered') assert.equal(loaded.reason, 'unsupported');
  memory.failWrites = true;
  assert.deepEqual(store.write(loaded.save), { ok:false, reason:'quota' });
  assert.equal(memory.getItem(SAVE_KEY), previous);
  memory.failReads = true;
  assert.equal(new LocalSaveStore(memory).load().kind, 'recovered');
  const absent = new LocalSaveStore(null);
  const absentLoad = absent.load();
  assert.deepEqual(absentLoad, { kind:'recovered', save:createInitialSave(), reason:'unavailable' });
  assert.deepEqual(absent.write(absentLoad.save), {ok:false, reason:'unavailable'});
});
