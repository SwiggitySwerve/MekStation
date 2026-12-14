import { act, render, screen } from '@testing-library/react';
/** @spec harden-unit-and-combat-rules/battle-value-system */
import { readFileSync } from 'node:fs';
import React from 'react';

import { adaptVehicleConstruction } from '@/engine/adapters/CompendiumAdapter.vehicle';
import { exportVehicleUnit } from '@/services/conversion/BlkExportVehicle';
import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import {
  createVehicleStore,
  VehicleStoreContext,
} from '@/stores/useVehicleStore';
import {
  createDefaultVehicleState,
  createEmptyVehicleArmorAllocation,
  type VehicleState,
} from '@/stores/vehicleState';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import { getEraForYear } from '@/types/temporal/Era';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { TurretType } from '@/types/unit/VehicleInterfaces';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import { projectEditorVehicleSourceRuleInput } from '@/utils/construction/vehicle/editorSourceRules';
import { computeVehicleBVFromState } from '@/utils/construction/vehicle/vehicleBVAdapter';
import { serializeCustomVehicleState } from '@/utils/serialization/CustomUnitSerializer';

import { useVehicleRecordSheetUnit } from '../useVehicleRecordSheetUnit';
import {
  VehicleStatusBar,
  calculateWeightBreakdown,
  validateStatusBarState,
} from '../VehicleStatusBar';

jest.mock('@/hooks/useEquipmentRegistry', () => ({
  useEquipmentRegistry: () => ({ isReady: false }),
}));

function Sheet() {
  const unit = useVehicleRecordSheetUnit();
  return <output data-testid="sheet-bv">{unit.battleValue}</output>;
}

function openDesign(edit: Partial<VehicleState> = {}) {
  const store = createVehicleStore({
    ...createDefaultVehicleState({
      name: 'Projection',
      tonnage: 20,
      techBase: TechBase.INNER_SPHERE,
      motionType: GroundMotionType.TRACKED,
    }),
    year: 3100,
    cruiseMP: 4,
    flankMP: 6,
    armorAllocation: { ...createEmptyVehicleArmorAllocation(), Front: 100 },
    sourceArmorLocations: ['Front', 'Left', 'Right', 'Rear'],
    ...edit,
  });
  render(
    <VehicleStoreContext.Provider value={store}>
      <VehicleStatusBar compact />
      <Sheet />
    </VehicleStoreContext.Provider>,
  );
  return store;
}

it('reports the same structural rating and control mass that the status bar charged', () => {
  // MegaMek 48fcb2f64 TestSupportVehicle.java:539-545,756-796,818-834.
  const state = {
    ...createDefaultVehicleState({
      name: 'Tech C',
      tonnage: 10,
      motionType: GroundMotionType.WHEELED,
      techBase: TechBase.INNER_SPHERE,
      unitType: UnitType.SUPPORT_VEHICLE,
    }),
    structuralTechRating: 2,
    transporters: ['standardseats:2'],
  };
  const breakdown = calculateWeightBreakdown(state, true);
  expect(breakdown.structure).toBe(2);
  expect(breakdown.controls).toBeGreaterThan(0);
  expect(
    validateStatusBarState(state, breakdown).computedWeights,
  ).toMatchObject({
    structure: breakdown.structure,
    controls: breakdown.controls,
  });
});

function save(state: VehicleState) {
  return serializeCustomVehicleState(state, {
    id: 'projection',
    chassis: 'Projection',
    variant: '',
    era: getEraForYear(state.year),
  });
}

