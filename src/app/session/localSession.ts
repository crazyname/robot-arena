import type {
  ActorId, Command, CommandController, CommandReceipt, MatchConfig, MatchEvent, MatchSession,
  MatchSnapshot, MatchState, Replay, RuleKernel,
} from '../../core/contracts.ts';
import { previewKernel } from '../../core/previewKernel.ts';
import { compareCommands } from '../../core/replay.ts';
import { intervalScheduler } from '../../platform/tickScheduler.ts';
import type { TickScheduler } from '../../platform/tickScheduler.ts';

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}
function validateConfig(config: MatchConfig): void {
  if (!config.matchId || !config.ruleVersion || !config.contentVersion ||
      !Number.isInteger(config.durationTicks) || config.durationTicks <= 0 ||
      !Number.isSafeInteger(config.seed) ||
      !Number.isFinite(config.arena.width) || config.arena.width <= 0 ||
      !Number.isFinite(config.arena.height) || config.arena.height <= 0 ||
      config.actors.length !== 2 ||
      config.actors.some(actor => !actor.actorId || Object.values(actor.stats).some(v => !Number.isFinite(v) || v < 0)) ||
      new Set(config.actors.map(actor => actor.actorId)).size !== config.actors.length) {
    throw new Error('Invalid MatchConfig for V2 two-cart session');
  }
}

/**
 * The local transport owns clock, subscribers, the command queue and replay.
 * It does not own game rules. A queued receipt is not a skill effect.
 */
export class LocalSession implements MatchSession {
  private state: MatchState | null = null;
  private paused = false;
  private events: readonly MatchEvent[] = [];
  private readonly listeners = new Set<(snapshot: MatchSnapshot) => void>();
  private queue: Command[] = [];
  private history: Command[] = [];
  private lastSequence = new Map<ActorId, number>();
  private cancelClock: (() => void) | null = null;

  private readonly kernel: RuleKernel;
  private readonly scheduler: TickScheduler;
  private readonly controllers: readonly CommandController[];
  constructor(
    kernel: RuleKernel = previewKernel,
    scheduler: TickScheduler = intervalScheduler,
    controllers: readonly CommandController[] = [],
  ) {
    this.kernel = kernel;
    this.scheduler = scheduler;
    this.controllers = controllers;
  }

  start(config: MatchConfig): void {
    validateConfig(config);
    this.stopClock();
    this.queue = [];
    this.history = [];
    this.lastSequence.clear();
    this.paused = false;
    this.state = deepFreeze(this.kernel.initialize(deepFreeze(structuredClone(config))));
    this.events = deepFreeze([{ kind: 'started', tick: 0 } as const]);
    this.emit();
    this.startClock();
  }

  sendCommand(command: Command): CommandReceipt {
    const state = this.state;
    if (!state || this.paused || state.status !== 'running' || state.tick >= state.config.durationTicks) {
      return { status: 'rejected', reason: 'not-running' };
    }
    if (!state.actors.some(actor => actor.actorId === command.actorId)) {
      return { status: 'rejected', reason: 'unknown-actor' };
    }
    if (command.kind !== 'boost' && command.kind !== 'shield') {
      return { status: 'rejected', reason: 'invalid-kind' };
    }
    if (!Number.isInteger(command.tick) || command.tick !== state.tick + 1) {
      return { status: 'rejected', reason: 'invalid-tick' };
    }
    if (!Number.isSafeInteger(command.seq) || command.seq <= (this.lastSequence.get(command.actorId) ?? 0)) {
      return { status: 'rejected', reason: 'invalid-sequence' };
    }
    const stored = deepFreeze({ ...command });
    this.lastSequence.set(command.actorId, command.seq);
    this.queue.push(stored);
    this.history.push(stored);
    return { status: 'queued' };
  }

  subscribeSnapshot(listener: (snapshot: MatchSnapshot) => void): () => void {
    this.listeners.add(listener);
    const snapshot = this.getSnapshot();
    if (snapshot) listener(snapshot);
    return () => this.listeners.delete(listener);
  }
  getSnapshot(): MatchSnapshot | null {
    return this.state ? deepFreeze({
      state: this.state, events: this.events, paused: this.paused, execution: this.kernel.execution,
    }) : null;
  }
  setPaused(paused: boolean): void {
    if (!this.state || this.paused === paused || this.state.status !== 'running' ||
        this.state.tick >= this.state.config.durationTicks) return;
    this.paused = paused;
    this.events = [];
    if (paused) this.stopClock();
    else this.startClock();
    this.emit();
  }
  getReplay(): Replay | null {
    return this.state ? deepFreeze({ config: this.state.config, commands: [...this.history] }) : null;
  }
  close(): void {
    this.stopClock();
    this.state = null;
    this.events = [];
    this.queue = [];
    this.history = [];
    this.lastSequence.clear();
    this.listeners.clear();
    this.paused = false;
  }

  private stopClock(): void {
    this.cancelClock?.();
    this.cancelClock = null;
  }
  private startClock(): void {
    if (this.cancelClock || this.paused || !this.state || this.state.status !== 'running' ||
        this.state.tick >= this.state.config.durationTicks) return;
    this.cancelClock = this.scheduler.start(() => this.tickOnce());
  }
  private tickOnce(): void {
    if (!this.state || this.paused || this.state.status !== 'running') return;
    for (const controller of this.controllers) {
      for (const command of controller.commandsForTick(this.state)) this.sendCommand(command);
    }
    const commands = this.queue.sort(compareCommands);
    this.queue = [];
    const step = this.kernel.step(this.state, commands);
    this.state = deepFreeze(step.state);
    this.events = deepFreeze([...step.events]);
    if (this.state.status === 'finished' || this.state.tick >= this.state.config.durationTicks) this.stopClock();
    this.emit();
  }
  private emit(): void {
    const snapshot = this.getSnapshot();
    if (snapshot) for (const listener of [...this.listeners]) listener(snapshot);
  }
}
