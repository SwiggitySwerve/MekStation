/**
 * Focused ground support armor editing tests: protection vs BAR material edits,
 * uniform non-BAR and patchwork paths, no spurious dirty changes, store/save/
 * reopen/BLK export fidelity, and VehicleArmorTab control behavior.
 *
 * Pinned upstream authority:
 * - MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 *   SupportTank.java:67-76, SupportVTOL.java:64-73, BLKFile.java:484-532,921,1061,
 *   TestSupportVehicle.java:630-639
 * - MegaMekLab 62bf19360382049e2e6a1e8f24e859e27bdc5878:
 *   SVArmorTab.java:132-151,172-179
 */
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
import { VehicleArmorTab } from '@/components/customizer/vehicle/VehicleArmorTab';
import { exportVehicleUnit } from '@/services/conversion/BlkExportVehicle';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import {
  createVehicleStore,
  VehicleStoreContext,
} from '@/stores/useVehicleStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { resolveBarMaterialRating } from '@/types/construction/SupportArmorCodes';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import { Era } from '@/types/temporal/Era';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  createDefaultVehicleState,
  createEmptyVehicleArmorAllocation,
  type VehicleState,
} from '@/unit-editor/vehicleState';
import { getVehicleArmorProfile } from '@/utils/construction/vehicle/armorLimits';
import { getVehicleArmorEditorFigures } from '@/utils/construction/vehicle/editorArmor';
import { serializeCustomVehicleState } from '@/utils/serialization/CustomUnitSerializer';

function loadCanonicalVehicle(file: string): VehicleState {
  return {
    ...mapToVehicleState(
      JSON.parse(
        fs.readFileSync(
          path.join(process.cwd(), 'public/data/units/vehicles', file),
          'utf8',
        ),
      ),
    ),
    isModified: false,
  };
}

function makeSupportStore(overrides: Partial<VehicleState> = {}) {
  const base = createDefaultVehicleState({
    id: 'sv-protection-edit',
    name: 'Support Edit Probe',
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
    motionType: GroundMotionType.TRACKED,
    unitType: UnitType.SUPPORT_VEHICLE,
  });
  return createVehicleStore({
    ...base,
    armorType: ArmorTypeEnum.STANDARD,
    usesBarArmor: true,
    barRating: 10,
    barMaterialRating: undefined,
    armorTechRating: 5,
    armorTonnage: 1,
    armorAllocation: {
      ...createEmptyVehicleArmorAllocation(),
      [VehicleLocation.FRONT]: 10,
    },
    isModified: false,
    ...overrides,
  });
}

function makeCombatStore(overrides: Partial<VehicleState> = {}) {
  return createVehicleStore({
    ...createDefaultVehicleState({
      id: 'cv-edit-probe',
      name: 'Combat Edit Probe',
      tonnage: 50,
      techBase: TechBase.INNER_SPHERE,
      motionType: GroundMotionType.TRACKED,
      unitType: UnitType.VEHICLE,
    }),
    isModified: false,
    ...overrides,
  });
}

function saveAndReopen(state: VehicleState) {
  const saved = serializeCustomVehicleState(state, {
    id: state.id,
    chassis: state.chassis,
    variant: 'Protection Edit',
    era: Era.DARK_AGE,
  });
  const reopened = mapToVehicleState(JSON.parse(JSON.stringify(saved)));
  return { saved, reopened };
}

