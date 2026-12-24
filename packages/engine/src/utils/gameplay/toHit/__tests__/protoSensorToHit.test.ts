/**
 * ProtoMech destroyed head sensors in the pure to-hit path.
 *
 * Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 * - Compute.java:2519-2526 adds +1 per ProtoMech head critical (max 2 slots).
 * - Compute.java:1562-1564 disables C3 for indirect fire.
 * - Compute.java:1584-1587 bumps the C3 bracket one step at Extreme range.
 * - Compute.java:1600-1650 makes non-C3 Long/Extreme impossible at 2 head crits.
 */
import type { IAttackerState, ITargetState } from '@/types/gameplay';

import { createMinimalUnitState } from '@/simulation/runner/SimulationRunnerSupport';
import { GameSide, MovementType, RangeBracket } from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { ProtoLocation } from '@/types/unit/ProtoMechInterfaces';
import { buildDefaultComponentDamageState } from '@/utils/gameplay/gameSessionAttackResolutionHelpers';

import type { IWeaponRangeProfile } from '../../range';

import {
  addC3Network,
  createC3MasterSlaveNetwork,
  createC3Unit,
  createEmptyC3State,
  getC3TargetingBenefit,
  updateC3UnitECMStatus,
} from '../../c3Network';
import { calculateToHitWithC3, selectC3RangeBracket } from '../c3';
import { calculateToHit } from '../calculate';
import { buildWeaponAttackAttackerToHitState } from '../stateHydration';

// Clan ER Medium Laser 5/10/15/20.
const ER_ML: IWeaponRangeProfile = {
  short: 5,
  medium: 10,
  long: 15,
  extreme: 20,
};

const target: ITargetState = {
  movementType: MovementType.Stationary,
  hexesMoved: 0,
  prone: false,
  immobile: false,
  partialCover: false,
};

function proto(sensorHits: number, extra: Partial<IAttackerState> = {}) {
  return {
    gunnery: 4,
    movementType: MovementType.Stationary,
    heat: 0,
    damageModifiers: [],
    unitType: UnitType.PROTOMECH,
    combatStateKind: 'proto',
    sensorHits,
    ...extra,
  } satisfies IAttackerState;
}

function c3With(spotterDistance: number, attackerDistance: number) {
  const network = createC3MasterSlaveNetwork('net', [
    createC3Unit({
      entityId: 'attacker',
      teamId: 't',
      role: 'master',
      position: { q: attackerDistance, r: 0 },
    }),
    createC3Unit({
      entityId: 'spotter',
      teamId: 't',
      role: 'slave',
      position: { q: spotterDistance, r: 0 },
    }),
  ])!;
  return addC3Network(createEmptyC3State(), network);
}

function withC3(
  attacker: IAttackerState,
  bracket: RangeBracket,
  attackerDistance: number,
  spotterDistance: number,
) {
  return calculateToHitWithC3({
    attacker,
    target,
    rangeBracket: bracket,
    range: attackerDistance,
    c3Input: {
      attackerEntityId: 'attacker',
      targetPosition: { q: 0, r: 0 },
      weaponRangeProfile: ER_ML,
      c3State: c3With(spotterDistance, attackerDistance),
    },
  });
}

const LONG_REASON = 'No long range attacks with destroyed head sensors.';
const EXTREME_REASON = 'No extreme range attacks with destroyed head sensors.';

