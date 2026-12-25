import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react';

import { AerospaceArmorTab } from '@/components/customizer/aerospace/AerospaceArmorTab';
import { AerospaceStatusBar } from '@/components/customizer/aerospace/AerospaceStatusBar';
import { CustomizerConfirmationProvider } from '@/components/customizer/dialogs/CustomizerConfirmationProvider';
import { isLibrarySaveSupported } from '@/components/customizer/tabs/MultiUnitTabsUnitState';
import { getSavedHistoryDisabledReason } from '@/components/customizer/tabs/savedHistoryAccess';
import { useDialogHandlers } from '@/components/customizer/tabs/useMultiUnitTabsController.dialogs';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import {
  definition,
  groups,
  semantic,
  identity,
  nativeSmallCraft,
} from '@/services/units/unitLoaderService/__tests__/aerospaceSave.test-helpers';
import { mapAerospaceDefinitionToState } from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { UnitRepository } from '@/services/units/UnitRepository';
import { getAerospaceStore } from '@/stores/aerospaceStoreRegistry';
import {
  AerospaceStoreContext,
  createAerospaceStore,
} from '@/stores/useAerospaceStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { EngineType } from '@/types/construction/EngineType';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { UnitContract } from '@/types/contracts';
import { Era, getEraForYear } from '@/types/temporal/Era';
import {
  AerospaceCockpitType,
  AerospaceEngineType,
} from '@/types/unit/AerospaceInterfaces';
import { AerospaceMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { BayType } from '@/types/unit/CapitalShipInterfaces';
import { aerospaceEngineRatingForDesign } from '@/utils/construction/aerospace/engineRating';
import {
  getEditorSaveEra,
  serializeCustomAerospaceState,
} from '@/utils/serialization/CustomUnitSerializer';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: jest.requireActual(
    '@/__tests__/helpers/officialEquipmentDiskReader.test-helpers',
  ).readOfficialEquipmentJson,
}));
jest.mock('@/components/shared/Toast', () => ({
  useToast: () => ({ showToast: jest.fn() }),
}));
jest.mock('@/services/units/CustomUnitApiService', () => ({
  customUnitApiService: {
    getById: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
  },
}));
jest.mock('@/stores/aerospaceStoreRegistry', () => ({
  getAerospaceStore: jest.fn(),
}));

it.each([
  UnitType.AEROSPACE,
  UnitType.CONVENTIONAL_FIGHTER,
  UnitType.SMALL_CRAFT,
])('allows %s library saves', (type) =>
  expect(isLibrarySaveSupported(type)).toBe(true),
);
it.each([
  UnitType.DROPSHIP,
  UnitType.JUMPSHIP,
  UnitType.WARSHIP,
  UnitType.SPACE_STATION,
])('keeps %s read-only', (type) =>
  expect(isLibrarySaveSupported(type)).toBe(false),
);

