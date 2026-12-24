import { RULE_VERSION, TICK_RATE } from './contracts.ts';
import type {
  ActorConfig, ActorState, ArenaConfig, Command, MatchConfig, MatchEvent,
  MatchResult, MatchState, RejectReason, RuleKernel, SkillKind, StepResult, Vec2,
} from './contracts.ts';
import { nextRandom } from './random.ts';
import { compareCommands } from './replay.ts';

/**
 * Virtual toy-game units only. These are provisional arcade tuning values,
 * not physical specifications or a claim that the game is balanced.
 */
export const KART_RULES = {
  radius: 44,
  tickSeconds: 1 / TICK_RATE,
  effectiveCaps: { durability: 150, mobility: 80, impact: 80, energy: 150 },
  energyRecoveryPerSecond: 7,
  contactDamageScale: 0.74,
  minimumReboundRelativeSpeed: 106,
  boost: { energyCost: 26, durationTicks: 48, cooldownTicks: 180 },
  shield: { energyCost: 22, durationTicks: 60, cooldownTicks: 210 },
} as const;
const DT = KART_RULES.tickSeconds;
const R = KART_RULES.radius;

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const add = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x + b.x, y: a.y + b.y });
const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y });
const scale = (a: Vec2, s: number): Vec2 => ({ x: a.x * s, y: a.y * s });
const dot = (a: Vec2, b: Vec2): number => a.x * b.x + a.y * b.y;
const length = (a: Vec2) => Math.hypot(a.x, a.y);
function limit(a: Vec2, maximum: number): Vec2 {
  const n = length(a);
  return n <= maximum || n === 0 ? a : scale(a, maximum / n);
}
const heading = (v: Vec2, previous: number): number => length(v) > 1e-8 ? Math.atan2(v.y, v.x) : previous;
const roundDamage = (n: number) => Math.round(n * 1000) / 1000;
const active = (tick: number, until: number) => tick < until;

function validConfig(config: MatchConfig): void {
  const { arena, actors, durationTicks, seed } = config;
  if (!config.matchId || !config.contentVersion || config.ruleVersion !== RULE_VERSION ||
      !Number.isSafeInteger(seed) || !Number.isSafeInteger(durationTicks) || durationTicks <= 0 ||
      !Number.isFinite(arena.width) || !Number.isFinite(arena.height) ||
      arena.width < R * 5 || arena.height < R * 5 ||
      actors.length !== 2 || actors.some(a => !a.actorId ||
        Object.values(a.stats).some(n => !Number.isFinite(n) || n < 0) || a.stats.durability <= 0) ||
      actors[0]?.actorId === actors[1]?.actorId) throw new Error('Invalid two-cart MatchConfig');
}
function start(config: MatchConfig): MatchState {
  validConfig(config);
  const randomA = nextRandom(config.seed >>> 0);
  const randomB = nextRandom(randomA.state);
  const { width, height } = config.arena;
  const poses: readonly [Vec2, Vec2] = [
    { x: width * 0.25, y: height * (0.42 + randomA.value * 0.16) },
    { x: width * 0.75, y: height * (0.42 + randomB.value * 0.16) },
  ];
  const actors = config.actors.map((actor, index): ActorState => {
    const durability = Math.min(actor.stats.durability, KART_RULES.effectiveCaps.durability);
    const energy = Math.min(actor.stats.energy, KART_RULES.effectiveCaps.energy);
    const position = poses[index]!;
    return {
      actorId: actor.actorId, lastCommandSeq: 0,
      position, velocity: { x: 0, y: 0 },
      heading: heading(sub(poses[1 - index]!, position), 0),
      durability, maxDurability: durability, energy, maxEnergy: energy,
      cooldownUntil: { boost: 0, shield: 0 },
      boostUntil: 0, shieldUntil: 0,
    };
  });
  return { config, tick: 0, status: 'running', rngState: randomB.state, actors, result: null };
}

