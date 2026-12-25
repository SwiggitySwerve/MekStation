/**
 * Building a FrankenMek in the BattleMech editor: who may be one, the donor
 * tonnage rules, and the weight, armor limits and save that follow.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { BattleMechFrankenMek } from '@/services/validation/rules/battlemech/BattleMechFrankenMek';
import { getUnitEditHistory } from '@/stores/unit/unitEditHistory';
import { createUnitStore } from '@/stores/unit/useUnitStore';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { InternalStructureType } from '@/types/construction/InternalStructureType';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { Era } from '@/types/temporal/Era';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import {
  createDefaultUnitState,
  type UnitState,
} from '@/unit-editor/unitState';
import { getEditorMechWeight } from '@/utils/construction/editorMechWeight';
import { frankenMekRefusal } from '@/utils/construction/frankenMek';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';
import { projectMechValidation } from '@/utils/validation/mechValidationProjection';

const experimental = (
  configuration = MechConfiguration.BIPED,
  tonnage = 50,
): UnitState => ({
  ...createDefaultUnitState({
    name: 'Built',
    tonnage,
    techBase: TechBase.INNER_SPHERE,
  }),
  configuration,
  rulesLevel: RulesLevel.EXPERIMENTAL,
});
const structureWeight = (state: UnitState): number =>
  getEditorMechWeight(state.tonnage, state, 0, state.configuration).weights
    .structureWeight;
const reopen = (state: UnitState): UnitState =>
  new UnitLoaderService().mapToUnitState(
    parseUnit(
      JSON.parse(
        JSON.stringify(
          serializeCustomUnitState(state, {
            id: state.id,
            chassis: 'Built',
            variant: 'X',
            era: Era.DARK_AGE,
          }),
        ),
      ),
    ),
    false,
  );

describe('who may be a FrankenMek', () => {
  it('asks for the Experimental or Unofficial level and no OmniMek', () => {
    const allowed = { isOmni: false, unofficial: false };
    for (const rulesLevel of [
      RulesLevel.INTRODUCTORY,
      RulesLevel.STANDARD,
      RulesLevel.ADVANCED,
    ])
      expect(frankenMekRefusal({ ...allowed, rulesLevel })).toMatch(
        /Experimental rules level/,
      );
    expect(
      frankenMekRefusal({ ...allowed, rulesLevel: RulesLevel.EXPERIMENTAL }),
    ).toBeUndefined();
    expect(
      frankenMekRefusal({
        isOmni: false,
        unofficial: true,
        rulesLevel: RulesLevel.STANDARD,
      }),
    ).toBeUndefined();
    expect(
      frankenMekRefusal({
        isOmni: true,
        unofficial: false,
        rulesLevel: RulesLevel.EXPERIMENTAL,
      }),
    ).toMatch(/OmniMek/);
  });

  it('leaves a Standard design and an OmniMek unchanged when asked', () => {
    for (const patch of [
      { rulesLevel: RulesLevel.STANDARD },
      { isOmni: true },
    ]) {
      const store = createUnitStore({ ...experimental(), ...patch });
      store.getState().setFrankenMek(true);
      expect(store.getState().frankenStructure).toBeUndefined();
    }
  });
});

describe('building a FrankenMek', () => {
  it('starts every location at the Mek tonnage and type, saves and reopens', () => {
    const store = createUnitStore(experimental());
    const before = structureWeight(store.getState());
    store.getState().setFrankenMek(true);
    const built = store.getState();
    expect(built.frankenStructure?.locationTonnage).toEqual({
      HEAD: 50,
      CENTER_TORSO: 50,
      LEFT_TORSO: 50,
      RIGHT_TORSO: 50,
      LEFT_ARM: 50,
      RIGHT_ARM: 50,
      LEFT_LEG: 50,
      RIGHT_LEG: 50,
    });
    expect(built.frankenStructure?.typeByLocation?.LEFT_ARM).toBe('STANDARD');
    expect(structureWeight(built)).toBe(before);
    expect(reopen(built).frankenStructure).toEqual(built.frankenStructure);

    store.getState().setFrankenMek(false);
    expect(store.getState().frankenStructure).toBeUndefined();
  });

  it('keeps donor tonnage within MegaMek limits (Mek.java:684-706)', () => {
    const store = createUnitStore(experimental());
    store.getState().setFrankenMek(true);
    const donor = (location: MechLocation, tonnage: number): number => {
      store.getState().setFrankenDonorTonnage(location, tonnage);
      const key = Object.entries(MechLocation).find(
        ([, value]) => value === location,
      )?.[0] as string;
      return store.getState().frankenStructure?.locationTonnage?.[
        key
      ] as number;
    };
    expect(donor(MechLocation.LEFT_ARM, 5)).toBe(10);
    expect(donor(MechLocation.LEFT_ARM, 120)).toBe(100);
    expect(donor(MechLocation.LEFT_LEG, 30)).toBe(50);
    expect(donor(MechLocation.LEFT_LEG, 70)).toBe(70);
    // The center torso is the Mek's own tonnage.
    expect(donor(MechLocation.CENTER_TORSO, 80)).toBe(50);
  });

  it('holds a quad front leg at no less than the center torso', () => {
    const store = createUnitStore(experimental(MechConfiguration.QUAD));
    store.getState().setFrankenMek(true);
    store.getState().setFrankenDonorTonnage(MechLocation.FRONT_LEFT_LEG, 20);
    expect(
      store.getState().frankenStructure?.locationTonnage?.FRONT_LEFT_LEG,
    ).toBe(50);
  });

  it('follows a donor change in weight and armor, and undo brings both back', () => {
    const store = createUnitStore(experimental());
    store.getState().setFrankenMek(true);
    store.getState().setLocationArmor(MechLocation.LEFT_ARM, 16);
    store.getState().setLocationArmor(MechLocation.CENTER_TORSO, 20, 12);
    const uniform = store.getState();
    store.getState().setFrankenDonorTonnage(MechLocation.LEFT_ARM, 20);
    store.getState().setFrankenDonorTonnage(MechLocation.RIGHT_ARM, 20);
    const lighter = store.getState();
    expect(structureWeight(lighter)).toBeLessThan(structureWeight(uniform));
    // A 20t arm has 3 internal structure, so 6 armor at most.
    expect(lighter.armorAllocation[MechLocation.LEFT_ARM]).toBe(6);
    store.getState().setLocationArmor(MechLocation.LEFT_ARM, 16);
    expect(store.getState().armorAllocation[MechLocation.LEFT_ARM]).toBe(6);
    expect(store.getState().armorAllocation[MechLocation.CENTER_TORSO]).toBe(
      20,
    );
    // The refused armor edit, then the two donor edits.
    while (getUnitEditHistory(store).getState().canUndo) {
      getUnitEditHistory(store).getState().undo();
      if (store.getState().frankenStructure?.locationTonnage?.LEFT_ARM === 50)
        break;
    }
    expect(store.getState().armorAllocation[MechLocation.LEFT_ARM]).toBe(16);
    expect(store.getState().frankenStructure).toEqual(uniform.frankenStructure);
  });

  it("fits the armor to the 'Mech again when one main structure type is chosen, and undo brings the donors back", () => {
    const store = createUnitStore(experimental());
    store.getState().setFrankenMek(true);
    store.getState().setFrankenDonorTonnage(MechLocation.LEFT_LEG, 100);
    store.getState().setLocationArmor(MechLocation.LEFT_LEG, 42);
    const donors = store.getState().frankenStructure;
    expect(store.getState().armorAllocation[MechLocation.LEFT_LEG]).toBe(42);
    store.getState().setInternalStructureType(ENDO_STEEL_IS);
    expect(store.getState().frankenStructure).toBeUndefined();
    // A 50t leg has 12 internal structure, so 24 armor at most.
    expect(store.getState().armorAllocation[MechLocation.LEFT_LEG]).toBe(24);
    getUnitEditHistory(store).getState().undo();
    expect(store.getState().frankenStructure).toEqual(donors);
    expect(store.getState().armorAllocation[MechLocation.LEFT_LEG]).toBe(42);
  });

  it('keeps auto-allocated armor within each donor limit', () => {
    const store = createUnitStore(experimental());
    store.getState().setFrankenMek(true);
    store.getState().setFrankenDonorTonnage(MechLocation.LEFT_ARM, 20);
    store.getState().maximizeArmor();
    store.getState().autoAllocateArmor();
    expect(
      store.getState().armorAllocation[MechLocation.LEFT_ARM],
    ).toBeLessThanOrEqual(6);
  });

  it('moves matching donors with a tonnage change and re-fits the armor', () => {
    const store = createUnitStore(experimental());
    store.getState().setFrankenMek(true);
    store.getState().setLocationArmor(MechLocation.LEFT_ARM, 16);
    store.getState().setTonnage(20);
    expect(store.getState().frankenStructure?.locationTonnage?.LEFT_ARM).toBe(
      20,
    );
    expect(store.getState().armorAllocation[MechLocation.LEFT_ARM]).toBe(6);
  });

  it.each([
    [
      'the Standard rules level',
      (store: ReturnType<typeof createUnitStore>) =>
        store.getState().setRulesLevel(RulesLevel.STANDARD),
    ],
    [
      'an OmniMek',
      (store: ReturnType<typeof createUnitStore>) =>
        store.getState().setIsOmni(true),
    ],
  ])('stops being a FrankenMek on choosing %s', (_name, choose) => {
    const store = createUnitStore(experimental());
    store.getState().setFrankenMek(true);
    choose(store);
    expect(store.getState().frankenStructure).toBeUndefined();
  });

  it('leaves a published FrankenMek as it was loaded', () => {
    const state = new UnitLoaderService().mapToUnitState(
      parseUnit(
        JSON.parse(
          readFileSync(
            join(
              process.cwd(),
              'public/data/units/battlemechs/5-civil-war/standard/Temax Cat Ninjabolt TMC-NB.json',
            ),
            'utf8',
          ),
        ),
      ),
      true,
    );
    const store = createUnitStore(state);
    // Asking for what it already is changes nothing.
    const loaded = store.getState();
    store.getState().setFrankenMek(true);
    expect(store.getState()).toBe(loaded);
    expect(store.getState().isModified).toBe(false);
  });
});

const TEMAX = '5-civil-war/standard/Temax Cat Ninjabolt TMC-NB.json';
const published = (file: string): UnitState =>
  new UnitLoaderService().mapToUnitState(
    parseUnit(
      JSON.parse(
        readFileSync(
          join(process.cwd(), 'public/data/units/battlemechs', file),
          'utf8',
        ),
      ),
    ),
    true,
  );
/** "Left Arm: ENDO x2" for each location with structure slots. */
const structureSlots = (state: UnitState): Record<string, number> => {
  const counts: Record<string, number> = {};
  for (const item of state.equipment) {
    if (!item.equipmentId.startsWith('internal-structure')) continue;
    const key = `${item.location ?? 'unplaced'} ${item.name}`;
    counts[key] = (counts[key] ?? 0) + (item.slots?.length ?? 1);
  }
  return counts;
};
const { ENDO_STEEL_IS, ENDO_STEEL_CLAN, ENDO_COMPOSITE, STANDARD, REINFORCED } =
  InternalStructureType;

