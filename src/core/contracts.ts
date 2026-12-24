// V2 public contract: all coordinates/statistics are abstract values for fictional toy carts.
export const TICK_RATE = 60 as const;
export const RULE_VERSION = 'v2.0';
export const CONTENT_VERSION = 'v2.0';
export const DEFAULT_DURATION_TICKS = 150 * TICK_RATE;

export type PlayerId = string;
export type ActorId = string;
export type MatchId = string;
export type PartId = string;
export type DriverId = string;
export type ArenaId = string;
export const PART_SLOTS = ['chassis', 'tires', 'bumper', 'power'] as const;
export type PartSlot = (typeof PART_SLOTS)[number];
export type EquippedParts = Readonly<Record<PartSlot, PartId>>;
export type VehicleStats = Readonly<{
  durability: number;
  mobility: number;
  impact: number;
  energy: number;
}>;
export type Vec2 = Readonly<{ x: number; y: number }>;
export type SkillKind = 'boost' | 'shield';
export type Command = Readonly<{
  actorId: ActorId;
  tick: number; // integer target simulation tick, 1-based
  seq: number; // strictly increasing per actor within a match
  kind: SkillKind;
}>;
export type AiStyle = 'aggressive' | 'steady' | 'nimble';
export type ActorController =
  | Readonly<{ kind: 'human'; playerId: PlayerId }>
  | Readonly<{ kind: 'ai'; style: AiStyle }>;
export type ActorConfig = Readonly<{
  actorId: ActorId;
  driverId: DriverId;
  displayName: string;
  color: 'blue' | 'orange';
  controller: ActorController;
  equipped: EquippedParts;
  stats: VehicleStats;
}>;
export type ArenaConfig = Readonly<{ id: ArenaId; width: number; height: number }>;
export type MatchConfig = Readonly<{
  matchId: MatchId;
  seed: number;
  ruleVersion: string;
  contentVersion: string;
  actors: readonly ActorConfig[];
  arena: ArenaConfig;
  durationTicks: number;
}>;
export type ActorState = Readonly<{
  actorId: ActorId;
  /** Last structurally valid command sequence consumed by the pure kernel. */
  lastCommandSeq: number;
  position: Vec2;
  velocity: Vec2;
  heading: number; // radians, clockwise from positive x in screen/world coordinates
  durability: number;
  maxDurability: number;
  energy: number;
  maxEnergy: number;
  cooldownUntil: Readonly<Record<SkillKind, number>>;
  boostUntil: number;
  shieldUntil: number;
}>;
export type MatchResult = Readonly<{
  matchId: MatchId;
  outcome: 'win' | 'draw';
  winnerActorId: ActorId | null;
  reason: 'durability' | 'timeout';
  finishedTick: number;
}>;
export type MatchState = Readonly<{
  config: MatchConfig;
  tick: number;
  status: 'running' | 'finished';
  // All RNG state needed for deterministic restoration lives here.
  rngState: number;
  actors: readonly ActorState[];
  result: MatchResult | null;
}>;
export type RejectReason =
  | 'not-running' | 'unknown-actor' | 'invalid-tick' | 'invalid-sequence'
  | 'invalid-kind' | 'cooldown' | 'insufficient-energy';
export type MatchEvent = Readonly<{ tick: number }> & (
  | Readonly<{ kind: 'started' }>
  | Readonly<{ kind: 'commandAccepted'; command: Command }>
  | Readonly<{ kind: 'commandRejected'; command: Command; reason: RejectReason }>
  | Readonly<{ kind: 'skillUsed'; actorId: ActorId; skill: SkillKind }>
  | Readonly<{ kind: 'contact'; actors: readonly [ActorId, ActorId]; intensity: 'light' | 'heavy'; position: Vec2 }>
  | Readonly<{ kind: 'shieldBlocked'; actorId: ActorId; sourceActorId: ActorId }>
  | Readonly<{ kind: 'durabilityChanged'; actorId: ActorId; delta: number }>
  | Readonly<{ kind: 'ended'; result: MatchResult }>
);
export type MatchSnapshot = Readonly<{
  state: MatchState;
  events: readonly MatchEvent[];
  paused: boolean;
  execution: 'preview' | 'rules';
}>;
export type RenderFrame = Readonly<{
  tick: number;
  arena: ArenaConfig;
  actors: readonly ActorState[];
  events: readonly MatchEvent[];
}>;
export type Replay = Readonly<{
  config: MatchConfig;
  commands: readonly Command[];
}>;
export type StepResult = Readonly<{ state: MatchState; events: readonly MatchEvent[] }>;

/** Inject the A01 pure kernel here. No DOM, timers, storage, or network in implementations. */
export interface RuleKernel {
  readonly execution: 'preview' | 'rules';
  initialize(config: MatchConfig): MatchState;
  step(state: MatchState, commands: readonly Command[]): StepResult;
}

/** Optional pure local AI source. Replay uses the recorded stream, not this source. */
export interface CommandController {
  commandsForTick(state: MatchState): readonly Command[];
}
export type CommandReceipt = Readonly<
  { status: 'queued' } | { status: 'rejected'; reason: RejectReason }
>;
export interface MatchSession {
  start(config: MatchConfig): void;
  sendCommand(command: Command): CommandReceipt;
  subscribeSnapshot(listener: (snapshot: MatchSnapshot) => void): () => void;
  close(): void;
}
