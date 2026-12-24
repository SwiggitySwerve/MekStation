/**
 * Precision and overweight boundary tests for VehicleStatusBar and VehicleTurretFigures.
 *
 * Local display/decision boundary: user-specified 0.01 t precision via
 * `formatTons` (`packages/engine/src/utils/physical/tonnage.ts`) and `assessUnitWeight`
 * (`packages/engine/src/utils/validation/unitWeight.ts`).
 *
 * Pinned MegaMek (`48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `TestEntity.java:147-150,1083`, `UnitVerifierOptions.xml:135-137`:
 *   combat tanks (`TestTank`) and support vehicles (`TestSupportVehicle`)
 *   enforce 0 t overweight tolerance.
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import {
  createVehicleStore,
  VehicleStoreContext,
} from '@/stores/useVehicleStore';
import { TechBase } from '@/types/enums/TechBase';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { TurretType } from '@/types/unit/VehicleInterfaces';
import {
  createDefaultVehicleState,
  type CreateVehicleOptions,
} from '@/unit-editor/vehicleState';
import * as weightComposition from '@/utils/construction/vehicle/weightComposition';

import { VehicleStatusBar } from '../VehicleStatusBar';
import { formatVehicleWeight } from '../VehicleStatusBar.utils';
import { TurretFigurePanel } from '../VehicleTurretFigures';

jest.mock('@/utils/construction/vehicle/weightComposition', () => {
  const actual = jest.requireActual<typeof weightComposition>(
    '@/utils/construction/vehicle/weightComposition',
  );
  return {
    ...actual,
    computeVehicleWeightBreakdown: jest.fn(
      actual.computeVehicleWeightBreakdown,
    ),
  };
});

const mockComputeVehicleWeightBreakdown = jest.mocked(
  weightComposition.computeVehicleWeightBreakdown,
);

jest.mock('@/hooks/useEquipmentRegistry', () => ({
  useEquipmentRegistry: () => ({
    isReady: true,
    status: 'ready',
    error: null,
    recheckReady: jest.fn(),
  }),
}));

function makeBreakdown(
  remaining: number | null,
  tonnage: number,
  overrides: {
    turretMounted?: number | null;
    verifierRounded?: number | null;
  } = {},
) {
  return {
    equipment: 0,
    turretEquipment: 0,
    turretMounted: overrides.turretMounted ?? 0,
    secondaryTurretEquipment: 0,
    secondaryTurretMounted: 0,
    energyWeapons: 0,
    turret: 0,
    secondaryTurret: 0,
    primaryAllowanceOverloaded: false,
    secondaryAllowanceOverloaded: false,
    unresolvedMountIds: [],
    issues: [],
    heatSinks: 0,
    engine: 0,
    controls: 0,
    lift: 0,
    structure: 0,
    armor: 0,
    powerAmplifiers: 0,
    exact: remaining === null ? null : tonnage - remaining,
    verifierRounded: overrides.verifierRounded ?? null,
    remaining,
    isComplete: remaining !== null,
  };
}

function renderVehicleBar(
  remaining: number | null,
  overrides: {
    tonnage?: number;
    unitType?: CreateVehicleOptions['unitType'];
    turretMounted?: number | null;
    withTurret?: boolean;
  } = {},
) {
  mockComputeVehicleWeightBreakdown.mockReturnValue(
    makeBreakdown(remaining, overrides.tonnage ?? 50, {
      turretMounted: overrides.turretMounted,
    }),
  );
  const store = createVehicleStore({
    ...createDefaultVehicleState({
      name: 'Precision Tank',
      tonnage: overrides.tonnage ?? 50,
      techBase: TechBase.INNER_SPHERE,
      unitType: overrides.unitType ?? UnitType.VEHICLE,
    }),
    ...(overrides.withTurret
      ? {
          turret: {
            type: TurretType.SINGLE,
            rotationArc: 360,
          },
        }
      : {}),
  });
  return render(
    <VehicleStoreContext.Provider value={store}>
      <VehicleStatusBar />
    </VehicleStoreContext.Provider>,
  );
}

function weightItem() {
  const root = screen.getByText('Weight').parentElement as HTMLElement;
  return {
    root,
    valueEl: root.children[1] as HTMLElement,
    subEl: root.children[2] as HTMLElement,
  };
}

/** Value and sub text of the Weight cell, e.g. "31.0 / 50.0 t". */
function weightText() {
  const { valueEl, subEl } = weightItem();
  return `${valueEl.textContent} ${subEl.textContent}`;
}

