import type { ActorId, MatchEvent, MatchResult, PartId, PartSlot } from '../core/contracts.ts';
import type { SaveV2 } from '../persistence/contracts.ts';

export type ProgressError = 'not-owned' | 'wrong-slot' | 'max-level' | 'insufficient-scrap' | 'already-settled'
  | 'over-budget' | 'invalid-part' | 'stale-stage' | 'invalid-settlement';
export type ProgressChange = Readonly<
  { ok: true; save: SaveV2 } | { ok: false; reason: ProgressError }
>;
export type UpgradeQuote = Readonly<
  { available: true; cost: number; nextLevel: number } | { available: false; reason: ProgressError }
>;
export type Settlement = Readonly<{
  result: MatchResult;
  /** Capture this stage when starting the match, not when settling. */
  stage: number;
  playerActorId: ActorId;
  events: readonly MatchEvent[];
}>;
export type RewardOutcome = Readonly<{
  scrap: number;
  unlockedPartIds: readonly PartId[];
  suggestion: string;
}>;
export type SettlementChange = Readonly<
  { ok: true; save: SaveV2; reward: RewardOutcome } | { ok: false; reason: ProgressError }
>;
/** A04 implements these pure functions; UI must never invent prices, rewards or levels. */
export interface Progression {
  getUpgradeQuote(save: SaveV2, partId: PartId): UpgradeQuote;
  equip(save: SaveV2, slot: PartSlot, partId: PartId): ProgressChange;
  upgrade(save: SaveV2, partId: PartId): ProgressChange;
  settle(save: SaveV2, settlement: Settlement): SettlementChange;
}
