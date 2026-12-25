import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { useState } from 'react';

import type { IRawSerializedUnit } from '@/services/units/unitLoaderService/types';

import { TargetedSaveUnitDialog } from '@/components/customizer/tabs/MultiUnitTabs';
import mtfSources from '@/services/conversion/__tests__/MTFParser.pinned-sources.json';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { importMTFDefinition } from '@/services/units/importMTFDefinition';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import {
  UnitLoaderService,
  unitLoaderService,
} from '@/services/units/unitLoaderService/unitLoader';
import {
  clearAllStores,
  createUnitFromFullState,
} from '@/stores/unitStoreRegistry';
import { useTabManagerStore } from '@/stores/useTabManagerStore';
import { UnitStoreContext } from '@/stores/useUnitStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { Era } from '@/types/temporal/Era';
import {
  getUnitDraftFingerprint,
  getUnitLibraryFingerprint,
} from '@/unit-editor/unitEditSnapshot';
import { calculateUnitBV } from '@/utils/construction/mechBV/calculator';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';

import zeus from '../../../../../public/data/units/battlemechs/4-clan-invasion/standard/Zeus-X ZEU-X.json';
import { EditorLoadDiagnostics } from '../UnrecoveredCriticalSlotsNotice';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));
jest.mock('@/services/units/UnitNameValidator', () => ({
  unitNameValidator: {
    validateUnitName: jest.fn(async () => ({
      isValid: true,
      isCanonicalConflict: false,
      isCustomConflict: false,
    })),
    buildFullName: (chassis: string, variant: string) =>
      `${chassis} ${variant}`,
  },
}));
// Isolate the save-loss gate from independent construction errors in catalog units.
jest.mock('@/hooks/useUnitValidation', () => ({
  useUnitValidation: () => ({
    isValid: true,
    isLoading: false,
    isValidating: false,
    errorCount: 0,
  }),
}));
jest.mock('@/components/shared/Toast', () => ({
  useToast: () => ({ showToast: jest.fn() }),
}));

beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});
afterEach(() => {
  jest.restoreAllMocks();
  clearAllStores();
  useTabManagerStore.setState({ tabs: [], activeTabId: null });
  localStorage.clear();
});

const cases = [
  [
    'HEAVY_INDUSTRIAL',
    'Heavy Industrial',
    '2-star-league/advanced/Copper CPK-19 SecurityMech',
  ],
  ['PRIMITIVE', 'Primitive', '1-age-of-war/experimental/Gladiator GLD-1R'],
  ['INDUSTRIAL', 'Industrial', '1-age-of-war/advanced/DemolitionMech WI-DM'],
  [
    'IMPACT_RESISTANT',
    'Impact-Resistant',
    '6-dark-age/experimental/Storm Raider STM-R4',
  ],
  ['PATCHWORK', 'Patchwork', '4-clan-invasion/standard/Zeus-X ZEU-X'],
  [
    'HEAT_DISSIPATING',
    'Heat-Dissipating',
    '6-dark-age/experimental/Striker STC-2L',
  ],
  [
    'ANTI_PENETRATIVE_ABLATION',
    'Anti-Penetrative Ablation',
    '6-dark-age/experimental/Nyx NX-110',
  ],
] as const;

function open(file: string, sourceOnlyDraft = false) {
  const source = parseUnit(
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/units/battlemechs', `${file}.json`),
        'utf8',
      ),
    ),
  );
  return openSource(source, 'canonical', sourceOnlyDraft);
}

function openSource(
  source: IRawSerializedUnit,
  sourceKind: 'canonical' | 'custom',
  sourceOnlyDraft = false,
) {
  const state = new UnitLoaderService().mapToUnitState(source, true, {
    source: sourceKind,
    id: source.id,
  });
  if (sourceOnlyDraft) {
    jest
      .spyOn(unitLoaderService, 'loadCanonicalUnit')
      .mockResolvedValue({ success: true, state });
  }
  const store = createUnitFromFullState(state);
  if (sourceOnlyDraft)
    store.setState({
      bvContext: undefined,
      sourceDefinition: { source: 'canonical', id: source.id },
    });
  useTabManagerStore.setState({
    tabs: [
      {
        id: state.id,
        name: state.name,
        tonnage: state.tonnage,
        techBase: state.techBase,
        unitType: state.unitType,
      },
    ],
    activeTabId: state.id,
  });
  const onSave = jest.fn();
  function Editor() {
    const [isOpen, setIsOpen] = useState(false);
    return (
      <UnitStoreContext.Provider value={store}>
        <EditorLoadDiagnostics />
        <button onClick={() => setIsOpen(true)}>Begin save</button>
        <TargetedSaveUnitDialog
          isOpen={isOpen}
          initialChassis={state.chassis}
          initialVariant={state.model}
          currentUnitId={state.id}
          onSave={onSave}
          onCancel={() => setIsOpen(false)}
        />
      </UnitStoreContext.Provider>
    );
  }
  render(<Editor />);
  return {
    store,
    source,
    onSave,
    openSaveDialog: () =>
      fireEvent.click(screen.getByRole('button', { name: 'Begin save' })),
  };
}

