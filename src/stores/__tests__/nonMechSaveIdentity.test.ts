import {
  resolveDefinitionComponentTechBase,
  resolveMechEngineTechBase,
} from '@/services/units/unitLoaderService/componentMappers';
import {
  TechBaseMode,
  resolveUnitChassisTechBase,
  pickUnitTechBaseIdentity,
} from '@/types/construction/TechBaseConfiguration';
import {
  AerospaceLocation,
  BattleArmorLocation,
  ProtoMechLocation,
  VehicleLocation,
} from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import { createDefaultAerospaceState } from '@/unit-editor/aerospaceState';
import { createDefaultBattleArmorState } from '@/unit-editor/battleArmorState';
import { createDefaultInfantryState } from '@/unit-editor/infantryState';
import { createDefaultProtoMechState } from '@/unit-editor/protoMechState';
import { stringifyUnitSaveFingerprint } from '@/unit-editor/unitSaveFingerprints';
import {
  getEditorDraftFingerprint,
  getEditorLibraryFingerprint,
  type UnitSaveEditor,
} from '@/unit-editor/unitSaveStateAdapters';
import { createDefaultVehicleState } from '@/unit-editor/vehicleState';

import {
  createAerospaceFromFullState,
  duplicateAerospace,
} from '../aerospaceStoreRegistry';
import {
  createBattleArmorFromFullState,
  duplicateBattleArmor,
} from '../battleArmorStoreRegistry';
import {
  createInfantryFromFullState,
  duplicateInfantry,
} from '../infantryStoreRegistry';
import {
  createProtoMechFromFullState,
  duplicateProtoMech,
} from '../protoMechStoreRegistry';
import {
  createVehicleFromFullState,
  duplicateVehicle,
} from '../vehicleStoreRegistry';
import legacyIdentity from './fixtures/non-mech-tech-base-legacy.json';
import {
  clearNonMechSaveCases,
  nonMechSaveCases,
} from './nonMechSaveState.test-support';

type MountedFamily = 'vehicle' | 'aerospace' | 'battlearmor' | 'protomech';

/** Keep the captured bytes fixed. Apply only the identified writer changes
 * to the expected library copy, plus the derived vehicle fields. */
