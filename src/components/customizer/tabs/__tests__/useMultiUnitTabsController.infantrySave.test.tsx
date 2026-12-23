import { act, renderHook } from '@testing-library/react';

import {
  getLibrarySaveStore,
  isLibrarySaveSupported,
} from '@/components/customizer/tabs/MultiUnitTabsUnitState';
import { getSavedHistoryDisabledReason } from '@/components/customizer/tabs/savedHistoryAccess';
import { useDialogHandlers } from '@/components/customizer/tabs/useMultiUnitTabsController.dialogs';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import {
  rows,
  definition,
  mapped,
  semantic,
  identity,
  inspected,
} from '@/services/units/unitLoaderService/__tests__/infantrySave.test-helpers';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { UnitRepository } from '@/services/units/UnitRepository';
import { getInfantryStore } from '@/stores/infantryStoreRegistry';
import { createInfantryStore } from '@/stores/useInfantryStore';
import { UnitContract } from '@/types/contracts';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  InfantryArmorKit,
  InfantrySpecialization,
} from '@/types/unit/PersonnelInterfaces';
import { serializeCustomSmallUnitState } from '@/utils/serialization/CustomUnitSerializer';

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
jest.mock('@/stores/infantryStoreRegistry', () => ({
  getInfantryStore: jest.fn(),
}));

it('enables infantry saving', () =>
  expect(isLibrarySaveSupported(UnitType.INFANTRY)).toBe(true));

it('persists edited infantry and reopens through the production loader', async () => {
  getSQLiteService({ path: ':memory:' }).initialize();
  try {
    const row = rows.find(
      (r) => r.id === 'clan-field-gun-point-motorized-ac5-basic',
    );
    if (!row) throw new Error('Missing field-gun fixture');
    const original = mapped(definition(row));
    expect(original.fieldGuns).toHaveLength(3);
    const current = inspected(original);
    if (current.nativeFieldGuns)
      expect(current.bv.breakdown.fieldGunAmmoBV).toBeGreaterThan(0);
    const edited = {
      ...original,
      year: 3149,
      squadSize: 6,
      numberOfSquads: 3,
      platoonComposition: { squads: 3, troopersPerSquad: 6 },
      groundMP: 4,
      jumpMP: 2,
      umuMP: 3,
      armorKit: InfantryArmorKit.ABLATIVE,
      damageDivisor: 3.5,
      specialization: InfantrySpecialization.ENGINEER,
      secondaryWeaponCount: 1,
      fieldGuns: original.fieldGuns.map((g) => ({ ...g, ammoRounds: 17 })),
      hasAntiMechTraining: true,
      isAugmented: true,
      augmentationType: 'retained editor selection',
    };
    const saved = serializeCustomSmallUnitState(edited, identity(edited));
    expect(saved.family).toBe('infantry');
    expect(saved.platoon).toEqual({
      squadSize: 6,
      squadCount: 3,
      totalTroopers: 18,
    });
    const repository = new UnitRepository();
    const created = repository.create({
      chassis: edited.chassis,
      variant: edited.model,
      data: saved,
    });
    if (!created.success) throw new Error(created.error.message);
    expect(repository.list()[0].family).toBe('infantry');
    jest
      .mocked(customUnitApiService.getById)
      .mockResolvedValue(JSON.parse(repository.getById(created.data.id)!.data));
    const loaded = await new UnitLoaderService().loadCustomUnit(
      created.data.id,
      'infantry',
    );
    if (loaded.familyState?.store !== 'infantry')
      throw new Error(JSON.stringify(loaded));
    expect(semantic(loaded.familyState.state)).toEqual(semantic(edited));
    expect(loaded.familyState.state.librarySource).toEqual(
      original.librarySource,
    );
    const again = serializeCustomSmallUnitState(
      loaded.familyState.state,
      identity(edited),
    );
    expect(again.smallUnitEditor.librarySource).toEqual(original.librarySource);
    const editor = saved.smallUnitEditor;
    if (editor.unitType !== UnitType.INFANTRY)
      throw new Error('Wrong editor family');
    const invalid = UnitContract.parse({
      ...saved,
      smallUnitEditor: {
        ...editor,
        fieldGuns: editor.fieldGuns.map((gun) => ({
          ...gun,
          ammoRounds: 'invalid',
        })),
      },
    });
    expect(() => mapped(invalid)).toThrow();
  } finally {
    resetSQLiteService();
  }
});

it('routes actual infantry-store saves and keeps concurrent edits dirty', async () => {
  const state = mapped(definition(rows[0]));
  const store = createInfantryStore(state);
  jest.mocked(getInfantryStore).mockReturnValue(store);
  expect(getLibrarySaveStore(state.id, UnitType.INFANTRY)).toBe(store);
  const tab = {
    id: state.id,
    name: state.name,
    tonnage: 0,
    techBase: state.techBase,
    unitType: UnitType.INFANTRY,
  };
  let resolveSave: (result: {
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
      family: 'infantry',
      unitType: UnitType.INFANTRY,
    }),
    state.chassis,
    state.model,
  );
  act(() => store.getState().setYear(3148));
  await act(async () => {
    resolveSave({ success: true, id: 'saved-infantry', version: 1 });
    await pending;
  });
  expect(store.getState().year).toBe(3148);
  expect(store.getState().isModified).toBe(true);
  jest
    .mocked(customUnitApiService.create)
    .mockResolvedValue({ success: true, id: 'saved-infantry', version: 2 });
  act(() => result.current.openSaveDialog(state.id));
  await act(async () => {
    await result.current.handleSaveDialogSave(state.chassis, state.model);
  });
  expect(store.getState().isModified).toBe(false);
  expect(getSavedHistoryDisabledReason(tab)).toMatch(/not available/);
  expect(
    JSON.parse(localStorage.getItem('megamek-infantry-' + state.id)!).state
      .librarySource,
  ).toEqual(state.librarySource);
});