function renderArmorTab(store: ReturnType<typeof createVehicleStore>) {
  const state = store.getState();
  return render(
    <CustomizerConfirmationProvider
      scope={{ unitId: state.id, unitType: state.unitType }}
    >
      <VehicleStoreContext.Provider value={store}>
        <VehicleArmorTab />
      </VehicleStoreContext.Provider>
    </CustomizerConfirmationProvider>,
  );
}

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe('ground support vehicle BAR protection vs material editing', () => {
  it('preserves implicit BAR material across protection edits, auto-allocate, save/reopen, and BLK export', () => {
    const outrider = loadCanonicalVehicle('Outrider.json');
    expect(outrider).toMatchObject({
      usesBarArmor: true,
      barRating: 2,
      armorTonnage: 0.15,
    });
    expect(outrider.barMaterialRating).toBeUndefined();

    const store = createVehicleStore(outrider);
    store.getState().setBarRating(7);

    const splitState = store.getState();
    expect(splitState).toMatchObject({
      usesBarArmor: true,
      barRating: 7,
      barMaterialRating: 2,
      isModified: true,
    });
    expect(resolveBarMaterialRating(splitState)).toBe(2);

    // Budget stays BAR 2 tech B (0.025 t/pt -> 0.15 t / 0.025 = 5 pts per Java double, NOT BAR 7 = 0)
    const figures = getVehicleArmorEditorFigures({
      ...splitState,
      profile: getVehicleArmorProfile(splitState),
    });
    expect(figures.availablePoints).toBe(5);

    const { saved, reopened } = saveAndReopen(splitState);
    expect(saved.armor).toMatchObject({
      type: 'BAR',
      barMaterialRating: 2,
      barRating: 7,
    });
    expect(reopened).toMatchObject({
      usesBarArmor: true,
      barMaterialRating: 2,
      barRating: 7,
      armorTonnage: 0.15,
    });

    const exported = exportVehicleUnit(splitState);
    expect(exported.errors).toEqual([]);
    expect(exported.content).toContain('<armor_type>\n43\n</armor_type>');
    expect(exported.content).toContain('<barrating>\n7\n</barrating>');

    // Returning protection to match installed material normalizes back to sparse same-BAR
    store.getState().setBarRating(2);
    const sameState = store.getState();
    expect(sameState).toMatchObject({
      usesBarArmor: true,
      barRating: 2,
      barMaterialRating: undefined,
    });
    const roundTripSame = saveAndReopen(sameState);
    expect(roundTripSame.saved.armor).toMatchObject({
      type: 'BAR',
      barRating: 2,
    });
    expect(roundTripSame.saved.armor).not.toHaveProperty('barMaterialRating');
    expect(roundTripSame.reopened).toMatchObject({
      usesBarArmor: true,
      barRating: 2,
      armorTonnage: 0.15,
    });
    expect(roundTripSame.reopened.barMaterialRating).toBeUndefined();
  });

  it('preserves implicit BAR material when clearing protection to null so save/reopen and export remain valid', () => {
    const store = createVehicleStore(loadCanonicalVehicle('Outrider.json'));
    store.getState().setBarRating(null);

    const state = store.getState();
    expect(state).toMatchObject({
      usesBarArmor: true,
      barRating: null,
      barMaterialRating: 2,
      isModified: true,
    });

    const { saved, reopened } = saveAndReopen(state);
    expect(saved.armor).toMatchObject({
      type: 'BAR',
      barMaterialRating: 2,
    });
    expect(saved.armor).not.toHaveProperty('barRating');
    expect(reopened).toMatchObject({
      usesBarArmor: true,
      barMaterialRating: 2,
      barRating: null,
      armorTonnage: 0.15,
    });

    const exported = exportVehicleUnit(state);
    expect(exported.errors).toEqual([]);
    expect(exported.content).toContain('<armor_type>\n43\n</armor_type>');
    expect(exported.content).not.toContain('<barrating>');
  });

  it('keeps BAR 10 auto-allocation intact after a protection-only edit', () => {
    const store = makeSupportStore({
      usesBarArmor: true,
      barRating: 10,
      barMaterialRating: undefined,
      armorTechRating: 5,
      armorTonnage: 1,
    });
    store.getState().setBarRating(5);
    expect(store.getState()).toMatchObject({
      usesBarArmor: true,
      barRating: 5,
      barMaterialRating: 10,
    });

    // BAR 10 Tech F = 0.052 t/pt -> 19 pts (NOT BAR 5 Tech F = 0.026 -> 38 pts)
    store.getState().autoAllocateArmor();
    expect(store.getState().armorAllocation).toMatchObject({
      Front: 8,
      Left: 4,
      Right: 4,
      Rear: 3,
      Body: 0,
    });
  });

  it('never erases a malformed explicit barMaterialRating when protection is edited', () => {
    const store = makeSupportStore({
      usesBarArmor: true,
      barRating: 6,
      barMaterialRating: 11,
    });
    store.getState().setBarRating(7);
    expect(store.getState().barRating).toBe(7);
    expect(store.getState().barMaterialRating).toBe(11);
    expect(resolveBarMaterialRating(store.getState())).toBeUndefined();
  });

  it('authors and selects a new BAR material via setBarMaterialRating across BAR, non-BAR, and patchwork states', () => {
    const store = makeSupportStore({
      usesBarArmor: true,
      barRating: 10,
      barMaterialRating: undefined,
    });
    // Change material 10 -> 7 while preserving protection 10
    store.getState().setBarMaterialRating(7);
    expect(store.getState()).toMatchObject({
      armorType: ArmorTypeEnum.STANDARD,
      usesBarArmor: true,
      barRating: 10,
      barMaterialRating: 7,
      isModified: true,
    });

    // Syncing protection to 7 normalizes back to compact same-BAR 7
    store.getState().setBarRating(7);
    expect(store.getState()).toMatchObject({
      armorType: ArmorTypeEnum.STANDARD,
      usesBarArmor: true,
      barRating: 7,
      barMaterialRating: undefined,
    });

    // Switching from uniform non-BAR Commercial into BAR 8 material preserves protection 5
    store.getState().setArmorType(ArmorTypeEnum.COMMERCIAL);
    expect(store.getState()).toMatchObject({
      armorType: ArmorTypeEnum.COMMERCIAL,
      usesBarArmor: false,
      barRating: 5,
      barMaterialRating: undefined,
    });
    store.getState().setBarMaterialRating(8);
    expect(store.getState()).toMatchObject({
      armorType: ArmorTypeEnum.STANDARD,
      usesBarArmor: true,
      barRating: 5,
      barMaterialRating: 8,
    });

    // Switching from Patchwork into BAR 6 material exits Patchwork cleanly
    store.getState().setArmorType(ArmorTypeEnum.PATCHWORK);
    expect(store.getState()).toMatchObject({
      armorType: ArmorTypeEnum.PATCHWORK,
      usesBarArmor: false,
      barRating: 5,
      barMaterialRating: undefined,
    });
    store.getState().setBarMaterialRating(6);
    expect(store.getState()).toMatchObject({
      armorType: ArmorTypeEnum.STANDARD,
      usesBarArmor: true,
      barRating: 5,
      barMaterialRating: 6,
    });

    // Matching material to current protection normalizes sparse state
    store.getState().setBarMaterialRating(5);
    expect(store.getState()).toMatchObject({
      armorType: ArmorTypeEnum.STANDARD,
      usesBarArmor: true,
      barRating: 5,
      barMaterialRating: undefined,
    });

    // Explicit material edit repairs a malformed explicit barMaterialRating
    const badStore = makeSupportStore({
      usesBarArmor: true,
      barRating: 6,
      barMaterialRating: 11,
    });
    badStore.getState().setBarMaterialRating(6);
    expect(badStore.getState()).toMatchObject({
      usesBarArmor: true,
      barRating: 6,
      barMaterialRating: undefined,
    });
  });

  it('keeps uniform non-BAR protection edits free of barMaterialRating across store, save, and reopen', () => {
    const store = makeSupportStore({
      armorType: ArmorTypeEnum.COMMERCIAL,
      usesBarArmor: false,
      barRating: 5,
      barMaterialRating: undefined,
    });

    store.getState().setBarRating(8);
    expect(store.getState()).toMatchObject({
      armorType: ArmorTypeEnum.COMMERCIAL,
      usesBarArmor: false,
      barRating: 8,
      barMaterialRating: undefined,
    });
    const saved8 = saveAndReopen(store.getState());
    expect(saved8.saved.armor).toMatchObject({
      type: 'COMMERCIAL',
      barRating: 8,
    });
    expect(saved8.saved.armor).not.toHaveProperty('barMaterialRating');
    expect(saved8.reopened).toMatchObject({
      armorType: ArmorTypeEnum.COMMERCIAL,
      usesBarArmor: false,
      barRating: 8,
    });
    expect(saved8.reopened.barMaterialRating).toBeUndefined();

    store.getState().setBarRating(null);
    expect(store.getState()).toMatchObject({
      armorType: ArmorTypeEnum.COMMERCIAL,
      usesBarArmor: false,
      barRating: null,
      barMaterialRating: undefined,
    });
    const savedNull = saveAndReopen(store.getState());
    expect(savedNull.saved.armor).not.toHaveProperty('barRating');
    expect(savedNull.saved.armor).not.toHaveProperty('barMaterialRating');
    expect(savedNull.reopened).toMatchObject({
      armorType: ArmorTypeEnum.COMMERCIAL,
      usesBarArmor: false,
      barRating: null,
    });
    expect(savedNull.reopened.barMaterialRating).toBeUndefined();
  });

  it('never fabricates barMaterialRating or uniform barRating on Patchwork paths', () => {
    const store = makeSupportStore({
      armorType: ArmorTypeEnum.STANDARD,
      usesBarArmor: true,
      barRating: 6,
      barMaterialRating: 2,
    });

    // SVArmorTab.java:133: switching to Patchwork clears BAR material and does not invent BAR 10
    store.getState().setArmorType(ArmorTypeEnum.PATCHWORK);
    expect(store.getState()).toMatchObject({
      armorType: ArmorTypeEnum.PATCHWORK,
      usesBarArmor: false,
      barRating: 6,
      barMaterialRating: undefined,
    });

    // Editing protection on Patchwork never creates barMaterialRating, even with a stale usesBarArmor flag
    store.setState({ usesBarArmor: true });
    store.getState().setBarRating(4);
    expect(store.getState()).toMatchObject({
      armorType: ArmorTypeEnum.PATCHWORK,
      barRating: 4,
      barMaterialRating: undefined,
    });
  });

  it('causes zero spurious dirty changes on no-op, invalid, or combat-vehicle edits', () => {
    // 1. Same BAR protection no-op
    const barStore = makeSupportStore({
      usesBarArmor: true,
      barRating: 10,
      barMaterialRating: undefined,
      isModified: false,
    });
    const barBefore = barStore.getState();
    barBefore.setBarRating(10);
    for (const invalid of [
      0,
      1,
      11,
      5.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
    ]) {
      barBefore.setBarRating(invalid);
      barBefore.setBarMaterialRating(invalid);
    }
    barBefore.setBarMaterialRating(10);
    barBefore.setBarMaterialRating(undefined);
    expect(barStore.getState()).toBe(barBefore);
    expect(barStore.getState().isModified).toBe(false);

    // 2. Split BAR no-ops
    const splitStore = makeSupportStore({
      usesBarArmor: true,
      barRating: 6,
      barMaterialRating: 10,
      isModified: false,
    });
    const splitBefore = splitStore.getState();
    splitBefore.setBarRating(6);
    splitBefore.setBarMaterialRating(10);
    expect(splitStore.getState()).toBe(splitBefore);
    expect(splitStore.getState().isModified).toBe(false);

    // 3. Clean uniform non-BAR support vehicle setArmorType(same) no-op
    const stdStore = makeSupportStore({
      armorType: ArmorTypeEnum.STANDARD,
      usesBarArmor: false,
      barRating: 10,
      barMaterialRating: undefined,
      isModified: false,
    });
    const stdBefore = stdStore.getState();
    stdBefore.setArmorType(ArmorTypeEnum.STANDARD);
    expect(stdStore.getState()).toBe(stdBefore);
    expect(stdStore.getState().isModified).toBe(false);

    // 4. Clean Patchwork support vehicle setArmorType(PATCHWORK) no-op
    const pwStore = makeSupportStore({
      armorType: ArmorTypeEnum.PATCHWORK,
      usesBarArmor: false,
      barRating: 6,
      barMaterialRating: undefined,
      isModified: false,
    });
    const pwBefore = pwStore.getState();
    pwBefore.setArmorType(ArmorTypeEnum.PATCHWORK);
    expect(pwStore.getState()).toBe(pwBefore);
    expect(pwStore.getState().isModified).toBe(false);

    // 5. Combat vehicle ignores support BAR actions and same-armor setArmorType
    const combatStore = makeCombatStore({
      armorType: ArmorTypeEnum.STANDARD,
      isModified: false,
    });
    const combatBefore = combatStore.getState();
    combatBefore.setBarRating(6);
    combatBefore.setBarMaterialRating(7);
    combatBefore.setArmorType(ArmorTypeEnum.STANDARD);
    expect(combatStore.getState()).toBe(combatBefore);
    expect(combatStore.getState().isModified).toBe(false);
  });
});

