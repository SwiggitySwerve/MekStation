import { createHash } from 'node:crypto';

import type { VehicleWeightBreakdown } from '../../src/utils/construction/vehicle/weightComposition';

import blackHawk from '../../public/data/units/battlemechs/3-succession-wars/advanced/Black Hawk A.json';
import { BlkParserService } from '../../src/services/conversion/BlkParserService';
import { resetEquipmentLoader } from '../../src/services/equipment/EquipmentLoaderService';
import {
  getEquipmentLookupService,
  resetEquipmentLookupService,
} from '../../src/services/equipment/EquipmentLookupService';
import {
  getEquipmentRegistry,
  resetEquipmentRegistry,
} from '../../src/services/equipment/EquipmentRegistry';
import aeroCapital from '../../src/services/units/handlers/__tests__/fixtures/aerospace-capital-validity.json';
import personnel from '../../src/services/units/handlers/__tests__/fixtures/personnel-validity.json';
import protoSources from '../../src/services/units/handlers/__tests__/fixtures/source-load-legality.json';
import support from '../../src/services/units/handlers/__tests__/fixtures/support-handler-locations.pinned-sources.json';
import vehicles from '../../src/services/units/handlers/__tests__/fixtures/vehicle-handler-locations.pinned-sources.json';
import { resetHandlerInitialization } from '../../src/services/units/handlers/initializeHandlers';
import { createSupportRegistryMass } from '../../src/services/units/handlers/supportRegistryMass';
import { SupportVehicleUnitHandler } from '../../src/services/units/handlers/SupportVehicleUnitHandler';
import { computeNativeVTOLWeight } from '../../src/services/units/handlers/vehicleHandlerWeight';
import { VTOLUnitHandler } from '../../src/services/units/handlers/VTOLUnitHandler';
import { resetUnitTypeRegistry } from '../../src/services/units/UnitTypeRegistry';
import protoOracle from '../../src/utils/construction/protomech/__tests__/fixtures/weight-java.json';
import { computeSupportVehicleWeight } from '../../src/utils/construction/vehicle/supportWeight';
import {
  captureConstructionWeights,
  type ILocalWeights,
} from '../unit-construction-weights';
import pinnedSupport from './fixtures/unit-construction-weights-support.pinned.json';
import pinnedVTOL from './fixtures/unit-construction-weights-vtol.pinned.json';

// The equipment catalog reads public/ from disk; jsdom would otherwise fetch.
jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      jest
        .requireActual('node:fs')
        .readFileSync(
          jest
            .requireActual('node:path')
            .join(process.cwd(), 'public/data/equipment/official', file),
          'utf8',
        ),
    ),
}));

// No import of vehicle-aero-bv-delta: this test needs only the capture
// functions. The CLI seam is tested in unit-bv-strict.test.ts.
const fact = (value: unknown) => value as ILocalWeights;
const near = (value: number | undefined, expected: number) =>
  expect(value).toBeCloseTo(expected, 9);
const fixture = <T extends { path: string }>(
  rows: readonly T[],
  name: string,
) => rows.find((row) => row.path.endsWith(name)) as T;

beforeEach(async () => {
  resetHandlerInitialization();
  resetUnitTypeRegistry();
  // Weight mounts resolve through the JSON catalog, as under the opt-in flag.
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});
afterEach(() => {
  resetEquipmentLookupService();
  resetEquipmentRegistry();
  resetEquipmentLoader();
  resetHandlerInitialization();
  resetUnitTypeRegistry();
});