function capturedFingerprints(sample: {
  family: string;
  draftFingerprint: string;
  libraryFingerprint: string;
}): { draft: string; library: string } {
  const library = JSON.parse(sample.libraryFingerprint);
  if (sample.family === 'battlearmor') {
    // MegaMek 48fcb2f64, MiscType.java:11551–11557.
    expect(library.manipulators).toEqual({
      leftArm: 'Battle',
      rightArm: 'Battle',
    });
    return {
      draft: sample.draftFingerprint,
      library: stringifyUnitSaveFingerprint({
        ...library,
        manipulators: { leftArm: 'BABattleClaw', rightArm: 'BABattleClaw' },
      }),
    };
  }
  if (sample.family === 'infantry') {
    // MegaMek 48fcb2f64, EntityMovementMode.java:279–280 and
    // BLKInfantryFile.java:183–190. An unequipped platoon has no kit ID.
    expect(library).toMatchObject({ armorKit: 'None', motiveType: 'Foot' });
    return {
      draft: sample.draftFingerprint,
      library: stringifyUnitSaveFingerprint({
        ...library,
        armorKit: undefined,
        motiveType: 'Leg',
      }),
    };
  }
  if (sample.family !== 'vehicle')
    return {
      draft: sample.draftFingerprint,
      library: sample.libraryFingerprint,
    };
  const draft = JSON.parse(sample.draftFingerprint) as Record<string, unknown>;
  expect(library.vehicleEditor.hasNoControlSystems).toBe(false);
  expect(library).not.toHaveProperty('hasNoControlSystems');
  return {
    draft: stringifyUnitSaveFingerprint({
      ...draft,
      crewSize: undefined,
      isSuperheavy: undefined,
    }),
    library: stringifyUnitSaveFingerprint({
      ...library,
      hasNoControlSystems: false,
      vehicleEditor: {
        ...library.vehicleEditor,
        crewSize: undefined,
        isSuperheavy: undefined,
        weightClass: undefined,
      },
    }),
  };
}
function mountedEditor(
  family: MountedFamily,
  suffix: string,
  link = `ammo-${suffix}`,
): UnitSaveEditor {
  const options = {
    name: 'Mount test',
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
  };
  const mounts = [
    {
      id: `weapon-${suffix}`,
      equipmentId: 'autocannon-5',
      name: 'AC/5',
      linkedAmmoId: link,
    },
    { id: `ammo-${suffix}`, equipmentId: 'ammo-ac5', name: 'AC/5 Ammo' },
  ];
  switch (family) {
    case 'vehicle':
      return {
        store: family,
        state: {
          ...createDefaultVehicleState(options),
          equipment: mounts.map((mount) => ({
            ...mount,
            location: VehicleLocation.FRONT,
            isRearMounted: false,
            isTurretMounted: false,
            isSponsonMounted: false,
          })),
        },
      };
    case 'aerospace':
      return {
        store: family,
        state: {
          ...createDefaultAerospaceState(options),
          equipment: mounts.map((mount) => ({
            ...mount,
            location: AerospaceLocation.NOSE,
          })),
        },
      };
    case 'battlearmor':
      return {
        store: family,
        state: {
          ...createDefaultBattleArmorState(options),
          equipment: mounts.map((mount) => ({
            ...mount,
            location: BattleArmorLocation.BODY,
            isAPMount: false,
            isTurretMounted: false,
            isModular: false,
          })),
        },
      };
    case 'protomech':
      return {
        store: family,
        state: {
          ...createDefaultProtoMechState({ ...options, tonnage: 5 }),
          equipment: mounts.map((mount) => ({
            ...mount,
            location: ProtoMechLocation.TORSO,
          })),
        },
      };
  }
}

it.each<MountedFamily>(['vehicle', 'aerospace', 'battlearmor', 'protomech'])(
  '%s ignores temporary mount IDs while retaining equipment content',
  (family) => {
    const before = mountedEditor(family, 'old');
    const renumbered = mountedEditor(family, 'new');
    expect(getEditorDraftFingerprint(renumbered)).toBe(
      getEditorDraftFingerprint(before),
    );
    expect(getEditorLibraryFingerprint(renumbered)).toBe(
      getEditorLibraryFingerprint(before),
    );
    const renamed = {
      ...renumbered,
      state: { ...renumbered.state, model: 'Edited content' },
    } as UnitSaveEditor;
    expect(getEditorDraftFingerprint(renamed)).not.toBe(
      getEditorDraftFingerprint(before),
    );
    expect(getEditorLibraryFingerprint(renamed)).not.toBe(
      getEditorLibraryFingerprint(before),
    );
  },
);

it.each<MountedFamily>(['vehicle', 'aerospace', 'protomech'])(
  '%s retains changes to external ammunition links',
  (family) => {
    const before = mountedEditor(family, 'same');
    const relinked = mountedEditor(family, 'same', 'external-ammunition');
    expect(getEditorDraftFingerprint(relinked)).not.toBe(
      getEditorDraftFingerprint(before),
    );
    // Some library schemas omit links, but the draft baseline must retain them.
  },
);

