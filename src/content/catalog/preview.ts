import { CONTENT_VERSION, DEFAULT_DURATION_TICKS, RULE_VERSION } from '../../core/contracts.ts';
import type { EquippedParts, MatchConfig } from '../../core/contracts.ts';

// IDs and values are scaffolding examples, not the A02 catalog or balanced gameplay values.
const starter: EquippedParts = {
  chassis: 'preview-chassis', tires: 'preview-tires',
  bumper: 'preview-bumper', power: 'preview-power',
};
export function createPreviewConfig(matchId: string, seed = 1): MatchConfig {
  return {
    matchId, seed, ruleVersion: RULE_VERSION, contentVersion: CONTENT_VERSION,
    durationTicks: DEFAULT_DURATION_TICKS,
    arena: { id: 'preview-workshop', width: 360, height: 440 },
    actors: [
      {
        actorId: 'player', driverId: 'hammy', displayName: '哈米', color: 'blue',
        controller: { kind: 'human', playerId: 'local-player' },
        equipped: starter, stats: { durability: 100, mobility: 50, impact: 50, energy: 100 },
      },
      {
        actorId: 'rival', driverId: 'rusty', displayName: '鲁斯蒂', color: 'orange',
        controller: { kind: 'ai', style: 'steady' },
        equipped: starter, stats: { durability: 100, mobility: 50, impact: 50, energy: 100 },
      },
    ],
  };
}
