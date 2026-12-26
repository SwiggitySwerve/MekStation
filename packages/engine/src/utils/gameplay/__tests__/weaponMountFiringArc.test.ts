import {
  Facing,
  FiringArc,
  GameSide,
  LockState,
  MovementType,
  TokenUnitType,
  type IUnitGameState,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import {
  attackerArcContextFromUnitState,
  attackerSupportsTorsoTwist,
  evaluateWeaponMountArc,
  filterWeaponsInMountArc,
  isTargetInAttackerTorsoFrontArc,
  isUntwistedLegWeaponLocation,
  resolveAttackerSummaryArc,
  resolveAttackerSummaryFacing,
  resolveAttackerTorsoFacing,
  resolveWeaponMountFacing,
  weaponMountCanFireAtHex,
  weaponUsesSecondaryFacing,
  type IAttackerArcContext,
} from '../weaponMountFiringArc';

function mechContext(
  overrides: Partial<IAttackerArcContext> = {},
): IAttackerArcContext {
  return {
    unitId: 'mech-1',
    position: { q: 0, r: 0 },
    facing: Facing.North,
    secondaryFacing: Facing.Northeast,
    prone: false,
    ...overrides,
  };
}

describe('weaponMountFiringArc — single pure mount-aware facing/arc owner', () => {
  it('distinguishes twisted torso/head/arm mounts from untwisted leg mounts', () => {
    const ctx = mechContext({
      facing: Facing.North,
      secondaryFacing: Facing.Northeast,
    });

    for (const loc of [
      'HD',
      'CT',
      'LT',
      'RT',
      'center_torso',
      'left_torso',
      'right_torso',
      'LA',
      'RA',
      'left_arm',
      'right_arm',
      'center_torso_rear',
    ]) {
      expect(weaponUsesSecondaryFacing(ctx, { location: loc })).toBe(true);
      expect(resolveWeaponMountFacing(ctx, { location: loc })).toBe(
        Facing.Northeast,
      );
    }

    for (const legLoc of [
      'LL',
      'RL',
      'CL',
      'left_leg',
      'right_leg',
      'center_leg',
      'front_left_leg',
      'front_right_leg',
      'rear_left_leg',
      'rear_right_leg',
      'FLL',
      'RRL',
    ]) {
      expect(isUntwistedLegWeaponLocation(legLoc)).toBe(true);
      expect(weaponUsesSecondaryFacing(ctx, { location: legLoc })).toBe(false);
      expect(resolveWeaponMountFacing(ctx, { location: legLoc })).toBe(
        Facing.North,
      );
    }
  });

  it('evaluates torso, arm, leg, and rear-mounted weapons accurately under torso twist', () => {
    const ctx = mechContext({
      facing: Facing.North,
      secondaryFacing: Facing.Northeast,
    });
    const weapons = [
      { id: 'ct-front', location: 'CT', mountingArc: FiringArc.Front },
      { id: 'ct-rear', location: 'CT', mountingArc: FiringArc.Rear },
      {
        id: 'ra',
        location: 'RA',
        mountingArcs: [FiringArc.Front, FiringArc.Right],
      },
      {
        id: 'la',
        location: 'LA',
        mountingArcs: [FiringArc.Front, FiringArc.Left],
      },
      { id: 'll-front', location: 'LL', mountingArc: FiringArc.Front },
      { id: 'rl-rear', location: 'RL', mountingArc: FiringArc.Rear },
    ];

    // (2,-1) = 90°: Front of Northeast torso, Right of North legs.
    expect(
      filterWeaponsInMountArc(ctx, weapons, { q: 2, r: -1 }).map((w) => w.id),
    ).toEqual(['ct-front', 'ra', 'la']);

    // (-2,0) = 300°: Left of Northeast torso, Front of North legs.
    expect(
      filterWeaponsInMountArc(ctx, weapons, { q: -2, r: 0 }).map((w) => w.id),
    ).toEqual(['la', 'll-front']);

    // (-2,2) = 240°: Rear of Northeast torso, Left of North legs.
    expect(
      filterWeaponsInMountArc(ctx, weapons, { q: -2, r: 2 }).map((w) => w.id),
    ).toEqual(['ct-rear']);

    // (0,2) = 180°: Right of Northeast torso, Rear of North legs.
    expect(
      filterWeaponsInMountArc(ctx, weapons, { q: 0, r: 2 }).map((w) => w.id),
    ).toEqual(['ra', 'rl-rear']);

    // Same-hex returns null arc and inArc=false.
    expect(evaluateWeaponMountArc(ctx, weapons[0], { q: 0, r: 0 })).toEqual({
      facing: Facing.Northeast,
      usesSecondaryFacing: true,
      targetArc: null,
      inArc: false,
    });
  });

  it('never applies a twist twice when secondaryFacing, torsoTwist, or composedTwist coexist', () => {
    const bothSet = mechContext({
      facing: Facing.North,
      secondaryFacing: Facing.Northeast,
      torsoTwist: 'left',
    });
    expect(resolveAttackerTorsoFacing(bothSet)).toBe(Facing.Northeast);
    // (1,1) = 150° is Right of Northeast, would falsely be Front if twisted twice to Southeast (120°).
    expect(
      weaponMountCanFireAtHex(
        bothSet,
        { location: 'CT', mountingArc: FiringArc.Front },
        { q: 1, r: 1 },
      ),
    ).toBe(false);
    // (0,-2) = 0° is Front of Northeast (-60°), would falsely be Left if twisted twice to Southeast.
    expect(
      weaponMountCanFireAtHex(
        bothSet,
        { location: 'CT', mountingArc: FiringArc.Front },
        { q: 0, r: -2 },
      ),
    ).toBe(true);

    // Explicit composedTwist overrides secondaryFacing cleanly without stacking.
    const composed = mechContext({
      facing: Facing.North,
      secondaryFacing: Facing.Northeast,
      composedTwist: Facing.Northwest,
    });
    expect(resolveAttackerTorsoFacing(composed)).toBe(Facing.Northwest);

    // Extended 2-hexside torso twist (ext_twist: North -> Southeast) works directly via secondaryFacing.
    const extendedTwist = mechContext({
      facing: Facing.North,
      secondaryFacing: Facing.Southeast,
    });
    expect(resolveAttackerTorsoFacing(extendedTwist)).toBe(Facing.Southeast);
    expect(isTargetInAttackerTorsoFrontArc(extendedTwist, { q: 1, r: 1 })).toBe(
      true,
    );
  });

  it('locks torso facing to primary facing when prone and preserves unrelated represented unit types', () => {
    const proneCtx = mechContext({
      facing: Facing.North,
      secondaryFacing: Facing.Northeast,
      torsoTwist: 'left',
      composedTwist: Facing.Northeast,
      prone: true,
    });
    expect(attackerSupportsTorsoTwist(proneCtx)).toBe(false);
    expect(resolveAttackerTorsoFacing(proneCtx)).toBe(Facing.North);
    expect(
      weaponMountCanFireAtHex(
        proneCtx,
        { location: 'CT', mountingArc: FiringArc.Front },
        { q: 2, r: -1 },
      ),
    ).toBe(false);

    // A vehicle's secondary facing is its turret's.
    expect(
      resolveAttackerTorsoFacing(
        mechContext({
          facing: Facing.North,
          secondaryFacing: Facing.Northeast,
          combatStateKind: 'vehicle',
        }),
      ),
    ).toBe(Facing.Northeast);

    // Unrelated represented types stay on primary facing regardless of secondaryFacing/composedTwist.
    for (const nonMech of [
      { tokenUnitType: TokenUnitType.Aerospace },
      { tokenUnitType: TokenUnitType.Infantry },
      { tokenUnitType: TokenUnitType.BattleArmor },
      { combatStateKind: 'aero' },
      { combatStateKind: 'platoon' },
      { combatStateKind: 'squad' },
      { unitType: UnitType.AEROSPACE },
      { unitType: UnitType.INFANTRY },
      { unitType: UnitType.BATTLE_ARMOR },
    ]) {
      const ctx = mechContext({
        facing: Facing.North,
        secondaryFacing: Facing.Northeast,
        composedTwist: Facing.Northeast,
        ...nonMech,
      });
      expect(attackerSupportsTorsoTwist(ctx)).toBe(false);
      expect(resolveAttackerTorsoFacing(ctx)).toBe(Facing.North);
      expect(
        weaponMountCanFireAtHex(
          ctx,
          { location: 'front', mountingArc: FiringArc.Front },
          { q: 2, r: -1 },
        ),
      ).toBe(false);
      expect(
        weaponMountCanFireAtHex(
          ctx,
          {
            location: 'turret',
            mountingArcs: [
              FiringArc.Front,
              FiringArc.Left,
              FiringArc.Right,
              FiringArc.Rear,
            ],
          },
          { q: 2, r: -1 },
        ),
      ).toBe(true);
    }

    // Vehicle mount location metadata alone keeps mount untwisted even if caller omitted unitType.
    expect(
      weaponUsesSecondaryFacing(mechContext(), {
        location: 'front',
        vehicleMountLocation: 'FRONT',
      }),
    ).toBe(false);
  });

  it('derives summary facing/arc from legs for leg-only selections and from torso otherwise', () => {
    const ctx = mechContext({
      facing: Facing.North,
      secondaryFacing: Facing.Northeast,
    });
    expect(resolveAttackerSummaryFacing(ctx, [{ location: 'LL' }])).toBe(
      Facing.North,
    );
    expect(
      resolveAttackerSummaryArc(ctx, [{ location: 'LL' }], { q: 2, r: -1 }),
    ).toBe(FiringArc.Right);

    expect(
      resolveAttackerSummaryFacing(ctx, [
        { location: 'CT' },
        { location: 'LL' },
      ]),
    ).toBe(Facing.Northeast);
    expect(
      resolveAttackerSummaryArc(ctx, [{ location: 'CT' }, { location: 'LL' }], {
        q: 2,
        r: -1,
      }),
    ).toBe(FiringArc.Front);
  });

  it('adapts IUnitGameState cleanly via attackerArcContextFromUnitState', () => {
    const unit: IUnitGameState = {
      id: 'u1',
      side: GameSide.Player,
      position: { q: 0, r: 0 },
      facing: Facing.North,
      secondaryFacing: Facing.Northeast,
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
      lockState: LockState.Planning,
    };
    const ctx = attackerArcContextFromUnitState('u1', unit, {
      unitType: UnitType.BATTLEMECH,
    });
    expect(resolveAttackerTorsoFacing(ctx)).toBe(Facing.Northeast);
    expect(isTargetInAttackerTorsoFrontArc(ctx, { q: 2, r: -1 })).toBe(true);
  });
});

describe('the side guns of a spheroid', () => {
  // ComputeArc.java:392-402: ahead is the right side's, behind the left's.
  it.each([
    [{ q: 0, r: -2 }, 'RIGHT_SIDE'],
    [{ q: 2, r: -2 }, 'RIGHT_SIDE'],
    [{ q: 1, r: 1 }, 'RIGHT_SIDE'],
    [{ q: 0, r: 2 }, 'LEFT_SIDE'],
    [{ q: -1, r: 2 }, 'LEFT_SIDE'],
    [{ q: -1, r: -1 }, 'LEFT_SIDE'],
  ])('at %j fires the %s', (target, side) => {
    const firing = ['LEFT_SIDE', 'RIGHT_SIDE'].filter((location) =>
      weaponMountCanFireAtHex(
        {
          position: { q: 0, r: 0 },
          facing: Facing.North,
          combatStateKind: 'aero',
        },
        { id: 'gun', location, mountingArcs: Object.values(FiringArc) },
        target,
      ),
    );
    expect(firing).toEqual([side]);
  });
});

describe('the wing guns of an aircraft', () => {
  // ComputeArc.java:287-306, MegaMek 48fcb2f64: each its half of the way ahead.
  it.each([
    ['LEFT_WING', { q: 0, r: -2 }, true],
    ['RIGHT_WING', { q: 0, r: -2 }, true],
    ['LEFT_WING', { q: -1, r: -1 }, true],
    ['RIGHT_WING', { q: -1, r: -1 }, false],
    ['LEFT_WING', { q: 1, r: -2 }, false],
    ['RIGHT_WING', { q: 1, r: -2 }, true],
    ['LEFT_WING', { q: 0, r: 2 }, false],
  ])('%s fires at %j: %s', (location, target, covered) => {
    expect(
      weaponMountCanFireAtHex(
        {
          position: { q: 0, r: 0 },
          facing: Facing.North,
          combatStateKind: 'aero',
        },
        { id: 'gun', location, mountingArcs: [FiringArc.Front] },
        target,
      ),
    ).toBe(covered);
  });
});
