import type { ActorConfig, PartSlot } from '../core/contracts.ts';
import type { Catalog } from '../content/catalog/contracts.ts';

export type TeamArt = 'blue' | 'amber';
export type DriverArt = 'hammy' | 'rusty';
export type ChassisArt = 'balanced' | 'agile' | 'sturdy';
export type TireArt = 'road' | 'slick' | 'grip';
export type BumperArt = 'rounded' | 'compact' | 'wide';
export type PowerArt = 'standard' | 'speed' | 'endurance';
export type DriverExpression = 'idle' | 'boost' | 'hit';
export type VehicleVisual = Readonly<{
  team: TeamArt; driver: DriverArt; chassis: ChassisArt; tires: TireArt;
  bumper: BumperArt; power: PowerArt;
}>;
/** Asset coordinates only, not physics geometry. +X simulation heading maps to -Y sprite nose. */
export const ART_FRAME = 256;
export const ART_ORIGIN = 128;
export const WHEEL_MOUNTS = [[54, 80], [202, 80], [54, 166], [202, 166]] as const;
export const ART_HEADING_OFFSET = Math.PI / 2;

function normalized(key: string | undefined): string {
  return (key ?? '').toLowerCase().trim().replace(/^cart\//, '').replace(/^drivers\//, '').replace(/\.svg$/, '')
    .replace(/[.\-/]/g, '_').replace(/_(blue|amber|orange)$/, '');
}
function variant<T extends string>(key: string | undefined, prefixes: readonly string[], choices: readonly T[], fallback: T, aliases: Readonly<Record<string, T>> = {}): T {
  let name = normalized(key);
  for (const prefix of prefixes) if (name.startsWith(prefix + '_')) { name = name.slice(prefix.length + 1); break; }
  return choices.find(choice => choice === name) ?? aliases[name] ?? fallback;
}
function partKey(config: ActorConfig, catalog: Catalog | undefined, slot: PartSlot): string | undefined {
  return catalog?.parts.find(part => part.id === config.equipped[slot] && part.slot === slot)?.visualKey;
}
/** A02 provides the catalog later. IDs remain independent of skin and numeric stats. */
export function resolveVehicleVisual(config: ActorConfig, catalog?: Catalog): VehicleVisual {
  const driverDefinition = catalog?.drivers.find(driver => driver.id === config.driverId);
  const driver = variant(normalized(driverDefinition?.driverVisualKey ?? config.driverId).replace(/_(seated|portrait)(_idle)?$/, ''),
    ['driver'], ['hammy', 'rusty'] as const, 'hammy');
  // Distinct M0 display presets (not game-stat presets); explicit catalog uses neutral unknown-key defaults.
  const rustyPreview = !catalog && driver === 'rusty';
  return {
    team: config.color === 'orange' ? 'amber' : 'blue', driver,
    chassis: variant(partKey(config, catalog, 'chassis'), ['chassis'], ['balanced', 'agile', 'sturdy'] as const, rustyPreview ? 'sturdy' : 'balanced', { light: 'agile' }),
    tires: variant(partKey(config, catalog, 'tires'), ['tires', 'tire', 'wheel', 'wheels'], ['road', 'slick', 'grip'] as const, rustyPreview ? 'grip' : 'road', { balanced: 'road', swift: 'slick', grippy: 'grip' }),
    bumper: variant(partKey(config, catalog, 'bumper'), ['bumper'], ['rounded', 'compact', 'wide'] as const, rustyPreview ? 'wide' : 'rounded', { balanced: 'rounded', cushion: 'wide', spring: 'compact' }),
    power: variant(partKey(config, catalog, 'power'), ['power'], ['standard', 'speed', 'endurance'] as const, rustyPreview ? 'endurance' : 'standard', { balanced: 'standard', sprint: 'speed' }),
  };
}
export function cartAssetKeys(visual: VehicleVisual, expression: DriverExpression) {
  const { team, driver, chassis, tires, bumper, power } = visual;
  return {
    shadow: 'cart/shadow',
    wheel: 'cart/wheel_' + tires,
    chassis: 'cart/chassis_' + chassis + '_' + team,
    power: 'cart/power_' + power + '_' + team,
    driver: 'drivers/' + driver + '_seated_' + expression,
    steering: 'cart/steering_overlay',
    bumper: 'cart/bumper_' + bumper + '_' + team,
  } as const;
}
/** For A06 DOM portraits; return a Vite asset key, not an HTML path string. */
export function portraitAssetKey(visual: VehicleVisual, expression: DriverExpression = 'idle'): string {
  return 'drivers/' + visual.driver + '_portrait_' + expression;
}