describe('the structure type of one location', () => {
  const franken = (configuration?: MechConfiguration) => {
    const store = createUnitStore(experimental(configuration));
    store.getState().setFrankenMek(true);
    return store;
  };

  // Mek.java:802-845.
  it.each([
    [MechLocation.HEAD, 1, 0],
    [MechLocation.CENTER_TORSO, 1, 1],
    [MechLocation.LEFT_TORSO, 3, 1],
    [MechLocation.RIGHT_ARM, 2, 1],
    [MechLocation.LEFT_LEG, 1, 1],
  ])('gives the %s its slots', (location, innerSphere, compact) => {
    const store = franken();
    const setType = store.getState().setFrankenStructureType;
    for (const [type, count] of [
      [ENDO_STEEL_IS, innerSphere],
      [ENDO_STEEL_CLAN, compact],
      [ENDO_COMPOSITE, compact],
      [REINFORCED, 0],
    ] as const) {
      setType(location, type);
      expect(
        Object.values(structureSlots(store.getState())).reduce(
          (sum, slots) => sum + slots,
          0,
        ),
      ).toBe(count);
    }
  });

  it('gives a quad front leg the one slot of a leg', () => {
    const store = franken(MechConfiguration.QUAD);
    store
      .getState()
      .setFrankenStructureType(MechLocation.FRONT_LEFT_LEG, ENDO_STEEL_IS);
    expect(Object.values(structureSlots(store.getState()))).toEqual([1]);
  });

  it('saves, reopens and is undone', () => {
    const store = franken();
    store
      .getState()
      .setFrankenStructureType(MechLocation.LEFT_TORSO, ENDO_STEEL_IS);
    const built = store.getState();
    expect(built.frankenStructure?.typeByLocation).toMatchObject({
      LEFT_TORSO: 'ENDO_STEEL',
      RIGHT_TORSO: 'STANDARD',
    });
    expect(built.internalStructureType).toBe(STANDARD);

    const reopened = reopen(built);
    expect(reopened.frankenStructure).toEqual(built.frankenStructure);
    expect(structureSlots(reopened)).toEqual(structureSlots(built));
    expect(reopened.bvContext?.sourceOnlySlots ?? []).toEqual([]);

    getUnitEditHistory(store).getState().undo();
    expect(structureSlots(store.getState())).toEqual({});
    expect(store.getState().frankenStructure?.typeByLocation?.LEFT_TORSO).toBe(
      'STANDARD',
    );
  });

  it("is the whole 'Mech's type once every location has it", () => {
    const store = franken();
    const { setFrankenStructureType } = store.getState();
    const locations = [
      MechLocation.HEAD,
      MechLocation.CENTER_TORSO,
      MechLocation.LEFT_TORSO,
      MechLocation.RIGHT_TORSO,
      MechLocation.LEFT_ARM,
      MechLocation.RIGHT_ARM,
      MechLocation.LEFT_LEG,
      MechLocation.RIGHT_LEG,
    ];
    for (const location of locations.slice(1))
      setFrankenStructureType(location, REINFORCED);
    expect(store.getState().internalStructureType).toBe(STANDARD);
    setFrankenStructureType(MechLocation.HEAD, REINFORCED);
    expect(store.getState().internalStructureType).toBe(REINFORCED);
    expect(store.getState().frankenStructure?.type).toBe('REINFORCED');
    // Twice the 5 tons of a standard 50-ton frame.
    expect(structureWeight(store.getState())).toBe(10);
  });

  it('leaves a slot without a free cell unplaced', () => {
    const store = franken();
    // The head has one free cell; an item takes it.
    store.getState().setFrankenStructureType(MechLocation.HEAD, ENDO_STEEL_IS);
    const [slot] = store.getState().equipment;
    store.getState().setFrankenStructureType(MechLocation.HEAD, STANDARD);
    store.setState({
      equipment: [{ ...slot, equipmentId: 'other', instanceId: 'other' }],
    });
    store.getState().setFrankenStructureType(MechLocation.HEAD, ENDO_STEEL_IS);
    expect(structureSlots(store.getState())).toEqual({
      [`unplaced ${slot.name}`]: 1,
    });
  });

  it('takes the unplaced slots of a whole type first', () => {
    const store = createUnitStore(experimental());
    store.getState().setInternalStructureType(ENDO_STEEL_IS);
    store.getState().setFrankenMek(true);
    store.getState().setFrankenStructureType(MechLocation.LEFT_TORSO, STANDARD);
    expect(Object.values(structureSlots(store.getState()))).toEqual([11]);
  });

  it('gives way to one type when the design stops being a FrankenMek', () => {
    for (const stop of [
      (store: ReturnType<typeof franken>) =>
        store.getState().setFrankenMek(false),
      (store: ReturnType<typeof franken>) =>
        store.getState().setConfiguration(MechConfiguration.QUAD),
    ]) {
      const store = franken();
      store
        .getState()
        .setFrankenStructureType(MechLocation.LEFT_LEG, ENDO_STEEL_IS);
      stop(store);
      expect(store.getState().frankenStructure).toBeUndefined();
      expect(structureSlots(store.getState())).toEqual({});
    }
  });
});

