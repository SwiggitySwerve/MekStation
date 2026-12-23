/**
 * Discriminating ground Support Vehicle armor editing control tests for
 * `VehicleArmorTab`: accessible BAR material & protection controls, sparse vs
 * split BAR material preservation, non-BAR/unlisted/Patchwork identities,
 * `< 5 t` native kilogram precision, and fail-closed unavailable/invalid guards.
 *
 * Pinned upstream authority (`config/reference-policy/derivation.json` `goalPins`):
 * - MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `SupportTank.java:67-76`, `SupportVTOL.java:64-73` (`setBARRating` updates protection only)
 *   - `BLKFile.java:484-532,921,1061` (uniform BAR material 43..51 independent of `<barrating>`)
 *   - `TestSupportVehicle.java:585-639` (`maxArmorFactor`, `armorWeightPerPoint`)
 *   - `EntityWeightClass.java:76,80-99` & `RoundWeight.java:51-52,84-88` (Small SV `< 5 t` kg standard)
 * - MegaMekLab `62bf19360382049e2e6a1e8f24e859e27bdc5878`:
 *   - `SVArmorTab.java:132-151,172-179,229-236` (`armorTypeChanged`, `armorBARRatingChanged`, `armorFactorChanged`)
 *   - `MVFArmorView.java:232-286` (patchwork hides/disables uniform budget; Small SV `< 5 t` factor/kg)
 *   - `ArmorAllocationView.java:243-294` (`kg/Point` for Small SV, unavailable budget handling)
 *   - `UnitUtil.java:844-851` (`getMaximumArmorTonnage`)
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
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import {
  createVehicleStore,
  VehicleStoreContext,
} from '@/stores/useVehicleStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  createDefaultVehicleState,
  createEmptyVehicleArmorAllocation,
  type VehicleState,
} from '@/unit-editor/vehicleState';

import { VehicleArmorTab } from '../VehicleArmorTab';

jest.mock('../VehicleArmorDiagram', () => ({
  VehicleArmorDiagram: () => <div data-testid="vehicle-armor-diagram" />,
}));

afterEach(() => {
  cleanup();
  localStorage.clear();
});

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
    id: 'sv-controls-test',
    name: 'Support Controls Probe',
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
    motionType: GroundMotionType.TRACKED,
    unitType: UnitType.SUPPORT_VEHICLE,
  });
  return createVehicleStore({
    ...base,
    armorType: ArmorTypeEnum.STANDARD,
    usesBarArmor: true,
    barRating: 6,
    barMaterialRating: undefined,
    armorTechRating: 4, // Tech E: BAR 6 = 0.034 t/pt
    armorTonnage: 2,
    armorAllocation: {
      ...createEmptyVehicleArmorAllocation(),
      [VehicleLocation.FRONT]: 20,
      [VehicleLocation.LEFT]: 10,
      [VehicleLocation.RIGHT]: 10,
      [VehicleLocation.REAR]: 10,
    },
    isModified: false,
    ...overrides,
  });
}

function makeCombatStore(overrides: Partial<VehicleState> = {}) {
  return createVehicleStore({
    ...createDefaultVehicleState({
      id: 'cv-controls-test',
      name: 'Combat Controls Probe',
      tonnage: 50,
      techBase: TechBase.INNER_SPHERE,
      motionType: GroundMotionType.TRACKED,
      unitType: UnitType.VEHICLE,
    }),
    armorType: ArmorTypeEnum.STANDARD,
    armorTonnage: 10,
    armorAllocation: {
      ...createEmptyVehicleArmorAllocation(),
      [VehicleLocation.FRONT]: 40,
      [VehicleLocation.LEFT]: 30,
      [VehicleLocation.RIGHT]: 30,
      [VehicleLocation.REAR]: 20,
    },
    isModified: false,
    ...overrides,
  });
}

function renderArmorTab(
  store: ReturnType<typeof createVehicleStore>,
  readOnly = false,
) {
  const state = store.getState();
  return render(
    <CustomizerConfirmationProvider
      scope={{ unitId: state.id, unitType: state.unitType }}
    >
      <VehicleStoreContext.Provider value={store}>
        <VehicleArmorTab readOnly={readOnly} />
      </VehicleStoreContext.Provider>
    </CustomizerConfirmationProvider>,
  );
}

describe('VehicleArmorTab accessible ground support BAR material & protection controls', () => {
  it('selects native BAR material from non-BAR and Patchwork via setBarMaterialRating and edits protection via setBarRating preserving sparse vs split state', () => {
    // Start on non-BAR Commercial (barRating: 5, usesBarArmor: false)
    const store = makeSupportStore({
      armorType: ArmorTypeEnum.COMMERCIAL,
      usesBarArmor: false,
      barRating: 5,
      barMaterialRating: undefined,
      armorTechRating: 4, // Tech E
      armorTonnage: 2,
    });
    renderArmorTab(store);

    const typeSelect = screen.getByRole('combobox', { name: 'Armor Type' });
    const barMaterialSelect = screen.getByRole('combobox', {
      name: 'BAR Material',
    });
    const barRatingSelect = screen.getByRole('combobox', {
      name: 'BAR Protection Rating',
    });

    expect(typeSelect).toHaveValue(ArmorTypeEnum.COMMERCIAL);
    expect(barMaterialSelect).toHaveValue('');
    expect(barRatingSelect).toHaveValue('5');

    // Editing protection on non-BAR Commercial updates only barRating, never fabricates barMaterialRating
    fireEvent.change(barRatingSelect, { target: { value: '8' } });
    expect(store.getState()).toMatchObject({
      armorType: ArmorTypeEnum.COMMERCIAL,
      usesBarArmor: false,
      barRating: 8,
      barMaterialRating: undefined,
    });

    // Selecting BAR 6 material from non-BAR transitions into uniform BAR 6 while preserving protection 8
    fireEvent.change(barMaterialSelect, { target: { value: '6' } });
    expect(store.getState()).toMatchObject({
      armorType: ArmorTypeEnum.STANDARD,
      usesBarArmor: true,
      barMaterialRating: 6,
      barRating: 8,
    });
    expect(typeSelect).toHaveValue('BAR');
    expect(
      within(typeSelect).getByRole('option', { name: /^BAR/ }),
    ).toHaveTextContent('BAR 6 (rating 8)');
    expect(barMaterialSelect).toHaveValue('6');
    expect(barRatingSelect).toHaveValue('8');

    // Syncing protection to 6 normalizes back to sparse same-BAR (barMaterialRating: undefined)
    fireEvent.change(barRatingSelect, { target: { value: '6' } });
    expect(store.getState()).toMatchObject({
      armorType: ArmorTypeEnum.STANDARD,
      usesBarArmor: true,
      barRating: 6,
      barMaterialRating: undefined,
    });
    expect(
      within(typeSelect).getByRole('option', { name: /^BAR/ }),
    ).toHaveTextContent('BAR 6');

    // Clearing protection to Unspecified preserves implicit material 6 in barMaterialRating
    fireEvent.change(barRatingSelect, { target: { value: '' } });
    expect(store.getState()).toMatchObject({
      armorType: ArmorTypeEnum.STANDARD,
      usesBarArmor: true,
      barRating: null,
      barMaterialRating: 6,
    });
    expect(barMaterialSelect).toHaveValue('6');
    expect(barRatingSelect).toHaveValue('');

    // Switching to Patchwork clears BAR material and disables uniform budget; selecting BAR 7 exits Patchwork cleanly
    act(() => store.getState().setArmorType(ArmorTypeEnum.PATCHWORK));
    expect(typeSelect).toHaveValue(ArmorTypeEnum.PATCHWORK);
    expect(barMaterialSelect).toHaveValue('');

    fireEvent.change(barMaterialSelect, { target: { value: '7' } });
    expect(store.getState()).toMatchObject({
      armorType: ArmorTypeEnum.STANDARD,
      usesBarArmor: true,
      barMaterialRating: 7,
      barRating: null,
    });
    expect(typeSelect).toHaveValue('BAR');
    expect(barMaterialSelect).toHaveValue('7');
  });

  it('preserves unlisted armor identities (Reactive (Clan)) and keeps BAR controls hidden on combat vehicles', () => {
    const svStore = makeSupportStore({
      armorType: ArmorTypeEnum.REACTIVE_CLAN,
      usesBarArmor: false,
      barRating: 10,
      barMaterialRating: undefined,
    });
    const svView = renderArmorTab(svStore);
    const svTypeSelect = screen.getByRole('combobox', { name: 'Armor Type' });
    expect(svTypeSelect).toHaveValue(ArmorTypeEnum.REACTIVE_CLAN);
    expect(
      within(svTypeSelect).queryByRole('option', { name: /^BAR/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'BAR Material' })).toHaveValue(
      '',
    );
    svView.unmount();

    const cvStore = makeCombatStore();
    renderArmorTab(cvStore);
    expect(
      screen.queryByRole('combobox', { name: 'BAR Material' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('combobox', { name: 'BAR Protection Rating' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('spinbutton', { name: 'Armor Tonnage' }),
    ).toHaveAttribute('step', '0.5');
  });

  it('disables BAR material and protection selects in readOnly mode', () => {
    const store = makeSupportStore();
    renderArmorTab(store, true);
    expect(screen.getByRole('combobox', { name: 'Armor Type' })).toBeDisabled();
    expect(
      screen.getByRole('combobox', { name: 'BAR Material' }),
    ).toBeDisabled();
    expect(
      screen.getByRole('combobox', { name: 'BAR Protection Rating' }),
    ).toBeDisabled();
    expect(
      screen.getByRole('spinbutton', { name: 'Armor Tonnage' }),
    ).toBeDisabled();
  });
});

describe('VehicleArmorTab < 5 t Small Support native kilogram precision', () => {
  it('retains exact kg input, display, max, step, and Maximize on Outrider (1.5 t BAR 2 @ B: 25 kg/pt, 175 kg max)', () => {
    const store = createVehicleStore(loadCanonicalVehicle('Outrider.json'));
    renderArmorTab(store);

    const massInput = screen.getByRole('spinbutton', {
      name: 'Armor Mass (kg)',
    });
    expect(massInput).toBe(screen.getByTestId('vehicle-armor-tonnage-input'));
    expect(massInput).toHaveDisplayValue('150');
    expect(massInput).toHaveAttribute('max', '175');
    expect(massInput).toHaveAttribute('step', '25');
    expect(screen.getByTestId('vehicle-armor-max-tonnage')).toHaveTextContent(
      '/ 175 kg max',
    );
    expect(screen.getByTestId('vehicle-armor-kg-per-point')).toHaveTextContent(
      '25',
    );

    // Typing exact kg writes tons without 0.1 t rounding; exceeding max clamps to 0.175 t
    fireEvent.focus(massInput);
    fireEvent.change(massInput, { target: { value: '125' } });
    expect(store.getState().armorTonnage).toBe(0.125);
    fireEvent.change(massInput, { target: { value: '300' } });
    expect(store.getState().armorTonnage).toBe(0.175);
    fireEvent.blur(massInput);
    expect(massInput).toHaveDisplayValue('175');

    // Maximize writes exact 0.175 t (175 kg), never rounded to 0.2 t
    act(() => store.getState().setArmorTonnage(0));
    fireEvent.click(screen.getByRole('button', { name: 'Maximize' }));
    expect(store.getState().armorTonnage).toBe(0.175);
    expect(massInput).toHaveDisplayValue('175');
  });

  it('keeps 4.999 t Small Support in native kg precision (BAR 2 @ D: 13 kg/pt, 104 kg max; Standard: 63 kg/pt, 504 kg max)', () => {
    const store = makeSupportStore({
      tonnage: 4.999,
      motionType: GroundMotionType.HOVER, // max = 4 + trunc(4.999 * 1) = 8
      usesBarArmor: true,
      barRating: 2,
      barMaterialRating: undefined,
      armorTechRating: 3, // Tech D: 0.013 t/pt -> 13 kg/pt, max 8 * 13 = 104 kg
      armorTonnage: 0.052,
    });
    renderArmorTab(store);

    const massInput = screen.getByRole('spinbutton', {
      name: 'Armor Mass (kg)',
    });
    expect(massInput).toHaveDisplayValue('52');
    expect(massInput).toHaveAttribute('max', '104');
    expect(massInput).toHaveAttribute('step', '13');
    expect(screen.getByTestId('vehicle-armor-max-tonnage')).toHaveTextContent(
      '/ 104 kg max',
    );

    // Switching to non-BAR Standard keeps kg precision (round(1/16, KILO) = 63 kg/pt, 8 * 63 = 504 kg)
    fireEvent.change(screen.getByRole('combobox', { name: 'Armor Type' }), {
      target: { value: ArmorTypeEnum.STANDARD },
    });
    expect(massInput).toHaveAttribute('max', '504');
    expect(massInput).toHaveAttribute('step', '63');
    expect(screen.getByTestId('vehicle-armor-max-tonnage')).toHaveTextContent(
      '/ 504 kg max',
    );
    expect(screen.getByTestId('vehicle-armor-kg-per-point')).toHaveTextContent(
      '63',
    );
  });

  it('uses half-ton tons mode at the 5.0 t Medium Support boundary', () => {
    const store = makeSupportStore({
      tonnage: 5,
      motionType: GroundMotionType.HOVER,
      usesBarArmor: true,
      barRating: 2,
      armorTechRating: 3,
      armorTonnage: 0.5,
    });
    renderArmorTab(store);

    const massInput = screen.getByRole('spinbutton', { name: 'Armor Tonnage' });
    expect(massInput).toHaveAttribute('step', '0.5');
    expect(massInput).toHaveAttribute('max', '0.5');
    expect(screen.getByTestId('vehicle-armor-max-tonnage')).toHaveTextContent(
      '/ 0.5 t max',
    );
    expect(
      screen.queryByTestId('vehicle-armor-kg-per-point'),
    ).not.toBeInTheDocument();
  });
});

describe('VehicleArmorTab fail-closed unavailable and invalid armor states cannot wipe allocations or tonnage', () => {
  it('blocks tonnage edit, Maximize, and Auto-Allocate on Patchwork while keeping location edits intact', () => {
    const store = makeSupportStore({
      armorType: ArmorTypeEnum.PATCHWORK,
      usesBarArmor: false,
      barRating: 6,
      barMaterialRating: undefined,
      armorTonnage: 2.5,
      armorAllocation: {
        ...createEmptyVehicleArmorAllocation(),
        [VehicleLocation.FRONT]: 24,
        [VehicleLocation.LEFT]: 12,
        [VehicleLocation.RIGHT]: 12,
        [VehicleLocation.REAR]: 10,
      },
    });
    renderArmorTab(store);

    const summary = within(screen.getByTestId('vehicle-armor-summary'));
    expect(
      summary.getByText('Available Points:').nextElementSibling,
    ).toHaveTextContent('—');
    expect(
      summary.getByText('Unallocated:').nextElementSibling,
    ).toHaveTextContent('—');
    expect(screen.getByTestId('vehicle-armor-max-tonnage')).toHaveTextContent(
      '/ — max',
    );
    expect(screen.getByTestId('vehicle-armor-unavailable')).toHaveTextContent(
      /Patchwork armor is configured per location/i,
    );

    const tonnageInput = screen.getByTestId('vehicle-armor-tonnage-input');
    const maximizeBtn = screen.getByRole('button', { name: 'Maximize' });
    const autoBtn = screen.getByRole('button', { name: 'Auto-Allocate' });
    expect(tonnageInput).toBeDisabled();
    expect(maximizeBtn).toBeDisabled();
    expect(autoBtn).toBeDisabled();

    // Attempting edits or clicks cannot wipe armorTonnage or armorAllocation
    fireEvent.change(tonnageInput, { target: { value: '0' } });
    fireEvent.click(maximizeBtn);
    fireEvent.click(autoBtn);
    expect(store.getState().armorTonnage).toBe(2.5);
    expect(store.getState().armorAllocation).toMatchObject({
      Front: 24,
      Left: 12,
      Right: 12,
      Rear: 10,
    });

    // Location allocation stays editable on Patchwork
    const frontInput = screen.getByRole('spinbutton', {
      name: 'Front armor allocation',
    });
    expect(frontInput).toBeEnabled();
    fireEvent.change(frontInput, { target: { value: '20' } });
    expect(store.getState().armorAllocation[VehicleLocation.FRONT]).toBe(20);

    // Combat vehicle Patchwork also fails closed instead of fabricating 16 pts/t
    cleanup();
    const cvPatchwork = makeCombatStore({
      armorType: ArmorTypeEnum.PATCHWORK,
      armorTonnage: 5,
    });
    renderArmorTab(cvPatchwork);
    expect(screen.getByTestId('vehicle-armor-unavailable')).toHaveTextContent(
      /Patchwork armor is configured per location/i,
    );
    expect(screen.getByTestId('vehicle-armor-tonnage-input')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Maximize' })).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Auto-Allocate' }),
    ).toBeDisabled();
  });

  it('fails closed on disallowed (BAR, ArmorTechRating) cell, invalid explicit barMaterialRating, and contradictory non-BAR material without wiping state', () => {
    // 1. Disallowed BAR 10 @ Tech C (index 2 -> 0.0 t/pt)
    const disallowed = makeSupportStore({
      usesBarArmor: true,
      barRating: 10,
      barMaterialRating: undefined,
      armorTechRating: 2,
      armorTonnage: 2.5,
    });
    const view1 = renderArmorTab(disallowed);
    expect(screen.getByTestId('vehicle-armor-unavailable')).toHaveTextContent(
      /BAR 10.*Armor Tech Rating C/i,
    );
    expect(screen.getByTestId('vehicle-armor-tonnage-input')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Maximize' })).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Auto-Allocate' }),
    ).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Maximize' }));
    fireEvent.click(screen.getByRole('button', { name: 'Auto-Allocate' }));
    expect(disallowed.getState().armorTonnage).toBe(2.5);
    expect(disallowed.getState().armorAllocation[VehicleLocation.FRONT]).toBe(
      20,
    );

    // Switching BAR Material to BAR 6 (allowed at Tech C: 0.048 t/pt) unlocks budget cleanly
    fireEvent.change(screen.getByRole('combobox', { name: 'BAR Material' }), {
      target: { value: '6' },
    });
    expect(
      screen.queryByTestId('vehicle-armor-unavailable'),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('vehicle-armor-tonnage-input')).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Maximize' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Auto-Allocate' })).toBeEnabled();
    view1.unmount();

    // 2. Invalid explicit barMaterialRating (11) with valid barRating (6)
    const invalidMat = makeSupportStore({
      usesBarArmor: true,
      barRating: 6,
      barMaterialRating: 11,
      armorTechRating: 4,
      armorTonnage: 2,
    });
    const view2 = renderArmorTab(invalidMat);
    expect(screen.getByTestId('vehicle-armor-unavailable')).toHaveTextContent(
      /Invalid BAR material rating \(11\)/i,
    );
    expect(screen.getByTestId('vehicle-armor-tonnage-input')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Maximize' })).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Auto-Allocate' }),
    ).toBeDisabled();
    expect(invalidMat.getState().armorTonnage).toBe(2);
    expect(invalidMat.getState().armorAllocation[VehicleLocation.FRONT]).toBe(
      20,
    );
    view2.unmount();

    // 3. Contradictory barMaterialRating on non-BAR Standard
    const contradictory = makeSupportStore({
      armorType: ArmorTypeEnum.STANDARD,
      usesBarArmor: false,
      barRating: 10,
      barMaterialRating: 6,
      armorTonnage: 2,
    });
    renderArmorTab(contradictory);
    expect(screen.getByTestId('vehicle-armor-unavailable')).toHaveTextContent(
      /Contradictory BAR material rating \(6\)/i,
    );
    expect(screen.getByTestId('vehicle-armor-tonnage-input')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Maximize' })).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Auto-Allocate' }),
    ).toBeDisabled();
  });

  it('guards NaN armorTonnage, non-positive tonnage, and blank/invalid per-location inputs against wiping allocations', () => {
    const nanTonnageStore = makeSupportStore({
      armorTonnage: Number.NaN,
    });
    const view1 = renderArmorTab(nanTonnageStore);
    expect(screen.queryByText(/NaN/)).not.toBeInTheDocument();
    expect(
      screen.getByTestId('vehicle-armor-tonnage-input'),
    ).toHaveDisplayValue('');
    expect(
      screen.getByRole('button', { name: 'Auto-Allocate' }),
    ).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Maximize' })).toBeEnabled();

    // Clearing a per-location numeric input to '' must not wipe its existing allocation
    const frontInput = screen.getByRole('spinbutton', {
      name: 'Front armor allocation',
    });
    fireEvent.change(frontInput, { target: { value: '' } });
    expect(
      nanTonnageStore.getState().armorAllocation[VehicleLocation.FRONT],
    ).toBe(20);
    // Slider max must never be "NaN"
    const frontSlider = screen.getByRole('slider', {
      name: 'Front armor slider',
    });
    expect(frontSlider.getAttribute('max')).not.toBe('NaN');
    view1.unmount();

    const zeroTonnageStore = makeSupportStore({
      tonnage: 0,
      armorTonnage: 1,
    });
    renderArmorTab(zeroTonnageStore);
    expect(screen.queryByText(/NaN/)).not.toBeInTheDocument();
    expect(screen.getByTestId('vehicle-armor-tonnage-input')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Maximize' })).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Auto-Allocate' }),
    ).toBeDisabled();
    expect(
      zeroTonnageStore.getState().armorAllocation[VehicleLocation.FRONT],
    ).toBe(20);
  });
});
