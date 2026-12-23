/**
 * Component-level rounding precision tests for aerospace armor calculations.
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`
 * `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `Entity.java:13133-13163` (`getArmorWeight` -> `RoundWeight.standard`)
 * - `RoundWeight.java:56,62-68,119-121` (gram truncation before half-ton ceiling)
 * - `TestSmallCraft.java:107-139`; `TestAdvancedAerospace.java:140-152` (floorToHalfTon caps)
 */

import {
  advancedAerospaceMaxArmorTonnage,
  aerospaceArmorProfile,
  aerospaceArmorTonnageForPoints,
  aerospacePatchworkArmorWeight,
  type IAerospacePatchworkLocation,
} from '../armor';

describe('aerospacePatchworkArmorWeight precision (Entity.java:13146-13152)', () => {
  const clanFerroArcs = (
    points: readonly number[],
  ): IAerospacePatchworkLocation[] =>
    points.map((pts) => ({ points: pts, armorCode: 19, clan: true }));

  const heavyFerroArcs = (
    points: readonly number[],
  ): IAerospacePatchworkLocation[] =>
    points.map((pts) => ({ points: pts, armorCode: 20, clan: false }));

  it('eliminates phantom +0.5 t on exact patchwork totals with IEEE-754 sum drift', () => {
    // 48 pts / 19.2 = exact 2.5 t; raw sum = 2.5000000000000004
    expect(aerospacePatchworkArmorWeight(clanFerroArcs([1, 1, 2, 44]))).toBe(
      2.5,
    );
    // 192 pts / 19.2 = exact 10.0 t; raw sum = 10.000000000000002
    expect(aerospacePatchworkArmorWeight(clanFerroArcs([1, 2, 13, 176]))).toBe(
      10,
    );
    expect(
      aerospacePatchworkArmorWeight(clanFerroArcs([1, 2, 3, 4, 5, 6, 7, 164])),
    ).toBe(10);
    // 248 pts / 19.84 = exact 12.5 t; raw sum = 12.500000000000002
    expect(aerospacePatchworkArmorWeight(heavyFerroArcs([1, 1, 16, 230]))).toBe(
      12.5,
    );
  });

  it('preserves genuine positive-over patchwork controls', () => {
    expect(aerospacePatchworkArmorWeight(clanFerroArcs([1, 1, 2, 45]))).toBe(3);
    expect(aerospacePatchworkArmorWeight(clanFerroArcs([1, 2, 13, 177]))).toBe(
      10.5,
    );
    expect(aerospacePatchworkArmorWeight(heavyFerroArcs([1, 1, 16, 231]))).toBe(
      13,
    );
  });

  it.each([
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    -1,
    1.5,
  ])('rejects invalid location points %s', (badPoints) => {
    expect(
      aerospacePatchworkArmorWeight([
        { points: badPoints, armorCode: 19, clan: true },
      ]),
    ).toBeUndefined();
  });

  it('rejects overflow in patchwork tonnage without leaking Infinity', () => {
    expect(
      aerospacePatchworkArmorWeight([
        { points: Number.MAX_SAFE_INTEGER, armorCode: 0, clan: false },
        { points: Number.MAX_SAFE_INTEGER, armorCode: 0, clan: false },
      ]),
    ).not.toBe(Number.POSITIVE_INFINITY);
  });
});

describe('aerospaceArmorTonnageForPoints invalid inputs and legitimate floor caps', () => {
  const profile = aerospaceArmorProfile({
    armorCode: 13,
    clan: true,
    structuralIntegrity: 1,
    spheroid: false,
    large: false,
    advanced: true,
    tonnage: 250000,
    primitive: false,
  })!;

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -1])(
    'rejects invalid points %s with NaN',
    (invalid) => {
      expect(
        Number.isNaN(aerospaceArmorTonnageForPoints(profile, invalid)),
      ).toBe(true);
    },
  );

  it('preserves zero, exact gram-truncated boundary, genuine overshoot, and floorToHalfTon limits', () => {
    expect(aerospaceArmorTonnageForPoints(profile, 0)).toBe(0);
    expect(aerospaceArmorTonnageForPoints(profile, 84)).toBe(120);
    expect(aerospaceArmorTonnageForPoints(profile, 85)).toBe(121.5);
    expect(advancedAerospaceMaxArmorTonnage('jumpShip', 250000, 1)).toBe(138.5);
  });
});
