/**
 * Targeted FWS armor budget, honest unavailable state, stale-confirmation
 * guard, and Small Craft preservation tests for AerospaceArmorDiagram.
 *
 * Pinned authorities (`config/reference-policy/derivation.json` `goalPins`):
 * - MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `TestEntity.java:1127-1168,1186-1212`
 *   - `TestSupportVehicle.java:585-639`
 *   - `FixedWingSupport.java:57,63-81,131-138`
 * - MegaMekLab `62bf19360382049e2e6a1e8f24e859e27bdc5878`:
 *   - `ArmorAllocationView.java:243-294`
 *   - `UnitUtil.java:779-793,900-916`
 */

import type { StoreApi } from 'zustand';

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';

import { CustomizerConfirmationProvider } from '@/components/customizer/dialogs/CustomizerConfirmationProvider';
import { mapAerospaceDefinitionToState } from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';
import {
  AerospaceStoreContext,
  createAerospaceStore,
  type AerospaceStore,
} from '@/stores/useAerospaceStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { UnitContract } from '@/types/contracts';
import { TechBase } from '@/types/enums/TechBase';
import { AerospaceMotionType } from '@/types/unit/BaseUnitInterfaces';
import {
  createDefaultAerospaceState,
  createEmptyAerospaceArmorAllocation,
  type AerospaceState,
} from '@/unit-editor/aerospaceState';

import { AerospaceArmorDiagram } from '../AerospaceArmorDiagram';

const originalShow = Object.getOwnPropertyDescriptor(
  HTMLDialogElement.prototype,
  'showModal',
);
const originalClose = Object.getOwnPropertyDescriptor(
  HTMLDialogElement.prototype,
  'close',
);

beforeAll(() => {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value: function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value: function (this: HTMLDialogElement) {
      this.removeAttribute('open');
    },
  });
});

afterAll(() => {
  for (const [key, descriptor] of [
    ['showModal', originalShow],
    ['close', originalClose],
  ] as const) {
    if (descriptor) {
      Object.defineProperty(HTMLDialogElement.prototype, key, descriptor);
    } else {
      Reflect.deleteProperty(HTMLDialogElement.prototype, key);
    }
  }
});

afterEach(() => {
  cleanup();
  jest.restoreAllMocks();
  localStorage.clear();
});

const SAMPLE_FWS_ALLOCATION = {
  ...createEmptyAerospaceArmorAllocation(),
  [AerospaceLocation.NOSE]: 14,
  [AerospaceLocation.LEFT_WING]: 10,
  [AerospaceLocation.RIGHT_WING]: 10,
  [AerospaceLocation.AFT]: 6,
};

function makeFwsStore(overrides: Partial<AerospaceState> = {}) {
  return createAerospaceStore({
    ...createDefaultAerospaceState({
      id: 'fws-diagram-test',
      name: 'Test FWS',
      tonnage: 50,
      techBase: TechBase.INNER_SPHERE,
      isConventional: true,
      isFixedWingSupport: true,
    }),
    usesBarArmor: true,
    barRating: 6,
    barMaterialRating: 6,
    structuralTechRating: 3,
    engineTechRating: 3,
    armorTechRating: 3,
    armorTonnage: 2.0,
    armorAllocation: { ...SAMPLE_FWS_ALLOCATION },
    ...overrides,
  });
}

function renderDiagram(store: StoreApi<AerospaceStore>) {
  const state = store.getState();
  return render(
    <CustomizerConfirmationProvider
      scope={{ unitId: state.id, unitType: state.unitType }}
    >
      <AerospaceStoreContext.Provider value={store}>
        <AerospaceArmorDiagram />
      </AerospaceStoreContext.Provider>
    </CustomizerConfirmationProvider>,
  );
}

function openConfirmDialog() {
  fireEvent.click(screen.getByTestId('aerospace-armor-auto-allocate'));
  return screen.getByRole('dialog', { name: 'Auto-allocate armor?' });
}

function confirmDialog() {
  fireEvent.click(
    within(screen.getByRole('dialog')).getByRole('button', {
      name: 'Auto-Allocate',
    }),
  );
}

