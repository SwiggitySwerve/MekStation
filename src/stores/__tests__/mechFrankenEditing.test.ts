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