describe('BattleMech: the editor projection, in tons', () => {
  // Java: P1 meks/3050U/Black Hawk (Nova) A.mtf (sha 9b990780…), the same design.
  const mech = (unit: unknown) =>
    captureConstructionWeights(
      { path: 'meks/probe.mtf', unit },
      Buffer.from('mtf bytes are hash-checked only'),
    );
  test('matches Java on the terms the editor exposes one-to-one', () => {
    const result = fact(mech(blackHawk));
    near(result.terms.getWeightEngine, 6.5);
    near(result.terms.getWeightStructure, 5);
    near(result.terms.getWeightControls, 6); // cockpit 3 + gyro 3
    near(result.terms.getWeightHeatSinks, 4);
    near(result.terms.getWeightMisc, 0); // LAM/QuadVee conversion only
  });
  test('lumps jump jets and mounted equipment, which Java splits', () => {
    const result = fact(mech(blackHawk));
    expect(result.groups?.mountedEquipment.members).toEqual([
      'getWeightMiscEquip',
      'getWeightWeapon',
      'getWeightAmmo',
      'getWeightPowerAmp',
      'getWeightCarryingSpace',
      'getArmoredComponentWeight',
    ]);
    expect(Number.isFinite(result.groups?.mountedEquipment.ours)).toBe(true);
    // Jump jets (2.5 t) are part of the lump, never of getWeightMisc.
    expect(result.groups?.mountedEquipment.ours).toBeGreaterThanOrEqual(2.5);
  });
  test('the independent local total is structure + equipment, as the validator sums it', () => {
    const result = fact(mech(blackHawk));
    const lump = result.groups?.mountedEquipment.ours ?? NaN;
    const named = [
      'getWeightEngine',
      'getWeightStructure',
      'getWeightControls',
      'getWeightHeatSinks',
      'getWeightArmor',
      'getWeightMisc',
    ].reduce((sum, key) => sum + result.terms[key], 0);
    near(result.total, named + lump);
  });
  test('an absent converted unit is an explicit staged failure', () => {
    expect(mech(null)).toEqual({
      failure: expect.stringContaining('mtf-converted-unit'),
    });
  });
});

describe('Tank: the native weight breakdown', () => {
  // Java: P1 vehicles/2750 IS Land/Puma Assault Tank PAT-001.blk (sha bee08713…).
  const puma = fixture(vehicles.rows, 'Puma Assault Tank PAT-001.blk');
  const capture = (content: string, relative: string) =>
    captureConstructionWeights(
      { path: relative.replace('data/mekfiles/', '') },
      Buffer.from(content),
    );
  test('maps the breakdown onto the Java keys it matches one-to-one', () => {
    const result = fact(capture(puma.content, puma.path));
    near(result.terms.getWeightEngine, 25);
    near(result.terms.getWeightStructure, 9.5);
    near(result.terms.getWeightControls, 5);
    near(result.terms.getWeightHeatSinks, 7);
    near(result.terms.getWeightArmor, 11.5);
    near(result.terms.getWeightMisc, 1); // turret + secondary turret + lift
    near(result.terms.getWeightPowerAmp, 0);
    near(result.terms.getWeightCarryingSpace, 0);
  });
  test('lumps mounted equipment and reports tonnage minus remaining as the total', () => {
    const result = fact(capture(puma.content, puma.path));
    expect(result.groups?.mountedEquipment.members).toEqual([
      'getWeightMiscEquip',
      'getWeightWeapon',
      'getWeightAmmo',
      'getArmoredComponentWeight',
    ]);
    near(result.groups?.mountedEquipment.ours, 36); // Java 0 + 32 + 4 + 0
    near(result.total, 95);
  });
  test('the parsed document classifies the unit, never its folder', () => {
    const result = fact(capture(puma.content, 'infantry/misfiled.blk'));
    near(result.terms.getWeightEngine, 25);
    near(result.total, 95);
    near(result.roundedTotal, 95);
  });
  test('a malformed source is a staged failure, not a silent gap', () => {
    expect(capture('not a blk', 'vehicles/x.blk')).toEqual({
      failure: expect.stringContaining('blk-'),
    });
  });
});

