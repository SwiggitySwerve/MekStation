import { BlkParserService } from '@/services/conversion/BlkParserService';
import fixtures from '@/services/units/handlers/__tests__/fixtures/aerospace-capital-validity.json';

import {
  assessAerospaceSource,
  validateAerospaceSource,
} from '../sourceValidation';
import {
  aerospaceSourceWeight,
  measureAerospaceSourceWeight,
  type Source,
} from '../sourceWeight';

/**
 * F3 regression & boundary proof for aerospace source weight vs local 0.01 t allocation.
 *
 * Pinned references (`config/reference-policy/derivation.json` `goalPins`):
 * - MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `TestEntity.java:339-341,355-357,993-1003,2069-2078` (`calculateWeight`: kg round then half-ton ceil)
 *   - `TestEntity.java:1078-1087` (`correctWeight`: `weight + getMaxOverweight() < weightSum`)
 *   - `TestXMLOption.java:54-55,148-150`, `EntityVerifier.java:88` (`aeroOption.maxOverweight = 0.25`)
 *   - `TestAero.java:793,1099-1119`, `TestSmallCraft.java:560,837-855`, `TestAdvancedAerospace.java:661,982-1006`
 * - Policy: `openspec/changes/harden-unit-and-combat-rules/design.md:15,23,31-35`
 */
