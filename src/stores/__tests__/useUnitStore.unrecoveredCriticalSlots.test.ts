import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import {
  draftBeforeFrameSlots,
  sourceOnly,
} from '@/services/units/unitLoaderService/__tests__/criticalSlotSave.test-support';
import {
  loader,
  SCARECROW_LOSS,
  UNI_LOSS,
  save,
  opened,
  libraryState,
  legacyReceipt,
  olderReceipt,
} from '@/services/units/unitLoaderService/__tests__/unrecoveredCriticalSlots.test-helpers';
import { getCriticalSlotsForLocation } from '@/services/units/unitLoaderService/criticalSlotGrid';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import {
  clearAllStores,
  hydrateOrCreateUnit,
} from '@/stores/unitStoreRegistry';
import { createUnitStore } from '@/stores/useUnitStore';
import { getUnitDraftFingerprint } from '@/unit-editor/unitEditSnapshot';

import scarecrow from '../../../public/data/units/battlemechs/6-dark-age/standard/Scarecrow UCU-F4.json';
import uni from '../../../public/data/units/battlemechs/6-dark-age/standard/Uni ATAE-70 ArtilleryMech.json';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});
afterEach(() => {
  clearAllStores();
  localStorage.clear();
});

it('keeps source-only cells through an unrelated edit: Uni ATAE-70 ArtilleryMech', () => {
  const store = createUnitStore(loader.mapToUnitState(parseUnit(uni), false));
  const kept = sourceOnly(store.getState());
  expect(kept).toHaveLength(UNI_LOSS.length);
  store.getState().setHeatSinkCount(store.getState().heatSinkCount + 1);
  expect(store.getState().isModified).toBe(true);
  const saved = save(store.getState());
  for (const { text, location, slot } of kept)
    expect(
      getCriticalSlotsForLocation(saved.criticalSlots, location)?.[slot],
    ).toBe(text);
});

it('retains the loader list through browser draft hydration without changing the fingerprint', () => {
  const state = loader.mapToUnitState(parseUnit(scarecrow), true);
  const before = getUnitDraftFingerprint(state);
  createUnitStore(state).setState({ isModified: false });
  const restored = hydrateOrCreateUnit(state.id, {
    name: state.name,
    tonnage: state.tonnage,
    techBase: state.techBase,
  }).getState();
  expect(restored.unrecoveredCriticalSlots).toEqual(
    state.unrecoveredCriticalSlots,
  );
  // 1.2.3a: the hydrated draft can still write its source-only cells back.
  expect(sourceOnly(draftBeforeFrameSlots(state))).toHaveLength(
    SCARECROW_LOSS.length,
  );
  expect(restored.bvContext?.sourceOnlySlots).toEqual(
    state.bvContext?.sourceOnlySlots,
  );
  expect(getUnitDraftFingerprint(restored)).toBe(before);
});

describe('library receipts from before the S1 writer version', () => {
  it('(b) reads the same receipt after a real edit as changed', () => {
    const store = createUnitStore(opened());
    const receipt = legacyReceipt(store.getState());
    store.setState({ librarySave: receipt });
    store.getState().setHeatSinkCount(store.getState().heatSinkCount + 1);
    expect(store.getState().isModified).toBe(true);
    expect(libraryState(store.getState())).toBe('changed');
  });
});

describe('library receipts from before the PR-D1 writer version', () => {
  it.each([
    ['a version-1 receipt', 1],
    ['a legacy receipt', undefined],
  ] as const)(
    'reads %s after a real edit as changed',
    (_label, writerVersion) => {
      const store = createUnitStore(opened());
      store.setState({
        librarySave: olderReceipt(store.getState(), writerVersion),
      });
      store.getState().setHeatSinkCount(store.getState().heatSinkCount + 1);
      expect(store.getState().isModified).toBe(true);
      expect(libraryState(store.getState())).toBe('changed');
    },
  );
});