describe('non-mech technology identity compatibility', () => {
  beforeEach(clearNonMechSaveCases);
  afterEach(clearNonMechSaveCases);

  it.each(legacyIdentity.cases)(
    '$family preserves legacy technology identity through the current writer',
    (sample) => {
      const envelope = JSON.parse(sample.rawDraft) as {
        state: UnitSaveEditor['state'];
      };
      const editor = {
        store: sample.family,
        state: envelope.state,
      } as UnitSaveEditor;
      const captured = capturedFingerprints(sample);
      expect(getEditorDraftFingerprint(editor)).toBe(captured.draft);
      expect(getEditorLibraryFingerprint(editor)).toBe(captured.library);
      const absent = {
        ...editor,
        state: {
          ...editor.state,
          techBaseMode: undefined,
          chassisTechBase: undefined,
        },
      } as UnitSaveEditor;
      expect(getEditorDraftFingerprint(absent)).toBe(captured.draft);
      expect(getEditorLibraryFingerprint(absent)).toBe(captured.library);
    },
  );

  it.each(legacyIdentity.cases)(
    '$family persists meaningful identity in its draft fingerprint',
    (sample) => {
      const envelope = JSON.parse(sample.rawDraft) as {
        state: UnitSaveEditor['state'];
      };
      const editor = {
        store: sample.family,
        state: {
          ...envelope.state,
          techBaseMode: TechBaseMode.MIXED,
          chassisTechBase: TechBase.CLAN,
        },
      } as UnitSaveEditor;
      expect(getEditorDraftFingerprint(editor)).not.toBe(
        sample.draftFingerprint,
      );
      const unknownChassis = {
        ...editor,
        state: { ...editor.state, chassisTechBase: undefined },
      } as UnitSaveEditor;
      expect(getEditorDraftFingerprint(unknownChassis)).not.toBe(
        getEditorDraftFingerprint(editor),
      );
    },
  );

  const identity = {
    techBaseMode: TechBaseMode.MIXED,
    chassisTechBase: TechBase.CLAN,
  };
  it.each(nonMechSaveCases)(
    '$family rehydrates the preserved identity from its browser draft',
    ({ family, create, clear, hydrate }) => {
      const store = create();
      const writeIdentity: (patch: typeof identity) => void = store.setState;
      writeIdentity(identity);
      const raw = localStorage.getItem(
        `megamek-${family}-${store.getState().id}`,
      );
      expect(JSON.parse(raw ?? '{}').state).toMatchObject(identity);
      clear();
      expect(hydrate().getState()).toMatchObject(identity);
    },
  );
  const options = {
    name: 'Mixed identity copy',
    tonnage: 50,
    techBase: TechBase.CLAN,
  };
  const copies = [
    {
      family: 'vehicle',
      create: () =>
        createVehicleFromFullState({
          ...createDefaultVehicleState(options),
          ...identity,
        }),
      duplicate: duplicateVehicle,
    },
    {
      family: 'aerospace',
      create: () =>
        createAerospaceFromFullState({
          ...createDefaultAerospaceState(options),
          ...identity,
        }),
      duplicate: duplicateAerospace,
    },
    {
      family: 'battlearmor',
      create: () =>
        createBattleArmorFromFullState({
          ...createDefaultBattleArmorState(options),
          ...identity,
        }),
      duplicate: duplicateBattleArmor,
    },
    {
      family: 'infantry',
      create: () =>
        createInfantryFromFullState({
          ...createDefaultInfantryState(options),
          ...identity,
        }),
      duplicate: duplicateInfantry,
    },
    {
      family: 'protomech',
      create: () =>
        createProtoMechFromFullState({
          ...createDefaultProtoMechState({ ...options, tonnage: 5 }),
          ...identity,
        }),
      duplicate: duplicateProtoMech,
    },
  ];

  it.each(copies)(
    '$family duplicate retains Mixed mode and its known chassis',
    ({ create, duplicate }) => {
      const source = create();
      const copy = duplicate(source.getState().id);
      expect(copy?.getState()).toMatchObject(identity);
    },
  );
});