describe('AerospaceArmorDiagram — FWS armor budget & unavailable state', () => {
  it('enables Auto-Allocate for sub-5t BAR FWS at 13 kg (0.013 t -> 1 pt, where 16 pts/t fallback gave 0)', () => {
    const store = makeFwsStore({
      tonnage: 4.999,
      usesBarArmor: true,
      barRating: 2,
      barMaterialRating: 2,
      armorTechRating: 3,
      armorTonnage: 0.013,
      armorAllocation: createEmptyAerospaceArmorAllocation(),
    });
    renderDiagram(store);

    expect(screen.getByTestId('aerospace-armor-auto-allocate')).toBeEnabled();
    expect(
      screen.queryByTestId('aerospace-armor-diagram-unavailable'),
    ).not.toBeInTheDocument();
  });

  it('uses barMaterialRating (not protection barRating) to determine split BAR FWS availability', () => {
    // BAR 2 material @ D = 0.013 t/pt -> 0.013 t gives 1 pt even though protection barRating is 10
    const store = makeFwsStore({
      tonnage: 50,
      usesBarArmor: true,
      barMaterialRating: 2,
      barRating: 10,
      armorTechRating: 3,
      armorTonnage: 0.013,
      armorAllocation: createEmptyAerospaceArmorAllocation(),
    });
    renderDiagram(store);
    expect(screen.getByTestId('aerospace-armor-auto-allocate')).toBeEnabled();
  });

  it('uses kilogram-rounded non-BAR FWS density (0.063 t/pt Standard): 0.0625 t yields 0 pts (disabled)', () => {
    // Legacy floor(0.0625 * 16) = 1 (enabled), but pinned floor(0.0625 / 0.063) = 0 (disabled).
    const store = makeFwsStore({
      tonnage: 50,
      usesBarArmor: false,
      barMaterialRating: undefined,
      barRating: 10,
      armorTechRating: undefined,
      armorType: ArmorTypeEnum.STANDARD,
      armorTonnage: 0.0625,
      armorAllocation: createEmptyAerospaceArmorAllocation(),
    });
    renderDiagram(store);
    expect(screen.getByTestId('aerospace-armor-auto-allocate')).toBeDisabled();
  });

  it('disables Auto-Allocate, shows honest unavailable status, and preserves editable arc allocations when BAR armorTechRating is missing', () => {
    const store = makeFwsStore({
      armorTechRating: undefined,
      armorTonnage: 2.0,
    });
    const allocate = jest.spyOn(store.getState(), 'autoAllocateArmor');
    renderDiagram(store);

    const autoBtn = screen.getByTestId('aerospace-armor-auto-allocate');
    expect(autoBtn).toBeDisabled();
    expect(
      screen.getByTestId('aerospace-armor-diagram-unavailable'),
    ).toBeInTheDocument();

    // Arc inputs preserve actual allocations and remain editable without independent per-arc cap
    const noseInput = screen.getByTestId(
      `aerospace-arc-diagram-input-${AerospaceLocation.NOSE}`,
    ) as HTMLInputElement;
    expect(noseInput.value).toBe('14');
    expect(noseInput).not.toHaveAttribute('max');
    fireEvent.change(noseInput, { target: { value: '18' } });
    expect(store.getState().armorAllocation[AerospaceLocation.NOSE]).toBe(18);
    expect(allocate).not.toHaveBeenCalled();
  });

  it('disables Auto-Allocate and shows honest unavailable status for Patchwork FWS while keeping arcs editable', () => {
    const store = makeFwsStore({
      usesBarArmor: false,
      barMaterialRating: undefined,
      armorType: ArmorTypeEnum.PATCHWORK,
      armorTypeByArc: {
        Nose: 0,
        'Left Wing': 0,
        'Right Wing': 0,
        Aft: 0,
      },
      armorTonnage: 2.0,
    });
    renderDiagram(store);

    expect(screen.getByTestId('aerospace-armor-auto-allocate')).toBeDisabled();
    expect(
      screen.getByTestId('aerospace-armor-diagram-unavailable'),
    ).toBeInTheDocument();

    const aftInput = screen.getByTestId(
      `aerospace-arc-diagram-input-${AerospaceLocation.AFT}`,
    ) as HTMLInputElement;
    expect(aftInput.value).toBe('6');
    fireEvent.change(aftInput, { target: { value: '10' } });
    expect(store.getState().armorAllocation[AerospaceLocation.AFT]).toBe(10);
  });

  it('disables Auto-Allocate on unsupported BAR+ATR cell and contradictory non-BAR + barMaterialRating', () => {
    const unsupportedBar = makeFwsStore({
      usesBarArmor: true,
      barRating: 10,
      barMaterialRating: 10,
      armorTechRating: 1, // Tech B cannot use BAR 10
      armorTonnage: 5.0,
    });
    const first = renderDiagram(unsupportedBar);
    expect(screen.getByTestId('aerospace-armor-auto-allocate')).toBeDisabled();
    expect(
      screen.getByTestId('aerospace-armor-diagram-unavailable'),
    ).toBeInTheDocument();
    first.unmount();

    const contradictory = makeFwsStore({
      usesBarArmor: false,
      armorType: ArmorTypeEnum.STANDARD,
      barMaterialRating: 6,
      armorTonnage: 2.0,
    });
    renderDiagram(contradictory);
    expect(screen.getByTestId('aerospace-armor-auto-allocate')).toBeDisabled();
    expect(
      screen.getByTestId('aerospace-armor-diagram-unavailable'),
    ).toBeInTheDocument();
  });
});

