import { readFileSync } from 'fs';

import { createInfantryStore } from '@/stores/useInfantryStore';
import { UnitContract, type IUnitContract } from '@/types/contracts';
import { Era } from '@/types/temporal/Era';
import {
  computeInfantryStateBV,
  createDefaultInfantryState,
  type InfantryState,
} from '@/unit-editor/infantryState';
import { pickPersistedInfantryState } from '@/unit-editor/unitDraftPersistence';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import { computeInfantryCarryingWeightFromState } from '@/utils/construction/infantry/carryingWeight';
import { mapInfantryDefinition } from '@/utils/construction/infantry/libraryMapping';
import { serializeCustomSmallUnitState } from '@/utils/serialization/CustomUnitSerializer';

function reopen(doc: IUnitContract): InfantryState {
  const config = mapInfantryDefinition(doc);
  return { ...createDefaultInfantryState(config), ...config };
}

function load(name: string) {
  const text = readFileSync(`public/data/units/infantry/${name}.json`, 'utf8');
  return reopen(UnitContract.parse(JSON.parse(text)));
}

function save(state: InfantryState, id = 'custom-infantry') {
  const doc = serializeCustomSmallUnitState(state, {
    id,
    chassis: 'Custom Platoon',
    variant: 'Copy',
    era: Era.DARK_AGE,
  });
  return JSON.parse(JSON.stringify(doc)) as typeof doc;
}

function restoreDraft(state: InfantryState): InfantryState {
  const draft: Partial<InfantryState> = JSON.parse(
    JSON.stringify(pickPersistedInfantryState(state)),
  );
  return { ...createDefaultInfantryState(draft), ...draft };
}

const artillery = 'clan-field-artillery-arrow-iv';
const cyborgs = 'manei-domini-attack-squad-tau-zombie';
const repeated = 'field-gun-century-mhaf-wheeled-ac2';

it('keeps removed installations and their orphaned bins out of a second save with the original source attached', () => {
  const store = createInfantryStore(load(artillery));
  const row = store
    .getState()
    .mountedInstallations!.find((m) => m.name === 'CLArrowIV')!;
  store.getState().removeMountedInstallation(row.id);
  const state = store.getState();
  const first = save(state);
  expect(first.smallUnitEditor.librarySource?.equipment).toHaveLength(3);
  expect(first.equipment).toHaveLength(1);
  const liveWeight = computeInfantryCarryingWeightFromState(state);
  const bv = computeInfantryStateBV(state).final;
  for (const copy of [reopen(first), restoreDraft(state)]) {
    expect(copy.mountedInstallations).toEqual(state.mountedInstallations);
    expect(computeInfantryCarryingWeightFromState(copy)).toEqual(liveWeight);
    const next = save(copy, 'another-id');
    expect(next.equipment).toEqual(first.equipment);
    expect(calculateUnitBV(next)).toBe(bv);
  }
});

it('preserves the exact remaining duplicate assignments and explicit additions through JSON and draft restore', () => {
  const store = createInfantryStore(load(repeated));
  const [first, second, third] = store.getState().fieldGuns;
  store.getState().removeFieldGunAssignment(second.assignmentId!);
  store.getState().addFieldGun(second);
  const state = store.getState();
  const doc = save(state);
  for (const copy of [reopen(doc), restoreDraft(state)]) {
    expect(copy.fieldGuns).toEqual([
      first,
      third,
      expect.objectContaining({ sourceRow: null }),
    ]);
    expect(copy.fieldGuns[2].assignmentId).toBeUndefined();
    expect(save(copy).equipment).toEqual(doc.equipment);
  }
});