it.each([...groups])(
  'persists edited %s fields and reopens through the production loader',
  async (_subtype, rows) => {
    getSQLiteService({ path: ':memory:' }).initialize();
    try {
      const original = mapAerospaceDefinitionToState(definition(rows[0]));
      const edited = {
        ...original,
        armorTonnage: 17.25,
        engineRating: aerospaceEngineRatingForDesign({
          ...original,
          safeThrust: 13,
          cockpitType: AerospaceCockpitType.COMMAND_CONSOLE,
        }),
        // FixedWingSupport.java:169-196 (48fcb2f64) prices points from the
        // engine tech rating. This case exercises an unpriced point edit.
        ...(original.isFixedWingSupport
          ? { engineTechRating: undefined, fuelTons: undefined }
          : { fuelTons: 9.125 }),
        engineType: EngineType.XL_CLAN,
        aerospaceEngineType: AerospaceEngineType.XL,
        motionType: AerospaceMotionType.SPHEROID,
        safeThrust: 13,
        maxThrust: 21,
        fuelPoints: 777,
        heatSinks: 17,
        heatSinkPool: 34,
        doubleHeatSinks: true,
        cockpitType: AerospaceCockpitType.COMMAND_CONSOLE,
        isOmni: true,
        hasBombBay: true,
        bombCapacity: 23,
        structuralIntegrity: 31,
        hasReinforcedCockpit: true,
        hasEjectionSeat: false,
        crew: { crew: 12, passengers: 7, marines: 3, quartersTons: 101.25 },
        bays: [
          { type: BayType.CARGO, capacity: 12.75, doors: 2, bayNumber: 4 },
        ],
        equipment: original.equipment.map((mount, i) => ({
          ...mount,
          id: `edited-${i}`,
          name: `(R) retained ${mount.name}`,
          isRearMounted: i % 2 === 0,
          linkedAmmoId: i === 0 ? 'edited-1' : i === 1 ? 'mount-0' : undefined,
        })),
      };
      const saved = serializeCustomAerospaceState(edited, {
        ...identity(edited),
        era: Era.DARK_AGE,
      });
      expect(saved.id).toBe(edited.id);
      expect(saved.unitType).toBe(edited.unitType);
      expect(saved.era).toBe(Era.DARK_AGE);
      expect(saved.fuel).toBe(777);
      expect(saved.subType).toBe(_subtype);
      expect(saved).toMatchObject({
        engine: { type: 'CLAN_XL' },
        cockpit: 'COMMAND_CONSOLE',
        structuralIntegrity: 31,
        equipment: edited.equipment.map((mount) => ({
          name: mount.name,
          isRearMounted: mount.isRearMounted,
        })),
      });
      expect(saved.engine).not.toHaveProperty('rating');
      expect(saved.armor?.byArc).toHaveProperty(
        _subtype === 'SmallCraft' ? 'LEFT_SIDE' : 'LEFT_WING',
      );
      const repository = new UnitRepository();
      const created = repository.create({
        chassis: edited.chassis,
        variant: edited.model,
        data: { ...saved },
      });
      if (!created.success) throw new Error(created.error.message);
      expect(repository.list()[0].family).toBe('aerospace');
      jest
        .mocked(customUnitApiService.getById)
        .mockResolvedValue(
          JSON.parse(repository.getById(created.data.id)!.data),
        );
      const loaded = await new UnitLoaderService().loadCustomUnit(
        created.data.id,
        'aerospace',
      );
      if (loaded.familyState?.store !== 'aerospace')
        throw new Error(JSON.stringify(loaded));
      // This call deliberately overrides the source era. The next save must
      // preserve that new label while keeping the rest of the design intact.
      expect(getEditorSaveEra(loaded.familyState.state)).toBe(Era.DARK_AGE);
      expect(semantic(loaded.familyState.state)).toEqual(
        semantic({
          ...edited,
          sourcePublication: {
            role: edited.sourcePublication?.role,
            source: edited.sourcePublication?.source,
            ...(getEraForYear(edited.year) === Era.DARK_AGE
              ? {}
              : { year: edited.year, era: Era.DARK_AGE }),
          },
        }),
      );
      if (edited.equipment.length > 1)
        expect(loaded.familyState.state.equipment[0].linkedAmmoId).toBe(
          loaded.familyState.state.equipment[1].id,
        );
      const invalid = {
        ...saved,
        aerospaceEditor: { ...saved.aerospaceEditor, fuelTons: 'invalid' },
      };
      const parsed = UnitContract.parse(invalid);
      if (!isDefinitionForFamily('aerospace', parsed))
        throw new Error('Wrong family');
      expect(() => mapAerospaceDefinitionToState(parsed)).toThrow();
    } finally {
      resetSQLiteService();
    }
  },
);

it.each([...groups])(
  'saves %s through its aerospace store and retains concurrent edits',
  async (_subtype, rows) => {
    const state = mapAerospaceDefinitionToState(definition(rows[0]));
    const store = createAerospaceStore(state);
    jest.mocked(getAerospaceStore).mockReturnValue(store);
    const tab = {
      id: state.id,
      name: state.name,
      tonnage: state.tonnage,
      techBase: state.techBase,
      unitType: state.unitType,
    };
    let resolveSave: (value: {
      success: boolean;
      id: string;
      version: number;
    }) => void = () => undefined;
    jest.mocked(customUnitApiService.create).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSave = resolve;
        }),
    );
    const { result } = renderHook(() =>
      useDialogHandlers(jest.fn(), jest.fn(), () => tab),
    );
    act(() => result.current.openSaveDialog(state.id));
    expect(result.current.saveDialog.isOpen).toBe(true);
    let pending: Promise<void>;
    act(() => {
      pending = result.current.handleSaveDialogSave(state.chassis, state.model);
    });
    expect(customUnitApiService.create).toHaveBeenCalledWith(
      expect.objectContaining({
        family: 'aerospace',
        unitType: state.unitType,
      }),
      state.chassis,
      state.model,
    );
    const nextPoints = state.fuelPoints + 1;
    act(() => {
      if (state.isFixedWingSupport) store.getState().setFuelPoints(nextPoints);
      else store.getState().setFuelTons(11);
    });
    await act(async () => {
      resolveSave({ success: true, id: 'custom-aero', version: 1 });
      await pending;
    });
    if (state.isFixedWingSupport) {
      expect(store.getState().fuelPoints).toBe(nextPoints);
    } else {
      expect(store.getState().fuelTons).toBe(11);
    }
    expect(store.getState().isModified).toBe(true);
    jest
      .mocked(customUnitApiService.create)
      .mockResolvedValue({ success: true, id: 'custom-aero', version: 2 });
    act(() => result.current.openSaveDialog(state.id));
    await act(async () => {
      await result.current.handleSaveDialogSave(state.chassis, state.model);
    });
    expect(store.getState().isModified).toBe(false);
    expect(getSavedHistoryDisabledReason(tab)).toMatch(/not available/);
  },
);

