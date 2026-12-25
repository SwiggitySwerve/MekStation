import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { TabInfo } from '@/stores/useTabManagerStore';

import { TargetedSaveUnitDialog } from '@/components/customizer/tabs/MultiUnitTabs';
import { getLibrarySaveTarget } from '@/components/customizer/tabs/unitLibrarySave';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import {
  byPosition,
  draftBeforeFrameSlots,
  sourceOnly,
} from '@/services/units/unitLoaderService/__tests__/criticalSlotSave.test-support';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import fixture from '@/stores/unit/__tests__/fixtures/unit-save-fingerprints-7c8579e19.json';
import {
  clearAllStores,
  hydrateOrCreateUnit,
} from '@/stores/unitStoreRegistry';
import { UnitStoreContext, createNewUnitStore } from '@/stores/useUnitStore';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { MovementEnhancementType } from '@/types/construction/MovementEnhancement';
import { TechBase } from '@/types/enums/TechBase';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { getUnitDraftFingerprint } from '@/unit-editor/unitEditSnapshot';
import { createEnhancementEquipmentList } from '@/utils/equipment/enhancementEquipmentUtils';

import locust from '../../../../../public/data/units/battlemechs/3-succession-wars/advanced/Locust LCT-1L.json';
import scarecrow from '../../../../../public/data/units/battlemechs/6-dark-age/standard/Scarecrow UCU-F4.json';
import { EditorLoadDiagnostics } from '../UnrecoveredCriticalSlotsNotice';

const mockReadCanonical = jest.fn();
jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: () => ({
    hasFamily: async () => true,
    getById: mockReadCanonical,
    invalidateUnit: jest.fn(),
  }),
}));
jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));
jest.mock('@/hooks/useUnitValidation', () => ({
  useUnitValidation: () => ({
    isValid: true,
    isLoading: false,
    isValidating: false,
    errorCount: 0,
  }),
}));
jest.mock('@/services/units/UnitNameValidator', () => ({
  unitNameValidator: {
    validateUnitName: async () => ({
      isValid: true,
      isCanonicalConflict: false,
      isCustomConflict: false,
    }),
    buildFullName: (chassis: string, variant: string) =>
      `${chassis} ${variant}`,
  },
}));

// Literal version-0 pre-tracking draft; there is deliberately no source or loss list.
const LEGACY_IMPORTED_DRAFT =
  '{"state":{"id":"77777777-7777-4777-8777-777777777777","name":"Imported X","chassis":"Imported","model":"X","tonnage":50,"techBase":"Inner Sphere"},"version":0}';

it('keeps an absent legacy field unknown through the native Zustand rehydrate path too', async () => {
  const id = '77777777-7777-4777-8777-777777777777';
  const store = createNewUnitStore({
    id,
    name: 'New',
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
  });
  expect(store.getState().unrecoveredCriticalSlots).toEqual([]);
  localStorage.setItem(`megamek-unit-${id}`, LEGACY_IMPORTED_DRAFT);
  const persistedStore = store as typeof store & {
    persist: { rehydrate(): Promise<void> };
  };
  await persistedStore.persist.rehydrate();
  expect(store.getState().unrecoveredCriticalSlots).toBeUndefined();
});

beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});
beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
});
afterEach(() => clearAllStores());

it('waits for the one catalog refresh before saving and ignores its result after unmount', async () => {
  const sample = fixture.cases[0];
  const raw = sample.rawDraft.replaceAll('fixture-source', 'scarecrow-ucu-f4');
  const envelope = JSON.parse(raw) as { state: { id: string } };
  localStorage.setItem(`megamek-unit-${envelope.state.id}`, raw);
  const store = hydrateOrCreateUnit(envelope.state.id, {
    name: 'Fallback',
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
  });
  let finish: (value: typeof scarecrow) => void = () => {
    throw new Error('Missing source request');
  };
  mockReadCanonical.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const save = jest.fn();
  const view = render(
    <>
      <UnitStoreContext.Provider value={store}>
        <EditorLoadDiagnostics />
      </UnitStoreContext.Provider>
      <TargetedSaveUnitDialog
        isOpen
        currentUnitId={envelope.state.id}
        initialChassis="Old"
        initialVariant="X"
        onSave={save}
        onCancel={jest.fn()}
      />
    </>,
  );
  await waitFor(() => expect(mockReadCanonical).toHaveBeenCalledTimes(1));
  // The refresh never disables Save: the click waits for it, visibly.
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(
    screen.getByText(
      'Checking the design… the save will continue when the check finishes.',
    ),
  ).toBeInTheDocument();
  expect(save).not.toHaveBeenCalled();
  view.unmount();
  await act(async () => {
    finish(scarecrow);
  });
  expect(store.getState().unrecoveredCriticalSlots).toBeUndefined();
  expect(save).not.toHaveBeenCalled();
});

