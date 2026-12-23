/**
 * MegaMekLab 62bf19360382 SVArmorTab.java:132-174,286-355 and
 * MegaMek 48fcb2f64 TestSupportVehicle.java:585-639, BLKFile.java:484-532.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { mapAerospaceDefinitionToState } from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { resolveBarMaterialRating } from '@/types/construction/SupportArmorCodes';
import { AerospaceLocation as Arc } from '@/types/construction/UnitLocation';
import { UnitContract } from '@/types/contracts';
import { TechBase } from '@/types/enums/TechBase';
import { Era } from '@/types/temporal/Era';
import {
  createDefaultAerospaceState,
  type AerospaceState,
  getTotalAerospaceArmor,
} from '@/unit-editor/aerospaceState';
import { serializeCustomAerospaceState } from '@/utils/serialization/CustomUnitSerializer';

import { createAerospaceStore } from '../useAerospaceStore';

function allocated(nose: number, wing: number, aft: number) {
  return {
    [Arc.NOSE]: nose,
    [Arc.RIGHT_WING]: wing,
    [Arc.LEFT_WING]: wing,
    [Arc.AFT]: aft,
  };
}

function makeState(overrides: Partial<AerospaceState> = {}) {
  return {
    ...createDefaultAerospaceState({
      name: 'Support aircraft',
      tonnage: 80,
      techBase: TechBase.INNER_SPHERE,
      isConventional: true,
      isFixedWingSupport: true,
    }),
    usesBarArmor: true,
    barRating: 10,
    armorTechRating: 3,
    structuralTechRating: 2,
    engineTechRating: 4,
    armorTonnage: 5.5,
    armorAllocation: allocated(8, 7, 6),
    isModified: false,
    ...overrides,
  };
}

function mapDefinition(source: unknown) {
  const definition = UnitContract.parse(source);
  if (!isDefinitionForFamily('aerospace', definition))
    throw new Error('Expected aerospace');
  return mapAerospaceDefinitionToState(definition);
}

afterEach(() => localStorage.clear());

it.each([
  [4.999, 2, 3, 0.104, 3, 2, 1],
  [35, 2, 3, 1, 14, 9, 7],
  [80, 10, 3, 5.5, 26, 21, 16],
  [100, 10, 3, 6.5, 33, 25, 20],
  [200, 10, 4, 11.5, 62, 51, 40],
] as const)(
  'uses support point weight, cap and nose remainder at %p t',
  (tonnage, barRating, armorTechRating, armorTonnage, nose, wing, aft) => {
    const store = createAerospaceStore(
      makeState({ tonnage, barRating, armorTechRating, armorTonnage }),
    );
    store.getState().autoAllocateArmor();
    expect(store.getState().armorAllocation).toEqual(
      allocated(nose, wing, aft),
    );
  },
);

it('charges the support non-BAR price per point even at zero protection', () => {
  const store = createAerospaceStore(
    makeState({
      usesBarArmor: false,
      barRating: undefined,
      tonnage: 50,
      armorTonnage: 3,
    }),
  );
  store.getState().autoAllocateArmor();
  expect(getTotalAerospaceArmor(store.getState().armorAllocation)).toBe(47);
});

it.each([
  { armorTechRating: undefined },
  { armorTechRating: 1, barRating: 10 },
  { barMaterialRating: 11 },
  {
    armorType: ArmorTypeEnum.PATCHWORK,
    armorTypeByArc: { NOSE: 0, LEFT_WING: 0, RIGHT_WING: 1, AFT: 0 },
  },
])(
  'does not erase existing arcs or dirty an unavailable budget %p',
  (overrides) => {
    const store = createAerospaceStore(makeState(overrides));
    const before = store.getState();
    before.autoAllocateArmor();
    expect(store.getState()).toBe(before);
  },
);

it('refuses non-finite armor edits and invalid point counts without replacing allocated values', () => {
  const store = createAerospaceStore(makeState());
  const before = store.getState();
  before.setArmorTonnage(NaN);
  before.setArmorTonnage(Infinity);
  before.setArcArmor(Arc.AFT, NaN);
  before.setArcArmor(Arc.RIGHT_WING, 3.5);
  expect(store.getState()).toBe(before);
});

it.each([
  ['barRating', 10],
  ['barMaterialRating', 10],
  ['barMaterialRating', undefined],
  ['barRating', NaN],
  ['barRating', 1],
  ['barRating', 11],
  ['barMaterialRating', 7.5],
  ['barMaterialRating', 11],
  ['armorTechRating', 3],
  ['engineTechRating', 4],
  ['structuralTechRating', 2],
  ['armorTechRating', Infinity],
  ['engineTechRating', -1],
  ['structuralTechRating', 6],
] as const)(
  'ignores invalid or redundant %s edits (%p) without dirtying a design',
  (field, value) => {
    const store = createAerospaceStore(makeState());
    const before = store.getState();
    before.setSupportRating(field, value);
    expect(store.getState()).toBe(before);
  },
);

it('never adds support-only ratings to an ordinary fighter', () => {
  const store = createAerospaceStore(
    createDefaultAerospaceState({
      name: 'Fighter',
      tonnage: 60,
      techBase: TechBase.INNER_SPHERE,
    }),
  );
  const before = store.getState();
  before.setSupportRating('barRating', 6);
  before.setSupportRating('barMaterialRating', 5);
  before.setSupportRating('armorTechRating', 4);
  before.setSupportRating('engineTechRating', 3);
  expect(store.getState()).toBe(before);
});

it('retains the installed material when protection clears and saves a single rating once it matches', () => {
  const store = createAerospaceStore(makeState({ usesBarArmor: undefined }));
  store.getState().setSupportRating('barRating', undefined);
  expect(store.getState()).toMatchObject({
    barRating: undefined,
    barMaterialRating: 10,
  });
  store.getState().setSupportRating('barRating', 10);
  expect(resolveBarMaterialRating(store.getState())).toBe(10);
  expect(store.getState().barMaterialRating).toBeUndefined();
  const saved = serializeCustomAerospaceState(store.getState(), {
    id: 'armor-probe',
    chassis: 'Support',
    variant: 'Test',
    era: Era.DARK_AGE,
  });
  expect(saved.armor).toMatchObject({ type: 'BAR', barRating: 10 });
  expect(saved.armor).not.toHaveProperty('barMaterialRating');
  expect(
    resolveBarMaterialRating(mapDefinition(JSON.parse(JSON.stringify(saved)))),
  ).toBe(10);
});

it('choosing patchwork preserves protection and leaves no uniform BAR material', () => {
  const store = createAerospaceStore(
    makeState({ barRating: 5, barMaterialRating: 8 }),
  );
  store.getState().setArmorType(ArmorTypeEnum.PATCHWORK);
  expect(store.getState()).toMatchObject({
    barRating: 5,
    usesBarArmor: false,
    barMaterialRating: undefined,
  });
  const before = store.getState();
  before.setArmorType(ArmorTypeEnum.PATCHWORK);
  expect(store.getState()).toBe(before);
});

it('retains installed BAR material across a protection edit and save/reopen', () => {
  const store = createAerospaceStore(makeState());
  store.getState().setSupportRating('barRating', 6);
  expect(store.getState()).toMatchObject({
    barRating: 6,
    barMaterialRating: 10,
  });
  store.getState().autoAllocateArmor();
  expect(store.getState().armorAllocation).toEqual(allocated(26, 21, 16));
  const saved = serializeCustomAerospaceState(store.getState(), {
    id: 'armor-probe',
    chassis: 'Support',
    variant: 'Test',
    era: Era.DARK_AGE,
  });
  expect(saved.armor).toMatchObject({
    type: 'BAR',
    barRating: 6,
    barMaterialRating: 10,
  });
  const reopened = mapDefinition(JSON.parse(JSON.stringify(saved)));
  expect(reopened).toMatchObject({
    armorTonnage: 5.5,
    barRating: 6,
    barMaterialRating: 10,
  });
});

it('does not infer BAR on explicit non-BAR armor or override a bad installed material', () => {
  for (const fields of [{ usesBarArmor: false }, { barMaterialRating: 11 }]) {
    const store = createAerospaceStore(makeState(fields));
    store.getState().setSupportRating('barRating', 7);
    expect(store.getState().barMaterialRating).toBe(
      'barMaterialRating' in fields ? fields.barMaterialRating : undefined,
    );
    expect(store.getState()).toMatchObject(fields);
  }
});

it('choosing a uniform BAR material leaves no obsolete patchwork codes', () => {
  const store = createAerospaceStore(
    makeState({
      usesBarArmor: false,
      armorType: ArmorTypeEnum.PATCHWORK,
      armorTypeByArc: { NOSE: 0, LEFT_WING: 0, RIGHT_WING: 1, AFT: 0 },
    }),
  );
  store.getState().setSupportRating('barMaterialRating', 7);
  expect(store.getState()).toMatchObject({
    armorType: ArmorTypeEnum.STANDARD,
    usesBarArmor: true,
    barRating: 10,
    barMaterialRating: 7,
  });
  expect(store.getState().armorTypeByArc).toBeUndefined();
});

it.each([
  ['King Karnov Transport KC-6', 3, 6, 133],
  ['Jetta Coruna 4X', 3, 1, 39],
  ['Zugvogel Omni Support Aircraft Prime', 4, 11.5, 204],
] as const)(
  'uses the stock armor rating for %s and withholds the budget when ratings are absent',
  (name, rating, budget, points) => {
    const source = JSON.parse(
      readFileSync(
        path.join(process.cwd(), 'public/data/units/aerospace', name + '.json'),
        'utf8',
      ),
    );
    expect(mapDefinition(source)).toMatchObject({
      armorTechRating: rating,
      armorTonnage: budget,
    });
    const mapped = mapDefinition({
      ...source,
      armorTechRating: undefined,
      engineTechRating: undefined,
      structuralTechRating: undefined,
    });
    expect(mapped.armorTechRating).toBeUndefined();
    expect(mapped.armorTonnage).toBe(0);
    const store = createAerospaceStore(mapped);
    const before = store.getState();
    before.autoAllocateArmor();
    expect(store.getState()).toBe(before);
    before.setSupportRating('armorTechRating', rating);
    expect(store.getState().armorTonnage).toBe(budget);
    expect(store.getState().armorAllocation).toEqual(before.armorAllocation);
    store.getState().autoAllocateArmor();
    expect(getTotalAerospaceArmor(store.getState().armorAllocation)).toBe(
      points,
    );
  },
);

it('keeps an explicit budget through pricing changes and distinguishes a zero budget from missing pricing', () => {
  const store = createAerospaceStore(
    makeState({ armorTechRating: undefined, armorTonnage: 2.5 }),
  );
  store.getState().setSupportRating('armorTechRating', 3);
  expect(store.getState().armorTonnage).toBe(2.5);
  store.getState().setArmorTonnage(0);
  store.getState().setSupportRating('armorTechRating', 4);
  expect(store.getState().armorTonnage).toBe(0);
  store.getState().autoAllocateArmor();
  expect(store.getState().armorAllocation).toEqual(allocated(0, 0, 0));
});
