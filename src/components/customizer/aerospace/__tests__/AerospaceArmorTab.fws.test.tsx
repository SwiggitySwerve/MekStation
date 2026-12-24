/**
 * Discriminating FWS UI behavior tests for AerospaceArmorTab, FixedWingSupportFields,
 * and Small FWS kilogram mass input against the real `fwsEditorArmor` owner.
 *
 * Pinned authorities (`config/reference-policy/derivation.json` `goalPins`):
 * - MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `TestSupportVehicle.java:585-639` (`maxArmorFactor = 4 + trunc(t)`, `armorWeightPerPoint`)
 *   - `BLKFile.java:484-532` (separate BAR material vs protection rating, patchwork)
 *   - `EntityWeightClass.java:76,90-93` & `RoundWeight.java:51-52,84-88` (Small SV `< 5 t` kg standard)
 * - MegaMekLab `62bf19360382049e2e6a1e8f24e859e27bdc5878`:
 *   - `MVFArmorView.java:166-177,232-286` (`cbSVTechRating` uniform BAR only, patchwork, Small SV kg/factor)
 *   - `ArmorAllocationView.java:243-294` (max, raw/bought, available, wasted, unallocated, `kg/Point` vs `Points/Ton`)
 *   - `UnitUtil.java:779-780,844-851,876-883,900-916`
 */

import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react';
import React from 'react';

import { useArmorTonnageInput } from '@/components/customizer/shared/useArmorTonnageInput';
import {
  AerospaceStoreContext,
  createAerospaceStore,
} from '@/stores/useAerospaceStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { resolveBarMaterialRating } from '@/types/construction/SupportArmorCodes';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import { AerospaceSubType } from '@/types/unit/AerospaceInterfaces';
import { AerospaceMotionType } from '@/types/unit/BaseUnitInterfaces';
import {
  createDefaultAerospaceState,
  type AerospaceState,
} from '@/unit-editor/aerospaceState';
import { getFwsArmorEditorFigures } from '@/utils/construction/aerospace/fwsEditorArmor';

import { AerospaceArmorTab } from '../AerospaceArmorTab';
import { FixedWingSupportFields } from '../FixedWingSupportFields';

jest.mock('@/utils/construction/aerospace/fwsEditorArmor', () => {
  const actual = jest.requireActual(
    '@/utils/construction/aerospace/fwsEditorArmor',
  );
  return {
    ...actual,
    getFwsArmorEditorFigures: jest.fn(actual.getFwsArmorEditorFigures),
  };
});

jest.mock('../AerospaceArmorDiagram', () => ({
  AerospaceArmorDiagram: () => <div data-testid="aerospace-armor-diagram" />,
}));

const figuresSpy = getFwsArmorEditorFigures as jest.MockedFunction<
  typeof getFwsArmorEditorFigures
>;

afterEach(() => {
  cleanup();
  localStorage.clear();
  figuresSpy.mockClear();
});

function makeFwsStore(
  options: Partial<Parameters<typeof createDefaultAerospaceState>[0]> = {},
  patch: Partial<AerospaceState> = {},
) {
  const initial: AerospaceState = {
    ...createDefaultAerospaceState({
      id: options.id ?? 'fws-test',
      name: options.name ?? 'Stork Light Refueling',
      tonnage: options.tonnage ?? 80,
      techBase: options.techBase ?? TechBase.INNER_SPHERE,
      isConventional: true,
      isFixedWingSupport: true,
      ...options,
    }),
    usesBarArmor: true,
    barRating: 10,
    armorTechRating: 3,
    structuralTechRating: 3,
    engineTechRating: 3,
    ...patch,
  };
  return createAerospaceStore(initial);
}

function renderFwsArmorTab(
  options: Partial<Parameters<typeof createDefaultAerospaceState>[0]> = {},
  patch: Partial<AerospaceState> = {},
  readOnly = false,
) {
  const store = makeFwsStore(options, patch);
  const view = render(
    <AerospaceStoreContext.Provider value={store}>
      <AerospaceArmorTab readOnly={readOnly} />
    </AerospaceStoreContext.Provider>,
  );
  return { store, ...view };
}

