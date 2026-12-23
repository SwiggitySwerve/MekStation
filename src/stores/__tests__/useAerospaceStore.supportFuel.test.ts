/**
 * MegaMek 48fcb2f64 FixedWingSupport.java:157-196, Aero.java:1056-1059,
 * BLKFixedWingSupportFile.java:89-93. MegaMekLab 62bf19360
 * SVStructureTab.java:400-417,477-574,866-923. Source designs from mm-data 50f7efef.
 */
import { exportAerospaceUnit } from '@/services/conversion/BlkExportAerospace';
import { BlkParserService } from '@/services/conversion/BlkParserService';
import fixtures from '@/services/units/handlers/__tests__/fixtures/fixed-wing-support.json';
import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import { mapAerospaceDefinitionToState } from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';
import { createAerospaceStore } from '@/stores/useAerospaceStore';
import { EngineType } from '@/types/construction/EngineType';
import { UnitContract } from '@/types/contracts';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment';
import { Era } from '@/types/temporal/Era';
import {
  AerospaceEngineType,
  AerospaceSubType,
} from '@/types/unit/AerospaceInterfaces';
import {
  createDefaultAerospaceState,
  type AerospaceState,
} from '@/unit-editor/aerospaceState';
import { validateFixedWingSupportEditorFuel } from '@/utils/construction/aerospace/fixedWingSupportFuel';
import { computeFixedWingSupportWeight } from '@/utils/construction/aerospace/fixedWingSupportWeight';
import { serializeCustomAerospaceState } from '@/utils/serialization/CustomUnitSerializer';

const rows = [...fixtures.rows, ...fixtures.legacyRows];
const identity = {
  id: '47d68874-4c00-4fa6-b201-ccdc4fa39b3a',
  chassis: 'Mustang',
  variant: 'Test',
  era: Era.DARK_AGE,
};

function native(name: string) {
  const row = rows.find(({ path }) => path.endsWith('/' + name + '.blk'));
  if (!row) throw new Error(name);
  return row.content;
}

async function imported(content: string) {
  const result = await importBLKDefinition(content);
  if (!result.success)
    throw new Error(
      result.error.message + ' ' + result.error.validationErrors?.join(' '),
    );
  const unit = result.data.definition;
  if (!isDefinitionForFamily('aerospace', unit))
    throw new Error('Expected aerospace');
  return unit;
}

function support(overrides: Partial<AerospaceState> = {}) {
  return createAerospaceStore({
    ...createDefaultAerospaceState({
      name: 'Mustang',
      tonnage: 80,
      isFixedWingSupport: true,
      isConventional: true,
      techBase: TechBase.INNER_SPHERE,
    }),
    engineTechRating: 3,
    structuralTechRating: 3,
    armorTechRating: 3,
    usesBarArmor: true,
    barRating: 6,
    fuelPoints: 320,
    fuelTons: 8,
    ...overrides,
  });
}

const prop = {
  id: 'PropChassisMod',
  name: 'Prop',
  category: EquipmentCategory.ELECTRONICS,
  techBase: TechBase.INNER_SPHERE,
  rulesLevel: RulesLevel.STANDARD,
  weight: 0,
  criticalSlots: 0,
  costCBills: 0,
  battleValue: 0,
  heat: 0,
  introductionYear: 2500,
};

afterEach(() => localStorage.clear());

it.each([
  ['Boomerang Spotter Plane', 273, 3.276],
  ['Mustang Fighter', 320, 6.5],
  ['Zugvogel Omni Support Aircraft Prime', 369, 8.5],
  ['Comet Airliner ACL-800', 750, 21],
  ['King Karnov Transport KC-6', 190, 4],
  ['Torrent Heavy Bomber', 371, 13],
] as const)(
  'preserves the native quantity and charge for %s',
  async (name, points, tons) => {
    const state = mapAerospaceDefinitionToState(await imported(native(name)));
    const expected = { fuelPoints: points, fuelTons: tons };
    expect(state).toMatchObject(expected);
    expect(createAerospaceStore(state).getState()).toMatchObject(expected);
  },
);