function recoverEnergy(a: ActorState): ActorState {
  return { ...a, energy: Math.min(a.maxEnergy, a.energy + KART_RULES.energyRecoveryPerSecond * DT) };
}
function applyCommands(actors: ActorState[], commands: readonly Command[], tick: number, events: MatchEvent[]) {
  for (const cmd of [...commands].sort(compareCommands)) {
    let reject: RejectReason | undefined;
    const index = actors.findIndex(a => a.actorId === cmd.actorId);
    const actor = actors[index];
    if (!actor) reject = 'unknown-actor';
    else if (!Number.isSafeInteger(cmd.tick) || cmd.tick !== tick) reject = 'invalid-tick';
    else if (cmd.kind !== 'boost' && cmd.kind !== 'shield') reject = 'invalid-kind';
    else if (!Number.isSafeInteger(cmd.seq) || cmd.seq <= actor.lastCommandSeq) reject = 'invalid-sequence';

    if (reject || !actor) {
      events.push({ kind: 'commandRejected', tick, command: cmd, reason: reject ?? 'unknown-actor' });
      continue;
    }
    const consumed = { ...actor, lastCommandSeq: cmd.seq };
    const skill = KART_RULES[cmd.kind];
    if (active(tick, actor.cooldownUntil[cmd.kind])) reject = 'cooldown';
    else if (actor.energy < skill.energyCost) reject = 'insufficient-energy';
    if (reject) {
      actors[index] = consumed; // valid but unsuccessful input cannot be replayed later
      events.push({ kind: 'commandRejected', tick, command: cmd, reason: reject });
      continue;
    }
    actors[index] = {
      ...consumed,
      energy: actor.energy - skill.energyCost,
      cooldownUntil: { ...actor.cooldownUntil, [cmd.kind]: tick + skill.cooldownTicks },
      boostUntil: cmd.kind === 'boost' ? tick + skill.durationTicks : actor.boostUntil,
      shieldUntil: cmd.kind === 'shield' ? tick + skill.durationTicks : actor.shieldUntil,
    };
    events.push({ kind: 'commandAccepted', tick, command: cmd });
    events.push({ kind: 'skillUsed', tick, actorId: cmd.actorId, skill: cmd.kind });
  }
}

