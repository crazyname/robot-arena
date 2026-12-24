import { TICK_RATE } from '../core/contracts.ts';

export interface TickScheduler {
  /** Begin fixed-rate tick callbacks and return an idempotent cancellation. */
  start(onTick: () => void): () => void;
}
export const intervalScheduler: TickScheduler = {
  start(onTick) {
    const id = globalThis.setInterval(onTick, 1000 / TICK_RATE);
    return () => globalThis.clearInterval(id);
  },
};
