/**
 * Phase 2.1 independent examples: pilot gunnery, range and attack number.
 *
 * Expected values are worked by hand from the pinned MegaMek reference
 * (config/reference-policy/derivation.json goalPins.megamek =
 * 48fcb2f64a1b3f2d575707ce5653dad64927b587). A published tabletop page was
 * not verified for these examples, so each rule cites the pinned source:
 *
 * - The attack number starts at the attacker's gunnery skill:
 *   megamek/src/megamek/common/actions/compute/ComputeToHit.java:572-574.
 * - Range modifiers: short 0, medium +2, long +4:
 *   megamek/src/megamek/common/compute/Compute.java:1618-1631 with
 *   megamek/src/megamek/common/units/Entity.java:12748-12749 (medium 2) and
 *   :12765-12766 (long 4).
 * - Pilot (crew) hits add to the attack number only for aerospace attackers
 *   (and vehicle commander / building crews); a Mek attacker gets none:
 *   megamek/src/megamek/common/actions/compute/ComputeAttackerToHitMods.java:424-430.
 * - An attack number above 12 cannot be rolled on 2d6:
 *   megamek/src/megamek/common/compute/Compute.java:427-430 (oddsAbove),
 *   megamek/src/megamek/common/weapons/handlers/WeaponHandler.java:1019.
 *
 * Movement, terrain and heat modifiers are held at zero; those rules belong
 * to other Phase 2.1 lanes.
 */

import {
  MovementType,
  RangeBracket,
  type IAttackerState,
  type ITargetState,
} from '@/types/gameplay';

import { calculateToHit } from '../calculate';

function attacker(overrides: Partial<IAttackerState> = {}): IAttackerState {
  return {
    gunnery: 4,
    movementType: MovementType.Stationary,
    heat: 0,
    damageModifiers: [],
    ...overrides,
  };
}

const stationaryTarget: ITargetState = {
  movementType: MovementType.Stationary,
  hexesMoved: 0,
  prone: false,
  immobile: false,
  partialCover: false,
};

function toHit(
  attackerState: IAttackerState,
  rangeBracket: RangeBracket = RangeBracket.Short,
  range = 3,
) {
  return calculateToHit({
    attacker: attackerState,
    target: stationaryTarget,
    rangeBracket,
    range,
  });
}

describe('Phase 2.1 combat: gunnery and range (MegaMek 48fcb2f64)', () => {
  it('a gunnery 4 pilot firing at short range needs exactly 4', () => {
    const result = toHit(attacker());

    expect(result.baseToHit).toBe(4);
    expect(result.finalToHit).toBe(4);
    expect(result.impossible).toBe(false);
  });

  it('adjacent control: a gunnery 3 pilot under the same conditions needs 3', () => {
    expect(toHit(attacker({ gunnery: 3 })).finalToHit).toBe(3);
  });

  it.each([
    [RangeBracket.Short, 3, 4],
    [RangeBracket.Medium, 6, 6],
    [RangeBracket.Long, 9, 8],
  ])(
    'gunnery 4 at %s range (%i hexes) needs %i',
    (bracket, range, expected) => {
      expect(toHit(attacker(), bracket, range).finalToHit).toBe(expected);
    },
  );

  it('applies the declared MekStation pilot wound rule separately from base gunnery', () => {
    // openspec/specs/to-hit-resolution: Pilot Wound Modifier.
    // combat-resolution: Source-Backed Pilot Skill Use Rows identifies this
    // as a local difference. ComputeAttackerToHitMods.java:424-447 gives 4.
    const wounded = toHit(attacker({ pilotWounds: 2 }));
    expect(wounded.baseToHit).toBe(4);
    expect(wounded.finalToHit).toBe(6);
    // combat-resolution: Consciousness-related pilot abilities and the
    // ranged pilot support matrix restrict Pain Resistance to other rolls.
    expect(
      toHit(attacker({ pilotWounds: 2, abilities: ['pain-resistance'] }))
        .finalToHit,
    ).toBe(6);
  });
});

describe('Phase 2.1 combat: impossible attack threshold (MegaMek 48fcb2f64)', () => {
  // A fixed +N row stands in for any other modifier so the threshold is the
  // only rule under test.
  const controlled = (value: number) => ({
    name: 'Controlled test modifier',
    value,
    source: 'other' as const,
    description: `Controlled +${value}`,
  });

  it('edge: an attack number of 12 is still possible with 1/36 odds', () => {
    // gunnery 4 + long 4 + controlled 4 = 12
    const result = toHit(
      attacker({ damageModifiers: [controlled(4)] }),
      RangeBracket.Long,
      9,
    );

    expect(result.finalToHit).toBe(12);
    expect(result.impossible).toBe(false);
    expect(result.probability).toBeCloseTo(1 / 36, 10);
  });

  it('an attack number of 13 is impossible with zero odds', () => {
    // gunnery 4 + long 4 + controlled 5 = 13
    const result = toHit(
      attacker({ damageModifiers: [controlled(5)] }),
      RangeBracket.Long,
      9,
    );

    expect(result.finalToHit).toBe(13);
    expect(result.impossible).toBe(true);
    expect(result.probability).toBe(0);
  });
});
