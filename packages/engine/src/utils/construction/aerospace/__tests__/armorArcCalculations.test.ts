/**
 * Aerospace per-arc armor allocation invariants.
 *
 * Pinned MegaMek 48fcb2f64 (`TestAero.java:187-197,604-627`; `TestEntity.java:1206-1210`)
 * and MegaMekLab 62bf1936 (`UnitUtil.java:789-793,900-916`):
 * neither fighters nor small craft have independent per-location armor caps;
 * fighter totals are floor(tonnage * 8) for ASF and floor(tonnage * 1) for CF
 * via `aerospaceFighterMaxArmorPoints` in `armor.ts`.
 */

import { AerospaceLocation } from '@/types/construction/UnitLocation';
import {
  AerospaceArc,
  AerospaceSubType,
} from '@/types/unit/AerospaceInterfaces';

import {
  ASF_CF_ARCS,
  getArcsForSubType,
  mapAerospaceLocationToArc,
  maxArcArmorPoints,
  maxArcArmorPointsForLocation,
  maxTotalArmorPoints,
  SMALL_CRAFT_ARCS,
} from '../armorArcCalculations';

describe('getArcsForSubType', () => {
  it('returns wing arcs for ASF and CF', () => {
    expect(getArcsForSubType(AerospaceSubType.AEROSPACE_FIGHTER)).toBe(
      ASF_CF_ARCS,
    );
    expect(getArcsForSubType(AerospaceSubType.CONVENTIONAL_FIGHTER)).toBe(
      ASF_CF_ARCS,
    );
  });

  it('returns side arcs for small craft (no wings)', () => {
    expect(getArcsForSubType(AerospaceSubType.SMALL_CRAFT)).toBe(
      SMALL_CRAFT_ARCS,
    );
  });

  it('exposes the canonical 4-arc set for ASF/CF (Nose, LWing, RWing, Aft)', () => {
    expect(ASF_CF_ARCS).toEqual([
      AerospaceArc.NOSE,
      AerospaceArc.LEFT_WING,
      AerospaceArc.RIGHT_WING,
      AerospaceArc.AFT,
    ]);
  });
});

describe('maxArcArmorPoints — ASF/CF', () => {
  it.each([
    AerospaceSubType.AEROSPACE_FIGHTER,
    AerospaceSubType.CONVENTIONAL_FIGHTER,
  ])(
    'has no independent per-arc cap on valid %s arcs (MML UnitUtil.getMaxArmor:900-916)',
    (subType) => {
      expect(maxArcArmorPoints(AerospaceArc.NOSE, 50, subType)).toBeNull();
      expect(maxArcArmorPoints(AerospaceArc.NOSE, 100, subType)).toBeNull();
      expect(maxArcArmorPoints(AerospaceArc.LEFT_WING, 50, subType)).toBeNull();
      expect(
        maxArcArmorPoints(AerospaceArc.RIGHT_WING, 75, subType),
      ).toBeNull();
      expect(maxArcArmorPoints(AerospaceArc.AFT, 50, subType)).toBeNull();
      expect(maxArcArmorPoints(AerospaceArc.AFT, 100, subType)).toBeNull();
    },
  );

  it('returns 0 for sides and fuselage on ASF/CF (inapplicable locations)', () => {
    for (const subType of [
      AerospaceSubType.AEROSPACE_FIGHTER,
      AerospaceSubType.CONVENTIONAL_FIGHTER,
    ]) {
      expect(maxArcArmorPoints(AerospaceArc.LEFT_SIDE, 50, subType)).toBe(0);
      expect(maxArcArmorPoints(AerospaceArc.RIGHT_SIDE, 50, subType)).toBe(0);
      expect(maxArcArmorPoints(AerospaceArc.FUSELAGE, 50, subType)).toBe(0);
    }
  });
});

describe('maxArcArmorPoints — small craft', () => {
  const subType = AerospaceSubType.SMALL_CRAFT;

  it('has no independent limit on small-craft sides', () => {
    expect(maxArcArmorPoints(AerospaceArc.LEFT_SIDE, 200, subType)).toBeNull();
    expect(maxArcArmorPoints(AerospaceArc.RIGHT_SIDE, 200, subType)).toBeNull();
  });

  it('returns 0 for wings on small craft', () => {
    expect(maxArcArmorPoints(AerospaceArc.LEFT_WING, 200, subType)).toBe(0);
    expect(maxArcArmorPoints(AerospaceArc.RIGHT_WING, 200, subType)).toBe(0);
  });
});