// Pinned mm-data 50f7efef vehicles, MegaMek 48fcb2f64 BVCalculator.java:1489-1497.
// ArmorType.java:843-849,909-915 give both Clan materials the same native
// armor codes as their Inner Sphere equivalents (EquipmentType.java:87-88).
it.each([
  ['Hadur Fast Support Vehicle (LRM)', ArmorTypeEnum.REACTIVE_CLAN, 2294],
  ['Nuberu Anti Aircraft Tank', ArmorTypeEnum.REFLECTIVE_CLAN, 1100],
  ['Onuris Attack VTOL Prime', ArmorTypeEnum.REFLECTIVE_CLAN, 1551],
  ['Sekhmet Assault Vehicle (Streak)', ArmorTypeEnum.REACTIVE_CLAN, 2178],
] as const)(
  'preserves Clan armor on %s from the catalog through a library copy',
  (name, material, expected) => {
    const raw = JSON.parse(
      readFileSync('public/data/units/vehicles/' + name + '.json', 'utf8'),
    );
    expect(calculateUnitBV(raw)).toBe(expected);
    const state = openDesign(mapToVehicleState(raw)).getState();
    expect(state.armorType).toBe(material);
    expect(
      mapToVehicleState(JSON.parse(JSON.stringify(save(state)))).armorType,
    ).toBe(material);
    expectEverywhere(state, expected);
  },
);

function expectEverywhere(state: VehicleState, expected: number) {
  const saved = save(state);
  const reopened = mapToVehicleState(JSON.parse(JSON.stringify(saved)));
  expect({
    status: screen.getByTitle('Battle Value').textContent,
    sheet: screen.getByTestId('sheet-bv').textContent,
    editor: computeVehicleBVFromState(state).final,
    saved: calculateUnitBV(saved),
    reopened: computeVehicleBVFromState(reopened).final,
    engine: adaptVehicleConstruction(saved, {}).bv,
  }).toEqual({
    status: 'BV ' + expected.toLocaleString(),
    sheet: String(expected),
    editor: expected,
    saved: expected,
    reopened: expected,
    engine: expected,
  });
}

// MegaMek 48fcb2f64: Tank.java:387-418,1611 and
// CombatVehicleBVCalculator.java:83-108. 100 armor, four real locations
// at two internal points each and 4/6 movement give 283 defense + 11 offense.
it('counts only the installed locations of a new design with zero-filled editor keys', () => {
  const store = openDesign({ sourceArmorLocations: undefined });
  expectEverywhere(store.getState(), 294);
  const combat = adaptVehicleConstruction(save(store.getState()), {});
  expect(combat.turret.type).toBe(TurretType.NONE);
  expect(Object.keys(combat.structure).sort()).toEqual([
    'Front',
    'Left',
    'Rear',
    'Right',
  ]);
  act(() => store.getState().setTurretType(TurretType.SINGLE));
  const installed = adaptVehicleConstruction(save(store.getState()), {});
  expect(installed.turret.type).toBe(TurretType.SINGLE);
  expect(installed.armor.Turret).toBe(0);
  expect(installed.structure.Turret).toBe(2);
  expectEverywhere(store.getState(), 297);
});

it('does not charge points retained in the editor for a removed turret', () => {
  const store = openDesign({
    armorAllocation: {
      ...createEmptyVehicleArmorAllocation(),
      Front: 100,
      Turret: 17,
    },
  });
  expectEverywhere(store.getState(), 294);
  expect(store.getState().armorAllocation.Turret).toBe(17);
});

it('updates both live views when only stated jump MP changes', () => {
  const store = openDesign();
  expectEverywhere(store.getState(), 294);
  act(() => store.setState({ jumpMP: 7 }));
  expectEverywhere(store.getState(), 346);
});

it('preserves the movement and mount kind used to count item slots after an edit', () => {
  const store = openDesign({
    jumpMP: 7,
    equipment: [
      {
        id: 'mount-1',
        equipmentId: 'mrm-20',
        name: 'MRM 20 Ammo',
        isAmmo: true,
        location: VehicleLocation.BODY,
        isRearMounted: false,
        isTurretMounted: false,
        isSponsonMounted: false,
      },
    ],
  });
  const facts = projectEditorVehicleSourceRuleInput(store.getState());
  expect(facts.equipment[0]).toMatchObject({
    equipmentId: 'mrm-20',
    isAmmo: true,
  });
  expect(facts.movement.jumpMP).toBe(7);
});

it('retains both chassis bonuses in the saved contract and engine', () => {
  const store = openDesign({
    hasEnvironmentalSealing: true,
    hasFlotationHull: true,
  });
  expectEverywhere(store.getState(), 357);
});

