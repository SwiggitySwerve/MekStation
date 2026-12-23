/**
 * Tests for supplemental MegaMek verifier mass details/hints in VehicleStatusBar.
 *
 * Local 0.01 t assessment, remaining space, status color, and validity stay unchanged;
 * the existing `Weight Free` status item tooltip (`title`) surfaces the MegaMek
 * verifier rounded tonnage only for supported `TestTank` vehicles/VTOLs when it
 * differs from the local allocated value.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';

import type { IEquipmentItem } from '@/types/equipment';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import {
  createVehicleStore,
  VehicleStoreContext,
} from '@/stores/useVehicleStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { EngineType } from '@/types/construction/EngineType';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import { RulesLevel, TechBase } from '@/types/enums';
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { createDefaultVehicleState } from '@/unit-editor/vehicleState';
import { assessUnitWeight } from '@/utils/validation/unitWeight';

import { VehicleStatusBar } from '../VehicleStatusBar';
import { formatVehicleWeightHint } from '../VehicleStatusBar.utils';

const catalog = new Map<string, IEquipmentItem>();

jest.mock('@/hooks/useEquipmentRegistry', () => ({
  useEquipmentRegistry: () => ({
    isReady: true,
    status: 'ready',
    error: null,
    recheckReady: jest.fn(),
  }),
}));

function makeItem(id: string, weight: number): IEquipmentItem {
  return {
    id,
    name: id,
    weight,
    heat: 0,
    category: EquipmentCategory.MISC_EQUIPMENT,
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.STANDARD,
    introductionYear: 3025,
    criticalSlots: 1,
    costCBills: 0,
    battleValue: 0,
  };
}

function makeMount(id: string) {
  return {
    id: `${id}-mount`,
    equipmentId: id,
    name: id,
    location: VehicleLocation.BODY,
    isRearMounted: false,
    isTurretMounted: false,
    isSponsonMounted: false,
  };
}

beforeEach(() => {
  localStorage.clear();
  catalog.clear();
  jest.restoreAllMocks();
  jest.spyOn(getEquipmentRegistry(), 'isReady').mockReturnValue(true);
  jest
    .spyOn(getEquipmentLookupService(), 'getMountedById')
    .mockImplementation((id) => catalog.get(id));
});

describe('formatVehicleWeightHint', () => {
  it('shows supplemental MegaMek verifier tonnage when it differs from local allocated mass', () => {
    const assessment = assessUnitWeight(49.75, 50, {
      unitType: UnitType.VEHICLE,
    });
    expect(formatVehicleWeightHint(assessment, 50)).toBe(
      '49.75 t of 50.0 t used; MegaMek verifier: 50.0 t',
    );
  });

  it('identifies when a locally passing design is overweight in the MegaMek verifier', () => {
    const assessment = assessUnitWeight(50.004, 50, {
      unitType: UnitType.VEHICLE,
    });
    expect(assessment.overweight).toBe(false);
    expect(formatVehicleWeightHint(assessment, 50.5)).toBe(
      '50.0 t of 50.0 t used; MegaMek verifier: 50.5 t (overweight)',
    );
  });

  it('keeps supplemental MegaMek verifier tonnage without duplicating overweight when already overweight locally', () => {
    const assessment = assessUnitWeight(50.005, 50, {
      unitType: UnitType.VEHICLE,
    });
    expect(assessment.overweight).toBe(true);
    expect(formatVehicleWeightHint(assessment, 50.5)).toBe(
      '50.01 t of 50.0 t used; MegaMek verifier: 50.5 t',
    );
  });

  it('omits MegaMek verifier when it equals local allocated mass', () => {
    const exactMatch = assessUnitWeight(50, 50, { unitType: UnitType.VEHICLE });
    expect(formatVehicleWeightHint(exactMatch, 50)).toBe(
      '50.0 t of 50.0 t used',
    );

    const subHalfKg = assessUnitWeight(50.0004, 50, {
      unitType: UnitType.VEHICLE,
    });
    expect(formatVehicleWeightHint(subHalfKg, 50)).toBe(
      '50.0 t of 50.0 t used',
    );
  });

  it('omits MegaMek verifier for unsupported null, invalid, or kilogram-standard values', () => {
    const supportAssessment = assessUnitWeight(19.575, 20, {
      unitType: UnitType.SUPPORT_VEHICLE,
      isSupportVehicle: true,
    });
    expect(formatVehicleWeightHint(supportAssessment, null)).toBe(
      '19.58 t of 20.0 t used',
    );
    expect(formatVehicleWeightHint(supportAssessment, Number.NaN)).toBe(
      '19.58 t of 20.0 t used',
    );
    expect(formatVehicleWeightHint(supportAssessment, -1)).toBe(
      '19.58 t of 20.0 t used',
    );

    const smallSupportAssessment = assessUnitWeight(2.277, 4.999, {
      unitType: UnitType.SUPPORT_VEHICLE,
      isSupportVehicle: true,
    });
    expect(
      formatVehicleWeightHint(smallSupportAssessment, null, {
        kilogramStandard: true,
      }),
    ).toBe('2,277 kg of 4,999 kg used');
    // Defensive: kilogram-standard never surfaces a ton-standard verifier figure.
    expect(
      formatVehicleWeightHint(smallSupportAssessment, 2.5, {
        kilogramStandard: true,
      }),
    ).toBe('2,277 kg of 4,999 kg used');
  });

  it('preserves pending, unavailable, and invalid-mass fallback hints without verifier text', () => {
    expect(formatVehicleWeightHint(null, null, { isLoading: true })).toBe(
      'Loading equipment mass',
    );
    expect(
      formatVehicleWeightHint(null, null, {
        isUnavailable: true,
        unavailableReason: 'Equipment catalog failed',
      }),
    ).toBe('Equipment catalog failed');
    expect(formatVehicleWeightHint(null, 50)).toBe('Mass unavailable');
  });
});

describe('VehicleStatusBar MegaMek verifier tooltip integration', () => {
  it('surfaces MegaMek verifier hint in full and compact layouts for combat tanks while leaving local assessment unchanged', () => {
    // 50 t tracked fusion 100: engine 4.5 + controls 2.5 + structure 5 = 12 t fixed.
    // + 37.75 t payload => 49.75 t exact (0.25 t free locally, 50.0 t verifier).
    catalog.set('payload-sm1a', makeItem('payload-sm1a', 37.75));
    const store = createVehicleStore({
      ...createDefaultVehicleState({
        name: 'SM1A Analog',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
        motionType: GroundMotionType.TRACKED,
        unitType: UnitType.VEHICLE,
      }),
      engineRating: 100,
      engineType: EngineType.STANDARD,
      cruiseMP: 2,
      armorTonnage: 0,
      armorType: ArmorTypeEnum.STANDARD,
      turret: null,
      secondaryTurret: null,
      equipment: [makeMount('payload-sm1a')],
    });

    const full = render(
      <VehicleStoreContext.Provider value={store}>
        <VehicleStatusBar />
      </VehicleStoreContext.Provider>,
    );
    const weightRoot = screen.getByText('Weight Free')
      .parentElement as HTMLElement;
    expect(weightRoot.children[1].textContent).toBe('0.25 t');
    expect(weightRoot.children[2].textContent).toBe('1%');
    expect(weightRoot).toHaveAttribute(
      'title',
      '49.75 t of 50.0 t used; MegaMek verifier: 50.0 t',
    );
    full.unmount();

    const compact = render(
      <VehicleStoreContext.Provider value={store}>
        <VehicleStatusBar compact />
      </VehicleStoreContext.Provider>,
    );
    expect(screen.getByText('0.25 t free')).toHaveAttribute(
      'title',
      '49.75 t of 50.0 t used; MegaMek verifier: 50.0 t',
    );
    compact.unmount();
  });

  it('flags verifier overweight divergence on a locally passing 50.004 t combat tank without failing local validity', () => {
    catalog.set('payload-50004', makeItem('payload-50004', 38.004));
    const store = createVehicleStore({
      ...createDefaultVehicleState({
        name: 'Strict 50.004 Tank',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
        motionType: GroundMotionType.TRACKED,
        unitType: UnitType.VEHICLE,
      }),
      engineRating: 100,
      engineType: EngineType.STANDARD,
      cruiseMP: 2,
      armorTonnage: 0,
      armorType: ArmorTypeEnum.STANDARD,
      turret: null,
      secondaryTurret: null,
      equipment: [makeMount('payload-50004')],
    });

    render(
      <VehicleStoreContext.Provider value={store}>
        <VehicleStatusBar />
      </VehicleStoreContext.Provider>,
    );
    const weightRoot = screen.getByText('Weight Free')
      .parentElement as HTMLElement;
    expect(weightRoot.children[1].textContent).toBe('0.0 t');
    expect(weightRoot.children[1]).toHaveClass('text-green-400');
    expect(weightRoot).toHaveAttribute(
      'title',
      '50.0 t of 50.0 t used; MegaMek verifier: 50.5 t (overweight)',
    );
    const validRoot = screen.getByText('Checks').parentElement as HTMLElement;
    expect(validRoot.children[1].textContent).toBe('OK');
  });

  it('surfaces MegaMek verifier hint for combat VTOLs and omits it for support vehicles', () => {
    // 20 t VTOL fusion 100: engine 4.5 + controls 1 + lift 2 + structure 2 = 9.5 t fixed.
    // + 10.25 t payload => 19.75 t exact (0.25 t free, 20.0 t verifier).
    catalog.set('vtol-payload', makeItem('vtol-payload', 10.25));
    const vtolStore = createVehicleStore({
      ...createDefaultVehicleState({
        name: 'Probe VTOL',
        tonnage: 20,
        techBase: TechBase.INNER_SPHERE,
        motionType: GroundMotionType.VTOL,
        unitType: UnitType.VTOL,
      }),
      engineRating: 100,
      engineType: EngineType.STANDARD,
      cruiseMP: 2,
      armorTonnage: 0,
      armorType: ArmorTypeEnum.STANDARD,
      turret: null,
      secondaryTurret: null,
      equipment: [makeMount('vtol-payload')],
    });
    const vtolView = render(
      <VehicleStoreContext.Provider value={vtolStore}>
        <VehicleStatusBar />
      </VehicleStoreContext.Provider>,
    );
    expect(screen.getByText('Weight Free').parentElement).toHaveAttribute(
      'title',
      '19.75 t of 20.0 t used; MegaMek verifier: 20.0 t',
    );
    vtolView.unmount();

    // 20 t Support Vehicle with fractional load must never show a TestTank verifier value.
    catalog.set('sv-payload', makeItem('sv-payload', 10.25));
    const supportStore = createVehicleStore({
      ...createDefaultVehicleState({
        name: 'Probe Support',
        tonnage: 20,
        techBase: TechBase.INNER_SPHERE,
        motionType: GroundMotionType.WHEELED,
        unitType: UnitType.SUPPORT_VEHICLE,
      }),
      structuralTechRating: 3,
      engineTechRating: 3,
      engineType: EngineType.ICE,
      cruiseMP: 4,
      armorTonnage: 1,
      usesBarArmor: true,
      barRating: 7,
      armorTechRating: 3,
      turret: null,
      secondaryTurret: null,
      equipment: [makeMount('sv-payload')],
    });
    render(
      <VehicleStoreContext.Provider value={supportStore}>
        <VehicleStatusBar />
      </VehicleStoreContext.Provider>,
    );
    const svTitle =
      screen.getByText('Weight Free').parentElement?.getAttribute('title') ??
      '';
    expect(svTitle).toContain('of 20.0 t used');
    expect(svTitle).not.toContain('MegaMek verifier');
  });
});