describe('combat VTOL: capture complete typed mass only', () => {
  const directFields = {
    engine: 'getWeightEngine',
    structure: 'getWeightStructure',
    controls: 'getWeightControls',
    heatSinks: 'getWeightHeatSinks',
    armor: 'getWeightArmor',
    powerAmplifiers: 'getWeightPowerAmp',
    carryingSpace: 'getWeightCarryingSpace',
  } satisfies Partial<Record<keyof VehicleWeightBreakdown, string>>;
  const groupedFields = [
    'turret',
    'secondaryTurret',
    'lift',
    'equipment',
  ] as const;
  const nonAdditive = {
    turretEquipment: 'Mechanism basis, already represented by turret mass',
    secondaryTurretEquipment:
      'Mechanism basis, already represented by secondary turret mass',
    turretMounted: 'Equipment subset, already included in equipment',
    secondaryTurretMounted: 'Equipment subset, already included in equipment',
    energyWeapons: 'Amplifier basis, already included in equipment',
    remaining: 'Remaining budget, not an additive construction term',
  } satisfies Partial<Record<keyof VehicleWeightBreakdown, string>>;
  const capture = (content: string, path = pinnedVTOL.rows[0].path) =>
    fact(captureConstructionWeights({ path }, Buffer.from(content)));
  const load = (content: string) => {
    const document = new BlkParserService().parse(content);
    if (!document.success) throw Error(JSON.stringify(document.error));
    const handler = new VTOLUnitHandler();
    const parsed = handler.parse(document.data.document);
    if (!parsed.success) throw Error(JSON.stringify(parsed.error));
    return {
      document: document.data.document,
      handler,
      unit: parsed.data.unit,
    };
  };
  test.each([
    pinnedVTOL.rows[0],
    fixture(vehicles.rows, 'Skadi Swift Attack VTOL.blk'),
  ])(
    '$path matches the published total and accounts for every numeric output',
    ({ path, content, sha256 }) => {
      expect(createHash('sha256').update(content).digest('hex')).toBe(sha256);
      const { document, handler, unit } = load(content);
      const weights = computeNativeVTOLWeight(document, unit);
      if (!weights) throw Error('Pinned complete VTOL has no typed mass');
      const result = capture(content, path);
      expect(result.total).toBe(unit.totalWeight);
      for (const [field, key] of Object.entries(directFields))
        expect(result.terms[key]).toBe(
          weights[field as keyof typeof directFields],
        );
      expect(result.groups?.mountedEquipment.ours).toBe(weights.equipment);
      expect(result.groups?.mountedEquipment.members).toEqual([
        'getWeightMiscEquip',
        'getWeightWeapon',
        'getWeightAmmo',
        'getArmoredComponentWeight',
      ]);
      expect(
        Object.keys(weights)
          .filter(
            (field) =>
              typeof weights[field as keyof typeof weights] === 'number',
          )
          .sort(),
      ).toEqual(
        [
          ...Object.keys(directFields),
          ...groupedFields,
          ...Object.keys(nonAdditive),
        ].sort(),
      );
      expect(
        Object.values(nonAdditive).every((reason) => reason.length > 0),
      ).toBe(true);
      expect(result.unavailable).toBeUndefined();
      expect(() => handler.calculateWeight(unit)).toThrow(
        /weight.*incomplete/i,
      );
    },
  );
  test('Marten uses published 13.5 t rather than its nominal 15 t', () => {
    expect(capture(pinnedVTOL.rows[0].content)).toMatchObject({
      total: 13.5,
      roundedTotal: 13.5,
    });
  });
  test('keeps the fractional payload in the exact total before rounding', () => {
    const row = fixture(vehicles.rows, 'Skadi Swift Attack VTOL.blk');
    const edited = row.content.replace(
      '</Body Equipment>',
      'CLLightMG\n</Body Equipment>',
    );
    expect(capture(edited, row.path)).toMatchObject({
      total: 30.25,
      roundedTotal: 30.5,
    });
  });
  test('Skadi retains the existing combined chin and rotor term', () => {
    const row = fixture(vehicles.rows, 'Skadi Swift Attack VTOL.blk');
    near(capture(row.content, row.path).terms.getWeightMisc, 4);
  });
  test('unresolved mounted mass stays missing-local with the handler reason', () => {
    const content =
      pinnedVTOL.rows[0].content +
      '\n<Body Equipment>\nUnresolved source mount\n</Body Equipment>\n';
    const { document, handler, unit } = load(content);
    expect(computeNativeVTOLWeight(document, unit)).toBeUndefined();
    expect(unit.totalWeight).toBe(15); // the common parser's nominal default is not a result
    let reason = '';
    try {
      handler.calculateWeight(unit);
    } catch (error) {
      reason = error instanceof Error ? error.message : String(error);
    }
    expect(reason).not.toBe('');
    expect(capture(content)).toEqual({ terms: {}, unavailable: reason });
  });
  test('a handler-rejected source keeps its parse diagnostics as missing-local', () => {
    const content = pinnedVTOL.rows[0].content.replace(
      /<cruiseMP>\s*[^<]*<\/cruiseMP>/i,
      '<cruiseMP>\ninvalid\n</cruiseMP>',
    );
    const parsed = new BlkParserService().parse(content);
    if (!parsed.success) throw Error(JSON.stringify(parsed.error));
    const loaded = new VTOLUnitHandler().parse(parsed.data.document);
    expect(loaded.success).toBe(false);
    if (loaded.success) throw Error('Expected incomplete handler parse');
    expect(capture(content)).toEqual({
      terms: {},
      unavailable: loaded.error.errors.join('; '),
    });
  });
});