it('ends a save that waits on a source that never loads with a visible error', async () => {
  const sample = fixture.cases[0];
  const raw = sample.rawDraft.replaceAll('fixture-source', 'scarecrow-ucu-f4');
  const envelope = JSON.parse(raw) as { state: { id: string } };
  localStorage.setItem(`megamek-unit-${envelope.state.id}`, raw);
  const store = hydrateOrCreateUnit(envelope.state.id, {
    name: 'Fallback',
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
  });
  mockReadCanonical.mockImplementation(() => new Promise(() => undefined));
  const save = jest.fn();
  render(
    <>
      <UnitStoreContext.Provider value={store}>
        <EditorLoadDiagnostics />
      </UnitStoreContext.Provider>
      <TargetedSaveUnitDialog
        isOpen
        currentUnitId={envelope.state.id}
        initialChassis="Old"
        initialVariant="X"
        onSave={save}
        onCancel={jest.fn()}
      />
    </>,
  );
  await waitFor(() => expect(mockReadCanonical).toHaveBeenCalledTimes(1));
  jest.useFakeTimers();
  try {
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(
      screen.getByText(
        'Checking the design… the save will continue when the check finishes.',
      ),
    ).toBeInTheDocument();
    act(() => jest.advanceTimersByTime(15_000));
    expect(
      screen
        .getByText(
          'The design check did not finish, so the unit was not saved. Try saving again.',
        )
        .closest('[role="alert"]'),
    ).toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
  } finally {
    jest.useRealTimers();
  }
});

it('hydrates a literal U3 pre-PR draft and recomputes an absent list from its catalog id through the real loader', async () => {
  const sample = fixture.cases[0];
  // Change only the source pointer of the existing literal, never regenerate it.
  const raw = sample.rawDraft.replaceAll('fixture-source', 'scarecrow-ucu-f4');
  const envelope = JSON.parse(raw) as { state: { id: string } };
  localStorage.setItem(`megamek-unit-${envelope.state.id}`, raw);
  const store = hydrateOrCreateUnit(envelope.state.id, {
    name: 'Fallback',
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
  });
  expect(store.getState().unrecoveredCriticalSlots).toBeUndefined();
  const before = getUnitDraftFingerprint(store.getState());
  mockReadCanonical.mockResolvedValue(scarecrow);
  render(
    <UnitStoreContext.Provider value={store}>
      <EditorLoadDiagnostics />
    </UnitStoreContext.Provider>,
  );
  const loaded = new UnitLoaderService().mapToUnitState(
    parseUnit(scarecrow),
    true,
  );
  // This old draft has no source grid to write back. Even cells the new
  // loader can retain on a fresh open are genuine losses on this draft.
  const expected = sourceOnly(draftBeforeFrameSlots(loaded));
  expect(expected).toHaveLength(16);
  expect(store.getState().bvContext?.sourceOnlySlots).toBeUndefined();
  await waitFor(() =>
    expect(byPosition(store.getState().unrecoveredCriticalSlots ?? [])).toEqual(
      byPosition(expected),
    ),
  );
  expect(mockReadCanonical).toHaveBeenCalledWith('scarecrow-ucu-f4', {
    family: 'battlemechs',
    strict: true,
  });
  expect(getUnitDraftFingerprint(store.getState())).toBe(before);
  // Bloodhound/CASE II are recovered since PR-D1; Chameleon still is not.
  expect(screen.getByRole('note')).toHaveTextContent(
    'Chameleon Light Polarization Shield',
  );
  expect(screen.getAllByRole('listitem')).toHaveLength(16);
});

it('hydrates a literal pre-PR imported draft without a source and warns before allowing save', async () => {
  const id = '77777777-7777-4777-8777-777777777777';
  localStorage.setItem(`megamek-unit-${id}`, LEGACY_IMPORTED_DRAFT);
  const store = hydrateOrCreateUnit(id, {
    name: 'Fallback',
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
  });
  expect(store.getState().unrecoveredCriticalSlots).toBeUndefined();
  const before = getUnitDraftFingerprint(store.getState());
  const save = jest.fn();
  render(
    <TargetedSaveUnitDialog
      isOpen
      currentUnitId={id}
      initialChassis="Imported"
      initialVariant="X"
      onSave={save}
      onCancel={jest.fn()}
    />,
  );
  expect(screen.getByRole('note')).toHaveTextContent(
    'This draft predates critical-slot loss tracking and may be missing critical-slot entries.',
  );
  const button = screen.getByRole('button', { name: 'Save' });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  expect(save).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Save anyway' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(getUnitDraftFingerprint(store.getState())).toBe(before);
  expect(store.getState().unrecoveredCriticalSlots).toBeUndefined();
  expect(mockReadCanonical).not.toHaveBeenCalled();
});

// Literal version-0 Locust LCT-1L draft written before Triple Strength Myomer
// recovery: the old loader dropped the six cells, so there is no enhancement,
// no myomer mount and no loss list.
const LEGACY_LOCUST_DRAFT =
  '{"state":{"id":"88888888-8888-4888-8888-888888888888","name":"Locust LCT-1L","chassis":"Locust","model":"LCT-1L","tonnage":20,"techBase":"Inner Sphere","sourceDefinition":{"source":"canonical","id":"locust-lct-1l"},"engineType":"Standard Fusion","engineRating":160,"enhancement":null,"equipment":[]},"version":0}';