describe('a published FrankenMek', () => {
  it.each([
    [TEMAX, 4],
    ['5-civil-war/standard/Schwerer Gustav Unknown.json', 7],
    ["6-dark-age/standard/Hunchback HBK-LGN-Pin 'Anastasia'.json", 8],
    ["6-dark-age/standard/Hunchback HBK-LGN-Pin 'Drizella'.json", 4],
  ])('opens with movable structure slots: %s', (file, count) => {
    const state = published(file);
    expect(
      Object.values(structureSlots(state)).reduce((a, b) => a + b, 0),
    ).toBe(count);
    expect(
      state.bvContext?.sourceOnlySlots?.filter(
        ({ kind }) => kind === 'structure-marker',
      ) ?? [],
    ).toEqual([]);
  });

  it('loses only the slots of the location that changes', () => {
    const store = createUnitStore(published(TEMAX));
    store.getState().setFrankenStructureType(MechLocation.RIGHT_ARM, STANDARD);
    const saved = reopen(store.getState());
    expect(Object.keys(structureSlots(saved)).sort()).toEqual([
      expect.stringContaining('Left Leg'),
      expect.stringContaining('Right Leg'),
    ]);
  });
});

describe('the structure slots of a published design made a FrankenMek', () => {
  /** What the check says once FrankenMek is on; first the type may change. */
  const faults = (file: string, type?: InternalStructureType) => {
    const source = readFileSync(
      join('public/data/units/battlemechs', `${file}.json`),
      'utf8',
    );
    const store = createUnitStore(
      new UnitLoaderService().mapToUnitState(
        parseUnit(JSON.parse(source)),
        true,
      ),
    );
    if (type) store.getState().setInternalStructureType(type);
    store.getState().setRulesLevel(RulesLevel.EXPERIMENTAL);
    store.getState().setFrankenMek(true);
    expect(store.getState().frankenStructure).toBeDefined();
    const unit = projectMechValidation(store.getState(), {
      totalStructuralWeight: 0,
      equipmentRegistryReady: false,
      equipmentCatalog: [],
    });
    return BattleMechFrankenMek.validate({ unit } as Parameters<
      typeof BattleMechFrankenMek.validate
    >[0]).errors.map(({ message }) => message);
  };

  it.each([
    '1-age-of-war/advanced/Thorn THE-N',
    // Its slots stay read-only cells of the source.
    '5-civil-war/standard/Omega SHP-4X',
  ])('%s: those a type change replaced do not count', (file) => {
    expect(faults(file)).toEqual([]);
    expect(faults(file, InternalStructureType.STANDARD)).toEqual([]);
  });

  it('counts prototype Endo Steel as the Endo Steel the editor shows', () => {
    expect(faults('3-succession-wars/standard/Marauder MAD-4X')).toEqual([]);
  });
});
