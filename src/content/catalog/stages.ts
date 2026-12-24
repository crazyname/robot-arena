import { CONTENT_VERSION, DEFAULT_DURATION_TICKS, RULE_VERSION } from '../../core/contracts.ts';
import type { AiStyle, ArenaConfig, DriverId, MatchConfig, MatchId, PlayerId } from '../../core/contracts.ts';
import { nextRandom } from '../../core/random.ts';
import { PRESETS, calculateVehicleStats, getDriver, partLevelsFor } from './parts.ts';
import type { PresetId, VehicleBuild } from './parts.ts';

export const WORKSHOP_ARENA: ArenaConfig = Object.freeze({ id: 'workshop', width: 360, height: 440 });
export const ARENAS: readonly ArenaConfig[] = Object.freeze([WORKSHOP_ARENA]);

export type StageDefinition = Readonly<{
  id: string; number: number; chapter: number; seed: number; label: string;
  arenaId: string; aiStyle: AiStyle; rivalPreset: PresetId; rivalLevel: number;
  durationTicks: number; chapterGoal: boolean;
}>;
type StageSpec = Readonly<{
  seed: number; label: string; aiStyle: AiStyle; rivalPreset: PresetId; rivalLevel: number;
}>;
const stage = (number: number, spec: StageSpec): StageDefinition => Object.freeze({
  ...spec, id: 'stage-' + number, number, chapter: Math.floor((number - 1) / 10) + 1,
  arenaId: WORKSHOP_ARENA.id, durationTicks: DEFAULT_DURATION_TICKS, chapterGoal: number % 10 === 0,
});
const FIRST_TEN_SPECS: readonly StageSpec[] = [
  { seed: 40101, label: '工坊初战', aiStyle: 'steady', rivalPreset: 'starter', rivalLevel: 1 },
  { seed: 40102, label: '加速时机', aiStyle: 'aggressive', rivalPreset: 'starter', rivalLevel: 1 },
  { seed: 40103, label: '灵巧对手', aiStyle: 'nimble', rivalPreset: 'starter', rivalLevel: 1 },
  { seed: 40104, label: '冲刺碰撞', aiStyle: 'aggressive', rivalPreset: 'aggressive', rivalLevel: 1 },
  { seed: 40105, label: '稳健防守', aiStyle: 'steady', rivalPreset: 'steady', rivalLevel: 1 },
  { seed: 40106, label: '轻巧灵活', aiStyle: 'nimble', rivalPreset: 'nimble', rivalLevel: 1 },
  { seed: 40107, label: '改装初验', aiStyle: 'steady', rivalPreset: 'starter', rivalLevel: 2 },
  { seed: 40108, label: '冲刺再战', aiStyle: 'aggressive', rivalPreset: 'aggressive', rivalLevel: 2 },
  { seed: 40109, label: '灵巧再战', aiStyle: 'nimble', rivalPreset: 'nimble', rivalLevel: 2 },
  { seed: 40110, label: '第一章挑战', aiStyle: 'steady', rivalPreset: 'steady', rivalLevel: 2 },
];
export const FIRST_TEN_STAGES: readonly StageDefinition[] = Object.freeze(
  FIRST_TEN_SPECS.map((spec, index) => stage(index + 1, spec)),
);

const GENERATED_STYLES: readonly AiStyle[] = ['aggressive', 'steady', 'nimble'];
const GENERATED_PRESETS: readonly PresetId[] = ['starter', 'aggressive', 'steady', 'nimble'];
/** Unbounded in design (within JS safe integers): fixed seed/ID, bounded levels,
 * 10-stage chapters, legal preset combinations, and a clear chapter-end goal. */
export function getStage(number: number): StageDefinition {
  if (!Number.isSafeInteger(number) || number < 1) throw new Error('Stage must be a positive safe integer');
  if (number <= FIRST_TEN_STAGES.length) return FIRST_TEN_STAGES[number - 1]!;
  const chapter = Math.floor((number - 1) / 10) + 1;
  const mixed = (Math.imul(number >>> 0, 0x9e3779b1) ^ Math.imul(Math.floor(number / 0x100000000), 0x85ebca77)) >>> 0;
  const first = nextRandom(mixed);
  const second = nextRandom(first.state);
  const aiStyle = GENERATED_STYLES[Math.floor(first.value * GENERATED_STYLES.length)]!;
  const rivalPreset = number % 10 === 0
    ? aiStyle
    : GENERATED_PRESETS[Math.floor(second.value * GENERATED_PRESETS.length)]!;
  // First chapter moves from 1 to 2. Later chapters slowly increase and cap at 5.
  const rivalLevel = Math.min(5, 2 + Math.floor((chapter - 2) / 2) + (number % 10 === 0 ? 1 : 0));
  return stage(number, {
    seed: second.state, label: '第' + chapter + '章 · ' + (number % 10 === 0 ? '章末挑战' : '第' + number + '关'),
    aiStyle, rivalPreset, rivalLevel,
  });
}

export type StageMatchOptions = Readonly<{
  matchId: MatchId; stage: number; playerId: PlayerId;
  build: VehicleBuild; playerColor?: 'blue' | 'orange';
}>;
/** Converts A02 data into the exact A00 MatchConfig interface for integration. */
export function createStageMatchConfig(options: StageMatchOptions): MatchConfig {
  const selected = getStage(options.stage);
  const preset = PRESETS[selected.rivalPreset];
  const playerDriver = getDriver(options.build.driverId);
  if (!playerDriver) throw new Error('Unknown player driver');
  // First rivalry features the other recognizable driver. Enemy presets later carry their own driver.
  const rivalDriverId: DriverId = options.stage <= 3
    ? (options.build.driverId === 'hammy' ? 'rusty' : 'hammy')
    : preset.driverId;
  const rivalDriver = getDriver(rivalDriverId)!;
  const playerColor = options.playerColor ?? 'blue';
  return {
    matchId: options.matchId, seed: selected.seed, ruleVersion: RULE_VERSION, contentVersion: CONTENT_VERSION,
    durationTicks: selected.durationTicks, arena: WORKSHOP_ARENA,
    actors: [
      {
        actorId: 'player', driverId: playerDriver.id, displayName: playerDriver.name, color: playerColor,
        controller: { kind: 'human', playerId: options.playerId },
        equipped: { ...options.build.equipped }, stats: calculateVehicleStats(options.build),
      },
      {
        actorId: 'rival', driverId: rivalDriver.id, displayName: rivalDriver.name,
        color: playerColor === 'blue' ? 'orange' : 'blue',
        controller: { kind: 'ai', style: selected.aiStyle }, equipped: { ...preset.equipped },
        stats: calculateVehicleStats({ driverId: rivalDriverId, equipped: preset.equipped,
          levels: partLevelsFor(preset.equipped, selected.rivalLevel) }),
      },
    ],
  };
}