describe('support vehicles: capture the existing typed owner', () => {
  // MegaMek 48fcb2f64, TestSupportVehicle.java:768–774. Fuel contributes
  // before the final ceiling. Removing 0.25 t leaves the rounded total intact.
  test('keeps the exact fuel sum distinct from the rounded vehicle mass', () => {
    const row = fixture(pinnedSupport.rows, 'Seahorse Cargo Sub.blk');
    const content = row.content.replace('<fuel>\n26.5', '<fuel>\n26.25');
    expect(content).not.toEqual(row.content);
    expect(captureConstructionWeights(row, Buffer.from(content))).toMatchObject(
      {
        total: 249.75,
        roundedTotal: 250,
        terms: { getFuelTonnage: 26.25, getArmoredComponentWeight: 0 },
      },
    );
  });
  const numericFields = {
    engine: 'getWeightEngine',
    structure: 'getWeightStructure',
    controls: 'getWeightControls',
    heatSinks: 'getWeightHeatSinks',
    armor: 'getWeightArmor',
    misc: 'getWeightMisc',
    miscEquipment: 'getWeightMiscEquip',
    weapons: 'getWeightWeapon',
    ammo: 'getWeightAmmo',
    powerAmplifiers: 'getWeightPowerAmp',
    carryingSpace: 'getWeightCarryingSpace',
    fuel: 'getFuelTonnage',
    armoredComponents: 'getArmoredComponentWeight',
  } satisfies Partial<
    Record<keyof ReturnType<typeof computeSupportVehicleWeight>, string>
  >;
  const cases = [
    ...pinnedSupport.rows,
    ...[
      'Air Car.blk',
      'Dromedary Water Transport.blk',
      'Lexan Surveillance VTOL.blk',
    ].map((name) => fixture(support.rows, name)),
  ];
  test.each(cases)('$path', ({ path, content, sha256 }) => {
    expect(createHash('sha256').update(content).digest('hex')).toBe(sha256);
    const parsed = new BlkParserService().parse(content);
    if (!parsed.success) throw new Error(JSON.stringify(parsed.error));
    const handler = new SupportVehicleUnitHandler();
    const loaded = handler.parse(parsed.data.document);
    if (!loaded.success) throw new Error(JSON.stringify(loaded.error));
    const unit = loaded.data.unit;
    const weights = computeSupportVehicleWeight(
      unit,
      createSupportRegistryMass(unit.techBase),
    );
    const captured = fact(
      captureConstructionWeights({ path }, Buffer.from(content)),
    );
    expect(captured.total).toBe(weights.exact);
    expect(captured.roundedTotal).toBe(handler.calculateWeight(unit));
    expect(captured.terms).toEqual(
      Object.fromEntries(
        Object.entries(numericFields).map(([field, key]) => [
          key,
          weights[field as keyof typeof numericFields],
        ]),
      ),
    );
    // Adding an owner field keeps compilation compatible, but fails this coverage
    // assertion until it is mapped or explicitly recorded as an unsupported field.
    expect(
      Object.keys(weights)
        .filter(
          (field) => typeof weights[field as keyof typeof weights] === 'number',
        )
        .sort(),
    ).toEqual([...Object.keys(numericFields), 'exact', 'total'].sort());
    expect(captured.unresolved).toEqual(weights.unresolved);
    expect(captured.terms.getArmoredComponentWeight).toBe(0);
    expect(captured.unavailable).toBeUndefined();
  });
  test('classification uses the document even in a non-vehicle folder', () => {
    const row = pinnedSupport.rows[0];
    const capture = (path: string) =>
      captureConstructionWeights({ path }, Buffer.from(row.content));
    expect(capture('infantry/misfiled.blk')).toEqual(capture(row.path));
  });
});