describe('AerospaceArmorDiagram — FWS stale confirmation guards', () => {
  it.each([
    ['isFixedWingSupport', { isFixedWingSupport: false }],
    ['usesBarArmor', { usesBarArmor: false }],
    ['barRating', { barRating: 7 }],
    ['barMaterialRating', { barMaterialRating: 7 }],
    ['armorTechRating (changed)', { armorTechRating: 4 }],
    ['armorTechRating (cleared)', { armorTechRating: undefined }],
    [
      'armorTypeByArc',
      {
        armorTypeByArc: {
          Nose: 0,
          'Left Wing': 0,
          'Right Wing': 0,
          Aft: 0,
        },
      },
    ],
    ['techBase', { techBase: TechBase.CLAN }],
    ['techBaseMode', { techBaseMode: TechBaseMode.MIXED }],
    ['chassisTechBase', { chassisTechBase: TechBase.CLAN }],
    ['motionType', { motionType: AerospaceMotionType.SPHEROID }],
    ['structuralIntegrity', { structuralIntegrity: 9 }],
  ] satisfies ReadonlyArray<readonly [string, Partial<AerospaceState>]>)(
    'refuses stale confirmation when %s changes while dialog is open',
    (_label, patch) => {
      const store = makeFwsStore();
      const allocate = jest.spyOn(store.getState(), 'autoAllocateArmor');
      renderDiagram(store);

      openConfirmDialog();
      act(() => {
        store.setState(patch);
      });
      const afterMutation = store.getState();
      confirmDialog();

      expect(store.getState()).toBe(afterMutation);
      expect(allocate).not.toHaveBeenCalled();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    },
  );

  it('still allows confirmation on FWS when only unrelated metadata changes', () => {
    const store = makeFwsStore();
    const allocate = jest.fn();
    store.setState({ autoAllocateArmor: allocate });
    renderDiagram(store);

    openConfirmDialog();
    act(() => {
      store.setState({ name: 'Renamed FWS', lastModifiedAt: 999 });
    });
    confirmDialog();

    expect(allocate).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('preserves Small Craft diagram rendering and Side arc behavior', () => {
    const parsed = UnitContract.parse(
      JSON.parse(
        fs.readFileSync(
          path.join(
            process.cwd(),
            'public/data/units/aerospace',
            "'Astrolux' Staryacht LC-100.json",
          ),
          'utf8',
        ),
      ),
    );
    if (!isDefinitionForFamily('aerospace', parsed)) {
      throw new Error('Expected Astrolux SmallCraft');
    }
    const store = createAerospaceStore(mapAerospaceDefinitionToState(parsed));
    renderDiagram(store);

    expect(screen.getByText('Left Side')).toBeInTheDocument();
    expect(screen.getByText('Right Side')).toBeInTheDocument();
    expect(screen.getByTestId('aerospace-armor-auto-allocate')).toBeEnabled();
    expect(
      screen.getByTestId(
        `aerospace-arc-diagram-input-${AerospaceLocation.LEFT_WING}`,
      ),
    ).not.toHaveAttribute('max');
  });

  it('disables Auto-Allocate without an unavailable warning on zero-tonnage valid FWS', () => {
    const store = makeFwsStore({
      tonnage: 4.999,
      usesBarArmor: true,
      barRating: 2,
      barMaterialRating: 2,
      armorTechRating: 3,
      armorTonnage: 0,
      armorAllocation: createEmptyAerospaceArmorAllocation(),
    });
    renderDiagram(store);

    expect(screen.getByTestId('aerospace-armor-auto-allocate')).toBeDisabled();
    expect(
      screen.queryByTestId('aerospace-armor-diagram-unavailable'),
    ).not.toBeInTheDocument();
  });
});