describe('the family-owned chassis fact', () => {
  // MegaMek 48fcb2f64 BLKFile.setTechLevel keeps chassis and Mixed designation
  // separate. A binary editor fallback must not become chassis evidence.
  it.each(['INNER_SPHERE', 'CLAN'] as const)(
    'reads %s only from the non-BA component fact',
    (chassis) => {
      expect(
        resolveUnitChassisTechBase('vehicles', {
          componentTechBases: { chassis },
        }),
      ).toBe(chassis === 'CLAN' ? TechBase.CLAN : TechBase.INNER_SPHERE);
    },
  );
  it.each([true, false])(
    'BA reads clanChassis=%s even with a conflicting component fact',
    (clanChassis) => {
      expect(
        resolveUnitChassisTechBase('battlearmor', {
          clanChassis,
          componentTechBases: {
            chassis: clanChassis ? 'INNER_SPHERE' : 'CLAN',
          },
        }),
      ).toBe(clanChassis ? TechBase.CLAN : TechBase.INNER_SPHERE);
    },
  );
  it("does not borrow the other family's fact or invent an absent chassis", () => {
    expect(
      resolveUnitChassisTechBase('battlearmor', {
        componentTechBases: { chassis: 'CLAN' },
      }),
    ).toBeUndefined();
    expect(
      resolveUnitChassisTechBase('vehicles', { clanChassis: true }),
    ).toBeUndefined();
    expect(resolveUnitChassisTechBase('aerospace', {})).toBeUndefined();
    expect(
      resolveUnitChassisTechBase('infantry', {
        componentTechBases: { chassis: 'MIXED' },
      }),
    ).toBeUndefined();
    expect(
      resolveUnitChassisTechBase('battlearmor', { clanChassis: 'false' }),
    ).toBeUndefined();
    expect(
      pickUnitTechBaseIdentity({
        techBaseMode: undefined,
        chassisTechBase: undefined,
      }),
    ).toEqual({});
  });
});

describe('stated component technology sides (rows 2.1.3, 2.1.5)', () => {
  // The converter states each Mixed component side the pinned loaders derive;
  // absence on a Mixed definition is unknown, never Inner Sphere.
  it.each([
    [
      { techBase: 'MIXED', componentTechBases: { armor: 'CLAN' } },
      TechBase.CLAN,
    ],
    [
      { techBase: 'MIXED', componentTechBases: { armor: 'INNER_SPHERE' } },
      TechBase.INNER_SPHERE,
    ],
    [
      { techBase: 'CLAN', componentTechBases: { armor: 'INNER_SPHERE' } },
      TechBase.INNER_SPHERE,
    ],
    [{ techBase: 'CLAN' }, TechBase.CLAN],
    [{ techBase: 'INNER_SPHERE' }, TechBase.INNER_SPHERE],
    [{ techBase: 'MIXED', componentTechBases: { chassis: 'CLAN' } }, undefined],
    [{ techBase: 'MIXED' }, undefined],
  ] as const)('reads the armor side of %j as %s', (definition, side) => {
    expect(resolveDefinitionComponentTechBase(definition, 'armor')).toBe(side);
  });
  it.each([
    // A side-naming token wins over the stated field (the converter keeps them equal).
    [{ techBase: 'MIXED', engine: { type: 'CLAN_XL' } }, TechBase.CLAN],
    [
      {
        techBase: 'MIXED',
        engine: { type: 'CLAN_XL' },
        componentTechBases: { engine: 'INNER_SPHERE' },
      },
      TechBase.CLAN,
    ],
    [
      {
        techBase: 'MIXED',
        engine: { type: 'XL' },
        componentTechBases: { engine: 'CLAN' },
      },
      TechBase.INNER_SPHERE,
    ],
    [{ techBase: 'CLAN', engine: { type: 'XL' } }, TechBase.CLAN],
    [
      {
        techBase: 'MIXED',
        engine: { type: 'XXL' },
        componentTechBases: { engine: 'CLAN' },
      },
      TechBase.CLAN,
    ],
    [{ techBase: 'MIXED', engine: { type: 'XXL' } }, undefined],
    [{ techBase: 'CLAN', engine: { type: 'XXL' } }, TechBase.CLAN],
  ] as const)('reads the mek engine side of %j as %s', (definition, side) => {
    expect(resolveMechEngineTechBase(definition)).toBe(side);
  });
});
