import type { IAttackComposerContext } from '@/components/gameplay/AttackIntentComposer/composer.types';
import type {
  IGameSession,
  IHex,
  IHexGrid,
  IUnitGameState,
  IWeaponStatus,
} from '@/types/gameplay';

import { forecastByWeaponId } from '@/components/gameplay/AttackIntentComposer/AttackIntentComposer.forecast';
import { unitStateToToken } from '@/lib/battle-session/unitStateToToken';
import {
  focusTargetReducer,
  INITIAL_ATTACK_INTENT_STATE,
  setComposedTwistReducer,
  toggleWeaponAssignmentReducer,
} from '@/stores/useGameplayStore.attackIntent';
import {
  deriveSecondaryTargetContext,
  deriveWeaponLegalityForTarget,
} from '@/stores/useGameplayStore.attackIntent.derive';
import {
  Facing,
  FiringArc,
  GameSide,
  LockState,
  MovementType,
  TokenUnitType,
} from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { createAerospaceCombatState } from '@/utils/gameplay/aerospace/state';
import { deriveCombatRangeHexes } from '@/utils/gameplay/combatProjection';
import { deriveRangeArcState } from '@/utils/gameplay/combatProjection.rangeArc';
import { createVehicleCombatState } from '@/utils/gameplay/vehicleDamage';

function makeGrid(): IHexGrid {
  const hexes = new Map<string, IHex>();
  for (let q = -4; q <= 4; q++) {
    for (let r = -4; r <= 4; r++) {
      hexes.set(`${q},${r}`, {
        coord: { q, r },
        occupantId: null,
        terrain: 'clear',
        elevation: 0,
      });
    }
  }
  return { config: { radius: 4 }, hexes };
}

function makeUnitState(
  id: string,
  overrides: Partial<IUnitGameState> = {},
): IUnitGameState {
  return {
    id,
    side: GameSide.Player,
    position: { q: 0, r: 0 },
    facing: Facing.North,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {},
    structure: {},
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    prone: false,
    gunnery: 4,
    lockState: LockState.Planning,
    ...overrides,
  };
}

function makeWeapon(
  id: string,
  location: string,
  overrides: Partial<IWeaponStatus> = {},
): IWeaponStatus {
  return {
    id,
    name: id,
    location,
    mountingArc: FiringArc.Front,
    destroyed: false,
    firedThisTurn: false,
    heat: 3,
    damage: 5,
    ranges: { short: 3, medium: 6, long: 9 },
    ...overrides,
  };
}

