import { resetEquipmentLoader } from '../../../packages/engine/src/services/equipment/EquipmentLoaderService';
import {
  getEquipmentLookupService,
  resetEquipmentLookupService,
} from '../../../packages/engine/src/services/equipment/EquipmentLookupService';
import {
  getEquipmentRegistry,
  resetEquipmentRegistry,
} from '../../../packages/engine/src/services/equipment/EquipmentRegistry';
import aeroCapital from '../../../packages/engine/src/services/units/handlers/__tests__/fixtures/aerospace-capital-validity.json';
import protos from '../../../packages/engine/src/services/units/handlers/__tests__/fixtures/native-protomek.json';
import personnel from '../../../packages/engine/src/services/units/handlers/__tests__/fixtures/personnel-validity.json';
import supports from '../../../packages/engine/src/services/units/handlers/__tests__/fixtures/support-handler-locations.pinned-sources.json';
import vehicles from '../../../packages/engine/src/services/units/handlers/__tests__/fixtures/vehicle-handler-locations.pinned-sources.json';
import {
  initializeUnitTypeHandlers,
  resetHandlerInitialization,
} from '../../../packages/engine/src/services/units/handlers/initializeHandlers';
import {
  getUnitTypeRegistry,
  resetUnitTypeRegistry,
} from '../../../packages/engine/src/services/units/UnitTypeRegistry';
import { UnitType } from '../../../packages/engine/src/types/unit/BattleMechInterfaces';
import supportPayload from '../../../packages/engine/src/utils/construction/vehicle/__tests__/supportPayload.pinned.json';
import blackHawk from '../../../public/data/units/battlemechs/3-succession-wars/advanced/Black Hawk A.json';
import {
  captureConstructionQuantities,
  QUANTITY_KEYS,
  type ILocalQuantities,
} from '../unit-construction-quantities';
import {
  defaultLocalSetting,
  OVERWEIGHT_GRID,
  type ISettingContext,
  toleranceFromProbe,
} from '../unit-construction-settings';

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
const fact = (value: unknown) => value as ILocalQuantities;
const near = (value: number | undefined, expected: number) =>
  expect(value).toBeCloseTo(expected, 9);
const fixture = <T extends { path: string }>(
  rows: readonly T[],
  name: string,
) => rows.find((row) => row.path.endsWith(name)) as T;
const blk = (row: { path: string; content: string }) =>
  captureConstructionQuantities(
    { path: row.path.replace('data/mekfiles/', '') },
    Buffer.from(row.content),
  );