describe('calculateToHit — ProtoMech head sensors (no C3)', () => {
  it.each([
    [0, RangeBracket.Long, 12, 8],
    [1, RangeBracket.Short, 4, 5],
    [1, RangeBracket.Long, 12, 9],
    [1, RangeBracket.Extreme, 18, 11],
    [2, RangeBracket.Short, 4, 6],
    [2, RangeBracket.Medium, 8, 8],
  ])(
    '%i hits at %s (range %i) stays legal at %i',
    (hits, bracket, range, tn) => {
      const result = calculateToHit({
        attacker: proto(hits),
        target,
        rangeBracket: bracket,
        range,
      });
      expect(result.impossible).toBe(false);
      expect(result.finalToHit).toBe(tn);
    },
  );

  it.each([
    [RangeBracket.Long, 12, LONG_REASON],
    [RangeBracket.Extreme, 18, EXTREME_REASON],
  ])('2 hits at %s is impossible', (bracket, range, reason) => {
    const result = calculateToHit({
      attacker: proto(2),
      target,
      rangeBracket: bracket,
      range,
    });
    expect(result.impossible).toBe(true);
    expect(result.finalToHit).toBe(13);
    expect(result.probability).toBe(0);
    expect(result.modifiers.some((m) => m.description === reason)).toBe(true);
  });

  it('legacy positional form also blocks', () => {
    expect(
      calculateToHit(proto(2), target, RangeBracket.Long, 12).impossible,
    ).toBe(true);
  });

  it('caps a third ProtoMech head hit at +2', () => {
    const result = calculateToHit({
      attacker: proto(3),
      target,
      rangeBracket: RangeBracket.Short,
      range: 4,
    });
    expect(result.finalToHit).toBe(6);
  });

  it("a 'Mech keeps its long range and pays its own sensor modifier", () => {
    const result = calculateToHit({
      attacker: {
        ...proto(1),
        unitType: UnitType.BATTLEMECH,
        combatStateKind: undefined,
      },
      target,
      rangeBracket: RangeBracket.Long,
      range: 12,
    });
    expect(result.impossible).toBe(false);
    expect(result.finalToHit).toBe(10);
  });

  it('indirect Long at 2 hits is impossible even when flagged usingC3', () => {
    const result = calculateToHit({
      attacker: proto(2, {
        indirectFire: { isIndirect: true, spotterWalked: false },
      }),
      target,
      rangeBracket: RangeBracket.Long,
      range: 12,
      c3BenefitApplied: true,
    });
    expect(result.impossible).toBe(true);
  });
});

describe('getC3TargetingBenefit — TacOps Extreme C3 bump', () => {
  function benefit(spotter: number, attacker: number) {
    return getC3TargetingBenefit(
      'attacker',
      { q: 0, r: 0 },
      ER_ML,
      c3With(spotter, attacker),
    );
  }

  it.each([
    [2, RangeBracket.Medium],
    [8, RangeBracket.Long],
  ])('Extreme with spotter at %i uses %s', (spotter, bracket) => {
    const result = benefit(spotter, 18);
    expect(result.benefitApplied).toBe(true);
    expect(result.bestBracket).toBe(bracket);
  });

  it('Extreme with spotter at Long gives no benefit', () => {
    const result = benefit(12, 18);
    expect(result.benefitApplied).toBe(false);
    expect(result.bestBracket).toBe(RangeBracket.Extreme);
  });

  it('Long with spotter at Short is not bumped', () => {
    const result = benefit(2, 12);
    expect(result.benefitApplied).toBe(true);
    expect(result.bestBracket).toBe(RangeBracket.Short);
  });

  it('uses an explicit ECM assessment for the shooter throughout the calculation', () => {
    const network = updateC3UnitECMStatus(c3With(2, 18), 'attacker', true);
    const at = { q: 0, r: 0 };
    expect(getC3TargetingBenefit('attacker', at, ER_ML, network)).toMatchObject(
      { benefitApplied: false, denialReason: 'C3 Network disrupted by ECM' },
    );
    expect(
      getC3TargetingBenefit('attacker', at, ER_ML, network, false),
    ).toMatchObject({
      benefitApplied: true,
      spotterId: 'spotter',
      bestBracket: RangeBracket.Medium,
    });
  });

  it('measures the shooter to the grounded footprint before applying the Extreme penalty', () => {
    const at = { q: 0, r: 0 };
    const network = c3With(3, 16);
    const ship = {
      ...createMinimalUnitState('ship', GameSide.Opponent, at),
      unitType: UnitType.DROPSHIP,
    };
    expect(
      getC3TargetingBenefit('attacker', at, ER_ML, network, undefined, {
        targetId: 'ship',
        units: { ship },
      }),
    ).toMatchObject({
      benefitApplied: true,
      bestBracket: RangeBracket.Short,
      spotterRange: 2,
    });
    expect(benefit(3, 16).bestBracket).toBe(RangeBracket.Medium);
  });

  it('selectC3RangeBracket follows the bump', () => {
    expect(
      selectC3RangeBracket({
        attackerEntityId: 'attacker',
        targetPosition: { q: 0, r: 0 },
        weaponRangeProfiles: [ER_ML],
        directRangeBracket: RangeBracket.Extreme,
        c3State: c3With(12, 18),
      }),
    ).toBeUndefined();
    expect(
      selectC3RangeBracket({
        attackerEntityId: 'attacker',
        targetPosition: { q: 0, r: 0 },
        weaponRangeProfiles: [ER_ML],
        directRangeBracket: RangeBracket.Extreme,
        c3State: c3With(2, 18),
      })?.effectiveRangeBracket,
    ).toBe(RangeBracket.Medium);
  });
});

