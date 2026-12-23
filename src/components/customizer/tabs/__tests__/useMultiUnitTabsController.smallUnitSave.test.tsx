import { act, renderHook } from '@testing-library/react';
import fs from 'fs';
import path from 'path';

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
  families,
  semantic,
  identity,
  rows,
} from '@/services/units/unitLoaderService/__tests__/smallUnitSave.test-helpers';
import { mapProtoMechDefinitionToState } from '@/services/units/unitLoaderService/smallUnitDefinitionMapper';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { UnitRepository } from '@/services/units/UnitRepository';
import { getBattleArmorStore } from '@/stores/battleArmorStoreRegistry';
import { getProtoMechStore } from '@/stores/protoMechStoreRegistry';
import { createBattleArmorStore } from '@/stores/useBattleArmorStore';
import { createProtoMechStore } from '@/stores/useProtoMechStore';
import { UnitContract } from '@/types/contracts';
import { BAArmorType } from '@/types/unit/BattleArmorInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { isProtoEDPArmorMount } from '@/utils/construction/protomech/armorType';
import {
  computeProtoArmorWeight,
  computeProtoWeight,
} from '@/utils/construction/protomech/weight';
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
jest.mock('@/stores/protoMechStoreRegistry', () => ({
  getProtoMechStore: jest.fn(),
}));
jest.mock('@/stores/battleArmorStoreRegistry', () => ({
  getBattleArmorStore: jest.fn(),
}));
function renamedMounts<T extends { name: string; equipmentId: string }>(
  mounts: readonly T[],
): T[] {
  return mounts.map((mount, index) => ({
    ...mount,
    name: `edited ${index}`,
    equipmentId: `edited-${index}`,
  }));
}

it.each([
  ['Basilisk ProtoMech (Quad).json', 2.4, 255],
  ['Basilisk ProtoMech (Quad) B.json', 2.1, 234],
] as const)(
  'retains EDP armor, mass and single equipment BV through real-store save/reopen: %s',
  async (file, armorMass, expectedBV) => {
    getSQLiteService({ path: ':memory:' }).initialize();
    try {
      const definition = UnitContract.parse(
        JSON.parse(
          fs.readFileSync(
            path.join('public/data/units/protomechs', file),
            'utf8',
          ),
        ),
      );
      const store = createProtoMechStore(
        mapProtoMechDefinitionToState(definition),
      );
      store.getState().setArmorType(42);
      expect(
        serializeCustomSmallUnitState(
          store.getState(),
          identity(store.getState()),
        ).armor?.type,
      ).toBe('STANDARD_PROTOMEK');
      expect(
        store
          .getState()
          .equipment.filter((m) => isProtoEDPArmorMount(m.equipmentId)),
      ).toHaveLength(0);
      store.getState().setArmorType(18);
      expect(store.getState().bvBreakdown?.final).toBe(expectedBV);
      const state = store.getState();
      const serialized = serializeCustomSmallUnitState(state, identity(state));
      expect(serialized.armor?.type).toBe('ELECTRIC_DISCHARGE');
      const repository = new UnitRepository();
      const saved = repository.create({
        chassis: state.chassis,
        variant: state.model,
        data: serialized,
      });
      if (!saved.success) throw new Error(saved.error.message);
      jest
        .mocked(customUnitApiService.getById)
        .mockResolvedValue(JSON.parse(repository.getById(saved.data.id)!.data));
      const loaded = await new UnitLoaderService().loadCustomUnit(
        saved.data.id,
        'protomechs',
      );
      if (loaded.familyState?.store !== 'protomech')
        throw new Error('Wrong reopened family');
      const reopened = createProtoMechStore(
        loaded.familyState.state,
      ).getState();
      expect(reopened.armorType).toBe(18);
      expect(
        reopened.equipment.filter((m) => isProtoEDPArmorMount(m.equipmentId)),
      ).toHaveLength(1);
      expect(reopened.bvBreakdown?.final).toBe(expectedBV);
      expect(
        computeProtoArmorWeight(
          Object.values(reopened.armorByLocation).reduce((a, b) => a + b, 0),
          reopened.armorType,
        ),
      ).toBe(armorMass);
      expect(
        computeProtoWeight({ ...reopened, weightPerUnit: reopened.tonnage })
          .total,
      ).toBe(file.includes(' B.') ? 6.475 : 7);
    } finally {
      resetSQLiteService();
    }
  },
);

it.each(families)('allows $family library saving', ({ type }) =>
  expect(isLibrarySaveSupported(type)).toBe(true),
);
it('supports the completed infantry save slice', () =>
  expect(isLibrarySaveSupported(UnitType.INFANTRY)).toBe(true));