/** Bound coordinates and gently rebound from the toy arena boundary; no wall damage. */
function boundPosition(a: ActorState, arena: ArenaConfig): ActorState {
  const position = { x: clamp(a.position.x, R, arena.width - R), y: clamp(a.position.y, R, arena.height - R) };
  let vx = a.velocity.x;
  let vy = a.velocity.y;
  if ((position.x === R && vx < 0) || (position.x === arena.width - R && vx > 0)) vx *= -0.65;
  if ((position.y === R && vy < 0) || (position.y === arena.height - R && vy > 0)) vy *= -0.65;
  const velocity = { x: vx, y: vy };
  return { ...a, position, velocity, heading: heading(velocity, a.heading) };
}
function autoMove(actor: ActorState, other: ActorState, config: ActorConfig, arena: ArenaConfig, tick: number): ActorState {
  const mobility = clamp(config.stats.mobility, 0, KART_RULES.effectiveCaps.mobility);
  const boosted = active(tick, actor.boostUntil);
  const desiredSpeed = (40 + mobility * 0.7) * (boosted ? 1.55 : 1);
  const steerRate = (34 + mobility * 0.15) * (boosted ? 1.45 : 1);
  const to = sub(other.position, actor.position);
  const distance = length(to);
  const desired = distance > 1e-8 ? scale(to, desiredSpeed / distance) : { x: 0, y: 0 };
  const velocity = add(actor.velocity, limit(sub(desired, actor.velocity), steerRate * DT));
  return boundPosition({
    ...actor, velocity, heading: heading(velocity, actor.heading),
    position: add(actor.position, scale(velocity, DT)),
  }, arena);
}
function receiveContact(
  defender: ActorState, source: ActorState, sourceConfig: ActorConfig,
  closingSpeed: number, tick: number, events: MatchEvent[],
): ActorState {
  const impact = clamp(sourceConfig.stats.impact, 0, KART_RULES.effectiveCaps.impact);
  let damage = KART_RULES.contactDamageScale * (1.6 + impact * 0.035 + Math.min(closingSpeed, 240) * 0.011) *
    (active(tick, source.boostUntil) ? 1.35 : 1);
  if (active(tick, defender.shieldUntil)) {
    damage *= 0.3;
    events.push({ kind: 'shieldBlocked', tick, actorId: defender.actorId, sourceActorId: source.actorId });
  }
  const old = defender.durability;
  const durability = Math.max(0, Math.round((old - roundDamage(damage)) * 1000) / 1000);
  if (old !== durability) events.push({
    kind: 'durabilityChanged', tick, actorId: defender.actorId, delta: durability - old,
  });
  return { ...defender, durability };
}
function collide(
  a: ActorState, b: ActorState, config: MatchConfig, tick: number, events: MatchEvent[],
): [ActorState, ActorState] {
  const offset = sub(b.position, a.position);
  const distance = length(offset);
  if (distance > R * 2) return [a, b];
  const n: Vec2 = distance > 1e-8 ? scale(offset, 1 / distance) : { x: a.actorId < b.actorId ? 1 : -1, y: 0 };
  const midpoint = scale(add(a.position, b.position), 0.5);
  // Keep both centres inside the ring while separating overlapping silhouettes.
  const separation = R + 0.001;
  const extentX = R + Math.abs(n.x) * separation;
  const extentY = R + Math.abs(n.y) * separation;
  const centre = {
    x: clamp(midpoint.x, extentX, config.arena.width - extentX),
    y: clamp(midpoint.y, extentY, config.arena.height - extentY),
  };
  a = { ...a, position: sub(centre, scale(n, separation)) };
  b = { ...b, position: add(centre, scale(n, separation)) };
  const closing = dot(sub(a.velocity, b.velocity), n);
  // A resting overlap is not a new impact and causes no damage.
  if (closing <= 1e-6) return [a, b];
  // Fade-prone proportional bounce traps two auto-chasing carts in repetitive
  // micro-contacts. A minimum cartoon rebound creates a readable separation
  // before the next charge; it is not a real-world restitution model.
  const rebound = Math.max(KART_RULES.minimumReboundRelativeSpeed, closing * 0.64);
  const impulse = (closing + rebound) * 0.5;
  const va = sub(a.velocity, scale(n, impulse));
  const vb = add(b.velocity, scale(n, impulse));
  a = boundPosition({ ...a, velocity: va, heading: heading(va, a.heading) }, config.arena);
  b = boundPosition({ ...b, velocity: vb, heading: heading(vb, b.heading) }, config.arena);
  events.push({
    kind: 'contact', tick, actors: [a.actorId, b.actorId],
    intensity: closing >= 130 ? 'heavy' : 'light', position: centre,
  });
  const damagedA = receiveContact(a, b, config.actors[1]!, closing, tick, events);
  const damagedB = receiveContact(b, a, config.actors[0]!, closing, tick, events);
  return [damagedA, damagedB];
}

function resultAt(actors: readonly ActorState[], config: MatchConfig, tick: number): MatchResult | null {
  const a = actors[0]!;
  const b = actors[1]!;
  const depleted = a.durability <= 0 || b.durability <= 0;
  if (!depleted && tick < config.durationTicks) return null;
  // Compare remaining durability ratios, not raw durability, on both terminal paths.
  const difference = a.durability * b.maxDurability - b.durability * a.maxDurability;
  const winnerActorId = Math.abs(difference) <= 1e-9 ? null : difference > 0 ? a.actorId : b.actorId;
  return {
    matchId: config.matchId, outcome: winnerActorId === null ? 'draw' : 'win',
    winnerActorId, reason: depleted ? 'durability' : 'timeout', finishedTick: tick,
  };
}

function step(state: MatchState, commands: readonly Command[]): StepResult {
  if (state.status === 'finished' || state.tick >= state.config.durationTicks) return { state, events: [] };
  const tick = state.tick + 1;
  const events: MatchEvent[] = [];
  const actors = state.actors.map(recoverEnergy);
  applyCommands(actors, commands, tick, events);
  const a = autoMove(actors[0]!, actors[1]!, state.config.actors[0]!, state.config.arena, tick);
  const b = autoMove(actors[1]!, actors[0]!, state.config.actors[1]!, state.config.arena, tick);
  const nextActors = collide(a, b, state.config, tick, events);
  const result = resultAt(nextActors, state.config, tick);
  if (result) events.push({ kind: 'ended', tick, result });
  return {
    state: { ...state, tick, actors: nextActors, status: result ? 'finished' : 'running', result },
    events,
  };
}

export const kartKernel: RuleKernel = { execution: 'rules', initialize: start, step };
