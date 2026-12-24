import type { DriverId, PartId, PartSlot, VehicleStats } from '../../core/contracts.ts';

export type PartDefinition = Readonly<{
  id: PartId;
  slot: PartSlot;
  name: string;
  description: string;
  visualKey: string;
  budget: number;
  stats: VehicleStats;
  maxLevel: number;
}>;
export type DriverDefinition = Readonly<{
  id: DriverId;
  name: string;
  portraitKey: string;
  driverVisualKey: string;
  statsModifier: VehicleStats;
}>;
export interface Catalog {
  readonly contentVersion: string;
  readonly parts: readonly PartDefinition[];
  readonly drivers: readonly DriverDefinition[];
}