describe('VehicleArmorTab ground support armor controls', () => {
  it('updates BAR label from BAR 2 to BAR 2 (rating 7) on protection edit while keeping BAR 2 budget', () => {
    const store = createVehicleStore(loadCanonicalVehicle('Outrider.json'));
    renderArmorTab(store);

    const select = screen.getByTestId('vehicle-armor-type-select');
    const summary = within(screen.getByTestId('vehicle-armor-summary'));
    expect(select).toHaveValue('BAR');
    expect(
      within(select).getByRole('option', { name: /^BAR/ }),
    ).toHaveTextContent('BAR 2');
    expect(
      summary.getByText('Available Points:').nextElementSibling,
    ).toHaveTextContent('5');

    act(() => store.getState().setBarRating(7));
    expect(
      within(select).getByRole('option', { name: /^BAR/ }),
    ).toHaveTextContent('BAR 2 (rating 7)');
    expect(
      summary.getByText('Available Points:').nextElementSibling,
    ).toHaveTextContent('5');

    // Selecting Standard from the dropdown exits BAR cleanly and sets BAR 10
    fireEvent.change(select, { target: { value: ArmorTypeEnum.STANDARD } });
    expect(store.getState()).toMatchObject({
      armorType: ArmorTypeEnum.STANDARD,
      usesBarArmor: false,
      barMaterialRating: undefined,
      barRating: 10,
    });
    expect(select).toHaveValue(ArmorTypeEnum.STANDARD);
  });

  it('preserves Commercial and Patchwork armor labels instead of displaying Standard or BAR', () => {
    const commercialStore = makeSupportStore({
      armorType: ArmorTypeEnum.COMMERCIAL,
      usesBarArmor: false,
      barRating: 5,
      barMaterialRating: undefined,
    });
    const view = renderArmorTab(commercialStore);
    expect(screen.getByTestId('vehicle-armor-type-select')).toHaveValue(
      ArmorTypeEnum.COMMERCIAL,
    );
    view.unmount();

    // Even with a stale usesBarArmor: true flag, Patchwork must not render as BAR or Standard
    const patchworkStore = makeSupportStore({
      armorType: ArmorTypeEnum.PATCHWORK,
      usesBarArmor: true,
      barRating: 6,
      barMaterialRating: undefined,
    });
    renderArmorTab(patchworkStore);
    const pwSelect = screen.getByTestId('vehicle-armor-type-select');
    expect(pwSelect).toHaveValue(ArmorTypeEnum.PATCHWORK);
    expect(
      within(pwSelect).queryByRole('option', { name: /^BAR/ }),
    ).not.toBeInTheDocument();
  });
});
