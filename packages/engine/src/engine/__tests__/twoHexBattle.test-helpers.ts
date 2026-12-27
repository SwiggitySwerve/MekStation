import type { IGameUnit } from '@/types/gameplay';

import { Facing, GameSide } from '@/types/gameplay';

import { buildWeaponAttackSession } from './attackSessionFixtures';

export const TARGET_HEX = { q: 0, r: -2 };

/** p1 faces north at the origin, and e1 faces it from two hexes ahead. */
export const twoHexBattle = (
  target: Partial<IGameUnit>,
  optionalRules: readonly string[] = [],
) =>
  buildWeaponAttackSession({
    optionalRules,
    units: [
      {
        id: 'p1',
        side: GameSide.Player,
        position: { q: 0, r: 0 },
        facing: Facing.North,
      },
      {
        id: 'e1',
        side: GameSide.Opponent,
        position: TARGET_HEX,
        facing: Facing.South,
        details: target,
      },
    ],
  });
