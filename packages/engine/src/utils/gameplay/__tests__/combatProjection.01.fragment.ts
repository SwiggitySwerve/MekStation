import { GameSide, TerrainType } from '@/types/gameplay';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';

import { deriveCombatRangeHexes } from '../combatProjection';
import { HULL_DOWN_LEG_WEAPON_BLOCKED_REASON } from '../hullDownRestrictions';
import {
  makeWeapon,
  makeCombatState,
  makeOpposingPair,
} from './combatProjection.test-helpers';

describe('deriveCombatRangeHexes', () => {
  it('marks visible enemy target hexes with weapon range, arc, and to-hit data', () => {
    const grid = createHexGrid({ radius: 3 });
    const { attacker, target } = makeOpposingPair();

    const targetHex = deriveCombatRangeHexes({
      attacker,
      hexes: Array.from(grid.hexes.values(), (hex) => hex.coord),
      grid,
      tokens: [attacker, target],
      weapons: [makeWeapon()],
      combatState: makeCombatState({
        attacker: { side: GameSide.Player, position: { q: 0, r: 0 } },
        target: { side: GameSide.Opponent, position: { q: 2, r: 0 } },
      }),
    }).find((hex) => hex.hex.q === 2 && hex.hex.r === 0);

    expect(targetHex).toMatchObject({
      distance: 2,
      rangeBracket: 'short',
      inRange: true,
      inArc: true,
      losState: 'clear',
      hasTarget: true,
      targetVisibilityState: 'visible',
      attackable: true,
      weaponIdsInRange: ['medium-laser'],
      weaponIdsInArc: ['medium-laser'],
      weaponIdsAvailable: ['medium-laser'],
      weaponRangeOptions: [
        {
          weaponId: 'medium-laser',
          rangeBracket: 'short',
          inRange: true,
          inArc: true,
          environmentLegal: true,
          available: true,
        },
      ],
      targetUnitIds: ['target'],
      validTargetUnitIds: ['target'],
    });
    expect(targetHex?.toHitNumber).toBeGreaterThan(0);
    expect(targetHex?.attackInvalidReason).toBeUndefined();
  });

  it('projects source-pinned hull-down cover modifiers from combat state', () => {
    const grid = createHexGrid({ radius: 3 });
    const coverHex = grid.hexes.get('1,0');
    expect(coverHex).toBeDefined();
    grid.hexes.set('1,0', {
      ...coverHex!,
      terrain: terrainStringFromFeatures([
        { type: TerrainType.Building, level: 1 },
      ]),
    });
    const { attacker, target } = makeOpposingPair();

    const targetHex = deriveCombatRangeHexes({
      attacker,
      hexes: Array.from(grid.hexes.values(), (hex) => hex.coord),
      grid,
      tokens: [attacker, target],
      weapons: [makeWeapon()],
      combatState: makeCombatState({
        attacker: { side: GameSide.Player, position: { q: 0, r: 0 } },
        target: {
          side: GameSide.Opponent,
          position: { q: 2, r: 0 },
          hullDown: true,
        },
      }),
    }).find((hex) => hex.hex.q === 2 && hex.hex.r === 0);

    expect(targetHex).toMatchObject({
      attackable: true,
      targetPartialCover: true,
      targetCoverModifier: 0,
      targetCoverHex: { q: 1, r: 0 },
      targetCoverReason: 'Target behind building partial cover at (1, 0)',
      targetHullDown: true,
      targetHullDownModifier: 2,
      targetHullDownReason: 'Target in hull-down position: +2',
      toHitNumber: 6,
    });
    expect(targetHex?.toHitModifiers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'Hull-Down', value: 2 }),
      ]),
    );
  });

  it('blocks hull-down attacker leg weapons while keeping upper-body weapons available', () => {
    const grid = createHexGrid({ radius: 3 });
    const { attacker, target } = makeOpposingPair();

    const targetHex = deriveCombatRangeHexes({
      attacker,
      hexes: Array.from(grid.hexes.values(), (hex) => hex.coord),
      grid,
      tokens: [attacker, target],
      weapons: [
        makeWeapon({
          id: 'leg-laser',
          name: 'Leg Laser',
          location: 'left_leg',
        }),
        makeWeapon({
          id: 'arm-laser',
          name: 'Arm Laser',
          location: 'right_arm',
        }),
      ],
      combatState: makeCombatState({
        attacker: {
          side: GameSide.Player,
          position: { q: 0, r: 0 },
          hullDown: true,
        },
        target: { side: GameSide.Opponent, position: { q: 2, r: 0 } },
      }),
    }).find((hex) => hex.hex.q === 2 && hex.hex.r === 0);

    expect(targetHex).toMatchObject({
      attackable: true,
      weaponIdsInRange: ['leg-laser', 'arm-laser'],
      weaponIdsInArc: ['leg-laser', 'arm-laser'],
      weaponIdsAvailable: ['arm-laser'],
      attackInvalidReason: undefined,
    });
    expect(targetHex?.weaponRangeOptions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          weaponId: 'leg-laser',
          available: false,
          blockedReason: HULL_DOWN_LEG_WEAPON_BLOCKED_REASON,
        }),
        expect.objectContaining({
          weaponId: 'arm-laser',
          available: true,
          blockedReason: undefined,
        }),
      ]),
    );
  });

  it('marks all-leg hull-down attacker volleys invalid before commit', () => {
    const grid = createHexGrid({ radius: 3 });
    const { attacker, target } = makeOpposingPair();

    const targetHex = deriveCombatRangeHexes({
      attacker,
      hexes: Array.from(grid.hexes.values(), (hex) => hex.coord),
      grid,
      tokens: [attacker, target],
      weapons: [
        makeWeapon({
          id: 'leg-laser',
          name: 'Leg Laser',
          location: 'right_leg',
        }),
      ],
      combatState: makeCombatState({
        attacker: {
          side: GameSide.Player,
          position: { q: 0, r: 0 },
          hullDown: true,
        },
        target: { side: GameSide.Opponent, position: { q: 2, r: 0 } },
      }),
    }).find((hex) => hex.hex.q === 2 && hex.hex.r === 0);

    expect(targetHex).toMatchObject({
      inRange: true,
      inArc: true,
      attackable: false,
      weaponIdsAvailable: [],
      attackInvalidReason: 'InvalidTarget',
      attackInvalidDetails: HULL_DOWN_LEG_WEAPON_BLOCKED_REASON,
      blockedReason: HULL_DOWN_LEG_WEAPON_BLOCKED_REASON,
    });
  });
});