function renderFwsFields(
  options: Partial<Parameters<typeof createDefaultAerospaceState>[0]> = {},
  patch: Partial<AerospaceState> = {},
  readOnly = false,
) {
  const store = makeFwsStore(options, patch);
  const view = render(
    <AerospaceStoreContext.Provider value={store}>
      <FixedWingSupportFields readOnly={readOnly} />
    </AerospaceStoreContext.Provider>,
  );
  return { store, ...view };
}

describe('AerospaceArmorTab FWS controls & delegated real figures', () => {
  it('renders actual maximum, bought, available, unallocated, wasted, and max useful tonnage for Medium/Large FWS (Stork 80 t BAR 10 @ D)', () => {
    const { store } = renderFwsArmorTab(
      { id: 'fws-stork', name: 'Stork Light Refueling', tonnage: 80 },
      {
        usesBarArmor: true,
        barRating: 10,
        armorTechRating: 3,
        armorTonnage: 5.5,
        armorAllocation: {
          [AerospaceLocation.NOSE]: 26,
          [AerospaceLocation.LEFT_WING]: 21,
          [AerospaceLocation.RIGHT_WING]: 21,
          [AerospaceLocation.AFT]: 16,
        },
      },
    );

    expect(figuresSpy).toHaveBeenCalled();
    expect(figuresSpy.mock.calls[0][0].tonnage).toBe(80);
    expect(screen.getByTestId('aerospace-armor-max-points')).toHaveTextContent(
      '84',
    );
    expect(screen.getByTestId('aerospace-armor-bought')).toHaveTextContent(
      '87',
    );
    expect(screen.getByTestId('aerospace-armor-available')).toHaveTextContent(
      '84',
    );
    expect(screen.getByTestId('aerospace-armor-allocated')).toHaveTextContent(
      '84',
    );
    expect(screen.getByTestId('aerospace-armor-unallocated')).toHaveTextContent(
      '0',
    );
    expect(
      screen.getByTestId('aerospace-armor-points-per-ton'),
    ).toHaveTextContent('15.87');
    expect(screen.getByTestId('aerospace-armor-wasted')).toHaveTextContent(
      '3 points wasted',
    );
    expect(screen.getByTestId('aerospace-armor-max-tonnage')).toHaveTextContent(
      '/ 5.5 t max',
    );
    expect(
      screen.getByTestId('aerospace-armor-installed-mass'),
    ).toHaveTextContent('5.5 t');
    expect(
      screen.queryByTestId('aerospace-armor-over-limit'),
    ).not.toBeInTheDocument();

    // Maximize writes 5.5 t (not legacy 5.0 t).
    act(() => store.getState().setArmorTonnage(0));
    fireEvent.click(screen.getByTestId('aerospace-armor-maximize'));
    expect(store.getState().armorTonnage).toBe(5.5);
  });

  it('shows over-limit warning when allocated armor exceeds FWS maximumPoints', () => {
    renderFwsArmorTab(
      { id: 'fws-over-limit', tonnage: 80 },
      {
        armorTonnage: 5.5,
        armorAllocation: {
          [AerospaceLocation.NOSE]: 40,
          [AerospaceLocation.LEFT_WING]: 20,
          [AerospaceLocation.RIGHT_WING]: 20,
          [AerospaceLocation.AFT]: 10,
        },
      },
    );

    const overLimit = screen.getByTestId('aerospace-armor-over-limit');
    expect(overLimit).toHaveAttribute('role', 'status');
    expect(overLimit).toHaveTextContent(/84/);
    expect(overLimit).toHaveTextContent(/6/);
    expect(screen.getByTestId('aerospace-armor-unallocated')).toHaveTextContent(
      '-6',
    );
  });

  it('uses exact kilogram mass input, kg/Point readout, and 104 kg max on Small FWS (Boomerang 4.999 t BAR 2 @ D)', () => {
    const { store } = renderFwsArmorTab(
      {
        id: 'fws-boomerang',
        name: 'Boomerang Spotter Plane',
        tonnage: 4.999,
      },
      {
        usesBarArmor: true,
        barRating: 2,
        armorTechRating: 3,
        armorTonnage: 0,
      },
    );

    const massInput = screen.getByRole('spinbutton', {
      name: 'Armor Mass (kg)',
    });
    expect(massInput).toBe(screen.getByTestId('aerospace-armor-tonnage-input'));
    expect(massInput).toHaveAttribute('max', '104');
    expect(massInput).toHaveAttribute('step', '13');
    expect(massInput).toHaveDisplayValue('0');
    expect(screen.getByTestId('aerospace-armor-max-tonnage')).toHaveTextContent(
      '/ 104 kg max',
    );
    expect(screen.getByText('kg/Point')).toBeInTheDocument();
    expect(
      screen.getByTestId('aerospace-armor-points-per-ton'),
    ).toHaveTextContent('13');
    expect(screen.getByTestId('aerospace-armor-max-points')).toHaveTextContent(
      '8',
    );
    expect(
      screen.getByTestId('aerospace-armor-installed-mass'),
    ).toHaveTextContent('0 kg');

    // At 0 armor: Auto-Allocate disabled, Maximize enabled.
    expect(screen.getByTestId('aerospace-armor-auto-allocate')).toBeDisabled();
    expect(screen.getByTestId('aerospace-armor-maximize')).toBeEnabled();

    // Maximize sets exact 0.104 t (104 kg), never rounded to 0.1.
    fireEvent.click(screen.getByTestId('aerospace-armor-maximize'));
    expect(store.getState().armorTonnage).toBe(0.104);
    expect(massInput).toHaveDisplayValue('104');
    expect(screen.getByTestId('aerospace-armor-available')).toHaveTextContent(
      '8',
    );
    expect(screen.getByTestId('aerospace-armor-auto-allocate')).toBeEnabled();

    // Typing exact kg writes tons without 0.1 t rounding; exceeding 104 clamps to 0.104.
    fireEvent.focus(massInput);
    fireEvent.change(massInput, { target: { value: '52' } });
    expect(store.getState().armorTonnage).toBe(0.052);
    expect(screen.getByTestId('aerospace-armor-available')).toHaveTextContent(
      '4',
    );
    fireEvent.change(massInput, { target: { value: '250' } });
    expect(store.getState().armorTonnage).toBe(0.104);
    fireEvent.change(massInput, { target: { value: '-10' } });
    expect(store.getState().armorTonnage).toBe(0);
    expect(Object.is(store.getState().armorTonnage, -0)).toBe(false);
    fireEvent.blur(massInput);
    expect(massInput).toHaveDisplayValue('0');
  });

  it('shows explicit unavailable state, guards Maximize/Auto/tonnage input, and unlocks independently via Armor Tech Rating (A-F)', () => {
    const { store } = renderFwsArmorTab(
      { id: 'fws-zugvogel', name: 'Zugvogel Prime', tonnage: 200 },
      {
        usesBarArmor: true,
        barRating: 10,
        structuralTechRating: 2,
        engineTechRating: 3,
        armorTechRating: undefined,
        armorTonnage: 11.5,
        armorAllocation: {
          [AerospaceLocation.NOSE]: 62,
          [AerospaceLocation.LEFT_WING]: 51,
          [AerospaceLocation.RIGHT_WING]: 51,
          [AerospaceLocation.AFT]: 40,
        },
      },
    );

    const unavailable = screen.getByTestId('aerospace-armor-unavailable');
    expect(unavailable).toHaveAttribute('role', 'status');
    expect(unavailable).toHaveTextContent(/Armor Tech Rating/i);
    expect(screen.getByTestId('aerospace-armor-max-points')).toHaveTextContent(
      '204',
    );
    expect(screen.getByTestId('aerospace-armor-available')).toHaveTextContent(
      '—',
    );
    expect(screen.getByTestId('aerospace-armor-bought')).toHaveTextContent('—');
    expect(screen.getByTestId('aerospace-armor-unallocated')).toHaveTextContent(
      '—',
    );
    expect(
      screen.getByTestId('aerospace-armor-points-per-ton'),
    ).toHaveTextContent('—');
    expect(screen.getByTestId('aerospace-armor-max-tonnage')).toHaveTextContent(
      '/ — max',
    );
    expect(screen.queryByText(/NaN/)).not.toBeInTheDocument();

    const tonnageInput = screen.getByTestId('aerospace-armor-tonnage-input');
    const maximizeBtn = screen.getByTestId('aerospace-armor-maximize');
    const autoBtn = screen.getByTestId('aerospace-armor-auto-allocate');
    expect(tonnageInput).toBeDisabled();
    expect(tonnageInput).toHaveAttribute('aria-describedby', unavailable.id);
    expect(maximizeBtn).toBeDisabled();
    expect(autoBtn).toBeDisabled();

    // Clicking disabled buttons never corrupts armorTonnage to NaN or wipes arcs.
    fireEvent.click(maximizeBtn);
    fireEvent.click(autoBtn);
    expect(store.getState().armorTonnage).toBe(11.5);
    expect(store.getState().armorAllocation[AerospaceLocation.NOSE]).toBe(62);

    // Selecting Armor Tech Rating E (4) unlocks budget without altering structural/engine ratings.
    const atrSelect = screen.getByRole('combobox', {
      name: 'Armor Tech Rating',
    });
    expect(atrSelect).toBeEnabled();
    expect(atrSelect).toHaveValue('');
    fireEvent.change(atrSelect, { target: { value: '4' } });

    expect(store.getState().armorTechRating).toBe(4);
    expect(store.getState().structuralTechRating).toBe(2);
    expect(store.getState().engineTechRating).toBe(3);
    expect(
      screen.queryByTestId('aerospace-armor-unavailable'),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('aerospace-armor-available')).toHaveTextContent(
      '204',
    );
    expect(screen.getByTestId('aerospace-armor-bought')).toHaveTextContent(
      '205',
    );
    expect(
      screen.getByTestId('aerospace-armor-points-per-ton'),
    ).toHaveTextContent('17.86');
    expect(screen.getByTestId('aerospace-armor-wasted')).toHaveTextContent(
      '1 point wasted',
    );
    expect(screen.getByTestId('aerospace-armor-max-tonnage')).toHaveTextContent(
      '/ 11.5 t max',
    );
    expect(tonnageInput).toBeEnabled();
    expect(maximizeBtn).toBeEnabled();
    expect(autoBtn).toBeEnabled();

    // Switching to unsupported Tech Rating B (1) re-locks cleanly with explicit reason.
    fireEvent.change(atrSelect, { target: { value: '1' } });
    expect(screen.getByTestId('aerospace-armor-unavailable')).toHaveTextContent(
      /BAR 10.*Armor Tech Rating B/i,
    );
    expect(maximizeBtn).toBeDisabled();
    expect(autoBtn).toBeDisabled();
    expect(tonnageInput).toBeDisabled();
  });

  it('displays honest BAR (split material vs protection, invalid explicit material), preserved non-listed armor types, and Patchwork without lying as Standard', () => {
    // 1. Split BAR material (10) vs protection (5) at Tech F (0.052 t/pt -> 19 pts at 1.0 t, 3.0 t max)
    const split = renderFwsArmorTab(
      { id: 'fws-split-bar', tonnage: 50 },
      {
        usesBarArmor: true,
        barMaterialRating: 10,
        barRating: 5,
        armorTechRating: 5,
        armorTonnage: 1,
      },
    );
    const typeSelect = screen.getByRole('combobox', {
      name: 'Armor Type',
    }) as HTMLSelectElement;
    expect(typeSelect.selectedOptions[0].textContent).toBe('BAR 10 (rating 5)');
    expect(screen.getByTestId('aerospace-armor-available')).toHaveTextContent(
      '19',
    );
    expect(screen.getByTestId('aerospace-armor-max-tonnage')).toHaveTextContent(
      '/ 3.0 t max',
    );

    // Editing Armor Tech Rating preserves both barMaterialRating and barRating.
    fireEvent.change(
      screen.getByRole('combobox', { name: 'Armor Tech Rating' }),
      { target: { value: '4' } },
    );
    expect(split.store.getState().barMaterialRating).toBe(10);
    expect(split.store.getState().barRating).toBe(5);
    split.unmount();

    // 2. Invalid explicit barMaterialRating (11) with valid barRating (6) fails closed
    const invalidMaterial = renderFwsArmorTab(
      { id: 'fws-invalid-bar-mat', tonnage: 50 },
      {
        usesBarArmor: true,
        barMaterialRating: 11,
        barRating: 6,
        armorTechRating: 4,
        armorTonnage: 2,
      },
    );
    const invalidSelect = screen.getByRole('combobox', {
      name: 'Armor Type',
    }) as HTMLSelectElement;
    expect(invalidSelect.selectedOptions[0].textContent).toBe('BAR');
    expect(screen.getByTestId('aerospace-armor-available')).toHaveTextContent(
      '—',
    );
    expect(screen.getByTestId('aerospace-armor-maximize')).toBeDisabled();
    expect(screen.getByTestId('aerospace-armor-auto-allocate')).toBeDisabled();
    invalidMaterial.unmount();

    // 3. Preserved non-listed uniform armor (Commercial) + kilogram-rounded support budget (23 pts, not 24)
    const commercial = renderFwsArmorTab(
      { id: 'fws-commercial', tonnage: 40 },
      {
        usesBarArmor: false,
        armorType: ArmorTypeEnum.COMMERCIAL,
        barRating: 5,
        barMaterialRating: undefined,
        armorTonnage: 1,
      },
    );
    const commercialSelect = screen.getByRole('combobox', {
      name: 'Armor Type',
    }) as HTMLSelectElement;
    expect(commercialSelect).toHaveValue(ArmorTypeEnum.COMMERCIAL);
    expect(commercialSelect.selectedOptions[0].textContent).toBe('Commercial');
    expect(screen.getByTestId('aerospace-armor-max-points')).toHaveTextContent(
      '44',
    );
    expect(screen.getByTestId('aerospace-armor-available')).toHaveTextContent(
      '23',
    );
    expect(
      screen.getByRole('combobox', { name: 'Armor Tech Rating' }),
    ).toBeDisabled();

    // Switching from non-BAR back to BAR 6 activates BAR mode cleanly.
    fireEvent.change(commercialSelect, { target: { value: 'BAR:6' } });
    expect(commercial.store.getState().usesBarArmor).toBe(true);
    expect(resolveBarMaterialRating(commercial.store.getState())).toBe(6);
    expect(commercial.store.getState().barRating).toBe(6);
    expect(
      screen.getByRole('combobox', { name: 'Armor Tech Rating' }),
    ).toBeEnabled();
    commercial.unmount();

    // 4. Patchwork FWS
    const patchwork = renderFwsArmorTab(
      { id: 'fws-patchwork', tonnage: 50 },
      {
        usesBarArmor: false,
        armorType: ArmorTypeEnum.PATCHWORK,
        armorTypeByArc: { NOSE: 47, LEFT_WING: 0, RIGHT_WING: 0, AFT: 45 },
        armorTonnage: 2.5,
        armorAllocation: {
          [AerospaceLocation.NOSE]: 20,
          [AerospaceLocation.LEFT_WING]: 15,
          [AerospaceLocation.RIGHT_WING]: 15,
          [AerospaceLocation.AFT]: 10,
        },
      },
    );
    const patchworkSelect = screen.getByRole('combobox', {
      name: 'Armor Type',
    }) as HTMLSelectElement;
    expect(patchworkSelect).toHaveValue(ArmorTypeEnum.PATCHWORK);
    expect(patchworkSelect.selectedOptions[0].textContent).toBe('Patchwork');
    expect(
      screen.getByRole('combobox', { name: 'Armor Tech Rating' }),
    ).toBeDisabled();
    expect(screen.getByTestId('aerospace-armor-tonnage-input')).toBeDisabled();
    expect(screen.getByTestId('aerospace-armor-maximize')).toBeDisabled();
    expect(screen.getByTestId('aerospace-armor-auto-allocate')).toBeDisabled();
    expect(screen.getByTestId('aerospace-armor-max-points')).toHaveTextContent(
      '54',
    );
    expect(screen.getByTestId('aerospace-armor-over-limit')).toHaveTextContent(
      /54/,
    );
    expect(screen.getByTestId('aerospace-armor-unavailable')).toHaveTextContent(
      /Patchwork/i,
    );
    // Arc inputs remain editable and armorTypeByArc is preserved.
    const noseInput = screen.getByRole('spinbutton', {
      name: 'Nose armor allocation',
    });
    expect(noseInput).toBeEnabled();
    fireEvent.change(noseInput, { target: { value: '18' } });
    expect(
      patchwork.store.getState().armorAllocation[AerospaceLocation.NOSE],
    ).toBe(18);
    expect(patchwork.store.getState().armorTypeByArc).toEqual({
      NOSE: 47,
      LEFT_WING: 0,
      RIGHT_WING: 0,
      AFT: 45,
    });

    // Explicitly switching from Patchwork to BAR 6 clears armorTypeByArc and enables Armor Tech Rating.
    fireEvent.change(patchworkSelect, { target: { value: 'BAR:6' } });
    expect(patchwork.store.getState().armorTypeByArc).toBeUndefined();
    expect(patchwork.store.getState().usesBarArmor).toBe(true);
    expect(resolveBarMaterialRating(patchwork.store.getState())).toBe(6);
    expect(patchwork.store.getState().barRating).toBe(6);
    expect(
      screen.getByRole('combobox', { name: 'Armor Tech Rating' }),
    ).toBeEnabled();
    patchwork.unmount();

    // 5. Native-only armor (Reactive Clan) is NOT offered by default, but IS preserved when loaded
    const standardFws = renderFwsArmorTab(
      { id: 'fws-non-native-list', tonnage: 50 },
      {
        usesBarArmor: false,
        armorType: ArmorTypeEnum.STANDARD,
        barRating: 10,
        barMaterialRating: undefined,
        armorTonnage: 3,
      },
    );
    const stdOptions = Array.from(
      screen
        .getByTestId('aerospace-armor-type-select')
        .querySelectorAll('option'),
    ).map((o) => (o as HTMLOptionElement).value);
    expect(stdOptions).not.toContain(ArmorTypeEnum.REACTIVE_CLAN);
    expect(stdOptions).not.toContain(ArmorTypeEnum.ANTI_PENETRATIVE_ABLATION);
    // 50 t non-BAR Standard at 3.0 t uses support kg-rounded 0.063 t/pt -> 47 pts (not 48).
    expect(screen.getByTestId('aerospace-armor-available')).toHaveTextContent(
      '47',
    );
    expect(screen.getByTestId('aerospace-armor-max-tonnage')).toHaveTextContent(
      '/ 3.5 t max',
    );
    standardFws.unmount();

    renderFwsArmorTab(
      { id: 'fws-native-only-preserved', tonnage: 50 },
      {
        usesBarArmor: false,
        armorType: ArmorTypeEnum.REACTIVE_CLAN,
        barRating: 10,
        barMaterialRating: undefined,
        armorTonnage: 3,
      },
    );
    const reactiveClanSelect = screen.getByRole('combobox', {
      name: 'Armor Type',
    }) as HTMLSelectElement;
    expect(reactiveClanSelect).toHaveValue(ArmorTypeEnum.REACTIVE_CLAN);
    expect(reactiveClanSelect.selectedOptions[0].textContent).toBe(
      'Reactive (Clan)',
    );
  });

  it('fails closed on contradictory non-BAR + barMaterialRating, zero tonnage, and recovers cleanly from NaN armorTonnage', () => {
    const contradictory = renderFwsArmorTab(
      { id: 'fws-contradictory', tonnage: 50 },
      {
        usesBarArmor: false,
        armorType: ArmorTypeEnum.STANDARD,
        barMaterialRating: 6,
        barRating: 10,
        armorTonnage: 2,
      },
    );
    expect(screen.getByTestId('aerospace-armor-unavailable')).toHaveTextContent(
      /non-BAR armor cannot carry a separate BAR material rating/i,
    );
    expect(screen.getByTestId('aerospace-armor-maximize')).toBeDisabled();
    expect(screen.getByTestId('aerospace-armor-auto-allocate')).toBeDisabled();
    expect(screen.getByTestId('aerospace-armor-tonnage-input')).toBeDisabled();
    expect(
      screen.getByRole('combobox', { name: 'Armor Tech Rating' }),
    ).toBeDisabled();
    contradictory.unmount();

    const zeroTonnage = renderFwsArmorTab(
      { id: 'fws-zero-tonnage', tonnage: 0 },
      { armorTonnage: 0, armorTechRating: 3 },
    );
    expect(screen.getByTestId('aerospace-armor-max-points')).toHaveTextContent(
      '—',
    );
    expect(screen.getByTestId('aerospace-armor-maximize')).toBeDisabled();
    expect(screen.getByTestId('aerospace-armor-auto-allocate')).toBeDisabled();
    expect(screen.getByTestId('aerospace-armor-tonnage-input')).toBeDisabled();
    expect(screen.queryByText(/NaN/)).not.toBeInTheDocument();
    zeroTonnage.unmount();

    const corruptTonnage = renderFwsArmorTab(
      { id: 'fws-nan-tonnage', tonnage: 50 },
      {
        usesBarArmor: true,
        barRating: 10,
        armorTechRating: 3,
        armorTonnage: Number.NaN,
      },
    );
    const input = screen.getByTestId('aerospace-armor-tonnage-input');
    expect(input).toBeEnabled();
    expect(input).toHaveDisplayValue('');
    expect(screen.getByTestId('aerospace-armor-auto-allocate')).toBeDisabled();
    expect(screen.getByTestId('aerospace-armor-maximize')).toBeEnabled();
    expect(
      screen.getByTestId('aerospace-armor-unavailable'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/NaN/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('aerospace-armor-maximize'));
    expect(corruptTonnage.store.getState().armorTonnage).toBe(3.5);
  });

  it('disables all FWS controls in readOnly mode', () => {
    renderFwsArmorTab(
      { id: 'fws-readonly', tonnage: 50 },
      { armorTonnage: 2, armorTechRating: 3 },
      true,
    );

    expect(screen.getByRole('combobox', { name: 'Armor Type' })).toBeDisabled();
    expect(
      screen.getByRole('combobox', { name: 'Armor Tech Rating' }),
    ).toBeDisabled();
    expect(
      screen.getByRole('spinbutton', { name: 'Armor Tonnage' }),
    ).toBeDisabled();
    for (const btnName of ['Auto-Allocate', 'Maximize', 'Clear']) {
      expect(screen.getByRole('button', { name: btnName })).toBeDisabled();
    }
    for (const arcName of ['Nose', 'Left Wing', 'Right Wing', 'Aft']) {
      expect(
        screen.getByRole('spinbutton', { name: `${arcName} armor allocation` }),
      ).toBeDisabled();
    }
  });

  it('wires usable accessible labels and button types on AerospaceArmorTab', () => {
    renderFwsArmorTab(
      { id: 'fws-a11y', tonnage: 50 },
      { armorTonnage: 2, armorTechRating: 3 },
    );

    expect(
      screen.getByRole('combobox', { name: 'Armor Type' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('combobox', { name: 'Armor Tech Rating' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('spinbutton', { name: 'Armor Tonnage' }),
    ).toBeInTheDocument();
    for (const arcName of ['Nose', 'Left Wing', 'Right Wing', 'Aft']) {
      expect(
        screen.getByRole('spinbutton', { name: `${arcName} armor allocation` }),
      ).toBeInTheDocument();
    }
    for (const btnName of ['Auto-Allocate', 'Maximize', 'Clear']) {
      expect(screen.getByRole('button', { name: btnName })).toHaveAttribute(
        'type',
        'button',
      );
    }
  });

  it('leaves ordinary Fighter and SmallCraft behavior intact and never calls getFwsArmorEditorFigures', () => {
    const fighterStore = createAerospaceStore(
      createDefaultAerospaceState({
        id: 'ordinary-asf',
        name: 'Corsair 50t',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
      }),
    );
    const { unmount } = render(
      <AerospaceStoreContext.Provider value={fighterStore}>
        <AerospaceArmorTab />
      </AerospaceStoreContext.Provider>,
    );

    expect(figuresSpy).not.toHaveBeenCalled();
    expect(
      screen.queryByRole('combobox', { name: 'Armor Tech Rating' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('aerospace-armor-bought'),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('aerospace-armor-max-tonnage')).toHaveTextContent(
      '/ 25.0 t max',
    );
    unmount();

    const smallCraftStore = createAerospaceStore({
      ...createDefaultAerospaceState({
        id: 'ordinary-sc',
        name: 'Ares SC',
        tonnage: 200,
        techBase: TechBase.INNER_SPHERE,
        isSmallCraft: true,
      }),
      structuralIntegrity: 10,
      motionType: AerospaceMotionType.AERODYNE,
      aerospaceSubType: AerospaceSubType.SMALL_CRAFT,
    });
    render(
      <AerospaceStoreContext.Provider value={smallCraftStore}>
        <AerospaceArmorTab />
      </AerospaceStoreContext.Provider>,
    );
    expect(figuresSpy).not.toHaveBeenCalled();
    expect(
      screen.queryByRole('combobox', { name: 'Armor Tech Rating' }),
    ).not.toBeInTheDocument();
  });
});

describe('FixedWingSupportFields independent Armor Tech Rating and honest BAR', () => {
  it('renders independent Armor Tech Rating (A-F) without touching Structural or Engine tech ratings', () => {
    const { store } = renderFwsFields(
      { id: 'fws-fields-atr', tonnage: 40 },
      {
        usesBarArmor: true,
        barRating: 5,
        structuralTechRating: 2,
        engineTechRating: 4,
        armorTechRating: undefined,
      },
    );

    const atr = screen.getByRole('combobox', { name: 'Armor Tech Rating' });
    expect(atr).toBeEnabled();
    expect(atr).toHaveValue('');

    fireEvent.change(atr, { target: { value: '3' } });
    expect(store.getState().armorTechRating).toBe(3);
    expect(store.getState().structuralTechRating).toBe(2);
    expect(store.getState().engineTechRating).toBe(4);
  });

  it('shows honest BAR material/protection state on split BAR, non-BAR, and Patchwork FWS', () => {
    // Split BAR material vs protection
    const split = renderFwsFields(
      { id: 'fws-fields-split', tonnage: 50 },
      {
        usesBarArmor: true,
        barMaterialRating: 10,
        barRating: 5,
        armorTechRating: 5,
      },
    );
    expect(screen.getByRole('combobox', { name: 'BAR' })).toHaveValue('5');
    expect(screen.getByText(/BAR 10 \(rating 5\)/)).toBeInTheDocument();
    expect(
      screen.getByRole('combobox', { name: 'Armor Tech Rating' }),
    ).toBeEnabled();
    split.unmount();

    // Non-BAR armor: disables BAR & Armor Tech Rating and notes non-BAR protection
    const nonBar = renderFwsFields(
      { id: 'fws-fields-nonbar', tonnage: 50 },
      {
        usesBarArmor: false,
        armorType: ArmorTypeEnum.STANDARD,
        barRating: 10,
        barMaterialRating: undefined,
        armorTechRating: 3,
      },
    );
    expect(screen.getByRole('combobox', { name: 'BAR' })).toBeDisabled();
    expect(
      screen.getByRole('combobox', { name: 'Armor Tech Rating' }),
    ).toBeDisabled();
    expect(screen.getByText(/Standard/i)).toBeInTheDocument();
    nonBar.unmount();

    // Patchwork armor: disables BAR & Armor Tech Rating and notes patchwork
    renderFwsFields(
      { id: 'fws-fields-patchwork', tonnage: 50 },
      {
        usesBarArmor: false,
        armorType: ArmorTypeEnum.PATCHWORK,
        armorTypeByArc: { NOSE: 47, LEFT_WING: 0, RIGHT_WING: 0, AFT: 45 },
      },
    );
    expect(screen.getByRole('combobox', { name: 'BAR' })).toBeDisabled();
    expect(
      screen.getByRole('combobox', { name: 'Armor Tech Rating' }),
    ).toBeDisabled();
    expect(screen.getByText(/Patchwork/i)).toBeInTheDocument();
  });
});

describe('useArmorTonnageInput kilogram mode for Small FWS', () => {
  it('preserves exact kilogram values, clamps against ton max, avoids -0, and rejects invalid max', () => {
    const onChange = jest.fn();
    const { result, rerender } = renderHook(
      ({ tons, max }: { tons: number; max?: number }) =>
        useArmorTonnageInput(tons, onChange, max, { unit: 'kg' }),
      { initialProps: { tons: 0.104, max: 0.104 as number | undefined } },
    );

    expect(result.current.value).toBe('104');

    act(() => {
      result.current.onChange?.({
        currentTarget: { value: '52', valueAsNumber: 52 },
      } as React.ChangeEvent<HTMLInputElement>);
    });
    expect(onChange).toHaveBeenLastCalledWith(0.052);

    act(() => {
      result.current.onChange?.({
        currentTarget: { value: '250', valueAsNumber: 250 },
      } as React.ChangeEvent<HTMLInputElement>);
    });
    expect(onChange).toHaveBeenLastCalledWith(0.104);

    act(() => {
      result.current.onChange?.({
        currentTarget: { value: '-0', valueAsNumber: -0 },
      } as React.ChangeEvent<HTMLInputElement>);
    });
    const zeroCall = onChange.mock.calls.at(-1)?.[0];
    expect(zeroCall).toBe(0);
    expect(Object.is(zeroCall, -0)).toBe(false);

    onChange.mockClear();
    rerender({ tons: 0.104, max: Number.NaN });
    act(() => {
      result.current.onChange?.({
        currentTarget: { value: '52', valueAsNumber: 52 },
      } as React.ChangeEvent<HTMLInputElement>);
    });
    expect(onChange).not.toHaveBeenCalled();
  });
});
