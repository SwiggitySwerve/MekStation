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

describe('normalizeArcLocation', () => {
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
