import * as fs from 'fs';
import * as path from 'path';

import type { VehicleState } from '@/stores/vehicleState';
import type { serializeCustomVehicleState } from '@/utils/serialization/CustomUnitSerializer';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import {
  createDefaultAerospaceState,
  type AerospaceState,
} from '@/stores/aerospaceState';
import { stringifyUnitSaveFingerprint } from '@/stores/unitSaveFingerprints';
import {
  createEditorLibrarySaveReceipt,
  getEditorDraftFingerprint,
  getEditorLibraryFingerprint,
  getEditorLibrarySavePatch,
  getEditorSaveState,
} from '@/stores/unitSaveStateAdapters';
import {
  rederiveVehicleCrew,
  withDerivedVehicleCrew,
} from '@/stores/vehicleCrewDerivation';
import { TechBase } from '@/types/enums/TechBase';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';

import { hydrateOrCreateAerospace } from '../aerospaceStoreRegistry';
import {
  clearAllVehicleStores,
  createVehicleFromFullState,
  duplicateVehicle,
  hydrateOrCreateVehicle,
} from '../vehicleStoreRegistry';
import fixture from './fixtures/non-mech-drafts-574f6f06f.json';
import legacyVehicleDrafts from './fixtures/vehicle-legacy-drafts-00cbe6479.json';
import {
  clearNonMechSaveCases,
  nonMechSaveCases,
} from './nonMechSaveState.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

beforeEach(clearNonMechSaveCases);
afterEach(clearNonMechSaveCases);

it.each(nonMechSaveCases)(
  'loads and rewrites the literal old $family draft unchanged without a receipt',
  ({ family, hydrate }) => {
    const sample = fixture.cases.find((entry) => entry.family === family);
    if (!sample) throw new Error(`Missing old ${family} fixture`);
    const envelope = JSON.parse(sample.rawDraft) as {
      state: { isModified: boolean };
    };
    expect(envelope.state).not.toHaveProperty('librarySave');
    localStorage.setItem(sample.storageKey, sample.rawDraft);
    const store = hydrate();
    expect(store.getState()).not.toHaveProperty('librarySave');
    expect(store.getState().isModified).toBe(envelope.state.isModified);
    const rewrite: (patch: { isModified: boolean }) => void = store.setState;
    rewrite({ isModified: store.getState().isModified });
    // 3.2-vd 4a-1 (STEP-4-ACCEPTANCE A): a vehicle's stored crew is not an input;
    // the rewrite carries the derived count (50 t Tank: ceil(50 / 15) = 4) and
    // nothing else changes. Infantry BV is derived the same way: the old draft
    // stored a breakdown with weapons at BV 0.
    const derived =
      family === 'vehicle'
        ? { crewSize: 4 }
        : family === 'infantry'
          ? { bvBreakdown: expect.objectContaining({ final: 55 }) }
          : {};
    expect(JSON.parse(localStorage.getItem(sample.storageKey) ?? '{}')).toEqual(
      { ...envelope, state: { ...envelope.state, ...derived } },
    );
  },
);

// Captured from U3's owner and its existing literal draft before adding the field.
// Keep these old bytes frozen; the source fixture must never be regenerated.
const OLD_AEROSPACE_DRAFT_FINGERPRINT =
  '{"aerospaceEngineType":"Fusion","aerospaceSubType":"AerospaceFighter","armorAllocation":{"Aft":0,"Left Wing":0,"Nose":0,"Right Wing":0},"armorTonnage":0,"armorType":"Standard","bombCapacity":0,"chassis":"Legacy","cockpitType":"Standard","crew":null,"doubleHeatSinks":false,"engineRating":250,"engineType":"Standard Fusion","equipment":[],"fuelTons":5,"hasBombBay":false,"hasEjectionSeat":true,"hasReinforcedCockpit":false,"heatSinks":10,"isOmni":false,"model":"aerospace","motionType":"Aerodyne","mulId":"-1","name":"Legacy aerospace","rulesLevel":"Standard","safeThrust":5,"structuralIntegrity":5,"techBase":"Inner Sphere","tonnage":50,"unitType":"Aerospace","year":3071}';