it('replaces the set of prosthetic slots and counts, including deletions, even with the stock source attached', () => {
  const state = {
    ...load(cyborgs),
    prostheticEnhancements: { prostheticEnhancement1: 'BALLISTIC' },
    prostheticEnhancementCounts: { prostheticEnhancement1: 1 },
  };
  const first = save(state);
  expect(first.prostheticEnhancements).toEqual(state.prostheticEnhancements);
  expect(first.prostheticEnhancementCounts).toEqual(
    state.prostheticEnhancementCounts,
  );
  for (const copy of [reopen(first), restoreDraft(state)]) {
    expect(copy.prostheticEnhancements).toEqual(state.prostheticEnhancements);
    expect(copy.prostheticEnhancementCounts).toEqual(
      state.prostheticEnhancementCounts,
    );
    const store = createInfantryStore(copy);
    store.getState().setAugmented(false);
    const cleared = reopen(save(store.getState()));
    expect(cleared.prostheticEnhancements).toBeUndefined();
    expect(cleared.prostheticEnhancementCounts).toBeUndefined();
  }
});

it('keeps an explicit movement override while restoring the exact motive and other typed declarations', () => {
  const store = createInfantryStore(
    load('frogmen-blue-water-marine-response-teams-frogmen'),
  );
  store.getState().setGroundMP(7);
  const state = {
    ...store.getState(),
    librarySource: undefined,
    customArmorName: 'Diving suit',
    disposableWeapon: 'Disposable',
    srmMunition: 'Inferno',
  };
  for (const copy of [reopen(save(state)), restoreDraft(state)]) {
    expect(copy.manualMPOverride).toBe(true);
    expect(copy.groundMP).toBe(7);
    expect(copy.motiveDeclaration).toBe(state.motiveDeclaration);
    expect(copy.specializationMask).toBe(state.specializationMask);
    expect(copy.customArmorName).toBe(state.customArmorName);
    expect(copy.armorFlags).toEqual(state.armorFlags);
    expect(copy.disposableWeapon).toBe(state.disposableWeapon);
    expect(copy.srmMunition).toBe(state.srmMunition);
    expect(computeInfantryStateBV(copy)).toEqual(computeInfantryStateBV(state));
  }
});

it('preserves an independently restored beast mount', () => {
  const state = {
    ...load('beast-infantry-kangaroo-sniper'),
    librarySource: undefined,
  };
  expect(state.beastMount).toBeTruthy();
  expect(restoreDraft(state).beastMount).toBe(state.beastMount);
});

it.each([
  { specializationMask: -1 },
  { specializationMask: 8192 },
  { specializationMask: 1.5 },
  { manualMPOverride: 'false' },
  { customArmorDamageDivisor: 0 },
  { prostheticEnhancementCounts: { prostheticEnhancement1: 0 } },
  { armorFlags: [1] },
  { armorFlags: ['specialization'] },
  { prostheticEnhancements: { motion_type: 'Tracked' } },
  { prostheticEnhancementCounts: { squadn: 1 } },
  {
    mountedInstallations: [
      { id: 'a', name: 'Item', equipmentId: 'i', location: 'INVENTED' },
    ],
  },
])(
  'rejects malformed editor facts %j before reconstructing missing values from stock',
  (tamper) => {
    const doc = save(load(cyborgs));
    expect(() =>
      reopen({
        ...doc,
        smallUnitEditor: { ...doc.smallUnitEditor, ...tamper },
      }),
    ).toThrow();
  },
);

it('rejects mismatched assignment links at the saved-document boundary', () => {
  const state = load(repeated);
  const doc = save(state);
  const fieldGuns = [
    { ...state.fieldGuns[0], sourceRow: state.fieldGuns[1].sourceRow },
  ];
  expect(() =>
    reopen({ ...doc, smallUnitEditor: { ...doc.smallUnitEditor, fieldGuns } }),
  ).toThrow(/mismatched/i);
});

it.each([
  { armorFlags: ['squadn'] },
  { prostheticEnhancements: { specialization: '12' } },
  { prostheticEnhancementCounts: { Secondary: 2 } },
])(
  'prevents portable declarations from overwriting unrelated construction inputs %j',
  (fields) => {
    const source = load(cyborgs).librarySource!;
    expect(() => reopen(UnitContract.parse({ ...source, ...fields }))).toThrow(
      /armor flag|prosthetic slot/i,
    );
  },
);
