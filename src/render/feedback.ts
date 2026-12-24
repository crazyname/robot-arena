import type { ActorId, MatchEvent, RenderFrame, Vec2 } from '../core/contracts.ts';
import type { DriverExpression } from './visuals.ts';

export type ContactVisual = Readonly<{
  kind: 'contact'; key: string; tick: number; until: number;
  actors: readonly [ActorId, ActorId]; position: Vec2; intensity: 'light' | 'heavy';
}>;
export type BlockVisual = Readonly<{
  kind: 'block'; key: string; tick: number; until: number; actorId: ActorId;
}>;
export type HitVisual = Readonly<{
  kind: 'hit'; key: string; tick: number; until: number; actorId: ActorId;
}>;
export type VisualPulse = ContactVisual | BlockVisual | HitVisual;

/** Pure presentation events only. commandAccepted (especially M0) is not a skill impact. */
function toPulse(event: MatchEvent): VisualPulse | null {
  if (event.kind === 'contact') {
    return { kind: 'contact', key: ['contact', event.tick, ...event.actors, event.position.x, event.position.y, event.intensity].join('|'),
      tick: event.tick, until: event.tick + (event.intensity === 'heavy' ? 14 : 9),
      actors: event.actors, position: event.position, intensity: event.intensity };
  }
  if (event.kind === 'shieldBlocked') return {
    kind: 'block', key: ['block', event.tick, event.actorId, event.sourceActorId].join('|'), tick: event.tick,
    until: event.tick + 14, actorId: event.actorId,
  };
  if (event.kind === 'durabilityChanged' && event.delta < 0) return {
    kind: 'hit', key: ['hit', event.tick, event.actorId, event.delta].join('|'), tick: event.tick,
    until: event.tick + 13, actorId: event.actorId,
  };
  return null;
}
/** Bounded, tick-based presentation history, independent of frame rate/wall clock/paused time. */
export function updatePulses(previous: readonly VisualPulse[], lastTick: number, frame: RenderFrame): readonly VisualPulse[] {
  const pulses = new Map<string, VisualPulse>();
  if (frame.tick >= lastTick) for (const event of previous) if (event.until > frame.tick) pulses.set(event.key, event);
  for (const event of frame.events) {
    const pulse = toPulse(event);
    if (pulse && pulse.tick <= frame.tick && pulse.until > frame.tick) pulses.set(pulse.key, pulse);
  }
  // Presentation cannot grow memory indefinitely even if repeated snapshots contain dense events.
  return [...pulses.values()].slice(-64);
}
export function pulseProgress(pulse: VisualPulse, tick: number): number {
  return Math.max(0, Math.min(1, (tick - pulse.tick) / (pulse.until - pulse.tick)));
}
export function driverExpression(actorId: ActorId, boosted: boolean, pulses: readonly VisualPulse[]): DriverExpression {
  if (pulses.some(pulse => pulse.kind === 'hit' && pulse.actorId === actorId)) return 'hit';
  return boosted ? 'boost' : 'idle';
}
