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

import { render, screen, within } from '@testing-library/react';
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
    compact?: boolean;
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
      <VehicleStatusBar compact={overrides.compact} />
    </VehicleStoreContext.Provider>,
  );
}

function weightFreeItem(label = 'Weight Free') {
  const root = screen.getByText(label).parentElement as HTMLElement;
  return {
    valueEl: root.children[1] as HTMLElement,
    subEl: root.children[2] as HTMLElement | undefined,
  };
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
  it('treats sub-0.01 t negative noise as balanced 0.0 t with 0% (never -0.0 t or -0%)', () => {
    renderVehicleBar(-0.004);
    const { valueEl, subEl } = weightFreeItem();
    expect(valueEl.textContent).toBe('0.0 t');
    expect(valueEl).toHaveClass('text-green-400');
    expect(subEl?.textContent).toBe('0%');
  });

  it('shows 0.01 t free as normal and -0.01 t excess as error without -0%', () => {
    const under = renderVehicleBar(0.01);
    expect(weightFreeItem().valueEl.textContent).toBe('0.01 t');
    expect(weightFreeItem().valueEl).toHaveClass('text-text-theme-primary');
    under.unmount();

    renderVehicleBar(-0.01);
    const { valueEl, subEl } = weightFreeItem('Overweight');
    expect(valueEl.textContent).toBe('0.01 t');
    expect(valueEl).toHaveClass('text-red-400');
    expect(subEl?.textContent).toBe('50.01 t used');
  });

  it('omits percentage and preserves Unknown when tonnage is invalid or non-positive', () => {
    const view = renderVehicleBar(-1, { tonnage: 0 });
    const { valueEl, subEl } = weightFreeItem();
    expect(valueEl.textContent).toBe('Unknown');
    expect(valueEl).toHaveClass('text-warning');
    expect(subEl).toBeUndefined();
    view.unmount();

    renderVehicleBar(0, { tonnage: Number.NaN });
    expect(weightFreeItem().valueEl.textContent).toBe('Unknown');
    expect(weightFreeItem().valueEl).toHaveClass('text-warning');
    expect(weightFreeItem().subEl).toBeUndefined();
  });

  it('displays whole-kg Mass, Weight Free, and turret mounted kg for sub-5t Support Vehicle and keeps >=5t on 0.01 t', () => {
    // 4.999 t chassis with 5.003 t exact -> -4 kg overweight (error, red).
    const full = renderVehicleBar(-0.004, {
      tonnage: 4.999,
      unitType: UnitType.SUPPORT_VEHICLE,
      withTurret: true,
      turretMounted: 0.25,
    });
    const massRoot = screen.getByText('Mass').parentElement as HTMLElement;
    expect(massRoot.children[1].textContent).toBe('4,999 kg');
    expect(screen.queryByText('Tonnage')).not.toBeInTheDocument();

    const turretRoot = screen.getByText('Turret').parentElement as HTMLElement;
    expect(turretRoot.children[1].textContent).toBe('250 kg');

    expect(weightFreeItem('Overweight').valueEl.textContent).toBe('4 kg');
    expect(weightFreeItem('Overweight').valueEl).toHaveClass('text-red-400');
    full.unmount();

    // Sub-kg exact 4.9994 t (+400 g over 4.999 t) -> ceilSupportWeight = 5,000 kg -> -1 kg error.
    const subKgOver = renderVehicleBar(-0.0004, {
      tonnage: 4.999,
      unitType: UnitType.SUPPORT_VEHICLE,
    });
    expect(weightFreeItem('Overweight').valueEl.textContent).toBe('1 kg');
    expect(weightFreeItem('Overweight').valueEl).toHaveClass('text-red-400');
    subKgOver.unmount();

    // Sub-kg exact 4.9984 t -> ceilSupportWeight = 4,999 kg -> 0 kg green.
    const subKgExact = renderVehicleBar(0.0006, {
      tonnage: 4.999,
      unitType: UnitType.SUPPORT_VEHICLE,
    });
    expect(weightFreeItem().valueEl.textContent).toBe('0 kg');
    expect(weightFreeItem().valueEl).toHaveClass('text-green-400');
    subKgExact.unmount();

    // Exact 4.995 t -> 4 kg free (normal).
    const under4Kg = renderVehicleBar(0.004, {
      tonnage: 4.999,
      unitType: UnitType.SUPPORT_VEHICLE,
    });
    expect(weightFreeItem().valueEl.textContent).toBe('4 kg');
    expect(weightFreeItem().valueEl).toHaveClass('text-text-theme-primary');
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
    expect(weightFreeItem().valueEl.textContent).toBe('0 kg');
    expect(weightFreeItem().valueEl).toHaveClass('text-green-400');
    zeroTurret.unmount();

    const compact = renderVehicleBar(0.01, {
      tonnage: 4.999,
      unitType: UnitType.SUPPORT_VEHICLE,
      compact: true,
    });
    expect(screen.getByText('4,999 kg Tracked')).toBeInTheDocument();
    expect(screen.getByText('10 kg free')).toBeInTheDocument();
    compact.unmount();

    const mediumSupport = renderVehicleBar(-0.004, {
      tonnage: 5,
      unitType: UnitType.SUPPORT_VEHICLE,
    });
    const tonRoot = screen.getByText('Tonnage').parentElement as HTMLElement;
    expect(tonRoot.children[1].textContent).toBe('5.0 t');
    expect(weightFreeItem().valueEl.textContent).toBe('0.0 t');
    expect(weightFreeItem().valueEl).toHaveClass('text-green-400');
    mediumSupport.unmount();

    renderVehicleBar(-1, {
      tonnage: 0,
      unitType: UnitType.SUPPORT_VEHICLE,
    });
    const zeroDesignRoot = screen.getByText('Tonnage')
      .parentElement as HTMLElement;
    expect(zeroDesignRoot.children[1].textContent).toBe('0.0 t');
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