it('keeps an absent native armor type out of the literal old aerospace draft and fingerprint', () => {
  const sample = fixture.cases.find((entry) => entry.family === 'aerospace');
  if (!sample) throw new Error('Missing old aerospace fixture');
  const envelope = JSON.parse(sample.rawDraft) as { state: AerospaceState };
  const state = envelope.state;
  expect(state).not.toHaveProperty('smallCraftArmorType');
  expect(getEditorDraftFingerprint({ store: 'aerospace', state })).toBe(
    OLD_AEROSPACE_DRAFT_FINGERPRINT,
  );
  expect(
    getEditorDraftFingerprint({
      store: 'aerospace',
      state: { ...state, smallCraftArmorType: undefined },
    }),
  ).toBe(OLD_AEROSPACE_DRAFT_FINGERPRINT);
  localStorage.setItem(sample.storageKey, sample.rawDraft);
  const store = hydrateOrCreateAerospace(state.id, {
    id: state.id,
    name: state.name,
    tonnage: state.tonnage,
    techBase: state.techBase,
  });
  expect(store.getState().smallCraftArmorType).toBeUndefined();
  store.setState({ smallCraftArmorType: undefined });
  expect(localStorage.getItem(sample.storageKey)).toBe(sample.rawDraft);
  expect(
    getEditorDraftFingerprint({ store: 'aerospace', state: store.getState() }),
  ).toBe(OLD_AEROSPACE_DRAFT_FINGERPRINT);
});

it('includes meaningful native small-craft armor identity edits in both save fingerprints', () => {
  const state = createDefaultAerospaceState({
    id: '70000000-0000-4000-8000-000000000006',
    name: 'Native armor identity',
    tonnage: 200,
    techBase: TechBase.INNER_SPHERE,
    isSmallCraft: true,
  });
  const before = {
    store: 'aerospace' as const,
    state: { ...state, smallCraftArmorType: 'AEROSPACE' },
  };
  const after = {
    ...before,
    state: { ...before.state, smallCraftArmorType: 'PRIMITIVE_AERO' },
  };
  expect(getEditorDraftFingerprint(after)).not.toBe(
    getEditorDraftFingerprint(before),
  );
  expect(getEditorLibraryFingerprint(after)).not.toBe(
    getEditorLibraryFingerprint(before),
  );
});

type DraftCase = {
  readonly label: string;
  readonly storageKey: string;
  readonly rawDraft: string;
};
const draftCase = (label: string): DraftCase => {
  const found = legacyVehicleDrafts.cases.find(
    (entry) => entry.label === label,
  );
  if (!found) throw new Error(`Missing vehicle draft fixture ${label}`);
  return found;
};

/** Restore a literal main-written draft through the real registry hydration. */
function restoreVehicleDraft(sample: DraftCase, rawDraft = sample.rawDraft) {
  const envelope = JSON.parse(rawDraft) as { state: VehicleState };
  localStorage.setItem(sample.storageKey, rawDraft);
  const store = hydrateOrCreateVehicle(envelope.state.id, {
    name: 'fallback',
    tonnage: envelope.state.tonnage,
    techBase: envelope.state.techBase,
  });
  return { stored: envelope.state, state: store.getState() };
}
const saveState = (state: VehicleState) =>
  getEditorSaveState({ store: 'vehicle', state });

/** @spec openspec/specs/vehicle-unit-system/spec.md */
it.each([undefined, false, true])(
  'keeps hasNoControlSystems=%s distinct on duplicate and draft restoration',
  (hasNoControlSystems) => {
    const source = mapToVehicleState({
      ...JSON.parse(
        fs.readFileSync(
          'public/data/units/vehicles/Flatbed Railcar.json',
          'utf8',
        ),
      ),
      hasNoControlSystems,
    });
    const original = createVehicleFromFullState(source).getState();
    const duplicate = duplicateVehicle(original.id)?.getState();
    expect(duplicate).toBeDefined();
    expect(duplicate?.hasNoControlSystems).toBe(hasNoControlSystems);
    clearAllVehicleStores(false);
    const restored = hydrateOrCreateVehicle(original.id, {
      name: 'Fallback',
      tonnage: 1,
      techBase: TechBase.INNER_SPHERE,
      hasNoControlSystems: !hasNoControlSystems,
    }).getState();
    expect(restored.hasNoControlSystems).toBe(hasNoControlSystems);
    expect(
      getEditorLibraryFingerprint({ store: 'vehicle', state: restored }),
    ).toBe(getEditorLibraryFingerprint({ store: 'vehicle', state: original }));
  },
);

