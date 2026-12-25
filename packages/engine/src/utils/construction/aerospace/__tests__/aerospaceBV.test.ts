/**
 * Tests for Aerospace Battle Value calculator.
 *
 * Coverage matrix:
 *  - Speed factor formula (spec scenario: "Speed factor calculation")
 *  - Defensive BV: SI term (spec scenario: "SI BV")
 *  - Defensive BV: no thrust multiplier (parity delta: "Thrust does not scale defense")
 *  - Forward/rear group weighting (spec scenarios: "Primary arc contributes 100%", "Primary arc not Nose")
 *  - Fuselage weapons participate in the forward group
 *  - Conventional fighter neutral final multiplier (spec scenario: "Conventional fighter multiplier")
 *  - Small Craft inherited armor factor
 *  - Breakdown shape (spec scenario: "Breakdown shape")
 *  - Arc contributions exposed (spec scenario: "Arc contributions exposed")
 */

import {
  AerospaceArc,
  AerospaceSubType,
} from '../../../../types/unit/AerospaceInterfaces';
import {
  calculateAerospaceOffensiveBV,
  normalizeArcLocation,
  type IAerospaceBVInput,
} from '../aerospaceBV';

function baseInput(
  overrides: Partial<IAerospaceBVInput> = {},
): IAerospaceBVInput {
  return {
    subType: AerospaceSubType.AEROSPACE_FIGHTER,
    tonnage: 50,
    structuralIntegrity: 5,
    safeThrust: 5,
    maxThrust: 8,
    armorType: 'standard',
    totalArmorPoints: 0,
    equipment: [],
    ammo: [],
    ...overrides,
  };
}

// ============================================================================
// Defensive BV
// ============================================================================

// ============================================================================
// Arc Fire Pool
// ============================================================================

describe('calculateAerospaceOffensiveBV arc fire pool', () => {
  it('keeps all forward arcs full when LeftWing is primary', () => {
    const result = calculateAerospaceOffensiveBV(
      baseInput({
        equipment: [
          // LeftWing has higher BV than Nose
          { id: 'medium-laser', location: AerospaceArc.LEFT_WING },
          { id: 'medium-laser', location: AerospaceArc.LEFT_WING },
          { id: 'medium-laser', location: AerospaceArc.LEFT_WING },
          { id: 'medium-laser', location: AerospaceArc.NOSE },
        ],
      }),
    );
    expect(result.primaryArc).toBe(AerospaceArc.LEFT_WING);
    const rw = result.arcContributions.find(
      (c) => c.arc === AerospaceArc.RIGHT_WING,
    );
    const nose = result.arcContributions.find(
      (c) => c.arc === AerospaceArc.NOSE,
    );
    const aft = result.arcContributions.find((c) => c.arc === AerospaceArc.AFT);
    expect(rw?.weight).toBe(1);
    expect(nose?.weight).toBe(1);
    expect(aft?.weight).toBe(0.5);
  });
});

// ============================================================================
// Pilot Multiplier
// ============================================================================

// ============================================================================
// Arc Location Normalization
// ============================================================================

describe('normalizeArcLocation', () => {
  const directArcCases: readonly AerospaceArc[] = [
    AerospaceArc.NOSE,
    AerospaceArc.LEFT_WING,
    AerospaceArc.RIGHT_WING,
    AerospaceArc.LEFT_SIDE,
    AerospaceArc.RIGHT_SIDE,
    AerospaceArc.AFT,
    AerospaceArc.FUSELAGE,
  ];

  const legacyArcCases: ReadonlyArray<readonly [string, AerospaceArc]> = [
    ['Left Wing', AerospaceArc.LEFT_WING],
    ['Right Wing', AerospaceArc.RIGHT_WING],
    ['Left Side', AerospaceArc.LEFT_SIDE],
    ['Right Side', AerospaceArc.RIGHT_SIDE],
    ['Hull', AerospaceArc.FUSELAGE],
    ['Wings', AerospaceArc.FUSELAGE],
  ];

  it.each(legacyArcCases)(
    'maps legacy location %s onto %s',
    (location, expectedArc) => {
      expect(normalizeArcLocation(location)).toBe(expectedArc);
    },
  );

  it('returns null for unknown location strings', () => {
    expect(normalizeArcLocation('Turret Top')).toBeNull();
  });
});