it('applies the 3101 linking boundary using the design year in every view', () => {
  const equipment = ['clan-er-ppc', 'ppc-capacitor'].map((equipmentId, i) => ({
    id: 'mount-' + i,
    equipmentId,
    name: equipmentId,
    location: VehicleLocation.FRONT,
    isTurretMounted: false,
    isSponsonMounted: false,
    isRearMounted: false,
  }));
  const store = openDesign({ equipment });
  expectEverywhere(store.getState(), 756);
  act(() => store.setState({ year: 3101 }));
  expectEverywhere(store.getState(), 908);
});

// SupportTank.java:61-81 and BLKFile.java:501-525 leave an absent rating
// at zero. MegaMekLab 62bf1936 SVArmorTab.java:132-140 assigns the selected
// material's rating on an actual armor edit (ArmorType.java:231,687-689).
it('retains an absent source rating until the user actually selects armor', () => {
  const store = openDesign({
    unitType: UnitType.SUPPORT_VEHICLE,
    usesBarArmor: false,
    barRating: null,
  });
  expectEverywhere(store.getState(), 24);
  expect(save(store.getState()).armor?.barRating).toBeUndefined();
  act(() => store.getState().setArmorType(ArmorTypeEnum.STANDARD));
  expectEverywhere(store.getState(), 294);
  expect(save(store.getState()).armor).toMatchObject({
    type: 'STANDARD',
    barRating: 10,
  });
});

it('replaces BAR 7 when switching to ordinary armor without changing its material', () => {
  const store = openDesign({
    unitType: UnitType.SUPPORT_VEHICLE,
    usesBarArmor: true,
    barRating: 7,
  });
  expectEverywhere(store.getState(), 213);
  act(() => store.getState().setArmorType(ArmorTypeEnum.STANDARD));
  expectEverywhere(store.getState(), 294);
  expect(store.getState().usesBarArmor).toBe(false);
  expect(store.getState().barRating).toBe(10);
});

it.each([
  [ArmorTypeEnum.STANDARD, 0, 10],
  [ArmorTypeEnum.COMMERCIAL, 10, 5],
] as const)(
  'exports %s as its own material and retains its rating through native reload',
  async (type, code, rating) => {
    const store = openDesign({
      unitType: UnitType.SUPPORT_VEHICLE,
      usesBarArmor: true,
      barRating: 7,
    });
    act(() => store.getState().setArmorType(type));
    const state = store.getState();
    expect(state.barRating).toBe(rating);
    const exported = exportVehicleUnit(state);
    expect(exported.errors).toEqual([]);
    expect(exported.content).toContain(`<armor_type>\n${code}\n</armor_type>`);
    expect(exported.content).toContain(`<barrating>\n${rating}\n</barrating>`);
    const imported = await importBLKDefinition(exported.content!);
    if (!imported.success) throw new Error(imported.error.message);
    const reopened = mapToVehicleState(imported.data.definition);
    expect(reopened).toMatchObject({
      usesBarArmor: false,
      armorType: type,
      barRating: rating,
    });
    expect(computeVehicleBVFromState(reopened)).toEqual(
      computeVehicleBVFromState(state),
    );
  },
);

it('keeps the explicit source rating on ordinary armor separate from its material', async () => {
  const store = openDesign({
    unitType: UnitType.SUPPORT_VEHICLE,
    usesBarArmor: false,
    barRating: null,
  });
  const source = exportVehicleUnit(store.getState());
  expect(source.content).not.toContain('<barrating>');
  const imported = await importBLKDefinition(
    source.content! + '\n<barrating>\n6\n</barrating>\n',
  );
  if (!imported.success) throw new Error(imported.error.message);
  const reopened = mapToVehicleState(imported.data.definition);
  expect(reopened).toMatchObject({
    usesBarArmor: false,
    armorType: ArmorTypeEnum.STANDARD,
    barRating: 6,
  });
  expect(computeVehicleBVFromState(reopened).armorBV).toBe(150);
  expect(save(reopened).armor).toMatchObject({
    type: 'STANDARD',
    barRating: 6,
  });
});