describe('ProtoMech: native BLK mass per unit', () => {
  const source = (row: (typeof protoOracle.rows)[number]) => {
    const content =
      row.content ??
      protoSources.nativeValidity.rows.find((r) => r.path === row.path)
        ?.content;
    if (!content) throw new Error('Missing source: ' + row.path);
    expect(createHash('sha256').update(content).digest('hex')).toBe(row.sha256);
    return content;
  };

  // MegaMek 48fcb2f64, TestProtoMek.java:135-177, TestEntity.java:1011-1033.
  test('reports every pinned core term, combined equipment and total', () => {
    const rows = protoOracle.rows.filter((r) => r.cohort === 'canonical');
    expect(rows).toHaveLength(86);
    for (const row of rows) {
      const result = fact(
        captureConstructionWeights(row, Buffer.from(source(row))),
      );
      const t = row.terms;
      expect({ path: row.path, terms: result.terms }).toEqual({
        path: row.path,
        terms: {
          getWeightEngine: t.engine,
          getWeightStructure: t.structure,
          getWeightControls: t.controls,
          getWeightArmor: expect.closeTo(t.armor, 9),
          getWeightHeatSinks: t.heatSinks,
        },
      });
      expect(result.groups?.mountedEquipment.members).toEqual([
        'getWeightMisc',
        'getWeightMiscEquip',
        'getWeightWeapon',
        'getWeightAmmo',
        'getWeightPowerAmp',
        'getWeightCarryingSpace',
        'getArmoredComponentWeight',
      ]);
      near(
        result.groups?.mountedEquipment.ours,
        t.weapons +
          t.ammo +
          t.jumpJets +
          t.umu +
          t.myomer +
          t.ei +
          t.otherEquipment +
          t.motiveExtras +
          t.carryingSpace +
          t.powerAmp +
          t.armoredComponents,
      );
      near(result.total, row.total);
      expect(result.roundedTotal).toBe(row.total);
      expect(result.unresolved).toEqual([]);
    }
  });

  test('a missing mount leaves the group and both totals unavailable', () => {
    const content = source(fixture(protoOracle.rows, 'Centaur 2.blk')).replace(
      'CLHeavySmallLaser',
      'UnresolvedEquipment',
    );
    const result = fact(
      captureConstructionWeights(
        { path: 'vehicles/misfiled.blk' },
        Buffer.from(content),
      ),
    );
    expect(result.unresolved).toContain('UnresolvedEquipment');
    expect(result.terms.getWeightStructure).toBe(0.5);
    expect(result.groups).toBeUndefined();
    expect(result.total).toBeUndefined();
    expect(result.roundedTotal).toBeUndefined();
  });
});

