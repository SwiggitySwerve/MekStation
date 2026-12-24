/**
 * Pinned-Java fighter armor limit & editor tests for Aerospace Fighters (ASF)
 * and Conventional Fighters (CF).
 *
 * Pinned authorities (`config/reference-policy/derivation.json` `goalPins`):
 * - MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `TestAero.java:187-197` (`maxArmorPoints`: ASF = floor(tonnage * 8), CF = floor(tonnage * 1))
 *   - `TestAero.java:604-627` (`correctArmor`: no per-arc ratio cap; total and each arc <= maxArmorPoints)
 *   - `TestEntity.java:1148-1154,1206-1210` (`getArmorPoints` capped at `getMaximumArmorPoints`)
 * - MegaMekLab `62bf19360382049e2e6a1e8f24e859e27bdc5878`:
 *   - `UnitUtil.java:789-793,861-865` (`getMaximumArmorPoints`, `getMaximumArmorTonnage`)
 *   - `UnitUtil.java:900-916` (`getMaxArmor` returns null for ASF/CF/SmallCraft valid locations)
 *   - `ArmorAllocationView.java:209-214,243-263` & `ArmorLocationView.java:135-145`
 *   - `ASStructureTab.java:510-521,762-798` (`maximizeArmor`; `autoAllocateArmor` is a suggestion, not a cap)
 */

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import React from 'react';

import { CustomizerConfirmationProvider } from '@/components/customizer/dialogs/CustomizerConfirmationProvider';
import {
  AerospaceStoreContext,
  createAerospaceStore,
} from '@/stores/useAerospaceStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import {
  AerospaceArc,
  AerospaceEngineType,
  AerospaceSubType,
} from '@/types/unit/AerospaceInterfaces';
import { createDefaultAerospaceState } from '@/unit-editor/aerospaceState';
import {
  maxArcArmorPoints,
  maxArcArmorPointsForLocation,
  maxTotalArmorPoints,
} from '@/utils/construction/aerospace/armorArcCalculations';
import {
  validateAerospaceUnit,
  validateArcArmor,
} from '@/utils/construction/aerospace/validationRules';

import { AerospaceArmorTab } from '../AerospaceArmorTab';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

function renderTabWithStore(
  options: Parameters<typeof createDefaultAerospaceState>[0],
  patch: Partial<ReturnType<typeof createDefaultAerospaceState>> = {},
) {
  const initial = {
    ...createDefaultAerospaceState(options),
    ...patch,
  };
  const store = createAerospaceStore(initial);
  const view = render(
    <CustomizerConfirmationProvider
      scope={{ unitId: initial.id, unitType: initial.unitType }}
    >
      <AerospaceStoreContext.Provider value={store}>
        <AerospaceArmorTab />
      </AerospaceStoreContext.Provider>
    </CustomizerConfirmationProvider>,
  );
  return { store, ...view };
}

