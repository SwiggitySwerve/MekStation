import type { IUnitToken, IWeaponStatus } from '@/types/gameplay';

import { Facing, GameSide, TerrainType, TokenUnitType } from '@/types/gameplay';
import { createHexGrid } from '@/utils/gameplay/hexGrid';

import { deriveCombatRangeHexes } from '../combatProjection';

function makeToken(overrides: Partial<IUnitToken>): IUnitToken {
  return {
    unitId: 'unit',
    name: 'Unit',
    side: GameSide.Player,
    position: { q: 0, r: 0 },
    facing: Facing.Southeast,
    isSelected: false,
    isValidTarget: false,
    isDestroyed: false,
    designation: 'UNT',
    unitType: TokenUnitType.Mech,
    ...overrides,
  } as IUnitToken;
}

function makeWeapon(overrides: Partial<IWeaponStatus> = {}): IWeaponStatus {
  return {
    id: 'medium-laser',
    name: 'Medium Laser',
    location: 'right_arm',
    destroyed: false,
    firedThisTurn: false,
    heat: 3,
    damage: 5,
    ranges: { short: 2, medium: 4, long: 6 },
    ...overrides,
  };
}

describe('deriveCombatRangeHexes', () => {
  it('treats last-known fog contacts as intelligence instead of legal targets', () => {
    const grid = createHexGrid({ radius: 2 });
    const attacker = makeToken({
      unitId: 'attacker',
      isSelected: true,
      position: { q: 0, r: 0 },
    });
    const target = makeToken({
      unitId: 'target',
      side: GameSide.Opponent,
      position: { q: 2, r: 0 },
      fogStatus: 'lastKnown',
      lastKnownPosition: { q: 1, r: 0 },
    });

    const targetHex = deriveCombatRangeHexes({
      attacker,
      hexes: Array.from(grid.hexes.values(), (hex) => hex.coord),
      grid,
      tokens: [attacker, target],
      weapons: [makeWeapon()],
    }).find((hex) => hex.hex.q === 1 && hex.hex.r === 0);

    expect(targetHex).toMatchObject({
      targetVisibilityState: 'lastKnown',
      visibleTargetUnitIds: [],
      obscuredTargetUnitIds: ['target'],
      attackable: false,
      targetUnitIds: ['target'],
      validTargetUnitIds: [],
      visibilityBlockedReason: 'Last known contact is not currently visible',
      attackInvalidReason: 'TargetNotVisible',
    });
  });

  it('surfaces LOS blockers with the same invalid reason the commit path expects', () => {
    const grid = createHexGrid({ radius: 3 });
    grid.hexes.set('1,0', {
      coord: { q: 1, r: 0 },
      terrain: TerrainType.Clear,
      elevation: 2,
      occupantId: null,
    });
    const attacker = makeToken({
      unitId: 'attacker',
      isSelected: true,
      position: { q: 0, r: 0 },
    });
    const target = makeToken({
      unitId: 'target',
      side: GameSide.Opponent,
      position: { q: 2, r: 0 },
    });

    const targetHex = deriveCombatRangeHexes({
      attacker,
      hexes: Array.from(grid.hexes.values(), (hex) => hex.coord),
      grid,
      tokens: [attacker, target],
      weapons: [makeWeapon()],
    }).find((hex) => hex.hex.q === 2 && hex.hex.r === 0);

    expect(targetHex).toMatchObject({
      losState: 'blocked',
      attackable: false,
      attackInvalidReason: 'NoLineOfSight',
      lineOfSightBlocker: {
        hex: { q: 1, r: 0 },
        kind: 'elevation',
        reason: 'Blocked by elevation +2 at (1, 0)',
      },
    });
    expect(targetHex?.lineOfSightBlockerReason).toBe(
      'Blocked by elevation +2 at (1, 0)',
    );
    expect(targetHex?.attackInvalidDetails).toBe(
      'Blocked by elevation +2 at (1, 0)',
    );
  });
});