// MML 62bf193 UnitUtil.getMaxArmor:900-917 returns null for SmallCraft.
// MegaMek 48fcb2f64 TestSmallCraft:99-139 limits total armor, not each side.
it.each(['AERODYNE', 'SPHEROID'])(
  'edits small-craft Side armor through the real %s tab and saves/reopens it',
  async (motionType) => {
    const row = groups.get('SmallCraft')!.find((candidate) => {
      const value = definition(candidate);
      return (
        value.motionType === motionType && value.armor?.type === 'AEROSPACE'
      );
    })!;
    const original = mapAerospaceDefinitionToState(definition(row));
    const store = createAerospaceStore(original);
    getSQLiteService({ path: ':memory:' }).initialize();
    try {
      render(
        <CustomizerConfirmationProvider
          scope={{ unitId: original.id, unitType: original.unitType }}
        >
          <AerospaceStoreContext.Provider value={store}>
            <AerospaceArmorTab />
          </AerospaceStoreContext.Provider>
        </CustomizerConfirmationProvider>,
      );
      const left = screen.getByTestId(
        `aerospace-arc-input-${AerospaceLocation.LEFT_WING}`,
      );
      const right = screen.getByTestId(
        `aerospace-arc-input-${AerospaceLocation.RIGHT_WING}`,
      );
      expect((left as HTMLInputElement).disabled).toBe(false);
      expect(left.hasAttribute('max')).toBe(false);
      expect(right.hasAttribute('max')).toBe(false);
      fireEvent.change(left, { target: { value: '80' } });
      fireEvent.change(right, { target: { value: '81' } });
      expect(
        store.getState().armorAllocation[AerospaceLocation.LEFT_WING],
      ).toBe(80);
      expect(
        store.getState().armorAllocation[AerospaceLocation.RIGHT_WING],
      ).toBe(81);

      const edited = store.getState();
      const saved = serializeCustomAerospaceState(edited, identity(edited));
      expect(saved.armor?.byArc).toMatchObject({
        LEFT_SIDE: 80,
        RIGHT_SIDE: 81,
      });
      const repository = new UnitRepository();
      const created = repository.create({
        chassis: edited.chassis,
        variant: edited.model,
        data: { ...saved },
      });
      if (!created.success) throw new Error(created.error.message);
      jest
        .mocked(customUnitApiService.getById)
        .mockResolvedValue(
          JSON.parse(repository.getById(created.data.id)!.data),
        );
      const loaded = await new UnitLoaderService().loadCustomUnit(
        created.data.id,
        'aerospace',
      );
      if (loaded.familyState?.store !== 'aerospace')
        throw new Error(JSON.stringify(loaded));
      expect(loaded.familyState.state.armorAllocation).toEqual(
        edited.armorAllocation,
      );
    } finally {
      cleanup();
      resetSQLiteService();
    }
  },
);