describe('F3: aerospace source validation separates native verifier half-ton from local 0.01 t allocation', () => {
  // Exact F3 reproducer from phase2-rounding-review-neon.md §3:
  // 50 t Clan ASF: 5.5 engine + 3 cockpit + 5 fuel + 36.5 armor (584 pts) + 0.25 CLMG = 50.25 t.
  const asf50_25: Source = {
    unitType: 'AeroSpaceFighter',
    name: 'TestASF',
    model: 'A',
    type: 'Clan Level 2',
    year: 3050,
    tonnage: 50,
    engineType: 0,
    safeThrust: 5,
    structuralIntegrity: 5,
    heatsinks: 10,
    fuel: 400,
    cockpitType: 0,
    armor: [146, 146, 146, 146],
    armorType: 0,
    equipmentByLocation: { Nose: ['CLMG'] },
    rawTags: { 'Nose Equipment': ['CLMG'] },
  };

  it('keeps native verifier half-ton weight for parity while validating local 0.01 t allocation on the F3 reproducer', () => {
    expect(measureAerospaceSourceWeight(asf50_25)).toEqual({
      exact: 50.25,
      rounded: 50.5,
      charged: 50.25,
    });
    // Existing parity API keeps MegaMek TestEntity.calculateWeight() half-ton ceiling.
    expect(aerospaceSourceWeight(asf50_25)).toBe(50.5);
    // Local validation compares 50.25 t against 50.0 + 0.25 t allowance and passes.
    expect(validateAerospaceSource(asf50_25)).toEqual([]);
    expect(assessAerospaceSource(asf50_25)).toEqual({
      errors: [],
      measuredWeight: undefined,
    });
  });

  it('preserves unused quarter-ton locally at 49.75 t while keeping native 50 t parity', () => {
    // 5.5 engine + 3 cockpit + 5 fuel + 36.0 armor (576 pts) + 0.25 CLMG = 49.75 t.
    const asf49_75: Source = {
      ...asf50_25,
      armor: [144, 144, 144, 144],
    };
    expect(measureAerospaceSourceWeight(asf49_75)).toEqual({
      exact: 49.75,
      rounded: 50,
      charged: 49.75,
    });
    expect(aerospaceSourceWeight(asf49_75)).toBe(50);
    expect(validateAerospaceSource(asf49_75)).toEqual([]);
  });

  it('enforces the exact 0.01 t allowance boundary on AeroSpaceFighter projections', () => {
    // Fixed 50.25 t mass independent of tonnage (safeThrust 0 -> engine 0, cockpit 3,
    // fuel 5, armor 672 pts = 42.0 t, CLMG 0.25 t) to isolate the 0.01 t design boundary.
    const fixed50_25: Source = {
      ...asf50_25,
      safeThrust: 0,
      armor: [168, 168, 168, 168],
    };
    expect(measureAerospaceSourceWeight(fixed50_25)).toEqual({
      exact: 50.25,
      rounded: 50.5,
      charged: 50.25,
    });
    // Design 49.996 rounds to 50.00 -> limit 50.25 -> 50.25 passes.
    expect(validateAerospaceSource({ ...fixed50_25, tonnage: 49.996 })).toEqual(
      [],
    );
    // Design 49.994 rounds to 49.99 -> limit 50.24 -> 50.25 fails by 0.01 t.
    expect(validateAerospaceSource({ ...fixed50_25, tonnage: 49.994 })).toEqual(
      ['Weight: 50.25 is greater than 49.99'],
    );
    // Adding a second CLMG (+0.25 t -> exact 50.5 t) exceeds 50.25 t limit.
    const asf50_5: Source = {
      ...asf50_25,
      equipmentByLocation: { Nose: ['CLMG', 'CLMG'] },
      rawTags: { 'Nose Equipment': ['CLMG', 'CLMG'] },
    };
    expect(measureAerospaceSourceWeight(asf50_5)).toEqual({
      exact: 50.5,
      rounded: 50.5,
      charged: 50.5,
    });
    expect(validateAerospaceSource(asf50_5)).toEqual([
      'Weight: 50.5 is greater than 50.0',
    ]);
  });

  it('matches exact kg-round native parity vs hundredth-ton local allocation boundaries on SmallCraft', () => {
    const baseSmallCraft: Source = {
      unitType: 'SmallCraft',
      tonnage: 100,
      safeThrust: 0,
      structuralIntegrity: 1,
      year: 3050,
      type: 'IS Level 2',
      heatsinks: 0,
      fuel: 0,
      armor: [0, 0, 0, 0],
      rawTags: {},
      crew: 6,
      transporters: ['crewquarters:42:0:1'],
    };
    const base = measureAerospaceSourceWeight(baseSmallCraft);
    expect(base).toBeDefined();
    const withTotal = (target: number): Source => ({
      ...baseSmallCraft,
      transporters: [
        ...(baseSmallCraft.transporters ?? []),
        `cargobay:${target - base!.exact}:1:1`,
      ],
    });

    // Native kg-round boundary: 100.0004 -> 100.000 -> 100; 100.0005 -> 100.001 -> 100.5.
    const atKgDown = measureAerospaceSourceWeight(withTotal(100.0004));
    expect(atKgDown?.exact).toBeCloseTo(100.0004, 12);
    expect(atKgDown?.rounded).toBe(100);
    expect(atKgDown?.charged).toBe(100);

    const atKgUp = measureAerospaceSourceWeight(withTotal(100.0005));
    expect(atKgUp?.exact).toBeCloseTo(100.0005, 12);
    expect(atKgUp?.rounded).toBe(100.5);
    expect(atKgUp?.charged).toBe(100);

    // Local hundredth boundary at +0.25 t allowance: 100.254 passes (charged 100.25),
    // 100.255 fails (charged 100.26, ties away from zero) even though both have rounded=100.5.
    const atAllowPass = withTotal(100.254);
    expect(measureAerospaceSourceWeight(atAllowPass)).toMatchObject({
      rounded: 100.5,
      charged: 100.25,
    });
    expect(aerospaceSourceWeight(atAllowPass)).toBe(100.5);
    expect(validateAerospaceSource(atAllowPass)).toEqual([]);

    const atAllowFail = withTotal(100.255);
    expect(measureAerospaceSourceWeight(atAllowFail)).toMatchObject({
      rounded: 100.5,
      charged: 100.26,
    });
    expect(aerospaceSourceWeight(atAllowFail)).toBe(100.5);
    expect(validateAerospaceSource(atAllowFail)).toEqual([
      'Weight: 100.26 is greater than 100.0',
    ]);
  });

  it('agrees between native BLK and non-native projection paths on a calibrated real fighter fixture', () => {
    const row = fixtures.rows.find((r) =>
      r.path.endsWith('Tomahawk THK-63-EC.blk'),
    );
    expect(row).toBeDefined();
    const parsed = new BlkParserService().parse(row!.content);
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;

    // Tomahawk THK-63-EC.blk is a 45 t fighter with baseline exact mass 44.5 t.
    // Calibrate with 3x CLMG (+0.75 t -> exact 45.25 t, legal under +0.25 t allowance)
    // and 4x CLMG (+1.00 t -> exact 45.50 t, overweight).
    const doc = parsed.data.document;
    const addWeapons = (count: number) => {
      const additions = Array.from({ length: count }, () => 'CLMG');
      const noseRaw = doc.rawTags['Nose Equipment'];
      const existingRaw = Array.isArray(noseRaw)
        ? noseRaw
        : typeof noseRaw === 'string'
          ? noseRaw.split(/\r?\n/).filter(Boolean)
          : [];
      return {
        ...doc,
        year: 3060,
        rawTags: {
          ...doc.rawTags,
          'Nose Equipment': [...existingRaw, ...additions],
        },
        equipmentByLocation: {
          ...doc.equipmentByLocation,
          Nose: [...(doc.equipmentByLocation.Nose ?? []), ...additions],
        },
      };
    };

    const native45_25 = addWeapons(3);
    const proj45_25: Source = { ...native45_25, mappedUnitType: undefined };
    expect(measureAerospaceSourceWeight(proj45_25)).toEqual({
      exact: 45.25,
      rounded: 45.5,
      charged: 45.25,
    });
    expect(aerospaceSourceWeight(proj45_25)).toBe(45.5);

    const nativeAssessPass = assessAerospaceSource(native45_25);
    const projAssessPass = assessAerospaceSource(proj45_25);
    expect(nativeAssessPass.measuredWeight).toBe(45.25);
    expect(
      nativeAssessPass.errors.filter((e) => e.startsWith('Weight:')),
    ).toEqual([]);
    expect(
      projAssessPass.errors.filter((e) => e.startsWith('Weight:')),
    ).toEqual([]);

    const native45_5 = addWeapons(4);
    const proj45_5: Source = { ...native45_5, mappedUnitType: undefined };
    expect(
      assessAerospaceSource(native45_5).errors.filter((e) =>
        e.startsWith('Weight:'),
      ),
    ).toEqual(['Weight: 45.5 is greater than 45.0']);
    expect(
      assessAerospaceSource(proj45_5).errors.filter((e) =>
        e.startsWith('Weight:'),
      ),
    ).toEqual(['Weight: 45.5 is greater than 45.0']);
  });

  it('keeps invalid source data unresolved instead of coercing NaN/negative inputs to 0 or finite mass', () => {
    const invalidCases: Array<{
      readonly label: string;
      readonly source: Source;
    }> = [
      { label: 'NaN tonnage', source: { ...asf50_25, tonnage: Number.NaN } },
      { label: 'zero tonnage', source: { ...asf50_25, tonnage: 0 } },
      { label: 'negative tonnage', source: { ...asf50_25, tonnage: -50 } },
      {
        label: 'Infinity tonnage',
        source: { ...asf50_25, tonnage: Number.POSITIVE_INFINITY },
      },
      { label: 'NaN fuel', source: { ...asf50_25, fuel: Number.NaN } },
      { label: 'negative fuel', source: { ...asf50_25, fuel: -80 } },
      {
        label: 'NaN heatsinks',
        source: { ...asf50_25, heatsinks: Number.NaN },
      },
      { label: 'negative heatsinks', source: { ...asf50_25, heatsinks: -1 } },
      {
        label: 'NaN armor arc',
        source: { ...asf50_25, armor: [Number.NaN, 0, 0, 0] },
      },
      {
        label: 'negative armor arc',
        source: { ...asf50_25, armor: [-10, 0, 0, 0] },
      },
      {
        label: 'NaN safeThrust',
        source: { ...asf50_25, safeThrust: Number.NaN },
      },
      {
        label: 'negative safeThrust',
        source: { ...asf50_25, safeThrust: -2 },
      },
      {
        label: 'malformed ammo quantity',
        source: {
          ...asf50_25,
          rawTags: { 'Nose Equipment': ['IS Gauss Ammo:bad'] },
        },
      },
      {
        label: 'negative ammo quantity',
        source: {
          ...asf50_25,
          rawTags: { 'Nose Equipment': ['IS Gauss Ammo:-8'] },
        },
      },
      {
        label: 'unsupported SmallCraft transporter (NaN bays.weight)',
        source: {
          unitType: 'SmallCraft',
          tonnage: 100,
          safeThrust: 0,
          structuralIntegrity: 1,
          year: 3050,
          type: 'IS Level 2',
          heatsinks: 0,
          fuel: 0,
          armor: [0, 0, 0, 0],
          rawTags: {},
          crew: 6,
          transporters: ['crewquarters:42:0:1', 'unknownbay:10:1:1'],
        },
      },
    ];

    for (const { label, source } of invalidCases) {
      expect({ label, measured: measureAerospaceSourceWeight(source) }).toEqual(
        { label, measured: undefined },
      );
      expect({ label, weight: aerospaceSourceWeight(source) }).toEqual({
        label,
        weight: undefined,
      });
      const assessed = assessAerospaceSource(source);
      expect({ label, measuredWeight: assessed.measuredWeight }).toEqual({
        label,
        measuredWeight: undefined,
      });
      expect({
        label,
        hasUnavailableError: assessed.errors.some((e) =>
          /^Construction weight unavailable:/i.test(e),
        ),
      }).toEqual({ label, hasUnavailableError: true });
    }
  });

  it('preserves unsupported-family unresolved semantics without spurious errors', () => {
    for (const unitType of ['ConvFighter', 'FixedWingSupport', 'Jumpship']) {
      const s: Source = {
        ...asf50_25,
        unitType,
        ...(unitType === 'Jumpship'
          ? {
              tonnage: 100000,
              crew: 6,
              officers: 1,
              transporters: ['crewquarters:42:0:1'],
            }
          : {}),
      };
      expect(measureAerospaceSourceWeight(s)).toBeUndefined();
      expect(aerospaceSourceWeight(s)).toBeUndefined();
      expect(
        validateAerospaceSource(s).filter((e) =>
          /^(Weight:|Construction weight unavailable:)/.test(e),
        ),
      ).toEqual([]);
    }
  });
});