/** @spec openspec/specs/vehicle-unit-system/spec.md */
it('restores a rail draft with a stale hull flag without inventing an edit or losing a real one', () => {
  const vehicle = mapToVehicleState(
    JSON.parse(
      fs.readFileSync(
        'public/data/units/vehicles/Flatbed Railcar.json',
        'utf8',
      ),
    ),
  );
  const stale = { ...vehicle, isSuperheavy: true, isModified: false };
  const receipt = createEditorLibrarySaveReceipt(
    { store: 'vehicle', state: stale },
    { id: 'older-railcar', version: 1 },
  );
  // Older writers included the cached flag in both fingerprints. Keep those
  // bytes in this example even if today's writer omits a derived value.
  const saved = JSON.parse(receipt.fingerprint);
  const librarySave = {
    ...receipt,
    fingerprint: stringifyUnitSaveFingerprint({
      ...saved,
      vehicleEditor: { ...saved.vehicleEditor, isSuperheavy: true },
    }),
    draftFingerprint: stringifyUnitSaveFingerprint({
      ...JSON.parse(receipt.draftFingerprint!),
      isSuperheavy: true,
    }),
  };
  const rawDraft = JSON.stringify({
    state: { ...stale, librarySave },
    version: 0,
  });
  const storageKey = `megamek-vehicle-${vehicle.id}`;
  const { state } = restoreVehicleDraft({
    label: 'Railcar',
    rawDraft,
    storageKey,
  });
  expect(state.isSuperheavy).toBe(false);
  expect(state.librarySave).toEqual(librarySave);
  expect(localStorage.getItem(storageKey)).toBe(rawDraft);
  expect(
    JSON.parse(getEditorLibraryFingerprint({ store: 'vehicle', state })),
  ).toEqual(saved);
  expect(
    JSON.parse(getEditorDraftFingerprint({ store: 'vehicle', state })),
  ).toEqual(JSON.parse(receipt.draftFingerprint!));
  expect(saveState(state)).toMatchObject({
    modification: 'clean',
    library: { state: 'matched' },
  });
  expect(
    getEditorLibrarySavePatch({ store: 'vehicle', state }, librarySave),
  ).toEqual({
    librarySave,
    isModified: false,
  });
  expect(
    saveState({ ...state, tonnage: 121, isModified: true }).library.state,
  ).toBe('changed');
  expect(
    saveState({
      ...state,
      motionType: GroundMotionType.TRACKED,
      isModified: true,
    }).library.state,
  ).toBe('changed');
});

/** Compare the literal old receipt first, then account for every new writer field
 * using only that receipt. Leave its stale crew and weight class in place. */
function expectCleanVehicleReceipt(state: VehicleState, label: string) {
  const receipt = state.librarySave;
  if (!receipt?.draftFingerprint) throw new Error('Missing legacy receipt');
  expect(saveState(state)).toMatchObject({
    modification: 'clean',
    library: { state: 'saved-older-writer' },
  });
  const draft = JSON.parse(receipt.draftFingerprint);
  expect(getEditorDraftFingerprint({ store: 'vehicle', state })).toBe(
    stringifyUnitSaveFingerprint({
      ...draft,
      crewSize: undefined,
      isSuperheavy: undefined,
    }),
  );

  // The old editor already recorded each source ID. Writer 7 also puts
  // that ID in the portable list. Enyo has a Clan XXL engine and Cardinal
  // has IS armor on a mixed chassis. MegaMek 48fcb2f64, Engine.java:1016–1101,
  // BLKTankFile.java:143–151,268–274 and BLKVTOLFile.java:140–200.
  const saved = JSON.parse(receipt.fingerprint) as ReturnType<
    typeof serializeCustomVehicleState
  >;
  const editor = saved.vehicleEditor;
  const updated = {
    ...saved,
    equipment: [...(saved.equipment ?? [])].map((item, index) => {
      const identity = editor.mounts[index].sourceIdentity;
      if (!identity) return item;
      expect(identity.resolvedId).toBe(item.id);
      return { ...item, id: identity.sourceId };
    }),
    ...(label === 'A1-enyo-xr' && { clanEngine: true }),
    ...(label === 'A2-cardinal-raf' && {
      componentTechBases: {
        ...saved.componentTechBases,
        armor: 'INNER_SPHERE',
      },
    }),
    ...(saved.unitType === 'VTOL'
      ? { vehicleEditor: { ...editor, hasNoControlSystems: undefined } }
      : { hasNoControlSystems: editor.hasNoControlSystems }),
  };
  // With only the identified differences applied, the old receipt must
  // match exactly, even when its crew and weight class are stale.
  expect(
    saveState({
      ...state,
      librarySave: { ...receipt, fingerprint: JSON.stringify(updated) },
    }).library.state,
  ).toBe('matched');
}