it.each(families)(
  'persists $family drafts and reopens through the production loader',
  async ({ family, map }) => {
    getSQLiteService({ path: ':memory:' }).initialize();
    try {
      const original = map(rows(family)[0].definition());
      const edited = { ...original, year: 3149, name: 'Temporary name' };
      if (edited.unitType === UnitType.PROTOMECH) {
        edited.pointSize = 3;
        edited.engineRating = 55;
        edited.glidingWings = true;
        edited.hasExtendedTorsoTwist = true;
        edited.equipment = renamedMounts(edited.equipment).map((mount, i) => ({
          ...mount,
          linkedAmmoId: i === 0 ? edited.equipment[1]?.id : 'external-ammo',
        }));
      } else {
        edited.weightPerTrooper = 875;
        edited.hasModularMount = true;
        edited.armorType = 35;
        edited.baArmorType = BAArmorType.FIRE_RESISTANT;
        edited.hasFireResistantArmor = true;
        edited.equipment = renamedMounts(edited.equipment);
      }
      const saved = serializeCustomSmallUnitState(edited, identity(edited));
      expect(saved.year).toBe(3149);
      expect(saved.id).toBe('custom-small');
      expect(saved.unitType).toBe(edited.unitType);
      if (edited.unitType === UnitType.PROTOMECH)
        expect(saved.engine?.rating).toBe(55);
      else expect(saved.armor?.type).toBe('FIRE_RESISTANT');
      const repository = new UnitRepository();
      const created = repository.create({
        chassis: edited.chassis,
        variant: edited.model,
        data: saved,
      });
      if (!created.success) throw new Error(created.error.message);
      expect(repository.list()[0].family).toBe(family);
      jest
        .mocked(customUnitApiService.getById)
        .mockResolvedValue(
          JSON.parse(repository.getById(created.data.id)!.data),
        );
      const loaded = await new UnitLoaderService().loadCustomUnit(
        created.data.id,
        family,
      );
      if (
        loaded.familyState?.store !== 'protomech' &&
        loaded.familyState?.store !== 'battlearmor'
      )
        throw new Error(JSON.stringify(loaded));
      expect(loaded.familyState.store).toBe(
        family === 'protomechs' ? 'protomech' : 'battlearmor',
      );
      const reopened = loaded.familyState.state;
      expect(semantic(reopened)).toEqual(
        semantic({
          ...edited,
          // Renamed synthetic mounts have no catalog mass. The legacy cache
          // cannot turn an unknown suit into an 875 kg design.
          ...(edited.unitType === UnitType.BATTLE_ARMOR
            ? { weightPerTrooper: Number.NaN }
            : {}),
          name: `${edited.chassis} ${edited.model}`.trim(),
        }),
      );
      expect(reopened.librarySource).toEqual(original.librarySource);
      const savedAgain = serializeCustomSmallUnitState(
        reopened,
        identity(reopened),
      );
      if (edited.unitType === UnitType.BATTLE_ARMOR) {
        expect(savedAgain.smallUnitEditor).toMatchObject({
          weightPerTrooper: null,
        });
      }
      expect(savedAgain.smallUnitEditor.librarySource).toEqual(
        original.librarySource,
      );
      const invalid = UnitContract.parse({
        ...saved,
        smallUnitEditor: { ...saved.smallUnitEditor, year: 'invalid' },
      });
      expect(() => map(invalid)).toThrow();
    } finally {
      resetSQLiteService();
    }
  },
);

it.each(families)(
  'routes $family saves to its own store and retains concurrent edits',
  async ({ family, map, type }) => {
    const state = map(rows(family)[0].definition());
    const store =
      state.unitType === UnitType.PROTOMECH
        ? createProtoMechStore(state)
        : createBattleArmorStore(state);
    if (state.unitType === UnitType.PROTOMECH)
      jest
        .mocked(getProtoMechStore)
        .mockReturnValue(store as ReturnType<typeof createProtoMechStore>);
    else
      jest
        .mocked(getBattleArmorStore)
        .mockReturnValue(store as ReturnType<typeof createBattleArmorStore>);
    const saveStore = getLibrarySaveStore(state.id, type);
    if (!saveStore) throw new Error('Missing small-unit save store');
    expect(saveStore).toBe(store);
    const tab = {
      id: state.id,
      name: state.name,
      tonnage: 1,
      techBase: state.techBase,
      unitType: type,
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
      expect.objectContaining({ family, unitType: type }),
      state.chassis,
      state.model,
    );
    act(() => store.getState().setYear(3148));
    await act(async () => {
      resolveSave({ success: true, id: 'custom-small', version: 1 });
      await pending;
    });
    expect(store.getState().year).toBe(3148);
    expect(store.getState().isModified).toBe(true);
    jest
      .mocked(customUnitApiService.create)
      .mockResolvedValue({ success: true, id: 'custom-small', version: 2 });
    act(() => result.current.openSaveDialog(state.id));
    await act(async () => {
      await result.current.handleSaveDialogSave(state.chassis, state.model);
    });
    expect(store.getState().isModified).toBe(false);
    expect(getSavedHistoryDisabledReason(tab)).toMatch(/not available/);
    const persisted = JSON.parse(
      localStorage.getItem(
        `megamek-${family === 'protomechs' ? 'protomech' : 'battlearmor'}-${state.id}`,
      )!,
    );
    expect(persisted.state.librarySource).toEqual(state.librarySource);
  },
);
