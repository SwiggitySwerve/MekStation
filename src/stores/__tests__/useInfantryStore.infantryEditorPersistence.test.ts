import {
  reopen,
  load,
  save,
  restoreDraft,
  cyborgs,
  repeated,
} from '@/services/units/unitLoaderService/__tests__/infantryEditorPersistence.test-helpers';
import {
  addGun,
  removeGuns,
} from '@/stores/__tests__/fieldGunEdits.test-helpers';
import { createInfantryStore } from '@/stores/useInfantryStore';
import { computeInfantryStateBV } from '@/unit-editor/infantryState';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import { computeInfantryCarryingWeightFromState } from '@/utils/construction/infantry/carryingWeight';

const artillery = 'clan-field-artillery-arrow-iv';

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
  removeGuns(store, (gun) => gun.assignmentId === second.assignmentId!);
  addGun(store, second);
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