describe('personnel mass from the source design', () => {
  // ConstructionReference.java:37-79, MegaMek 48fcb2f64, TestBattleArmor.java:1170-1313,
  // TestInfantry.java:565-674. mm-data 50f7efef, sha256 prefixes 15c04915 and abf0436a.
  const capturePersonnel = (source: string) =>
    fact(
      captureConstructionWeights(
        { path: 'misfiled/probe.blk' },
        Buffer.from(source),
      ),
    );
  const achileus = fixture(
    personnel.rows,
    'Achileus BA (Sqd 4) [David].blk',
  ).content;
  const police = fixture(
    personnel.rows,
    'Clan Anti-Infantry Clan Jade Falcon Police.blk',
  ).content;
  test('reports the complete additive map across all four suits', () => {
    const result = capturePersonnel(achileus);
    near(result.total, 2.56);
    near(result.roundedTotal, 2.56);
    expect(Object.keys(result.terms)).toHaveLength(28);
    expect(result.terms['trooper.0.getWeightMiscEquip']).toBe(0.005);
    expect(result.terms['trooper.3.getWeightArmor']).toBe(0.36);
    near(
      Object.values(result.terms).reduce((sum, term) => sum + term, 0),
      2.56,
    );
  });
  test('conventional infantry mass is an independent local calculation', () => {
    const result = capturePersonnel(police);
    expect(result.terms).toEqual({ 'trooper.base': 20 });
    expect(result.total).toBe(20);
    expect(result.roundedTotal).toBe(20);
  });
  test('an unknown squad mount leaves the mass unavailable and preserves the original line', () => {
    const result = capturePersonnel(
      achileus.replace('BADavidLightGaussRifle:RA', 'UnresolvedEquipment:RA'),
    );
    expect(result.total).toBeUndefined();
    expect(result.roundedTotal).toBeUndefined();
    expect(result.unresolved).toEqual([
      expect.stringMatching(
        /^UnresolvedEquipment:RA: unresolved Battle Armor equipment/,
      ),
    ]);
    expect(result.gaps?.['trooper.0.getWeightMiscEquip']).toContain(
      'UnresolvedEquipment:RA',
    );
    expect(result.terms['trooper.0.getWeightArmor']).toBe(0.36);
  });
});

describe('aerospace source weights', () => {
  // MegaMek 48fcb2f64 TestAero.java:1099-1119, TestSmallCraft.java:837-855,
  // FixedWingSupport.java:157-200. The fixtures retain their pinned source bytes.
  const capture = (content: string) =>
    fact(
      captureConstructionWeights(
        { path: 'unclassified/example.blk' },
        Buffer.from(content),
      ),
    );
  test.each([
    [
      'Arcadia (3080).blk',
      3000,
      12,
      {
        getWeightCarryingSpace: 290.5,
        getWeightQuarters: 128,
        getWeightAmmo: 394,
      },
    ],
    [
      'Scytha A.blk',
      92,
      11,
      { getWeightEngine: 16.5, getWeightWeapon: 32.5, getWeightArmor: 14 },
    ],
    [
      'Boomerang Spotter Plane.blk',
      4.999,
      13,
      {
        getFuelTonnage: 3.276,
        getWeightCarryingSpace: 0.013,
        getWeightEngine: 0.75,
      },
    ],
  ] as const)(
    'measures %s by its parsed type',
    (name, total, terms, expected) => {
      const result = capture(fixture(aeroCapital.rows, name).content);
      expect(result.unavailable).toBeUndefined();
      expect(Object.keys(result.terms)).toHaveLength(terms);
      expect(result.terms).toMatchObject(expected);
      expect(result.total).toBeCloseTo(total, 9);
      expect(result.roundedTotal).toBe(total);
    },
  );
  it('retains independent terms but withholds totals on an unknown mount', () => {
    const input = fixture(aeroCapital.rows, 'Scytha A.blk').content;
    const result = capture(
      input.replace('CLLRM20:OMNI', 'UnresolvedProbe:OMNI'),
    );
    expect(result.unresolved).toContainEqual(
      expect.stringContaining('UnresolvedProbe'),
    );
    expect(result.total).toBeUndefined();
    expect(result.roundedTotal).toBeUndefined();
    expect(result.terms.getWeightEngine).toBe(16.5);
    expect(result.terms.getWeightWeapon).toBeUndefined();
  });
});