// 3.2-vd 4a-1 review: a hard refresh restores the draft before the catalog is ready.
// The legacy count (12 here) is never kept or shown as required: crew reads unknown
// (null) until the catalog is ready, then the crew-only re-derivation writes the
// pinned count without an edit. Runs before any test in this file loads the catalog.
describe('crew is unknown until the catalog is ready (4a-1 review)', () => {
  afterEach(() => clearAllVehicleStores(true));

  it('a legacy 12-crew draft restores as unknown, then derives 7 once the catalog is ready and stays clean', async () => {
    expect(getEquipmentLookupService().isInitialized()).toBe(false);
    expect(getEquipmentRegistry().isReady()).toBe(false);
    const sample = draftCase('C2-aithon');
    const envelope = JSON.parse(sample.rawDraft) as { state: VehicleState };
    localStorage.setItem(
      sample.storageKey,
      JSON.stringify({
        ...envelope,
        state: { ...envelope.state, crewSize: 12 },
      }),
    );
    const store = hydrateOrCreateVehicle(envelope.state.id, {
      name: 'fallback',
      tonnage: envelope.state.tonnage,
      techBase: envelope.state.techBase,
    });
    expect(store.getState().crewSize).toBeNull();

    await getEquipmentLookupService().initialize();
    await getEquipmentRegistry().initialize();
    rederiveVehicleCrew(store);
    expect(store.getState().crewSize).toBe(7);
    expect(store.getState().isModified).toBe(false);
    expectCleanVehicleReceipt(store.getState(), sample.label);
  });
});