it.each(cases)(
  'explains the editor fallback and preserves %s armor without a loss prompt',
  async (type, name, file) => {
    const { store, source, onSave, openSaveDialog } = open(file);
    const before = store.getState();
    expect(source.armor?.type).toBe(type);
    expect(before.sourceDefinition).toEqual({
      source: 'canonical',
      id: source.id,
    });
    expect(before.armorType).toBe(ArmorTypeEnum.STANDARD);
    // The editor warning is visible before opening any save UI or taking a save action.
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onSave).not.toHaveBeenCalled();
    const draft = getUnitDraftFingerprint(before),
      library = getUnitLibraryFingerprint(before);
    const warnings = screen.getAllByRole('note', {
      name: 'Source armor kept read-only',
    });
    expect(warnings).toHaveLength(1);
    for (const warning of warnings) {
      expect(warning).toHaveTextContent(
        `The editor shows Standard armor. Saving keeps ${name} armor unless you change the armor type.`,
      );
      expect(warning).toHaveTextContent(
        'Displayed weight and BV may differ from the original.',
      );
    }
    if (type === 'PATCHWORK') {
      expect(
        within(warnings[0])
          .getAllByRole('listitem')
          .map((item) => item.textContent),
      ).toEqual([
        'Left Arm: Reactive',
        'Right Arm: Reactive',
        'Left Torso: Standard',
        'Right Torso: Standard',
        'Center Torso: Standard',
        'Head: Standard',
        'Left Leg: Reactive',
        'Right Leg: Reactive',
      ]);
    }
    if (type === 'PRIMITIVE') {
      expect(before.unrecoveredCriticalSlots).toEqual([]);
      expect(
        screen.queryByRole('note', {
          name: 'Critical-slot entries lost on save',
        }),
      ).toBeNull();
    }
    openSaveDialog();
    expect(
      screen.queryByRole('note', { name: 'Armor configuration lost on save' }),
    ).toBeNull();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled(),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.queryByRole('button', { name: 'Save anyway' })).toBeNull();
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(getUnitDraftFingerprint(store.getState())).toBe(draft);
    expect(getUnitLibraryFingerprint(store.getState())).toBe(library);
    const saved = serializeCustomUnitState(before, {
      id: 'armor-roundtrip',
      chassis: before.chassis,
      variant: before.model,
      era: Era.LATE_SUCCESSION_WARS,
    });
    // An unedited save keeps the source's armor (row 2.2.35); the editor still
    // shows Standard after reopening, so the warning stays.
    expect(saved.armor.type).toBe(type);
    expect(saved.armor.typeByLocation).toEqual(source.armor?.typeByLocation);
    const reopened = new UnitLoaderService().mapToUnitState(
      parseUnit(saved),
      false,
    );
    expect(reopened.bvContext?.source.armor?.type).toBe(type);
    expect(reopened.armorType).toBe(ArmorTypeEnum.STANDARD);
  },
);

it('shows no armor warning or confirmation for supported Standard armor', async () => {
  const { onSave, openSaveDialog } = open(
    '3-succession-wars/standard/King Crab KGC-0000',
  );
  expect(
    screen.queryByRole('note', { name: 'Source armor kept read-only' }),
  ).toBeNull();
  openSaveDialog();
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled(),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(onSave).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('button', { name: 'Save anyway' })).toBeNull();
});

it('Striker STC-2L distinguishes the armor warning from its six preserved markers', async () => {
  const { store, source, onSave, openSaveDialog } = open(
    '6-dark-age/experimental/Striker STC-2L',
  );
  expect(source.id).toBe('striker-stc-2l');
  expect(source.armor?.type).toBe('HEAT_DISSIPATING');
  expect(store.getState().unrecoveredCriticalSlots).toEqual([]);
  expect(
    store
      .getState()
      .bvContext?.sourceOnlySlots?.map(({ text, location, slot }) => ({
        text,
        location,
        slot,
      })),
  ).toEqual([
    { text: 'IS Heat-Dissipating', location: 'Left Torso', slot: 3 },
    { text: 'IS Heat-Dissipating', location: 'Left Torso', slot: 4 },
    { text: 'IS Heat-Dissipating', location: 'Left Torso', slot: 5 },
    { text: 'IS Heat-Dissipating', location: 'Left Torso', slot: 6 },
    { text: 'IS Heat-Dissipating', location: 'Right Torso', slot: 5 },
    { text: 'IS Heat-Dissipating', location: 'Right Torso', slot: 6 },
  ]);
  function expectArmorWarningOnly(container: HTMLElement) {
    const scope = within(container);
    const armor = scope.getByRole('note', {
      name: 'Source armor kept read-only',
    });
    expect(
      within(armor).getByText(
        'The editor shows Standard armor. Saving keeps Heat-Dissipating armor unless you change the armor type.',
        { exact: true },
      ),
    ).toBeVisible();
    expect(
      scope.queryByRole('note', { name: 'Critical-slot entries lost on save' }),
    ).toBeNull();
  }
  const markers = screen.getByRole('note', {
    name: 'Slots kept from the original file',
  });
  expect(within(markers).getAllByRole('listitem')).toHaveLength(6);
  expect(screen.queryByRole('dialog')).toBeNull();
  expectArmorWarningOnly(document.body);
  expect(onSave).not.toHaveBeenCalled();
  openSaveDialog();
  expect(
    screen.queryByRole('note', { name: 'Armor configuration lost on save' }),
  ).toBeNull();
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled(),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(onSave).toHaveBeenCalledTimes(1);
});