it('censuses all 39 catalog small craft through editable location inputs and saved reloads', () => {
  const rows = groups.get('SmallCraft')!;
  expect(rows).toHaveLength(39);
  expect(nativeSmallCraft).toHaveLength(6);
  const shapes = { AERODYNE: 0, SPHEROID: 0 };
  for (const row of rows) {
    const source = definition(row);
    const state = mapAerospaceDefinitionToState(source);
    const store = createAerospaceStore(state);
    shapes[source.motionType === 'SPHEROID' ? 'SPHEROID' : 'AERODYNE']++;
    try {
      render(
        <CustomizerConfirmationProvider
          scope={{ unitId: state.id, unitType: state.unitType }}
        >
          <AerospaceStoreContext.Provider value={store}>
            <AerospaceArmorTab />
          </AerospaceStoreContext.Provider>
        </CustomizerConfirmationProvider>,
      );
      for (const location of [
        AerospaceLocation.NOSE,
        AerospaceLocation.LEFT_WING,
        AerospaceLocation.RIGHT_WING,
        AerospaceLocation.AFT,
      ]) {
        const input = screen.getByTestId(
          `aerospace-arc-input-${location}`,
        ) as HTMLInputElement;
        const original = state.armorAllocation[location] ?? 0;
        expect({
          id: row.id,
          location,
          disabled: input.disabled,
          max: input.getAttribute('max'),
        }).toEqual({ id: row.id, location, disabled: false, max: null });
        fireEvent.change(input, { target: { value: String(original + 1) } });
        expect(store.getState().armorAllocation[location]).toBe(original + 1);
        fireEvent.change(input, { target: { value: String(original) } });
        expect(store.getState().armorAllocation[location]).toBe(original);
      }
      const saved = serializeCustomAerospaceState(
        store.getState(),
        identity(state),
      );
      if (!isDefinitionForFamily('aerospace', saved))
        throw new Error('Saved wrong family');
      expect(saved.armor?.type).toBe(source.armor?.type);
      const reopened = mapAerospaceDefinitionToState(saved);
      expect(reopened.armorAllocation).toEqual(state.armorAllocation);
      expect(reopened.armorTonnage).toBe(state.armorTonnage);
    } finally {
      cleanup();
      localStorage.removeItem(`megamek-aerospace-${state.id}`);
    }
  }
  expect(shapes).toEqual({ AERODYNE: 31, SPHEROID: 8 });
});

it('reports the small-craft status without a false negative at 836 legal armor points', () => {
  const row = groups
    .get('SmallCraft')!
    .find((entry) => entry.id === 'ares-attack-craft-mark-ix')!;
  const state = mapAerospaceDefinitionToState(definition(row));
  const store = createAerospaceStore(state);
  try {
    render(
      <CustomizerConfirmationProvider
        scope={{ unitId: state.id, unitType: state.unitType }}
      >
        <AerospaceStoreContext.Provider value={store}>
          <AerospaceArmorTab />
          <AerospaceStatusBar />
        </AerospaceStoreContext.Provider>
      </CustomizerConfirmationProvider>,
    );
    fireEvent.click(screen.getByTestId('aerospace-armor-maximize'));
    const input = screen.getByTestId(
      `aerospace-arc-input-${AerospaceLocation.LEFT_WING}`,
    );
    fireEvent.change(input, { target: { value: '478' } });
    expect(screen.getByTestId('aerospace-armor-allocated').textContent).toBe(
      '836',
    );
    const counter = screen.getByText('Armor', { exact: true }).parentElement;
    expect(counter?.textContent).toContain('836');
    expect(counter?.textContent).not.toMatch(/-\d/);
  } finally {
    cleanup();
    localStorage.removeItem(`megamek-aerospace-${state.id}`);
  }
});

it.each([
  ArmorTypeEnum.FERRO_FIBROUS_IS,
  ArmorTypeEnum.FERRO_FIBROUS_CLAN,
  ArmorTypeEnum.LIGHT_FERRO,
  ArmorTypeEnum.HEAVY_FERRO,
])(
  'reopens an older shared armor tag after a small-craft armor-type edit: %s',
  (armorType) => {
    const row = groups
      .get('SmallCraft')!
      .find((entry) => entry.id === 'ares-attack-craft-mark-ix')!;
    const store = createAerospaceStore(
      mapAerospaceDefinitionToState(definition(row)),
    );
    store.getState().setArmorType(armorType);
    expect(store.getState().smallCraftArmorType).toBeUndefined();
    const saved = serializeCustomAerospaceState(
      store.getState(),
      identity(store.getState()),
    );
    if (!isDefinitionForFamily('aerospace', saved))
      throw new Error('Saved wrong family');
    const reopened = mapAerospaceDefinitionToState(saved);
    expect(reopened.armorType).toBe(armorType);
    expect(reopened.armorAllocation).toEqual(store.getState().armorAllocation);
  },
);