describe('calculateToHitWithC3 — ProtoMech 2 head hits', () => {
  it('Long + spotter Short is legal at 6', () => {
    const result = withC3(proto(2), RangeBracket.Long, 12, 2);
    expect(result.impossible).toBe(false);
    expect(result.finalToHit).toBe(6);
  });

  it('Extreme + spotter Short is legal at Medium (8)', () => {
    const result = withC3(proto(2), RangeBracket.Extreme, 18, 2);
    expect(result.impossible).toBe(false);
    expect(result.c3Result.bestBracket).toBe(RangeBracket.Medium);
    expect(result.finalToHit).toBe(8);
  });

  it('Extreme + spotter Medium is legal at Long (10)', () => {
    const result = withC3(proto(2), RangeBracket.Extreme, 18, 8);
    expect(result.impossible).toBe(false);
    expect(result.c3Result.bestBracket).toBe(RangeBracket.Long);
    expect(result.finalToHit).toBe(10);
  });

  it('Extreme + spotter Long is impossible', () => {
    const result = withC3(proto(2), RangeBracket.Extreme, 18, 12);
    expect(result.c3Result.benefitApplied).toBe(false);
    expect(result.impossible).toBe(true);
    expect(result.modifiers.some((m) => m.description === EXTREME_REASON)).toBe(
      true,
    );
  });

  it('ECM-disrupted C3 leaves Long impossible', () => {
    const result = calculateToHitWithC3({
      attacker: proto(2),
      target,
      rangeBracket: RangeBracket.Long,
      range: 12,
      c3Input: {
        attackerEntityId: 'attacker',
        targetPosition: { q: 0, r: 0 },
        weaponRangeProfile: ER_ML,
        c3State: c3With(2, 12),
        attackerEcmDisrupted: true,
      },
    });
    expect(result.impossible).toBe(true);
  });

  it('indirect fire cannot use C3', () => {
    const result = withC3(
      proto(2, { indirectFire: { isIndirect: true, spotterWalked: false } }),
      RangeBracket.Long,
      12,
      2,
    );
    expect(result.c3Result.benefitApplied).toBe(false);
    expect(result.impossible).toBe(true);
  });
});

describe('buildWeaponAttackAttackerToHitState — ProtoMech head sensors', () => {
  function protoUnit(sensorHits: number, destroyedLocations: string[]) {
    return {
      ...createMinimalUnitState('p1', GameSide.Player, { q: 0, r: 0 }),
      unitType: UnitType.PROTOMECH,
      destroyedLocations,
      componentDamage: { ...buildDefaultComponentDamageState(), sensorHits },
    };
  }

  it('hydrates a destroyed Head as 2 sensor hits', () => {
    expect(
      buildWeaponAttackAttackerToHitState(protoUnit(0, [ProtoLocation.HEAD]), 4)
        .sensorHits,
    ).toBe(2);
  });

  it('caps ProtoMech sensor hits at 2', () => {
    expect(
      buildWeaponAttackAttackerToHitState(protoUnit(3, []), 4).sensorHits,
    ).toBe(2);
  });

  it('keeps BattleMech sensor hits raw', () => {
    const unit = {
      ...protoUnit(3, ['head']),
      unitType: UnitType.BATTLEMECH,
    };
    expect(buildWeaponAttackAttackerToHitState(unit, 4).sensorHits).toBe(3);
  });
});