describe('maxTotalArmorPoints', () => {
  it('uses TestAero.maxArmorPoints (floor(tonnage * 8)) for ASF', () => {
    expect(maxTotalArmorPoints(50, AerospaceSubType.AEROSPACE_FIGHTER)).toBe(
      400,
    );
    expect(maxTotalArmorPoints(100, AerospaceSubType.AEROSPACE_FIGHTER)).toBe(
      800,
    );
  });

  it('uses TestAero.maxArmorPoints (floor(tonnage * 1)) for Conventional Fighter', () => {
    expect(maxTotalArmorPoints(50, AerospaceSubType.CONVENTIONAL_FIGHTER)).toBe(
      50,
    );
    expect(maxTotalArmorPoints(20, AerospaceSubType.CONVENTIONAL_FIGHTER)).toBe(
      20,
    );
  });

  it('requires more than tonnage to determine a small-craft total', () => {
    expect(maxTotalArmorPoints(200, AerospaceSubType.SMALL_CRAFT)).toBeNull();
  });
});

describe('every arc of a sub-type', () => {
  it('exposes no independent ASF/CF arc limits', () => {
    for (const subType of [
      AerospaceSubType.AEROSPACE_FIGHTER,
      AerospaceSubType.CONVENTIONAL_FIGHTER,
    ]) {
      for (const arc of ASF_CF_ARCS)
        expect(maxArcArmorPoints(arc, 50, subType)).toBeNull();
    }
  });

  it('exposes no independent small-craft arc limits', () => {
    for (const arc of SMALL_CRAFT_ARCS)
      expect(
        maxArcArmorPoints(arc, 200, AerospaceSubType.SMALL_CRAFT),
      ).toBeNull();
  });
});

// =============================================================================
// Enum bridge — AerospaceLocation (UI) → AerospaceArc (construction)
// =============================================================================

describe('mapAerospaceLocationToArc', () => {
  it('maps every AerospaceLocation member to the corresponding AerospaceArc', () => {
    expect(mapAerospaceLocationToArc(AerospaceLocation.NOSE)).toBe(
      AerospaceArc.NOSE,
    );
    expect(mapAerospaceLocationToArc(AerospaceLocation.LEFT_WING)).toBe(
      AerospaceArc.LEFT_WING,
    );
    expect(mapAerospaceLocationToArc(AerospaceLocation.RIGHT_WING)).toBe(
      AerospaceArc.RIGHT_WING,
    );
    expect(mapAerospaceLocationToArc(AerospaceLocation.AFT)).toBe(
      AerospaceArc.AFT,
    );
    expect(mapAerospaceLocationToArc(AerospaceLocation.FUSELAGE)).toBe(
      AerospaceArc.FUSELAGE,
    );
  });
});

describe('maxArcArmorPointsForLocation — pinned MML no-location-cap behavior', () => {
  it('returns null for valid ASF and CF armor locations and 0 for Fuselage', () => {
    for (const subType of [
      AerospaceSubType.AEROSPACE_FIGHTER,
      AerospaceSubType.CONVENTIONAL_FIGHTER,
    ]) {
      for (const location of [
        AerospaceLocation.NOSE,
        AerospaceLocation.LEFT_WING,
        AerospaceLocation.RIGHT_WING,
        AerospaceLocation.AFT,
      ]) {
        expect(maxArcArmorPointsForLocation(location, 50, subType)).toBeNull();
      }
      expect(
        maxArcArmorPointsForLocation(AerospaceLocation.FUSELAGE, 50, subType),
      ).toBe(0);
    }
  });

  it('maps stored Wing keys to Side arcs without imposing a location cap', () => {
    expect(
      mapAerospaceLocationToArc(
        AerospaceLocation.LEFT_WING,
        AerospaceSubType.SMALL_CRAFT,
      ),
    ).toBe(AerospaceArc.LEFT_SIDE);
    expect(
      mapAerospaceLocationToArc(
        AerospaceLocation.RIGHT_WING,
        AerospaceSubType.SMALL_CRAFT,
      ),
    ).toBe(AerospaceArc.RIGHT_SIDE);
    for (const location of [
      AerospaceLocation.NOSE,
      AerospaceLocation.LEFT_WING,
      AerospaceLocation.RIGHT_WING,
      AerospaceLocation.AFT,
    ]) {
      expect(
        maxArcArmorPointsForLocation(
          location,
          200,
          AerospaceSubType.SMALL_CRAFT,
        ),
      ).toBeNull();
    }
  });
});