it('matches native fuel and installed armor charges after mapping every pinned BLK', async () => {
  expect(rows).toHaveLength(33);
  const parser = new BlkParserService();
  for (const { path, content } of rows) {
    const parsed = parser.parse(content);
    if (!parsed.success || !parsed.data.document) throw new Error(path);
    const mass = computeFixedWingSupportWeight(parsed.data.document);
    const unit = await imported(content);
    const current = createAerospaceStore(
      mapAerospaceDefinitionToState(unit),
    ).getState();
    if (!mass.available) throw new Error('Missing native mass for ' + path);
    expect({
      path,
      points: current.fuelPoints,
      tons: current.fuelTons,
      armor: current.armorTonnage,
    }).toEqual({
      path,
      points: parsed.data.document.fuel,
      tons: mass.terms.getFuelTonnage,
      armor: mass.terms.getWeightArmor,
    });
  }
});

it('preserves points as engine type, tech, size and propeller change, zeroing only exempt combinations', () => {
  const store = support({ tonnage: 180, fuelPoints: 750, fuelTons: 18.75 });
  const actions = store.getState();
  const check = (fuelPoints: number, fuelTons: number | undefined) =>
    expect(store.getState()).toMatchObject({ fuelPoints, fuelTons });
  actions.setEngineType(EngineType.STANDARD);
  check(750, 21);
  actions.setAerospaceEngineType(AerospaceEngineType.ICE);
  check(750, 21);
  actions.setTonnage(100);
  check(750, 15);
  actions.setSupportRating('engineTechRating', 4);
  check(750, 13.5);
  actions.setFuelPoints(190);
  check(190, 3.5);
  actions.addEquipment(prop);
  check(190, 3);
  actions.removeEquipment(store.getState().equipment[0].id);
  check(190, 3.5);
  actions.addEquipment(prop);
  actions.clearAllEquipment();
  check(190, 3.5);
  actions.setSupportRating('engineTechRating', undefined);
  check(190, undefined);
  actions.addEquipment(prop);
  actions.setAerospaceEngineType(AerospaceEngineType.FUSION);
  check(0, 0);
  actions.setFuelPoints(55);
  actions.setFuelTons(1);
  check(0, 0);
  actions.clearAllEquipment();
  actions.setFuelPoints(190);
  check(190, undefined);
  actions.setSupportRating('engineTechRating', 3);
  check(190, 4);
  actions.addEquipment(prop);
  check(0, 0);
});

it('inverts only an explicit new mass after the native nearest-step edit', () => {
  const store = support();
  const { setFuelTons, setFuelPoints, setTonnage, addEquipment } =
    store.getState();
  setFuelTons(6.5);
  expect(store.getState()).toMatchObject({ fuelPoints: 320, fuelTons: 6.5 });
  setFuelTons(1.25);
  expect(store.getState()).toMatchObject({ fuelPoints: 75, fuelTons: 1.5 });
  setFuelTons(1.249);
  expect(store.getState()).toMatchObject({ fuelPoints: 50, fuelTons: 1 });
  setTonnage(4.999);
  addEquipment(prop);
  setFuelTons(3.276);
  expect(store.getState()).toMatchObject({ fuelPoints: 273, fuelTons: 3.276 });
  setFuelPoints(272);
  expect(store.getState()).toMatchObject({ fuelPoints: 272, fuelTons: 3.264 });
  setTonnage(5);
  expect(store.getState()).toMatchObject({ fuelPoints: 272, fuelTons: 4.5 });
  setFuelTons(0);
  expect(store.getState()).toMatchObject({ fuelPoints: 0, fuelTons: 0 });
});

it('omits unknown mass, allows points and refuses to infer from a missing rating', () => {
  const store = support({ engineTechRating: undefined });
  const actions = store.getState();
  expect(actions.fuelTons).toBeUndefined();
  actions.setFuelPoints(310);
  actions.setFuelTons(2);
  expect(store.getState()).toMatchObject({
    fuelPoints: 310,
    fuelTons: undefined,
  });
  const saved = serializeCustomAerospaceState(store.getState(), identity);
  const decoded = UnitContract.parse(JSON.parse(JSON.stringify(saved)));
  if (!isDefinitionForFamily('aerospace', decoded))
    throw new Error('Expected aerospace');
  const state = mapAerospaceDefinitionToState(decoded);
  expect(state).toMatchObject({ fuelPoints: 310, fuelTons: undefined });
  const reopened = createAerospaceStore(state);
  reopened.getState().setSupportRating('engineTechRating', 3);
  expect(reopened.getState()).toMatchObject({ fuelPoints: 310, fuelTons: 6.5 });
});