/** The excess is worded in the checks panel only. */
function expectOverweightCheck(amount: string) {
  fireEvent.click(
    screen.getByRole('button', { name: /^Review vehicle checks/ }),
  );
  expect(screen.getByText(`Overweight by ${amount}`)).toBeInTheDocument();
}

afterEach(() => {
  mockComputeVehicleWeightBreakdown.mockReset();
});

describe('formatVehicleWeight', () => {
  it('formats hundredths cleanly without -0.0 or 3-decimal precision and preserves unavailable states', () => {
    expect(formatVehicleWeight(0.01)).toBe('0.01 t');
    expect(formatVehicleWeight(-0.01)).toBe('-0.01 t');
    expect(formatVehicleWeight(0.125)).toBe('0.13 t');
    expect(formatVehicleWeight(-0.004)).toBe('0.0 t');
    expect(formatVehicleWeight(50)).toBe('50.0 t');
    expect(formatVehicleWeight(Number.NaN)).toBe('Unknown');
    expect(formatVehicleWeight(Number.POSITIVE_INFINITY, true)).toBe('Loading');
    expect(formatVehicleWeight(1e18, false, true)).toBe('Unavailable');
  });
});

describe('VehicleStatusBar precision and overweight boundaries', () => {
  it('treats sub-0.01 t negative noise as a balanced weight, never as over', () => {
    renderVehicleBar(-0.004);
    expect(weightText()).toBe('50.0 / 50.0 t');
    expect(weightItem().valueEl).toHaveClass('text-text-theme-primary');
    expect(weightItem().root.textContent).not.toContain('-');
  });

  it('shows 0.01 t free as normal and -0.01 t excess as error', () => {
    const under = renderVehicleBar(0.01);
    expect(weightText()).toBe('49.99 / 50.0 t');
    expect(weightItem().valueEl).toHaveClass('text-text-theme-primary');
    under.unmount();

    renderVehicleBar(-0.01);
    expect(weightText()).toBe('50.01 / 50.0 t');
    expect(weightItem().valueEl).toHaveClass('text-red-400');
    expectOverweightCheck('0.01 t');
  });

  it('warns when tonnage is invalid or non-positive', () => {
    // The weight used (1 t) is still known; only the design weight is invalid.
    const view = renderVehicleBar(-1, { tonnage: 0 });
    expect(weightText()).toBe('1.0 / 0.0 t');
    expect(weightItem().valueEl).toHaveClass('text-warning');
    view.unmount();

    renderVehicleBar(0, { tonnage: Number.NaN });
    expect(weightItem().valueEl.textContent).toBe('Unknown');
    expect(weightItem().valueEl).toHaveClass('text-warning');
  });

  it('displays whole-kg weight and turret mounted kg for sub-5t Support Vehicle and keeps >=5t on 0.01 t', () => {
    // 4.999 t chassis with 5.003 t exact -> -4 kg overweight (error, red).
    const full = renderVehicleBar(-0.004, {
      tonnage: 4.999,
      unitType: UnitType.SUPPORT_VEHICLE,
      withTurret: true,
      turretMounted: 0.25,
    });
    expect(weightText()).toBe('5,003 / 4,999 kg');

    const turretRoot = screen.getByText('Turret').parentElement as HTMLElement;
    expect(turretRoot.children[1].textContent).toBe('250 kg');

    expect(weightItem().valueEl).toHaveClass('text-red-400');
    expectOverweightCheck('4 kg');
    full.unmount();

    // Sub-kg exact 4.9994 t (+400 g over 4.999 t) -> ceilSupportWeight = 5,000 kg -> -1 kg error.
    const subKgOver = renderVehicleBar(-0.0004, {
      tonnage: 4.999,
      unitType: UnitType.SUPPORT_VEHICLE,
    });
    expect(weightText()).toBe('5,000 / 4,999 kg');
    expect(weightItem().valueEl).toHaveClass('text-red-400');
    expectOverweightCheck('1 kg');
    subKgOver.unmount();

    // Sub-kg exact 4.9984 t -> ceilSupportWeight = 4,999 kg -> balanced.
    const subKgExact = renderVehicleBar(0.0006, {
      tonnage: 4.999,
      unitType: UnitType.SUPPORT_VEHICLE,
    });
    expect(weightText()).toBe('4,999 / 4,999 kg');
    expect(weightItem().valueEl).toHaveClass('text-text-theme-primary');
    subKgExact.unmount();

    // Exact 4.995 t -> 4 kg free (normal).
    const under4Kg = renderVehicleBar(0.004, {
      tonnage: 4.999,
      unitType: UnitType.SUPPORT_VEHICLE,
    });
    expect(weightText()).toBe('4,995 / 4,999 kg');
    expect(weightItem().valueEl).toHaveClass('text-text-theme-primary');
    under4Kg.unmount();

    const zeroTurret = renderVehicleBar(0, {
      tonnage: 4.999,
      unitType: UnitType.SUPPORT_VEHICLE,
      withTurret: true,
      turretMounted: 0,
    });
    const zeroTurretRoot = screen.getByText('Turret')
      .parentElement as HTMLElement;
    expect(zeroTurretRoot.children[1].textContent).toBe('0 kg');
    expect(weightText()).toBe('4,999 / 4,999 kg');
    expect(weightItem().valueEl).toHaveClass('text-text-theme-primary');
    zeroTurret.unmount();

    const tenKgFree = renderVehicleBar(0.01, {
      tonnage: 4.999,
      unitType: UnitType.SUPPORT_VEHICLE,
    });
    expect(weightText()).toBe('4,989 / 4,999 kg');
    expect(screen.getByText('Movement').parentElement).toHaveTextContent(
      'Tracked',
    );
    tenKgFree.unmount();

    const mediumSupport = renderVehicleBar(-0.004, {
      tonnage: 5,
      unitType: UnitType.SUPPORT_VEHICLE,
    });
    expect(weightText()).toBe('5.0 / 5.0 t');
    expect(weightItem().valueEl).toHaveClass('text-text-theme-primary');
    mediumSupport.unmount();

    renderVehicleBar(-1, {
      tonnage: 0,
      unitType: UnitType.SUPPORT_VEHICLE,
    });
    expect(weightItem().subEl.textContent).toBe('/ 0.0 t');
  });
});

describe('TurretFigurePanel Omni allowance precision', () => {
  const baseSummary = {
    weight: 0.5,
    allowanceOverloaded: false,
    issues: [],
    required: 0.5,
    remaining: 0,
  };

  it('routes Omni allowance through the 0.01 t formatter without raw floats or NaN t', () => {
    const cases: Array<[number | null, string]> = [
      [0.125, '0.13 t'],
      [0.01, '0.01 t'],
      [-0.004, '0 t'],
      [0.25, '0.25 t'],
      [0, '0 t'],
      [Number.NaN, 'Unknown'],
      [null, 'Unknown'],
    ];
    for (const [allowance, expected] of cases) {
      const { unmount } = render(
        <TurretFigurePanel
          title="Primary Turret"
          installed
          mounted={0}
          equipment={0}
          mechanism={0.5}
          summary={{ ...baseSummary, allowance }}
          isOmni
          overloaded={false}
          isReady
        />,
      );
      const region = within(
        screen.getByRole('region', { name: 'Primary Turret Figures' }),
      );
      expect(
        region.getByText('Omni Allowance').nextElementSibling,
      ).toHaveTextContent(expected);
      unmount();
    }
  });
});