describe('A3 mount-aware torso twist projection & composer integration', () => {
  // Geometry from (0,0) with leg facing North (0°) and torso secondaryFacing Northeast (60°):
  // - (2,-1) is 90°: Right relative to legs (North), Front relative to torso (Northeast).
  // - (-2,0) is 300°: Front relative to legs (North), Left relative to torso (Northeast).
  // - (0,2) is 180°: Rear relative to legs (North), Right relative to torso (Northeast).
  // - (-2,2) is 240°: Left relative to legs (North), Rear relative to torso (Northeast).
  // - (1,1) is 150°: Rear relative to legs (North), Right relative to torso (Northeast),
  //   but WOULD be Front if a +1 twist were erroneously applied twice (to Southeast 120°).
  const torsoFront = makeWeapon('ct-ml', 'center_torso', {
    mountingArc: FiringArc.Front,
  });
  const torsoRear = makeWeapon('ct-rear-ml', 'center_torso', {
    mountingArc: FiringArc.Rear,
  });
  const rightArm = makeWeapon('ra-ml', 'right_arm', {
    mountingArc: undefined,
    mountingArcs: [FiringArc.Front, FiringArc.Right],
  });
  const leftArm = makeWeapon('la-ml', 'left_arm', {
    mountingArc: undefined,
    mountingArcs: [FiringArc.Front, FiringArc.Left],
  });
  const leftLeg = makeWeapon('ll-ml', 'left_leg', {
    mountingArc: FiringArc.Front,
  });
  const rightLeg = makeWeapon('rl-ml', 'RL', {
    mountingArc: FiringArc.Front,
  });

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

  it('composer legality and forecast keep leg weapons untwisted while unlocking torso/arm weapons and respecting prone', () => {
    const grid = makeGrid();
    const attacker = makeUnitState('p1', {
      facing: Facing.North,
      secondaryFacing: Facing.North,
    });
    const enemyRightOfLegs = makeUnitState('e1', {
      side: GameSide.Opponent,
      position: { q: 2, r: -1 },
      facing: Facing.South,
    });
    const enemySecondary = makeUnitState('e2', {
      side: GameSide.Opponent,
      position: { q: 2, r: 0 },
      facing: Facing.South,
    });

    // Under composedTwist = Northeast, torso & left arm unlock at (2,-1), but left leg stays blocked!
    const legality = deriveWeaponLegalityForTarget({
      weapons: [torsoFront, leftArm, leftLeg],
      attacker: {
        position: attacker.position,
        facing: attacker.facing,
      },
      composedTwist: Facing.Northeast,
      targetPosition: enemyRightOfLegs.position,
      grid,
      minimumRangeApplies: true,
    });
    expect(
      legality.map((o) => ({ id: o.weaponId, avail: o.available })),
    ).toEqual([
      { id: 'ct-ml', avail: true },
      { id: 'la-ml', avail: true },
      { id: 'll-ml', avail: false },
    ]);
    expect(legality[2].blockedReason).toBe('out of right-side arc');

    // Prone attacker cannot unlock torso weapon via composedTwist.
    const proneLegality = deriveWeaponLegalityForTarget({
      weapons: [torsoFront],
      attacker: {
        position: attacker.position,
        facing: attacker.facing,
        prone: true,
      },
      composedTwist: Facing.Northeast,
      targetPosition: enemyRightOfLegs.position,
      grid,
      minimumRangeApplies: true,
    });
    expect(proneLegality[0].available).toBe(false);

    // Forecast for primary target at (2,-1) under composedTwist forecasts torso weapon only, not leg weapon!
    let intent = focusTargetReducer(INITIAL_ATTACK_INTENT_STATE, 'e1');
    intent = setComposedTwistReducer(intent, Facing.Northeast);
    intent = toggleWeaponAssignmentReducer(intent, 'ct-ml');
    intent = toggleWeaponAssignmentReducer(intent, 'll-ml');

    const session = {
      units: [
        { id: 'p1', name: 'Attacker', side: GameSide.Player },
        { id: 'e1', name: 'Enemy 1', side: GameSide.Opponent },
        { id: 'e2', name: 'Enemy 2', side: GameSide.Opponent },
      ],
      currentState: {
        units: {
          p1: attacker,
          e1: enemyRightOfLegs,
          e2: enemySecondary,
        },
      },
      config: {},
    } as unknown as IGameSession;

    const composerContext: IAttackComposerContext = {
      active: true,
      attackerId: 'p1',
      unit: attacker,
      weapons: [torsoFront, leftLeg],
      session,
      grid,
      gunnery: 4,
      heatDissipation: 10,
      movementHeat: 0,
    };

    const forecasts = forecastByWeaponId(intent, composerContext);
    expect(forecasts.has('ct-ml')).toBe(true);
    expect(forecasts.has('ll-ml')).toBe(false);

    // Secondary target context respects committed secondaryFacing when composedTwist is null.
    const committedTwistedIntent = toggleWeaponAssignmentReducer(
      focusTargetReducer(INITIAL_ATTACK_INTENT_STATE, 'e1'),
      'ct-ml',
    );
    const secondary = deriveSecondaryTargetContext(
      committedTwistedIntent,
      'e2',
      {
        position: attacker.position,
        facing: Facing.North,
        secondaryFacing: Facing.Northeast,
      },
      enemySecondary.position,
    );
    expect(secondary).toEqual({ isSecondary: true, inFrontArc: true });

    // Rear-mounted torso weapon shifts with composedTwist (unlocks SW (-2,2), blocks S (0,2)).
    const rearAtSw = deriveWeaponLegalityForTarget({
      weapons: [torsoRear],
      attacker: { position: attacker.position, facing: Facing.North },
      composedTwist: Facing.Northeast,
      targetPosition: { q: -2, r: 2 },
      grid,
      minimumRangeApplies: true,
    })[0];
    expect(rearAtSw.available).toBe(true);
    const rearAtSouth = deriveWeaponLegalityForTarget({
      weapons: [torsoRear],
      attacker: { position: attacker.position, facing: Facing.North },
      composedTwist: Facing.Northeast,
      targetPosition: { q: 0, r: 2 },
      grid,
      minimumRangeApplies: true,
    })[0];
    expect(rearAtSouth.available).toBe(false);

    // Secondary-target forecast path (forecastWithSecondaryOrNoGrid) filters out untwisted leg weapon
    // while forecasting twisted torso weapon with +1 secondary front-arc penalty.
    let splitIntent = focusTargetReducer(INITIAL_ATTACK_INTENT_STATE, 'e2');
    splitIntent = setComposedTwistReducer(splitIntent, Facing.Northeast);
    splitIntent = toggleWeaponAssignmentReducer(splitIntent, 'ra-ml');
    splitIntent = focusTargetReducer(splitIntent, 'e1');
    splitIntent = toggleWeaponAssignmentReducer(splitIntent, 'ct-ml');
    splitIntent = toggleWeaponAssignmentReducer(splitIntent, 'll-ml');
    const splitForecasts = forecastByWeaponId(splitIntent, {
      ...composerContext,
      weapons: [torsoFront, rightArm, leftLeg],
    });
    expect(splitForecasts.has('ra-ml')).toBe(true);
    expect(splitForecasts.get('ct-ml')?.finalToHit).toBe(5); // Gunnery 4 + Secondary front-arc +1
    expect(splitForecasts.has('ll-ml')).toBe(false);
  });
});
