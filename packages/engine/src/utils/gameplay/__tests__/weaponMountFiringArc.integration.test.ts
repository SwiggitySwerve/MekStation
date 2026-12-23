import type { IGameSession } from '@/types/gameplay';

import { unitStateToToken } from '@/lib/battle-session/unitStateToToken';
import { Facing, GameSide, TokenUnitType } from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { createAerospaceCombatState } from '@/utils/gameplay/aerospace/state';
import { deriveCombatRangeHexes } from '@/utils/gameplay/combatProjection';
import { deriveRangeArcState } from '@/utils/gameplay/combatProjection.rangeArc';
import { createVehicleCombatState } from '@/utils/gameplay/vehicleDamage';

import {
  leftArm,
  leftLeg,
  makeGrid,
  makeUnitState,
  rightArm,
  rightLeg,
  torsoFront,
  torsoRear,
} from './weaponMountFiringArc.integration.test-helpers';

describe('A3 mount-aware torso twist projection & composer integration', () => {
  it('unitStateToToken keeps body facing intact and projects secondaryFacing without leaking when hidden/prone/non-Mech', () => {
    const twistedMech = unitStateToToken(
      'm1',
      makeUnitState('m1', {
        facing: Facing.North,
        secondaryFacing: Facing.Northeast,
        torsoTwist: 'left',
      }),
      { name: 'Atlas AS7-D', side: GameSide.Player },
    );
    expect(twistedMech.facing).toBe(Facing.North);
    expect(twistedMech.secondaryFacing).toBe(Facing.Northeast);

    const proneMech = unitStateToToken(
      'm-prone',
      makeUnitState('m-prone', {
        facing: Facing.North,
        secondaryFacing: Facing.Northeast,
        prone: true,
      }),
      { name: 'Atlas AS7-D', side: GameSide.Player },
    );
    expect(proneMech.facing).toBe(Facing.North);
    expect(proneMech.secondaryFacing).toBeUndefined();

    const hiddenEnemy = unitStateToToken(
      'e1',
      makeUnitState('e1', {
        side: GameSide.Opponent,
        facing: Facing.North,
        secondaryFacing: Facing.Northeast,
      }),
      { name: 'Enemy', side: GameSide.Opponent },
      {},
      { fogStatus: 'hidden' },
      true,
    );
    expect(hiddenEnemy.secondaryFacing).toBeUndefined();

    const vehicle = unitStateToToken(
      'v1',
      makeUnitState('v1', {
        facing: Facing.North,
        secondaryFacing: Facing.Northeast,
        combatState: {
          kind: 'vehicle',
          state: createVehicleCombatState({
            unitId: 'v1',
            motionType: GroundMotionType.TRACKED,
            originalCruiseMP: 5,
            armor: {},
            structure: {},
          }),
        },
      }),
      { name: 'Demolisher', side: GameSide.Player },
    );
    expect(vehicle.unitType).toBe(TokenUnitType.Vehicle);
    expect(vehicle.facing).toBe(Facing.North);
    expect(vehicle.secondaryFacing).toBeUndefined();

    const aero = unitStateToToken(
      'a1',
      makeUnitState('a1', {
        facing: Facing.North,
        secondaryFacing: Facing.Northeast,
        combatState: {
          kind: 'aero',
          state: createAerospaceCombatState({
            maxSI: 8,
            armorByArc: { nose: 20, leftWing: 15, rightWing: 15, aft: 10 },
            heatSinks: 12,
            fuelPoints: 400,
            safeThrust: 5,
            maxThrust: 8,
            altitude: 3,
          }),
        },
      }),
      { name: 'Stingray', side: GameSide.Player },
    );
    expect(aero.unitType).toBe(TokenUnitType.Aerospace);
    expect(aero.secondaryFacing).toBeUndefined();
  });

  it('deriveRangeArcState and deriveCombatRangeHexes distinguish twisted torso/arm weapons from untwisted legs and preserve rear mount', () => {
    const grid = makeGrid();
    const attackerState = makeUnitState('p1', {
      facing: Facing.North,
      secondaryFacing: Facing.Northeast,
      torsoTwist: 'left',
    });
    const attackerToken = unitStateToToken('p1', attackerState, {
      name: 'Shadow Hawk',
      side: GameSide.Player,
    });
    const weapons = [
      torsoFront,
      torsoRear,
      rightArm,
      leftArm,
      leftLeg,
      rightLeg,
    ];

    // At (2,-1) (90°): torso/arms see Front (in arc), legs see Right (out of arc), torsoRear sees Front (out of arc).
    const rightOfLegs = deriveRangeArcState({
      attacker: attackerToken,
      distance: 2,
      hex: { q: 2, r: -1 },
      operationalWeapons: weapons,
    });
    expect(rightOfLegs.weaponIdsInArc).toEqual(['ct-ml', 'ra-ml', 'la-ml']);

    // At (-2,0) (300°): legs see Front (in arc), torso sees Left (leftArm in arc, torsoFront/rightArm out of arc).
    const nwHex = deriveRangeArcState({
      attacker: attackerToken,
      distance: 2,
      hex: { q: -2, r: 0 },
      operationalWeapons: weapons,
    });
    expect(nwHex.weaponIdsInArc).toEqual(['la-ml', 'll-ml', 'rl-ml']);

    // At (-2,2) (240°): torso sees Rear -> torsoRear fires!
    const swHex = deriveRangeArcState({
      attacker: attackerToken,
      distance: 2,
      hex: { q: -2, r: 2 },
      operationalWeapons: weapons,
    });
    expect(swHex.weaponIdsInArc).toEqual(['ct-rear-ml']);

    // At (0,2) (180°): legs see Rear, torso sees Right -> rightArm fires, torsoRear does NOT!
    const southHex = deriveRangeArcState({
      attacker: attackerToken,
      distance: 2,
      hex: { q: 0, r: 2 },
      operationalWeapons: weapons,
    });
    expect(southHex.weaponIdsInArc).toEqual(['ra-ml']);

    // At (1,1) (150°): Right of Northeast (not Front) -> confirms twist is NOT applied twice!
    const sseHex = deriveRangeArcState({
      attacker: attackerToken,
      distance: 2,
      hex: { q: 1, r: 1 },
      operationalWeapons: [torsoFront, leftLeg],
    });
    expect(sseHex.weaponIdsInArc).toEqual([]);

    // Full hex projection exposes attackable target at (2,-1) for torso weapon only, excluding leg weapon.
    const enemyState = makeUnitState('e1', {
      side: GameSide.Opponent,
      position: { q: 2, r: -1 },
      facing: Facing.South,
    });
    const enemyToken = unitStateToToken('e1', enemyState, {
      name: 'Target',
      side: GameSide.Opponent,
    });
    const projected = deriveCombatRangeHexes({
      attacker: attackerToken,
      targetUnitId: 'e1',
      hexes: [{ q: 2, r: -1 }],
      grid,
      tokens: [attackerToken, enemyToken],
      weapons: [torsoFront, leftLeg],
      combatState: {
        turn: 1,
        phase: 1 as never,
        status: 'active' as never,
        units: { p1: attackerState, e1: enemyState },
        activationOrder: ['p1', 'e1'],
        activationIndex: 0,
      } as unknown as IGameSession['currentState'],
    })[0];
    expect(projected.attackable).toBe(true);
    expect(projected.weaponIdsInArc).toEqual(['ct-ml']);
    expect(projected.weaponIdsAvailable).toEqual(['ct-ml']);
    expect(
      projected.weaponRangeOptions.map((w) => [
        w.weaponId,
        w.inArc,
        w.available,
      ]),
    ).toEqual([
      ['ct-ml', true, true],
      ['ll-ml', false, false],
    ]);
  });
});