// 3.2-vd 4a-1 (STEP-4-ACCEPTANCE A, F1 crew half, F13 condition 1): crew is derived on
// restore, and the derived count never dirties an old draft. Every draft here was written
// by main-before (00cbe6479) and stores crew 0 in its state and both receipts; the
// expected integers are the pinned oracle's Compute.getFullCrewSize (crew-oracle.jsonl
// a454ee6e; an 80 t tank is ceil(80/15) = 6).
describe('derived crew never dirties an old vehicle draft (4a-1)', () => {
  beforeAll(async () => {
    await getEquipmentLookupService().initialize();
    await getEquipmentRegistry().initialize();
  });
  afterEach(() => clearAllVehicleStores(true));

  it.each([
    ['A1-enyo-xr', 4],
    ['A2-cardinal-raf', 4],
    ['B1-ac2-primitive', 10],
    ['C1-scorpion', 2],
    ['C2-aithon', 7],
    ['C3-aeron', 2],
    ['C4-air-car', 2],
    ['C5-boreas-prime', 1],
    ['tank80-clean-crew0', 6],
  ])('%s restores with derived crew %i and stays clean', (label, crew) => {
    const { stored, state } = restoreVehicleDraft(draftCase(label));
    expect(stored.crewSize).toBe(0);
    expect(state.crewSize).toBe(crew);
    expect(state.isModified).toBe(false);
    expect(state.librarySave).toEqual(stored.librarySave);
    expectCleanVehicleReceipt(state, label);
  });

  // M02: a stored 3 or 99 is not an input; it derives 6 and stays clean.
  it.each([3, 99])(
    'an old 80 t draft whose saves hold crew %i derives 6 and stays clean (M02)',
    (stale) => {
      const sample = draftCase('tank80-clean-crew0');
      const envelope = JSON.parse(sample.rawDraft) as {
        state: VehicleState & {
          librarySave: { fingerprint: string; draftFingerprint: string };
        };
      };
      const receipt = envelope.state.librarySave;
      const library = JSON.parse(receipt.fingerprint) as {
        vehicleEditor: Record<string, unknown>;
      };
      const draft = JSON.parse(receipt.draftFingerprint) as Record<
        string,
        unknown
      >;
      const { state } = restoreVehicleDraft(
        sample,
        JSON.stringify({
          ...envelope,
          state: {
            ...envelope.state,
            crewSize: stale,
            librarySave: {
              ...receipt,
              fingerprint: JSON.stringify({
                ...library,
                vehicleEditor: { ...library.vehicleEditor, crewSize: stale },
              }),
              draftFingerprint: JSON.stringify({ ...draft, crewSize: stale }),
            },
          },
        }),
      );
      expect(state.crewSize).toBe(6);
      expectCleanVehicleReceipt(state, sample.label);
    },
  );

  it.each(['tank80-edited-tonnage-engine-front', 'tank80-one-front-edit'])(
    'old draft %s keeps every real edit and stays MODIFIED and changed',
    (label) => {
      const { stored, state } = restoreVehicleDraft(draftCase(label));
      expect(state.tonnage).toBe(stored.tonnage);
      expect(state.armorAllocation).toEqual(stored.armorAllocation);
      expect(saveState(state)).toMatchObject({
        modification: 'modified',
        library: { state: 'changed' },
      });
    },
  );

  // M16: while the crew cannot be derived (an unresolved mount), the state reads
  // unknown (null); a stored count is never kept or shown as required.
  it('reads unknown crew while a mount is unresolved (M16)', () => {
    const { state } = restoreVehicleDraft(draftCase('tank80-clean-crew0'));
    const pending = {
      ...state,
      crewSize: 5,
      equipment: [
        ...state.equipment,
        {
          id: 'pending-mount',
          equipmentId: 'no-such-equipment',
          name: 'Pending',
          location: state.equipment[0]?.location ?? ('Body' as never),
          isRearMounted: false,
          isTurretMounted: false,
          isSponsonMounted: false,
        },
      ],
    } as VehicleState;
    expect(withDerivedVehicleCrew(pending)).toEqual({
      ...pending,
      crewSize: null,
    });
  });

  // M19: a real design edit re-derives crew at the store and the persisted draft.
  it('a tonnage edit re-derives crew in the store and the draft (M19)', () => {
    const sample = draftCase('tank80-clean-crew0');
    const envelope = JSON.parse(sample.rawDraft) as { state: VehicleState };
    localStorage.setItem(sample.storageKey, sample.rawDraft);
    const store = hydrateOrCreateVehicle(envelope.state.id, {
      name: 'fallback',
      tonnage: envelope.state.tonnage,
      techBase: envelope.state.techBase,
    });
    expect(store.getState().crewSize).toBe(6);
    store.getState().setTonnage(95);
    // ceil(95 / 15) = 7 (Compute.java:7765-7766)
    expect(store.getState().crewSize).toBe(7);
    const persisted = JSON.parse(localStorage.getItem(sample.storageKey)!) as {
      state: VehicleState;
    };
    expect(persisted.state).toMatchObject({ tonnage: 95, crewSize: 7 });
    expect(saveState(store.getState())).toMatchObject({
      modification: 'modified',
      library: { state: 'changed' },
    });
  });

  // M34 (crew half): only crew is left out of the comparison; one passengerSlots
  // edit (inside vehicleEditor) stays MODIFIED and Changed Since.
  it('one passengerSlots edit on a clean draft stays modified and changed (M34)', () => {
    const sample = draftCase('tank80-clean-crew0');
    const envelope = JSON.parse(sample.rawDraft) as { state: VehicleState };
    localStorage.setItem(sample.storageKey, sample.rawDraft);
    const store = hydrateOrCreateVehicle(envelope.state.id, {
      name: 'fallback',
      tonnage: envelope.state.tonnage,
      techBase: envelope.state.techBase,
    });
    expect(saveState(store.getState())).toMatchObject({
      modification: 'clean',
    });
    store.getState().setPassengerSlots(store.getState().passengerSlots + 1);
    expect(saveState(store.getState())).toMatchObject({
      modification: 'modified',
      library: { state: 'changed' },
    });
  });

  // C3 ruling 2: re-deriving crew after an update writes crewSize alone. It is never
  // an edit itself: no modification flag or timestamp, and the persisted draft stays
  // clean. (Vehicle stores keep no undo history; unitEditHistory is the mech store's.)
  it('a crew-only re-derivation after a clean set writes crewSize alone', () => {
    const sample = draftCase('tank80-clean-crew0');
    const envelope = JSON.parse(sample.rawDraft) as { state: VehicleState };
    localStorage.setItem(sample.storageKey, sample.rawDraft);
    const store = hydrateOrCreateVehicle(envelope.state.id, {
      name: 'fallback',
      tonnage: envelope.state.tonnage,
      techBase: envelope.state.techBase,
    });
    // A stale count restored outside the actions (e.g. an older writer's state).
    store.setState({ crewSize: 0 });
    const transitions: Array<[VehicleState, VehicleState]> = [];
    const unsubscribe = store.subscribe((next, previous) =>
      transitions.push([next, previous]),
    );
    store.getState().markModified(false);
    unsubscribe();

    const [clean, derived] = transitions;
    expect(transitions).toHaveLength(2);
    expect(clean[0]).toMatchObject({ isModified: false, crewSize: 0 });
    const changed = Object.keys(derived[0]).filter(
      (key) =>
        derived[0][key as keyof VehicleState] !==
        derived[1][key as keyof VehicleState],
    );
    expect(changed).toEqual(['crewSize']);
    expect(derived[0].crewSize).toBe(6);
    const persisted = JSON.parse(localStorage.getItem(sample.storageKey)!) as {
      state: VehicleState;
    };
    expect(persisted.state).toMatchObject({
      crewSize: 6,
      isModified: false,
      lastModifiedAt: clean[0].lastModifiedAt,
    });
    expect(saveState(store.getState())).toMatchObject({
      modification: 'clean',
    });
  });
});