beforeEach(async () => {
  resetHandlerInitialization();
  resetUnitTypeRegistry();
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

describe('BattleMech: the editor state and the same total the validator sums', () => {
  // Java: P1 meks/3050U/Black Hawk (Nova) A.mtf: design 50, exact 50,
  // armor 160, slots 78 (sha 9b990780…).
  const mech = (unit: unknown) =>
    captureConstructionQuantities(
      { path: 'meks/probe.mtf', unit },
      Buffer.from('mtf bytes are hash-checked only'),
    );
  test('reads design weight, armor points and slot capacity from existing owners', () => {
    const result = fact(mech(blackHawk));
    near(result.values.weightDesign, 50);
    near(result.values.armorPoints, 160);
    near(result.values.criticalSlots, 78);
    near(result.values.weightExact, 50);
  });
  test('reports the rounded total, retaining exact mass independently', () => {
    const result = fact(mech(blackHawk));
    expect(result.values.weightRounded).toBe(50);
    expect(result.gaps).not.toHaveProperty('weightRounded');
    const supplied = fact(
      captureConstructionQuantities(
        { path: 'meks/probe.mtf', unit: blackHawk },
        Buffer.alloc(0),
        { terms: {}, total: 49.75, roundedTotal: 50 },
      ),
    );
    expect(supplied.values).toMatchObject({
      weightExact: 49.75,
      weightRounded: 50,
    });
  });
  test('probes the real overweight rule: zero tolerance', () => {
    expect(fact(mech(blackHawk)).probes?.overweightTolerance).toBe(0);
  });
  test('reads the native mixed chassis and rules level independently of converted state', () => {
    const result = fact(
      captureConstructionQuantities(
        { path: 'meks/probe.mtf', unit: blackHawk },
        Buffer.from('TechBase:Mixed (Clan Chassis)\nRules Level:4\n'),
      ),
    );
    expect(result.probes).toMatchObject({
      ammoTechLevel: 8,
      overweightTolerance: 0,
    });
    const missing = fact(mech(blackHawk));
    expect(missing.probes?.ammoTechLevelGap).toContain('techbase');
    expect(missing.probes?.ammoTechLevel).toBeUndefined();
    expect(missing.values.weightRounded).toBe(50);
  });
  test('an absent converted unit is an explicit staged failure', () => {
    expect(mech(null)).toEqual({
      failure: expect.stringContaining('mtf-converted-unit'),
    });
  });
});

describe('Tank: handler fields and the native weight total', () => {
  // Java: P1 vehicles/2750 IS Land/Puma Assault Tank PAT-001.blk (sha bee08713…):
  // design 95, exact 95, armor 184, slots 150.
  const puma = fixture(vehicles.rows, 'Puma Assault Tank PAT-001.blk');
  test('maps what the handler exposes and names what it does not', () => {
    const result = fact(blk(puma));
    near(result.values.weightDesign, 95);
    near(result.values.armorPoints, 184);
    near(result.values.weightExact, 95);
    expect(result.values.criticalSlots).toBe(150);
    expect(result.gaps).not.toHaveProperty('criticalSlots');
    expect(result.values.weightRounded).toBe(95);
    expect(result.gaps).not.toHaveProperty('weightRounded');
    expect(result.probes?.overweightTolerance).toBe(0);
  });
  test('uses the original BLK technology even when the source mass fails independently', () => {
    expect(fact(blk(puma)).probes?.ammoTechLevel).toBe(0);
    const edited = puma.content.replace('IS Level 1', 'Clan Level 5');
    expect(fact(blk({ ...puma, content: edited })).probes?.ammoTechLevel).toBe(
      10,
    );
    expect(
      captureConstructionQuantities(puma, Buffer.from(edited), {
        failure: 'unresolved mass',
      }),
    ).toMatchObject({
      failure: expect.stringContaining('unresolved mass'),
      probes: { ammoTechLevel: 10 },
    });
  });
  test('uses the weights fact it is given, so one owner feeds both comparators', () => {
    const result = fact(
      captureConstructionQuantities(
        { path: puma.path.replace('data/mekfiles/', '') },
        Buffer.from(puma.content),
        { terms: {}, total: 77 },
      ),
    );
    near(result.values.weightExact, 77);
    expect(result.values).not.toHaveProperty('weightRounded');
    expect(result.gaps.weightRounded).toBeDefined();
  });
  test('an unavailable weights fact leaves weightExact missing with the reason', () => {
    const result = fact(
      captureConstructionQuantities(
        { path: puma.path.replace('data/mekfiles/', '') },
        Buffer.from(puma.content),
        { terms: {}, unavailable: 'because the weight owner said so' },
      ),
    );
    expect(result.values).not.toHaveProperty('weightExact');
    expect(result.gaps.weightExact).toBe('because the weight owner said so');
  });
  test('a staged weights failure is a failed quantity, not a gap', () => {
    const result = captureConstructionQuantities(
      { path: puma.path.replace('data/mekfiles/', '') },
      Buffer.from(puma.content),
      { failure: 'blk-weights: boom' },
    );
    expect(result).toEqual({
      failure: expect.stringContaining('blk-weights: boom'),
      probes: { ammoTechLevel: 0 },
    });
  });
  test('unparseable source bytes are a staged failure', () => {
    expect(
      captureConstructionQuantities(
        { path: 'vehicles/bad.blk' },
        Buffer.from('not a blk'),
      ),
    ).toEqual({ failure: expect.stringContaining('blk-') });
  });
});

describe('overweight probe isolation', () => {
  // TestTank.java:322, TestEntity.java:1083,1995-2003 at 48fcb2f64.
  // Existing overloaded designs must keep their real stock mass. Separate
  // copies exercise installed cargo with the reported total held constant.
  test.each([
    ['Puma Assault Tank PAT-001.blk', UnitType.VEHICLE, 95],
    ['Donar Assault Helicopter (Close Support).blk', UnitType.VTOL, 21],
  ] as const)(
    'varies actual installed mass on an overloaded %s',
    (name, type, design) => {
      const row = fixture(vehicles.rows, name);
      const content = row.content.replace(
        '<tonnage>',
        '<transporters>\ncargobay:5:0:1\n</transporters>\n<tonnage>',
      );
      initializeUnitTypeHandlers();
      const handler = getUnitTypeRegistry().getHandler(type);
      if (!handler) throw new Error('Missing combat vehicle handler');
      const observed = jest.spyOn(handler, 'validate');
      try {
        const measured = fact(blk({ ...row, content }));
        expect(measured.values).toMatchObject({
          weightDesign: design,
          weightExact: design + 5,
          weightRounded: design + 5,
        });
        expect(measured.probes?.overweightTolerance).toBe(0);
        const copies = observed.mock.calls.slice(-OVERWEIGHT_GRID.length);
        expect(copies).toHaveLength(OVERWEIGHT_GRID.length);
        copies.forEach(([copy], index) => {
          expect(copy.totalWeight).toBe(design);
          expect(handler.calculateWeight(copy)).toBeCloseTo(
            design + OVERWEIGHT_GRID[index],
            9,
          );
        });
      } finally {
        observed.mockRestore();
      }
    },
  );
  test('isolates the load even when removing all cargo would leave an overweight vehicle', () => {
    const row = fixture(vehicles.rows, 'Puma Assault Tank PAT-001.blk');
    const content = row.content.replace(
      '<Front Equipment>',
      '<Front Equipment>\nPPC',
    );
    const measured = fact(blk({ ...row, content }));
    expect(measured.values.weightDesign).toBe(95);
    expect(measured.values.weightExact).toBeGreaterThan(95);
    expect(measured.probes?.overweightTolerance).toBe(0);
  });

  // mm-data 50f7efef, vehicles/3025 IS Land/Air Car.blk. TestSupportVehicle.java:756-775
  // at 48fcb2f64 includes fuel and the full measured load even if totalWeight is edited.
  test('observes the actual support allowance on an already overloaded hull', () => {
    const airCar = fixture(supports.rows, 'Air Car.blk');
    const measured = fact(blk(airCar));
    expect(measured.values).toMatchObject({
      weightDesign: 40,
      weightExact: 42,
      weightRounded: 42,
    });
    expect(measured.probes?.overweightTolerance).toBe(0);
  });
  test.each([
    ['Salvage Bed.blk', 150, 154.5],
    ['Hi-Scout Drone (PathTrak).blk', 3, 3.075],
  ] as const)(
    'keeps the measured cargo and controls of %s',
    (name, design, rounded) => {
      const measured = fact(blk(fixture(supportPayload, name)));
      expect(measured.values).toMatchObject({
        weightDesign: design,
        weightRounded: rounded,
      });
      expect(measured.probes?.overweightTolerance).toBe(0);
    },
  );

  test.each([0.01, 0.24, 0.26])(
    'distinguishes %s t from its adjacent supported allowance',
    (limit) => {
      expect(toleranceFromProbe((delta) => delta <= limit)).toBe(limit);
    },
  );
  test('a later acceptance after a rejection is not a measured allowance', () => {
    expect(() => toleranceFromProbe((delta) => delta !== 0.1)).toThrow(
      /non-monotonic/,
    );
  });
});

describe('aerospace and capital verifier quantities', () => {
  // mm-data 50f7efef source fixtures. TestAero.java:1099-1119,
  // TestSmallCraft.java:837-855, TestAdvancedAerospace.java:982-1006,
  // TestEntity.java:993-1003, FixedWingSupport.java:157-200 at 48fcb2f64.
  test.each([
    ['fighters/TRO3075/Centurion CNT-1A.blk', 600, 30, 32, 96],
    [
      'smallcraft/XTRO/Primitives IV/Intrepid Assault Craft (2331).blk',
      500,
      150,
      171,
      237,
    ],
    ['dropships/TRO3067/Clan/Outpost (3070).blk', 500, 7000, 7000, 1420],
    ['jumpships/3057R/IS/Scout JumpShip (2712).blk', 700, 90000, 90000, 33],
    ['warship/3057/IS/Impavido Destroyer (3058).blk', 700, 490000, 490000, 318],
    [
      'spacestation/TRO 3057R/Alliance Space Station (2713).blk',
      700,
      100000,
      100000,
      80,
    ],
    ['convfighter/3039u/Boomerang Spotter Plane.blk', 600, 4.999, 4.999, 0],
  ] as const)(
    '%s',
    (name, criticalSlots, weightDesign, weightRounded, armorPoints) => {
      const result = fact(blk(fixture(aeroCapital.rows, name)));
      expect(result.values).toEqual({
        weightDesign,
        weightRounded,
        weightExact: expect.closeTo(weightRounded, 9),
        armorPoints,
        criticalSlots,
      });
      expect(result.gaps).toEqual({});
    },
  );
});

describe('ProtoMech: verifier quantities are per unit', () => {
  // MegaMek 48fcb2f64, TestProtoMek.java:135-177, ProtoMek.java:334-342,
  // TestEntity.java:2080-2086. Exercise a Main Gun, a quad and an overweight unit.
  test.each([
    ['Centaur 2.blk', 5, 5, 21],
    ['Procyon (Quad).blk', 6, 6, 30],
    ['Svartalfa 3.blk', 14, 14.1, 39],
  ] as const)('%s', (path, design, total, points) => {
    const result = fact(blk(fixture(protos, path)));
    expect(result.values).toEqual({
      weightDesign: design,
      weightExact: expect.closeTo(total, 9),
      weightRounded: total,
      armorPoints: points,
      criticalSlots: 13,
    });
    expect(result.gaps).toEqual({});
    // MegaMek 48fcb2f64, TestProtoMek.java:253, TestEntity.java:1064,1083
    // and UnitVerifierOptions.xml:81-86. Probe the native per-unit check
    // independently of whether this particular source is already overweight.
    expect(result.probes?.overweightTolerance).toBe(0);
    const ctx = {
      family: 'protomeks',
      verifierClass: 'TestProtoMek',
      javaOptions: {},
      probes: [result.probes],
    };
    expect(defaultLocalSetting('getMaxOverweight', ctx)).toMatchObject({
      value: 0,
      owner: expect.stringContaining('protomech/validation.ts'),
    });
    expect(defaultLocalSetting('showOverweightedEntity', ctx)).toMatchObject({
      value: true,
    });
  });

  test('keeps exact and rounded outputs distinct and reuses the supplied capture', () => {
    const row = fixture(protos, 'Centaur 2.blk');
    const result = fact(
      captureConstructionQuantities(row, Buffer.from(row.content), {
        terms: {},
        total: 5.0004,
        roundedTotal: 5,
      }),
    );
    expect(result.values.weightExact).toBe(5.0004);
    expect(result.values.weightRounded).toBe(5);
  });

  test('an incomplete mass leaves independent quantities intact', () => {
    const row = fixture(protos, 'Centaur 2.blk');
    const result = fact(
      blk({
        ...row,
        content: row.content.replace(
          'CLHeavySmallLaser',
          'UnresolvedEquipment',
        ),
      }),
    );
    expect(result.values).toEqual({
      weightDesign: 5,
      armorPoints: 21,
      criticalSlots: 13,
    });
    expect(result.gaps.weightExact).toContain('UnresolvedEquipment');
    expect(result.gaps.weightRounded).toEqual(result.gaps.weightExact);
  });
});

describe('personnel native construction measurements', () => {
  const squad = fixture(personnel.rows, 'Achileus BA (Sqd 4) [David].blk');
  const platoon = fixture(
    personnel.rows,
    'Clan Anti-Infantry Clan Jade Falcon Police.blk',
  );
  // Pinned mm-data 50f7efef. TestBattleArmor.java:1170-1313 and
  // TestInfantry.java:538-553,565-674 (MegaMek 48fcb2f64).
  test.each([
    [squad, 2.56, 3, 24, 28],
    [platoon, 20, 20, 0, 40],
  ] as const)(
    'captures all five facts for fixture %#',
    (row, exact, design, armor, slots) => {
      const result = fact(blk(row));
      expect(Object.keys(result.values).sort()).toEqual(
        [...QUANTITY_KEYS].sort(),
      );
      near(result.values.weightExact, exact);
      near(result.values.weightRounded, exact);
      near(result.values.weightDesign, design);
      near(result.values.armorPoints, armor);
      near(result.values.criticalSlots, slots);
      expect(result.gaps).toEqual({});
    },
  );

  test('probes Battle Armor squad weight without treating an infantry transport mass as a cap', () => {
    const observed = fact(blk(squad)).probes;
    expect(observed?.overweightTolerance).toBe(0.25);
    const ctx = {
      family: 'battlearmor',
      verifierClass: 'TestBattleArmor',
      javaOptions: {},
      probes: [observed],
    };
    expect(defaultLocalSetting('getMaxOverweight', ctx)).toMatchObject({
      value: 0.25,
      owner: expect.stringContaining('nativeConstructionMass.ts'),
    });
    expect(defaultLocalSetting('showOverweightedEntity', ctx)).toMatchObject({
      value: true,
    });
    expect(fact(blk(platoon)).probes?.overweightTolerance).toBeUndefined();
  });

  test('a bad squad mount cannot hide known suit capacity, armor or design weight', () => {
    const result = fact(
      blk({
        ...squad,
        content: squad.content.replace(
          'BADavidLightGaussRifle:RA',
          'UnresolvedEquipment:RA',
        ),
      }),
    );
    expect(result.values).toEqual({
      weightDesign: 3,
      armorPoints: 24,
      criticalSlots: 28,
    });
    expect(result.probes?.overweightTolerance).toBeUndefined();
    expect(result.gaps.weightExact).toContain('UnresolvedEquipment:RA');
    expect(result.gaps.weightRounded).toEqual(result.gaps.weightExact);
  });

  test('a missing field mount prevents both infantry totals but preserves original armor and slots', () => {
    const content =
      platoon.content +
      '\n<Field Guns Equipment>\nUnknownFieldItem\n</Field Guns Equipment>\n';
    const result = fact(blk({ ...platoon, content }));
    expect(result.values).toEqual({ armorPoints: 0, criticalSlots: 40 });
    for (const key of ['weightDesign', 'weightExact', 'weightRounded'] as const)
      expect(result.gaps[key]).toContain('UnknownFieldItem');
  });

  test('does not derive a second, conflicting total from source when weight facts are supplied', () => {
    const result = fact(
      captureConstructionQuantities(
        { path: squad.path },
        Buffer.from(squad.content),
        {
          terms: {},
          total: 2.01,
          roundedTotal: 2.02,
          personnel: { weightDesign: 2.03, armorPoints: 1 },
        },
      ),
    );
    expect(result.values).toEqual({
      weightExact: 2.01,
      weightRounded: 2.02,
      weightDesign: 2.03,
      armorPoints: 1,
      criticalSlots: 28,
    });
  });
});

describe('default local settings: sentinel probes of the existing owners', () => {
  const ctx = (
    verifierClass: string,
    family: string,
    probes: ISettingContext['probes'] = [{ overweightTolerance: 0 }],
  ): ISettingContext => ({
    family,
    verifierClass,
    javaOptions: {},
    probes,
  });
  test.each([
    ['getWeightCeilingStructure', 'TestMek', 'battlemechs'],
    ['getWeightCeilingStructure', 'TestTank', 'vehicles'],
    ['getWeightCeilingArmor', 'TestAero', 'aerospace'],
    ['getWeightCeilingPowerAmp', 'TestMek', 'battlemechs'],
    ['getWeightCeilingArmor', 'TestMek', 'battlemechs'],
    ['getWeightCeilingArmor', 'TestTank', 'vehicles'],
    ['getWeightCeilingControls', 'TestTank', 'vehicles'],
    ['getWeightCeilingLifting', 'TestTank', 'vehicles'],
    ['getWeightCeilingTurret', 'TestTank', 'vehicles'],
    ['getWeightCeilingPowerAmp', 'TestTank', 'vehicles'],
  ])('%s for %s observes the half-ton step', (name, cls, family) => {
    expect(defaultLocalSetting(name, ctx(cls, family))).toMatchObject({
      value: 'HALF_TON',
    });
  });
  test('the gyro owner only emits multiples of 0.5 t, so its step is not observable', () => {
    expect(
      defaultLocalSetting(
        'getWeightCeilingGyro',
        ctx('TestMek', 'battlemechs'),
      ),
    ).toMatchObject({
      gap: expect.stringMatching(/not observable|unobservable/),
    });
  });
  test('an unsupported specialty or unknown verifier stays unproved', () => {
    expect(
      defaultLocalSetting(
        'getWeightCeilingPowerAmp',
        ctx('Unknown', 'unknown'),
      ),
    ).toHaveProperty('gap');
  });
  test.each([
    ['TestMek', 'battlemechs'],
    ['TestProtoMek', 'protomeks'],
    ['TestTank', 'vehicles'],
    ['TestSupportVehicle', 'vehicles'],
    ['TestSupportVehicle', 'aerospace'],
    ['TestAero', 'aerospace'],
    ['TestBattleArmor', 'battlearmor'],
  ])(
    '%s in %s measures real year boundaries and ignores supplied reference values',
    (cls, family) => {
      const context = {
        ...ctx(cls, family),
        javaOptions: {
          showIncorrectIntroYear: false,
          getIntroYearMargin: 100,
          gameYear: 3177,
        },
      };
      for (const [key, value] of Object.entries({
        showIncorrectIntroYear: true,
        getIntroYearMargin: 5,
        gameYear: -1,
      })) {
        expect(defaultLocalSetting(key, context)).toEqual({
          value,
          owner: expect.stringMatching(/(?:.ts|Handler|validate)/),
        });
      }
    },
  );
  test('a missing catalog cannot prove a year rule through a copied constant', () => {
    resetEquipmentLookupService();
    resetEquipmentRegistry();
    resetEquipmentLoader();
    for (const key of [
      'showIncorrectIntroYear',
      'getIntroYearMargin',
      'gameYear',
    ]) {
      expect(
        defaultLocalSetting(key, ctx('TestAero', 'aerospace')),
      ).toMatchObject({
        gap: expect.stringMatching(/catalog|lookup|registry/i),
      });
    }
  });
  test('the overweight tolerance comes from the probes of the rows in the cell', () => {
    expect(
      defaultLocalSetting(
        'getMaxOverweight',
        ctx('TestSupportVehicle', 'vehicles', [
          { overweightTolerance: 0 },
          { ammoTechLevel: 0 },
        ]),
      ),
    ).toMatchObject({ gap: expect.stringContaining('missing') });
    expect(
      defaultLocalSetting('getMaxOverweight', ctx('TestAero', 'aerospace')),
    ).toMatchObject({ value: 0 });
    expect(
      defaultLocalSetting(
        'getMaxOverweight',
        ctx('TestBattleArmor', 'battlearmor', [
          { overweightTolerance: 'no-check' },
        ]),
      ),
    ).toMatchObject({
      gap: expect.stringContaining('no overweight check ran'),
    });
    expect(
      defaultLocalSetting(
        'getMaxOverweight',
        ctx('TestMek', 'battlemechs', [
          { overweightTolerance: 0 },
          { overweightTolerance: 0.25 },
        ]),
      ),
    ).toMatchObject({ gap: expect.stringContaining('differ between rows') });
  });
});
