import { Facing, GameSide } from '@/types/gameplay';
import { createHexGrid } from '@/utils/gameplay/hexGrid';

import { deriveValidWeaponTargetIds } from '../combatTargetIds';
import {
  makeToken,
  makeWeapon,
  makeCombatState,
} from './combatProjection.test-helpers';

describe('deriveValidWeaponTargetIds', () => {
  it('returns only targets that the shared combat projection marks legal', () => {
    const grid = createHexGrid({ radius: 3 });
    const attacker = makeToken({
      unitId: 'attacker',
      isSelected: true,
      position: { q: 0, r: 0 },
    });
    const visibleTarget = makeToken({
      unitId: 'visible-target',
      side: GameSide.Opponent,
      position: { q: 2, r: 0 },
    });
    const lastKnownTarget = makeToken({
      unitId: 'last-known-target',
      side: GameSide.Opponent,
      position: { q: 3, r: 0 },
      fogStatus: 'lastKnown',
      lastKnownPosition: { q: 1, r: 0 },
    });

    const result = deriveValidWeaponTargetIds({
      currentState: makeCombatState({
        attacker: { side: GameSide.Player, position: { q: 0, r: 0 } },
        'visible-target': {
          side: GameSide.Opponent,
          position: { q: 2, r: 0 },
        },
        'last-known-target': {
          side: GameSide.Opponent,
          position: { q: 3, r: 0 },
        },
      }),
      selectedUnitId: 'attacker',
      tokens: [attacker, visibleTarget, lastKnownTarget],
      grid,
      unitWeapons: { attacker: [makeWeapon()] },
    });

    expect(result).toEqual(['visible-target']);
  });

  it('finds a target on the flank of a rectangle', () => {
    const grid = createHexGrid({ radius: 3, halfWidth: 9 });
    const at = { attacker: { q: 5, r: 0 }, target: { q: 7, r: 0 } };
    const result = deriveValidWeaponTargetIds({
      currentState: makeCombatState({
        attacker: { side: GameSide.Player, position: at.attacker },
        target: { side: GameSide.Opponent, position: at.target },
      }),
      selectedUnitId: 'attacker',
      tokens: [
        makeToken({
          unitId: 'attacker',
          isSelected: true,
          position: at.attacker,
        }),
        makeToken({
          unitId: 'target',
          side: GameSide.Opponent,
          position: at.target,
        }),
      ],
      grid,
      unitWeapons: { attacker: [makeWeapon()] },
    });

    expect(result).toEqual(['target']);
  });

  it('filters valid targets by selected weapon ids when provided', () => {
    const grid = createHexGrid({ radius: 3 });
    const attacker = makeToken({
      unitId: 'attacker',
      isSelected: true,
      position: { q: 0, r: 0 },
      facing: Facing.Southeast,
    });
    const visibleTarget = makeToken({
      unitId: 'visible-target',
      side: GameSide.Opponent,
      position: { q: 2, r: 0 },
    });

    const result = deriveValidWeaponTargetIds({
      currentState: makeCombatState({
        attacker: { side: GameSide.Player, position: { q: 0, r: 0 } },
        'visible-target': {
          side: GameSide.Opponent,
          position: { q: 2, r: 0 },
        },
      }),
      selectedUnitId: 'attacker',
      tokens: [attacker, visibleTarget],
      grid,
      unitWeapons: {
        attacker: [
          makeWeapon({
            id: 'small-laser',
            ranges: { short: 1, medium: 1, long: 1 },
          }),
          makeWeapon({
            id: 'medium-laser',
            ranges: { short: 2, medium: 4, long: 6 },
          }),
        ],
      },
      selectedWeaponIds: ['small-laser'],
    });

    expect(result).toEqual([]);
  });
});