const LOCUST_ID = '88888888-8888-4888-8888-888888888888';
const LOCUST_TSM = [0, 1, 2].flatMap((slot) =>
  [MechLocation.LEFT_TORSO, MechLocation.RIGHT_TORSO].map((location) => ({
    text: 'Triple Strength Myomer',
    location,
    slot,
  })),
);
const battleMechTab = () => ({ unitType: UnitType.BATTLEMECH }) as TabInfo;

function openLocustDraft(raw: string) {
  localStorage.setItem(`megamek-unit-${LOCUST_ID}`, raw);
  const store = hydrateOrCreateUnit(LOCUST_ID, {
    name: 'Fallback',
    tonnage: 20,
    techBase: TechBase.INNER_SPHERE,
  });
  mockReadCanonical.mockResolvedValue(locust);
  return store;
}

it('lists Triple Strength Myomer the current loader recovers but a literal legacy Locust draft lacks, and refuses its save', async () => {
  // The current loader installs the myomer on a fresh open, so neither its
  // loss list nor its read-only placements name these cells.
  const fresh = new UnitLoaderService().mapToUnitState(parseUnit(locust), true);
  expect(fresh.enhancement).toBe(MovementEnhancementType.TSM);
  expect(fresh.unrecoveredCriticalSlots).toEqual([]);
  const store = openLocustDraft(LEGACY_LOCUST_DRAFT);
  expect(store.getState().unrecoveredCriticalSlots).toBeUndefined();
  expect(store.getState().enhancement).toBeNull();
  const before = getUnitDraftFingerprint(store.getState());
  render(
    <UnitStoreContext.Provider value={store}>
      <EditorLoadDiagnostics />
    </UnitStoreContext.Provider>,
  );
  await waitFor(() =>
    expect(store.getState().unrecoveredCriticalSlots).toBeDefined(),
  );
  expect(store.getState().unrecoveredCriticalSlots).toEqual(
    expect.arrayContaining(LOCUST_TSM),
  );
  expect(store.getState().unrecoveredCriticalSlots).toHaveLength(6);
  // The refresh reports the loss; it never installs the source's myomer.
  expect(store.getState().enhancement).toBeNull();
  expect(store.getState().equipment).toEqual([]);
  expect(getUnitDraftFingerprint(store.getState())).toBe(before);
  expect(
    screen.getByRole('note', { name: 'Critical-slot entries lost on save' }),
  ).toHaveTextContent('Triple Strength Myomer');
  const target = getLibrarySaveTarget(LOCUST_ID, battleMechTab);
  expect(target).toEqual({
    kind: 'refused',
    reason: expect.stringContaining(
      'Reopen the original design from your library or the catalog',
    ),
  });
});

it('adds no myomer loss to a legacy draft that installs Triple Strength Myomer', async () => {
  const store = openLocustDraft(
    LEGACY_LOCUST_DRAFT.replace(
      '"enhancement":null',
      `"enhancement":"${MovementEnhancementType.TSM}"`,
    ),
  );
  render(
    <UnitStoreContext.Provider value={store}>
      <EditorLoadDiagnostics />
    </UnitStoreContext.Provider>,
  );
  await waitFor(() =>
    expect(store.getState().unrecoveredCriticalSlots).toBeDefined(),
  );
  expect(store.getState().unrecoveredCriticalSlots).toEqual([]);
  expect(getLibrarySaveTarget(LOCUST_ID, battleMechTab)).toMatchObject({
    kind: 'ready',
  });
});

it('keeps a deliberate myomer removal from a current tracked draft saveable', async () => {
  const store = openLocustDraft(
    LEGACY_LOCUST_DRAFT.replace(
      '"equipment":[]',
      '"equipment":[],"unrecoveredCriticalSlots":[]',
    ),
  );
  render(
    <UnitStoreContext.Provider value={store}>
      <EditorLoadDiagnostics />
    </UnitStoreContext.Provider>,
  );
  await waitFor(() => expect(mockReadCanonical).toHaveBeenCalledTimes(1));
  // The source is read for display only; the tracked list stays the draft's.
  await act(async () => undefined);
  expect(store.getState().unrecoveredCriticalSlots).toEqual([]);
  expect(store.getState().enhancement).toBeNull();
  expect(getLibrarySaveTarget(LOCUST_ID, battleMechTab)).toMatchObject({
    kind: 'ready',
  });
});

it('adds no myomer loss to a legacy draft that holds its own myomer mounts', async () => {
  const store = openLocustDraft(LEGACY_LOCUST_DRAFT);
  const mounts = createEnhancementEquipmentList(
    MovementEnhancementType.TSM,
    20,
    TechBase.INNER_SPHERE,
    0,
  );
  expect(mounts).toHaveLength(6);
  store.setState({ equipment: mounts });
  render(
    <UnitStoreContext.Provider value={store}>
      <EditorLoadDiagnostics />
    </UnitStoreContext.Provider>,
  );
  await waitFor(() =>
    expect(store.getState().unrecoveredCriticalSlots).toBeDefined(),
  );
  expect(store.getState().unrecoveredCriticalSlots).toEqual([]);
});