it('keeps Patchwork source identity and per-location types through save/reopen', () => {
  const loader = new UnitLoaderService();
  const state = loader.mapToUnitState(parseUnit(zeus), true);
  expect(state.bvContext?.source.armor?.typeByLocation).toEqual(
    zeus.armor.typeByLocation,
  );
  const saved = serializeCustomUnitState(state, {
    id: zeus.id,
    chassis: state.chassis,
    variant: state.model,
    era: Era.LATE_SUCCESSION_WARS,
  });
  const reopened = loader.mapToUnitState(
    parseUnit(JSON.parse(JSON.stringify(saved))),
    false,
  );
  // An unedited save keeps the source armor (row 2.2.35).
  expect(reopened.bvContext?.source.armor?.type).toBe('PATCHWORK');
  expect(reopened.bvContext?.source.armor?.typeByLocation).toEqual(
    zeus.armor.typeByLocation,
  );
  // mm-data 50f7efef, Zeus X ZEU-X.mtf:44–55. MegaMek 48fcb2f64,
  // BVCalculator.java:359–420,461–463,1489–1496. The editor's Standard
  // fallback must not replace the Reactive limb values in the saved design.
  for (const design of [zeus, saved]) {
    const result = calculateUnitBV(design, zeus.id);
    expect(result.breakdown?.armorBV).toBe(767.5);
    expect(result.bv).toBe(2119);
  }
});

it('updates the warning when the user selects a different supported armor type', async () => {
  const { store, onSave, openSaveDialog } = open(
    '1-age-of-war/experimental/Gladiator GLD-1R',
  );
  expect(
    screen.getAllByRole('note', { name: 'Source armor kept read-only' }),
  ).toHaveLength(1);
  act(() => store.getState().setArmorType(ArmorTypeEnum.REACTIVE));
  expect(
    screen.queryByRole('note', { name: 'Source armor kept read-only' }),
  ).toBeNull();
  openSaveDialog();
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled(),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(onSave).toHaveBeenCalledTimes(1);
});

it('refreshes armor source for a catalog draft even when its critical-slot list is known empty', async () => {
  const { store, openSaveDialog } = open(
    '1-age-of-war/experimental/Gladiator GLD-1R',
    true,
  );
  const before = getUnitDraftFingerprint(store.getState());
  await waitFor(() =>
    expect(
      screen.getAllByRole('note', { name: 'Armor configuration lost on save' }),
    ).toHaveLength(1),
  );
  expect(unitLoaderService.loadCanonicalUnit).toHaveBeenCalledTimes(1);
  expect(store.getState().bvContext).toBeUndefined();
  expect(getUnitDraftFingerprint(store.getState())).toBe(before);
  openSaveDialog();
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled(),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(screen.getByRole('button', { name: 'Save anyway' })).toBeVisible();
});

// Append Heat-Dissipating here when #3345 lands; Heavy Industrial is already
// accepted by main's parser and exercises the same real custom-source path.
it.each([['Heavy Industrial', 'HEAVY_INDUSTRIAL']] as const)(
  'warns on open after importing %s MTF armor, before any save action',
  async (mtfArmor, type) => {
    const mtf = Buffer.from(mtfSources.rows[0].base64, 'base64')
      .toString('utf8')
      .replace(/^Armor:.*$/im, `Armor:${mtfArmor}`);
    const imported = await importMTFDefinition(mtf);
    if (!imported.success) throw new Error(imported.error.message);
    const source = parseUnit(imported.data.definition);
    const { store, onSave, openSaveDialog } = openSource(source, 'custom');
    expect(store.getState().sourceDefinition).toEqual({
      source: 'custom',
      id: source.id,
    });
    expect(store.getState().bvContext?.source.armor?.type).toBe(type);
    expect(store.getState().armorType).toBe(ArmorTypeEnum.STANDARD);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(
      screen.getByRole('note', { name: 'Source armor kept read-only' }),
    ).toHaveTextContent(
      `The editor shows Standard armor. Saving keeps ${mtfArmor} armor unless you change the armor type.`,
    );
    expect(onSave).not.toHaveBeenCalled();
    openSaveDialog();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled(),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.queryByRole('button', { name: 'Save anyway' })).toBeNull();
    expect(onSave).toHaveBeenCalledTimes(1);
  },
);