it.each([undefined, false])(
  'keeps native support identity even if an older editor flag is %p',
  (flag) => {
    const saved = serializeCustomAerospaceState(support().getState(), identity);
    const decoded = UnitContract.parse({
      ...saved,
      aerospaceEditor: {
        ...saved.aerospaceEditor,
        fuelTons: 77,
        isFixedWingSupport: flag,
      },
    });
    if (!isDefinitionForFamily('aerospace', decoded))
      throw new Error('Expected aerospace');
    const current = createAerospaceStore(
      mapAerospaceDefinitionToState(decoded),
    ).getState();
    expect(current).toMatchObject({
      isFixedWingSupport: true,
      fuelPoints: 320,
      fuelTons: 6.5,
    });
  },
);

it('preserves distinct point counts within one half ton through save, stale extensions and native export', async () => {
  const store = support({
    tonnage: 200,
    engineTechRating: 4,
    engineType: EngineType.STANDARD,
    aerospaceEngineType: AerospaceEngineType.FUSION,
  });
  for (const fuelPoints of [348, 350, 360, 369]) {
    store.getState().setFuelPoints(fuelPoints);
    const current = store.getState();
    expect(current.fuelTons).toBe(8.5);
    const saved = serializeCustomAerospaceState(current, identity);
    expect(saved.fuel).toBe(fuelPoints);
    const decoded = UnitContract.parse({
      ...saved,
      aerospaceEditor: { ...saved.aerospaceEditor, fuelTons: 77 },
    });
    if (!isDefinitionForFamily('aerospace', decoded))
      throw new Error('Expected aerospace');
    const mapped = mapAerospaceDefinitionToState(decoded);
    expect(mapped).toMatchObject({ fuelPoints, fuelTons: 8.5 });
    const exported = exportAerospaceUnit(mapped);
    expect(exported.errors).toEqual([]);
    expect((await imported(exported.content!)).fuel).toBe(fuelPoints);
  }
});

it.each([-1, 1.5, NaN, Infinity, 2147483648])(
  'rejects invalid %p points without destroying the prior quantity',
  (value) => {
    const store = support();
    store.getState().setFuelPoints(value);
    expect(store.getState().fuelPoints).toBe(320);
    const invalid = { ...store.getState(), fuelPoints: value };
    expect(
      validateFixedWingSupportEditorFuel({ fuelPoints: value }),
    ).toHaveLength(1);
    expect(exportAerospaceUnit(invalid).errors.join(' ')).toMatch(
      /fuel points/i,
    );
    expect(() => serializeCustomAerospaceState(invalid, identity)).toThrow(
      /fuel/i,
    );
  },
);

it('preserves a comma-separated BLK integer at the public import boundary', async () => {
  const contents = native('Mustang Fighter').replace(
    /<fuel>\s*320\s*<\/fuel>/i,
    '<fuel>\n1,200\n</fuel>',
  );
  expect((await imported(contents)).fuel).toBe(1200);
});

it('leaves the support editor with a fighter-rate point count and keeps non-support fuel editing intact', () => {
  const store = support();
  store.getState().setAerospaceSubType(AerospaceSubType.AEROSPACE_FIGHTER);
  expect(store.getState()).toMatchObject({ fuelTons: 6.5, fuelPoints: 260 });
  store.getState().setAerospaceEngineType(AerospaceEngineType.FUSION);
  expect(store.getState()).toMatchObject({ fuelTons: 6.5, fuelPoints: 520 });
  store.getState().setFuelTons(2.5);
  expect(store.getState()).toMatchObject({ fuelTons: 2.5, fuelPoints: 200 });
});
