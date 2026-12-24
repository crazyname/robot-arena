import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import type { Catalog, PartDefinition } from '../src/content/catalog/contracts.ts';
import type { ActorConfig, MatchEvent, RenderFrame } from '../src/core/contracts.ts';
import { createPreviewConfig } from '../src/content/catalog/preview.ts';
import { previewKernel } from '../src/core/previewKernel.ts';
import { ART_FRAME, ART_HEADING_OFFSET, ART_ORIGIN, WHEEL_MOUNTS, cartAssetKeys, portraitAssetKey, resolveVehicleVisual } from '../src/render/visuals.ts';
import { driverExpression, pulseProgress, updatePulses } from '../src/render/feedback.ts';

const config = createPreviewConfig('a03-test');
const actor = config.actors[0]!;
const zero = { durability: 0, mobility: 0, impact: 0, energy: 0 };
function part(slot: PartDefinition['slot'], visualKey: string, id: string): PartDefinition {
  return { slot, visualKey, id, name: id, description: '', budget: 1, stats: zero, maxLevel: 1 };
}
const catalog: Catalog = {
  contentVersion: 'v2.0', parts: [
    part('chassis', 'chassis-light', 'c'), part('tires', 'tires-swift', 't'),
    part('bumper', 'bumper-cushion', 'b'), part('power', 'power-sprint', 'p'),
  ],
  drivers: [{ id: 'fox', name: 'Rusty', portraitKey: 'portrait-rusty', driverVisualKey: 'driver-rusty', statsModifier: zero }],
};

test('catalog visual aliases, actor color, and driver are independent from stats', () => {
  const input: ActorConfig = { ...actor, driverId: 'fox', color: 'blue', equipped: { chassis: 'c', tires: 't', bumper: 'b', power: 'p' } };
  const expected = { driver: 'rusty', team: 'blue', chassis: 'agile', tires: 'slick', bumper: 'wide', power: 'speed' };
  assert.deepEqual(resolveVehicleVisual(input, catalog), expected);
  const alternate = resolveVehicleVisual({ ...input, color: 'orange', stats: { ...zero, mobility: 999 } }, catalog);
  assert.deepEqual(alternate, { ...expected, team: 'amber' });
  assert.equal(portraitAssetKey(alternate, 'hit'), 'drivers/rusty_portrait_hit');
  const invalid = resolveVehicleVisual({ ...input, equipped: { ...input.equipped, chassis: 'not-defined' } }, catalog);
  assert.equal(invalid.chassis, 'balanced');
  assert.equal(ART_HEADING_OFFSET, Math.PI / 2);
});
test('all manifest SVGs exist and all possible layered art keys resolve without clipping contracts', () => {
  const base = new URL('../src/assets/toy-kart-v01/', import.meta.url);
  const manifest = JSON.parse(readFileSync(new URL('manifest.json', base), 'utf8')) as { assets: Record<string, {svg: string; sha256Svg: string; sizePx: number[]; anchorPx: number[]}>; wheelMountCentersPx: number[][] };
  assert.equal(Object.keys(manifest.assets).length, 47);
  assert.deepEqual(manifest.wheelMountCentersPx, WHEEL_MOUNTS);
  for (const a of Object.values(manifest.assets)) {
    const url = new URL(a.svg, base);
    assert(existsSync(url), a.svg);
    assert.equal(createHash('sha256').update(readFileSync(url)).digest('hex'), a.sha256Svg, a.svg);
  }
  let count = 0;
  for (const team of ['blue', 'amber'] as const) for (const driver of ['hammy', 'rusty'] as const)
    for (const chassis of ['balanced', 'agile', 'sturdy'] as const) for (const tires of ['road', 'slick', 'grip'] as const)
      for (const bumper of ['rounded', 'compact', 'wide'] as const) for (const power of ['standard', 'speed', 'endurance'] as const)
        for (const expression of ['idle', 'boost', 'hit'] as const) {
          const keys = cartAssetKeys({ team, driver, chassis, tires, bumper, power }, expression);
          for (const [key, value] of Object.entries(keys)) {
            const a = manifest.assets[value];
            assert(a, value);
            assert.deepEqual(a.sizePx, key === 'wheel' ? [64, 80] : [ART_FRAME, ART_FRAME]);
            assert.deepEqual(a.anchorPx, key === 'wheel' ? [32, 40] : [ART_ORIGIN, ART_ORIGIN]);
          }
          count++;
        }
  assert.equal(count, 972);
});
function frame(tick: number, events: readonly MatchEvent[]): RenderFrame {
  const s = previewKernel.initialize(config); // no explicit ActorState shape or rule mutation
  return { tick, arena: s.config.arena, actors: s.actors, events };
}
test('contact/blocked/damage effects use event tick only and de-duplicate repeated snapshots', () => {
  const events: MatchEvent[] = [
    { kind: 'contact', tick: 20, actors: ['player', 'rival'], intensity: 'heavy', position: { x: 180, y: 220 } },
    { kind: 'shieldBlocked', tick: 20, actorId: 'rival', sourceActorId: 'player' },
    { kind: 'durabilityChanged', tick: 20, actorId: 'player', delta: -10 },
    { kind: 'durabilityChanged', tick: 20, actorId: 'rival', delta: 10 },
  ];
  const f = Object.freeze(frame(20, Object.freeze(events)));
  const p1 = updatePulses([], 19, f);
  assert.equal(p1.length, 3);
  assert.deepEqual(updatePulses(p1, 20, f), p1); // pause/duplicate
  assert.equal(pulseProgress(p1[0]!, 27), .5);
  assert.equal(driverExpression('player', true, p1), 'hit');
  assert.equal(driverExpression('rival', true, p1), 'boost');
  assert.deepEqual(updatePulses(p1, 20, frame(40, [])), []);
  assert.deepEqual(updatePulses(p1, 20, frame(5, [])), []); // replay seek
});
test('M0 accepted commands never invent feedback; no future or expired event shows', () => {
  const accept: MatchEvent = { kind: 'commandAccepted', tick: 2,
    command: { actorId: 'player', tick: 2, seq: 1, kind: 'boost' } };
  const collision: MatchEvent = { kind: 'contact', tick: 3, actors: ['player', 'rival'], intensity: 'light', position: { x: 1, y: 2 } };
  assert.deepEqual(updatePulses([], -1, frame(2, [accept, collision])), []);
  assert.deepEqual(updatePulses([], 10, frame(20, [collision])), []);
});