describe('AerospaceArmorTab and construction owner — pinned ASF & CF armor limits', () => {
  it('allows 8 t on a 50 t ASF without clamping to 2.5 t, caps at 25.0 t (400 pts), and leaves arcs uncapped per-location', () => {
    const { store } = renderTabWithStore({
      id: 'asf-50t-limits',
      name: 'Corsair 50t',
      tonnage: 50,
      techBase: TechBase.INNER_SPHERE,
    });

    const tonnageInput = screen.getByTestId('aerospace-armor-tonnage-input');
    expect(tonnageInput).toHaveAttribute('max', '25');
    expect(screen.getByTestId('aerospace-armor-max-tonnage')).toHaveTextContent(
      '/ 25.0 t max',
    );

    // Entering 8 t on a 50 t ASF must NOT clamp to 2.5 t.
    fireEvent.focus(tonnageInput);
    fireEvent.change(tonnageInput, { target: { value: '8' } });
    expect(store.getState().armorTonnage).toBe(8);
    expect(screen.getByTestId('aerospace-armor-available')).toHaveTextContent(
      '128',
    );

    // Exceeding true legal max tonnage (25.0 t) clamps to 25.0 t.
    fireEvent.change(tonnageInput, { target: { value: '30' } });
    expect(store.getState().armorTonnage).toBe(25);
    expect(screen.getByTestId('aerospace-armor-available')).toHaveTextContent(
      '400',
    );

    // Maximize sets 25.0 t (400 pts).
    act(() => {
      store.getState().setArmorTonnage(0);
    });
    fireEvent.click(screen.getByTestId('aerospace-armor-maximize'));
    expect(store.getState().armorTonnage).toBe(25);

    // No independent per-arc cap: the tab takes 120 and 200 points in Nose, and the diagram shows no Nose maximum.
    const tabNose = screen.getByTestId(
      `aerospace-arc-input-${AerospaceLocation.NOSE}`,
    );
    const diagram = within(screen.getByTestId('aerospace-armor-diagram'));
    expect(tabNose).not.toHaveAttribute('max');
    expect(diagram.getByLabelText('Nose armor: 0')).toHaveTextContent(
      /^Nose0$/,
    );

    fireEvent.change(tabNose, { target: { value: '120' } });
    expect(store.getState().armorAllocation[AerospaceLocation.NOSE]).toBe(120);
    fireEvent.change(tabNose, { target: { value: '200' } });
    expect(store.getState().armorAllocation[AerospaceLocation.NOSE]).toBe(200);
    expect(diagram.getByLabelText('Nose armor: 200')).toHaveTextContent(
      /^Nose200$/,
    );
  });

  it('caps available points and autoAllocateArmor at 400 pts for 50 t Clan Ferro-Fibrous ASF at 21.0 t (403 raw)', () => {
    const { store } = renderTabWithStore(
      {
        id: 'asf-50t-clan-ff',
        name: 'Clan Fighter 50t',
        tonnage: 50,
        techBase: TechBase.CLAN,
      },
      {
        armorType: ArmorTypeEnum.FERRO_FIBROUS_CLAN,
      },
    );

    // 400 / 19.2 = 20.8333... -> half-ton ceiling 21.0 t
    expect(screen.getByTestId('aerospace-armor-tonnage-input')).toHaveAttribute(
      'max',
      '21',
    );
    fireEvent.click(screen.getByTestId('aerospace-armor-maximize'));
    expect(store.getState().armorTonnage).toBe(21);
    // floor(21 * 19.2) = 403 raw -> capped to 400 legal max (TestEntity.java:1148-1154)
    expect(screen.getByTestId('aerospace-armor-available')).toHaveTextContent(
      '400',
    );

    fireEvent.click(screen.getByTestId('aerospace-armor-auto-allocate'));
    const alloc = store.getState().armorAllocation;
    const total =
      alloc[AerospaceLocation.NOSE] +
      alloc[AerospaceLocation.LEFT_WING] +
      alloc[AerospaceLocation.RIGHT_WING] +
      alloc[AerospaceLocation.AFT];
    expect(total).toBeLessThanOrEqual(400);
    expect(total).toBe(400);
  });

  it('uses floor(tonnage * 1) = 50 pts (3.5 t max) for a 50 t Conventional Fighter and caps available/auto-allocated points at 50', () => {
    const { store } = renderTabWithStore({
      id: 'cf-50t-limits',
      name: 'Conventional 50t',
      tonnage: 50,
      techBase: TechBase.INNER_SPHERE,
      isConventional: true,
    });

    // 50 / 16 = 3.125 -> half-ton ceiling 3.5 t
    const tonnageInput = screen.getByTestId('aerospace-armor-tonnage-input');
    expect(tonnageInput).toHaveAttribute('max', '3.5');
    expect(screen.getByTestId('aerospace-armor-max-tonnage')).toHaveTextContent(
      '/ 3.5 t max',
    );

    fireEvent.click(screen.getByTestId('aerospace-armor-maximize'));
    expect(store.getState().armorTonnage).toBe(3.5);
    // floor(3.5 * 16) = 56 raw -> capped at 50 legal max
    expect(screen.getByTestId('aerospace-armor-available')).toHaveTextContent(
      '50',
    );

    fireEvent.click(screen.getByTestId('aerospace-armor-auto-allocate'));
    const alloc = store.getState().armorAllocation;
    const total =
      alloc[AerospaceLocation.NOSE] +
      alloc[AerospaceLocation.LEFT_WING] +
      alloc[AerospaceLocation.RIGHT_WING] +
      alloc[AerospaceLocation.AFT];
    expect(total).toBeLessThanOrEqual(50);

    // Putting all 50 legal points in Nose is permitted in the editor.
    const tabNose = screen.getByTestId(
      `aerospace-arc-input-${AerospaceLocation.NOSE}`,
    );
    expect(tabNose).not.toHaveAttribute('max');
    fireEvent.change(tabNose, { target: { value: '50' } });
    expect(store.getState().armorAllocation[AerospaceLocation.NOSE]).toBe(50);
  });

  it('distinguishes ASF vs CF total maxima while keeping per-arc maxima null for valid arcs and 0 for inapplicable arcs', () => {
    expect(maxTotalArmorPoints(50, AerospaceSubType.AEROSPACE_FIGHTER)).toBe(
      400,
    );
    expect(maxTotalArmorPoints(100, AerospaceSubType.AEROSPACE_FIGHTER)).toBe(
      800,
    );
    expect(maxTotalArmorPoints(50, AerospaceSubType.CONVENTIONAL_FIGHTER)).toBe(
      50,
    );
    expect(maxTotalArmorPoints(20, AerospaceSubType.CONVENTIONAL_FIGHTER)).toBe(
      20,
    );
    expect(maxTotalArmorPoints(200, AerospaceSubType.SMALL_CRAFT)).toBeNull();

    for (const subType of [
      AerospaceSubType.AEROSPACE_FIGHTER,
      AerospaceSubType.CONVENTIONAL_FIGHTER,
    ]) {
      expect(maxArcArmorPoints(AerospaceArc.NOSE, 50, subType)).toBeNull();
      expect(maxArcArmorPoints(AerospaceArc.LEFT_WING, 50, subType)).toBeNull();
      expect(
        maxArcArmorPoints(AerospaceArc.RIGHT_WING, 50, subType),
      ).toBeNull();
      expect(maxArcArmorPoints(AerospaceArc.AFT, 50, subType)).toBeNull();
      expect(maxArcArmorPoints(AerospaceArc.LEFT_SIDE, 50, subType)).toBe(0);
      expect(maxArcArmorPoints(AerospaceArc.RIGHT_SIDE, 50, subType)).toBe(0);
      expect(maxArcArmorPoints(AerospaceArc.FUSELAGE, 50, subType)).toBe(0);
      expect(
        maxArcArmorPointsForLocation(AerospaceLocation.NOSE, 50, subType),
      ).toBeNull();
      expect(
        maxArcArmorPointsForLocation(AerospaceLocation.FUSELAGE, 50, subType),
      ).toBe(0);
    }
  });

  it('validates canonical fighter armor totals without false per-arc rejections and preserves FixedWingSupport', () => {
    // mm-data 50f7efef Shilone SL-17.blk:91-96. At 65 t the total
    // is 184 of 520 (MegaMek 48fcb2f64 TestAero.java:187-197).
    expect(
      validateArcArmor(
        {
          [AerospaceArc.NOSE]: 60,
          [AerospaceArc.LEFT_WING]: 44,
          [AerospaceArc.RIGHT_WING]: 44,
          [AerospaceArc.AFT]: 36,
        },
        65,
        AerospaceSubType.AEROSPACE_FIGHTER,
      ),
    ).toEqual([]);

    // 50 t ASF total 400 passes even when concentrated in one arc; 401 fails total.
    expect(
      validateArcArmor(
        { [AerospaceArc.NOSE]: 400 },
        50,
        AerospaceSubType.AEROSPACE_FIGHTER,
      ),
    ).toEqual([]);
    const asfOverTotal = validateArcArmor(
      {
        [AerospaceArc.NOSE]: 150,
        [AerospaceArc.LEFT_WING]: 100,
        [AerospaceArc.RIGHT_WING]: 100,
        [AerospaceArc.AFT]: 51,
      },
      50,
      AerospaceSubType.AEROSPACE_FIGHTER,
    );
    expect(asfOverTotal.map((e) => e.ruleId)).toEqual(['VAL-AERO-ARMOR-TOTAL']);

    const asfOverArc = validateArcArmor(
      { [AerospaceArc.NOSE]: 401 },
      50,
      AerospaceSubType.AEROSPACE_FIGHTER,
    );
    expect(asfOverArc.map((e) => e.ruleId)).toEqual([
      'VAL-AERO-ARC-MAX',
      'VAL-AERO-ARMOR-TOTAL',
    ]);

    // 50 t CF: 50 passes; 51 fails.
    expect(
      validateArcArmor(
        { [AerospaceArc.NOSE]: 50 },
        50,
        AerospaceSubType.CONVENTIONAL_FIGHTER,
      ),
    ).toEqual([]);
    expect(
      validateArcArmor(
        {
          [AerospaceArc.NOSE]: 20,
          [AerospaceArc.LEFT_WING]: 11,
          [AerospaceArc.RIGHT_WING]: 10,
          [AerospaceArc.AFT]: 10,
        },
        50,
        AerospaceSubType.CONVENTIONAL_FIGHTER,
      ).map((e) => e.ruleId),
    ).toEqual(['VAL-AERO-ARMOR-TOTAL']);

    // TestSupportVehicle.java:585-639 (48fcb2f64). The 50 t FWS may
    // carry 54 points, independently of the conventional-fighter limit.
    const supportArmorErrors = (points: number) =>
      validateAerospaceUnit({
        tonnage: 50,
        isFixedWingSupport: true,
        subType: AerospaceSubType.CONVENTIONAL_FIGHTER,
        engineType: AerospaceEngineType.ICE,
        safeThrust: 4,
        structuralIntegrity: 4,
        fuelTons: 5,
        arcArmor: { [AerospaceArc.NOSE]: points },
        quartersTons: 0,
        crewCount: 0,
      }).filter(
        (e) =>
          e.ruleId === 'VAL-AERO-ARC-MAX' ||
          e.ruleId === 'VAL-AERO-ARMOR-TOTAL',
      );
    expect(supportArmorErrors(54)).toEqual([]);
    expect(supportArmorErrors(80)).toEqual([
      {
        ruleId: 'VAL-AERO-ARMOR-TOTAL',
        message: 'Total armor (80) exceeds maximum (54)',
      },
    ]);
  });
});
