/**
 * Focused regression tests for Phase 2 Vehicle & Support Vehicle armor-point
 * vs armor-tonnage mass parity across live editor state, overweight validation,
 * editor save/reopen (`vehicleEditor`), and detached portable save/reopen
 * (`vehicleEditor` stripped).
 *
 * Pinned upstream authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek`: `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 *   - `units/Entity.java:1051-1053,13145-13164,17131-17137` (`getArmorWeight`, `setArmorTonnage`, `getLabArmorTonnage`)
 *   - `verifier/TestEntity.java:584-616,1011-1033,1106-1168` (`getWeightArmor`, `getWeightAllocatedArmor`, `calculateWeightExact`, `correctArmorOverAllocation`)
 *   - `verifier/TestTank.java:338-351` (`correctEntity` armor cap + over-allocation)
 *   - `verifier/TestSupportVehicle.java:1040-1056,1562-1565` (`getWeightArmor` delegates to `supportVee.getArmorWeight()`)
 *   - `loaders/BLKFile.java:1371-1372`, `BLKTankFile.java:243`, `BLKVTOLFile.java:177`,
 *     `BLKSupportTankFile.java:172`, `BLKSupportVTOLFile.java:168`, `BLKLargeSupportTankFile.java:174`
 *     (vehicle BLK omits `<armorWeight>` and initializes `setArmorTonnage(getArmorWeight())`)
 * - `megameklab`: `62bf19360382049e2e6a1e8f24e859e27bdc5878`
 *   - `ui/combatVehicle/CVStructureTab.java:533-555,864-874`
 *   - `ui/supportVehicle/SVArmorTab.java:182-249`
 *   - `ui/generalUnit/ArmorAllocationView.java:243-279`
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

import type { VehicleState } from '@/unit-editor/vehicleState';

import {
  calculateWeightBreakdown,
  validateStatusBarState,
} from '@/components/customizer/vehicle/VehicleStatusBar';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import { createVehicleStore } from '@/stores/useVehicleStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { TurretType } from '@/types/unit/VehicleInterfaces';
import { createDefaultVehicleState } from '@/unit-editor/vehicleState';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import { getVehicleArmorProfile } from '@/utils/construction/vehicle/armorLimits';
import { getVehicleArmorEditorFigures } from '@/utils/construction/vehicle/editorArmor';
import { computeVehicleBVFromState } from '@/utils/construction/vehicle/vehicleBVAdapter';
import {
  getEditorSaveEra,
  serializeCustomVehicleState,
} from '@/utils/serialization/CustomUnitSerializer';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

type RawDoc = Record<string, unknown> & {
  id: string;
  vehicleEditor?: Record<string, unknown>;
};

function loadCatalogVehicle(fileName: string): RawDoc {
  return JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), 'public/data/units/vehicles', fileName),
      'utf8',
    ),
  ) as RawDoc;
}

function saveVehicle(state: VehicleState, idSuffix: string): RawDoc {
  return JSON.parse(
    JSON.stringify(
      serializeCustomVehicleState(state, {
        id: `custom-${state.chassis.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${idSuffix}`,
        chassis: state.chassis,
        variant: state.model,
        era: getEditorSaveEra(state),
      }),
    ),
  ) as RawDoc;
}

function stripVehicleEditor(saved: RawDoc): RawDoc {
  const { vehicleEditor: _stripped, ...portable } = saved;
  return portable as RawDoc;
}

function inspectRoundTrip(state: VehicleState, idSuffix: string) {
  const liveWeights = calculateWeightBreakdown(state, true);
  const liveValidation = validateStatusBarState(state, liveWeights);
  const liveBV = computeVehicleBVFromState(state).final;

  const saved = saveVehicle(state, idSuffix);
  const detached = stripVehicleEditor(saved);

  const editorReopened = mapToVehicleState(saved);
  const editorWeights = calculateWeightBreakdown(editorReopened, true);
  const editorValidation = validateStatusBarState(
    editorReopened,
    editorWeights,
  );

  const portableReopened = mapToVehicleState(detached);
  const portableWeights = calculateWeightBreakdown(portableReopened, true);
  const portableValidation = validateStatusBarState(
    portableReopened,
    portableWeights,
  );

  return {
    live: {
      state,
      weights: liveWeights,
      validation: liveValidation,
      bv: liveBV,
    },
    editor: {
      state: editorReopened,
      weights: editorWeights,
      validation: editorValidation,
      bv: computeVehicleBVFromState(editorReopened).final,
    },
    portable: {
      state: portableReopened,
      weights: portableWeights,
      validation: portableValidation,
      bv: computeVehicleBVFromState(portableReopened).final,
      contractBV: calculateUnitBV(detached),
    },
    saved,
    detached,
  };
}

beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});

beforeEach(() => {
  localStorage.clear();
});

describe('Phase 2 vehicle & support vehicle armor-point vs tonnage parity', () => {
  it('syncs AC-2 Carrier clearAllArmor() across live mass, editor reopen, and detached portable reopen', () => {
    const store = createVehicleStore(
      mapToVehicleState(loadCatalogVehicle('AC-2 Carrier.json')),
    );
    expect(store.getState().armorTonnage).toBe(3);

    store.getState().clearAllArmor();

    const rt = inspectRoundTrip(store.getState(), 'ac2-clear');
    expect(rt.live.state.armorTonnage).toBe(0);
    expect(rt.live.weights.armor).toBe(0);
    expect(rt.live.weights.exact).toBe(57);
    expect(rt.live.weights.remaining).toBe(3);
    expect(rt.live.validation.isValid).toBe(true);

    expect(rt.editor.state.armorTonnage).toBe(0);
    expect(rt.editor.weights.armor).toBe(0);
    expect(rt.editor.weights.exact).toBe(57);
    expect(rt.editor.validation.isValid).toBe(true);

    expect(rt.portable.state.armorTonnage).toBe(0);
    expect(rt.portable.weights.armor).toBe(0);
    expect(rt.portable.weights.exact).toBe(57);
    expect(rt.portable.validation.isValid).toBe(true);
    expect(rt.portable.bv).toBe(rt.live.bv);
    expect(rt.portable.contractBV).toBe(rt.live.bv);
  });

  it('keeps AC-2 Carrier point edits (down, redistribute, up into overweight) identical across live, editor, and detached reopen', () => {
    const store = createVehicleStore(
      mapToVehicleState(loadCatalogVehicle('AC-2 Carrier.json')),
    );

    // Lower Front 12 -> 0 (36 pts -> 2.5 t, exact 59.5 t)
    store.getState().setLocationArmor(VehicleLocation.FRONT, 0);
    const lowered = inspectRoundTrip(store.getState(), 'ac2-lower');
    expect(lowered.live.state.armorTonnage).toBe(2.5);
    expect(lowered.live.weights.exact).toBe(59.5);
    expect(lowered.editor.weights.exact).toBe(59.5);
    expect(lowered.portable.weights.exact).toBe(59.5);
    expect(lowered.live.validation.isValid).toBe(true);
    expect(lowered.portable.validation.isValid).toBe(true);

    // Redistribute Rear 12 -> 24 (back to 48 pts -> 3.0 t, exact 60.0 t)
    store.getState().setLocationArmor(VehicleLocation.REAR, 24);
    const redist = inspectRoundTrip(store.getState(), 'ac2-redist');
    expect(redist.live.state.armorTonnage).toBe(3);
    expect(redist.live.weights.exact).toBe(60);
    expect(redist.editor.weights.exact).toBe(60);
    expect(redist.portable.weights.exact).toBe(60);
    expect(redist.live.validation.isValid).toBe(true);

    // Push Front 0 -> 16 (64 pts -> 4.0 t, exact 61.0 t OVERWEIGHT)
    store.getState().setLocationArmor(VehicleLocation.FRONT, 16);
    const heavy = inspectRoundTrip(store.getState(), 'ac2-heavy');
    expect(heavy.live.state.armorTonnage).toBe(4);
    expect(heavy.live.weights.armor).toBe(4);
    expect(heavy.live.weights.exact).toBe(61);
    expect(heavy.live.weights.remaining).toBe(-1);
    expect(heavy.live.validation.isValid).toBe(false);
    expect(heavy.live.validation.errors.map((e) => e.ruleId)).toContain(
      'VAL-VEHICLE-WEIGHT',
    );
    expect(heavy.editor.weights.exact).toBe(61);
    expect(heavy.editor.validation.errors).toEqual(
      heavy.live.validation.errors,
    );
    expect(heavy.portable.weights.exact).toBe(61);
    expect(heavy.portable.validation.errors).toEqual(
      heavy.live.validation.errors,
    );
  });

  it('catches Hi-Scout Drone (NapFind) small-support point increases live, flips overweight, and matches detached reopen', () => {
    const store = createVehicleStore(
      mapToVehicleState(loadCatalogVehicle('Hi-Scout Drone (NapFind).json')),
    );
    expect(store.getState().armorTonnage).toBe(0.04);
    expect(store.getState().armorAllocation[VehicleLocation.FRONT]).toBe(1);

    // Repro 2 from construction-check-25-neon §2a: Front 1 -> 11 (+0.40 t -> 0.44 t armor, 2.735 t OVERWEIGHT by 235 kg)
    store.getState().setLocationArmor(VehicleLocation.FRONT, 11);
    const plus10 = inspectRoundTrip(store.getState(), 'hiscout-plus10');
    expect(plus10.live.state.armorTonnage).toBe(0.44);
    expect(plus10.live.weights.armor).toBe(0.44);
    expect(plus10.live.weights.exact).toBeCloseTo(2.735, 9);
    expect(plus10.live.weights.remaining).toBeCloseTo(-0.235, 9);
    expect(plus10.live.validation.isValid).toBe(false);
    expect(plus10.live.validation.errors.map((e) => e.ruleId)).toContain(
      'VAL-VEHICLE-WEIGHT',
    );
    expect(plus10.editor.state.armorTonnage).toBe(0.44);
    expect(plus10.editor.weights.exact).toBeCloseTo(2.735, 9);
    expect(plus10.editor.validation.errors).toEqual(
      plus10.live.validation.errors,
    );
    expect(plus10.portable.state.armorTonnage).toBe(0.44);
    expect(plus10.portable.weights.exact).toBeCloseTo(2.735, 9);
    expect(plus10.portable.validation.errors).toEqual(
      plus10.live.validation.errors,
    );

    // Legal point count (6 <= max 6) that still pushes mass overweight (2.535 t > 2.5 t by 35 kg)
    store.getState().setLocationArmor(VehicleLocation.FRONT, 6);
    const atMaxPts = inspectRoundTrip(store.getState(), 'hiscout-6pts');
    expect(atMaxPts.live.state.armorTonnage).toBe(0.24);
    expect(atMaxPts.live.weights.exact).toBeCloseTo(2.535, 9);
    expect(atMaxPts.live.weights.remaining).toBeCloseTo(-0.035, 9);
    expect(atMaxPts.live.validation.isValid).toBe(false);
    expect(atMaxPts.live.validation.errors.map((e) => e.ruleId)).toEqual([
      'VAL-VEHICLE-WEIGHT',
    ]);
    expect(atMaxPts.editor.weights.exact).toBeCloseTo(2.535, 9);
    expect(atMaxPts.portable.weights.exact).toBeCloseTo(2.535, 9);
    expect(atMaxPts.portable.validation.errors).toEqual(
      atMaxPts.live.validation.errors,
    );

    // Trimming back down to Front 2 recovers legal mass (2.375 t) cleanly
    store.getState().setLocationArmor(VehicleLocation.FRONT, 2);
    const trimmed = inspectRoundTrip(store.getState(), 'hiscout-2pts');
    expect(trimmed.live.state.armorTonnage).toBe(0.08);
    expect(trimmed.live.weights.exact).toBeCloseTo(2.375, 9);
    expect(trimmed.live.weights.remaining).toBeCloseTo(0.125, 9);
    expect(trimmed.live.validation.isValid).toBe(true);
    expect(trimmed.editor.weights.exact).toBeCloseTo(2.375, 9);
    expect(trimmed.portable.weights.exact).toBeCloseTo(2.375, 9);

    // clearAllArmor drops to 0 t armor (2.295 t) across all three views
    store.getState().clearAllArmor();
    const cleared = inspectRoundTrip(store.getState(), 'hiscout-clear');
    expect(cleared.live.state.armorTonnage).toBe(0);
    expect(cleared.live.weights.exact).toBeCloseTo(2.295, 9);
    expect(cleared.editor.weights.exact).toBeCloseTo(2.295, 9);
    expect(cleared.portable.weights.exact).toBeCloseTo(2.295, 9);
    expect(cleared.live.validation.isValid).toBe(true);
  });

  it('preserves explicit paid armorTonnage surplus during incremental allocation and distinguishes editor vs portable save semantics', () => {
    // 1. Fresh 50 t tank: user pays for 5.0 t (80 pts) first, then allocates locations one by one.
    const freshStore = createVehicleStore(
      createDefaultVehicleState({
        name: 'Custom Budget Tank',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
        motionType: GroundMotionType.TRACKED,
      }),
    );
    freshStore.getState().setArmorTonnage(5);
    expect(calculateWeightBreakdown(freshStore.getState(), true).armor).toBe(5);

    freshStore.getState().setLocationArmor(VehicleLocation.FRONT, 24);
    expect(freshStore.getState().armorTonnage).toBe(5);
    expect(calculateWeightBreakdown(freshStore.getState(), true).armor).toBe(5);
    expect(
      getVehicleArmorEditorFigures({
        ...freshStore.getState(),
        profile: getVehicleArmorProfile(freshStore.getState()),
      }),
    ).toMatchObject({
      availablePoints: 80,
      allocatedPoints: 24,
      unallocatedPoints: 56,
    });

    // Editor save keeps the explicit 5.0 t paid budget; detached portable save
    // follows BLK semantics (BLKTankFile.java:243) and weighs the 24 allocated points (1.5 t).
    const partialRt = inspectRoundTrip(freshStore.getState(), 'fresh-surplus');
    expect(partialRt.editor.state.armorTonnage).toBe(5);
    expect(partialRt.editor.weights.armor).toBe(5);
    expect(partialRt.portable.state.armorTonnage).toBe(1.5);
    expect(partialRt.portable.weights.armor).toBe(1.5);

    // Exceeding the 5.0 t budget via location edits raises armorTonnage to cover the points.
    freshStore.getState().setLocationArmor(VehicleLocation.FRONT, 90);
    expect(freshStore.getState().armorTonnage).toBe(6);
    expect(calculateWeightBreakdown(freshStore.getState(), true).armor).toBe(6);

    // 2. Small support vehicle explicit paid tonnage (Hi-Scout Drone setArmorTonnage(0.24) with 1 pt allocated):
    const droneStore = createVehicleStore(
      mapToVehicleState(loadCatalogVehicle('Hi-Scout Drone (NapFind).json')),
    );
    droneStore.getState().setArmorTonnage(0.24);
    const paidWeights = calculateWeightBreakdown(droneStore.getState(), true);
    expect(paidWeights.armor).toBe(0.24);
    expect(paidWeights.exact).toBeCloseTo(2.535, 9);
    expect(
      validateStatusBarState(droneStore.getState(), paidWeights).errors.map(
        (e) => e.ruleId,
      ),
    ).toEqual(['VAL-VEHICLE-WEIGHT']);

    // Allocating 4 pts (0.16 t) within the explicit 0.24 t budget preserves 0.24 t live & in editor save.
    droneStore.getState().setLocationArmor(VehicleLocation.FRONT, 4);
    const droneRt = inspectRoundTrip(droneStore.getState(), 'drone-surplus');
    expect(droneRt.live.state.armorTonnage).toBe(0.24);
    expect(droneRt.live.weights.armor).toBe(0.24);
    expect(droneRt.editor.state.armorTonnage).toBe(0.24);
    expect(droneRt.portable.state.armorTonnage).toBe(0.16);
    expect(droneRt.portable.weights.exact).toBeCloseTo(2.455, 9);
  });

  it('prevents bypassing overweight via explicit lower armorTonnage while preserving negative unallocated target during trimming', () => {
    const store = createVehicleStore(
      mapToVehicleState(loadCatalogVehicle('AC-2 Carrier.json')),
    );
    // Explicitly lower paid budget to 2.0 t while 48 pts (3.0 t) are still allocated.
    store.getState().setArmorTonnage(2);
    expect(store.getState().armorTonnage).toBe(2);
    expect(
      getVehicleArmorEditorFigures({
        ...store.getState(),
        profile: getVehicleArmorProfile(store.getState()),
      }),
    ).toMatchObject({
      availablePoints: 32,
      allocatedPoints: 48,
      unallocatedPoints: -16,
    });
    // Live weight still charges the 3.0 t actually allocated (matches portable reopen).
    const deficitRt = inspectRoundTrip(store.getState(), 'ac2-deficit');
    expect(deficitRt.live.weights.armor).toBe(3);
    expect(deficitRt.live.weights.exact).toBe(60);
    expect(deficitRt.editor.state.armorTonnage).toBe(2);
    expect(deficitRt.editor.weights.armor).toBe(3);
    expect(deficitRt.portable.weights.armor).toBe(3);

    // Trimming Front 12 -> 8 preserves the user's explicit 2.0 t target until points reach it.
    store.getState().setLocationArmor(VehicleLocation.FRONT, 8);
    expect(store.getState().armorTonnage).toBe(2);
    expect(calculateWeightBreakdown(store.getState(), true).armor).toBe(3);

    // Pre-fix stale saved document with low vehicleEditor.armorTonnage still fails overweight live.
    const hiScoutDoc = loadCatalogVehicle('Hi-Scout Drone (NapFind).json');
    const hiScoutSaved = saveVehicle(
      mapToVehicleState(hiScoutDoc),
      'stale-legacy',
    );
    const staleLegacy = {
      ...hiScoutSaved,
      armor: {
        ...(hiScoutSaved.armor as Record<string, unknown>),
        byLocation: { FRONT: 11, RIGHT: 0, LEFT: 0, REAR: 0 },
      },
      vehicleEditor: {
        ...hiScoutSaved.vehicleEditor,
        armorTonnage: 0.04,
      },
    };
    const reopenedStale = mapToVehicleState(staleLegacy);
    const staleWeights = calculateWeightBreakdown(reopenedStale, true);
    expect(staleWeights.armor).toBe(0.44);
    expect(staleWeights.exact).toBeCloseTo(2.735, 9);
    expect(
      validateStatusBarState(reopenedStale, staleWeights).errors.map(
        (e) => e.ruleId,
      ),
    ).toContain('VAL-VEHICLE-WEIGHT');
  });

  it('syncs armorTonnage on stock turret removal while preserving explicit paid surplus', () => {
    const stockStore = createVehicleStore(
      mapToVehicleState(loadCatalogVehicle('Scorpion Light Tank.json')),
    );
    expect(stockStore.getState().armorTonnage).toBe(4);
    stockStore.getState().setTurretType(TurretType.NONE);
    const rt = inspectRoundTrip(stockStore.getState(), 'scorpion-no-turret');
    expect(rt.live.state.armorTonnage).toBe(3);
    expect(rt.live.weights.armor).toBe(3);
    expect(rt.editor.state.armorTonnage).toBe(3);
    expect(rt.editor.weights.armor).toBe(3);
    expect(rt.editor.weights.exact).toBeCloseTo(rt.live.weights.exact!, 9);
    // Portable reopen still matches armor = 3 t (note: un-relocated turret weapons
    // re-infer a turret mechanism on detached reopen per RULES.md:243).
    expect(rt.portable.state.armorTonnage).toBe(3);
    expect(rt.portable.weights.armor).toBe(3);

    // Once turret mounts are moved to Front, detached exact mass also matches live 100%.
    for (const mount of stockStore.getState().equipment) {
      if (mount.location === VehicleLocation.TURRET) {
        stockStore
          .getState()
          .updateEquipmentLocation(mount.id, VehicleLocation.FRONT, false);
      }
    }
    const relocatedRt = inspectRoundTrip(
      stockStore.getState(),
      'scorpion-relocated',
    );
    expect(relocatedRt.live.weights.armor).toBe(3);
    expect(relocatedRt.editor.weights.exact).toBeCloseTo(
      relocatedRt.live.weights.exact!,
      9,
    );
    expect(relocatedRt.portable.weights.exact).toBeCloseTo(
      relocatedRt.live.weights.exact!,
      9,
    );

    // With explicit paid surplus, removing the turret keeps the explicit paid tonnage.
    const surplusStore = createVehicleStore(
      mapToVehicleState(loadCatalogVehicle('Scorpion Light Tank.json')),
    );
    surplusStore.getState().setArmorTonnage(6);
    surplusStore.getState().setTurretType(TurretType.NONE);
    expect(surplusStore.getState().armorTonnage).toBe(6);
  });

  it('preserves stock controls (AC-2 Carrier, Hi-Scout Drone, Outrider, Air Car) and fails closed on Patchwork / disallowed BAR / NaN tonnage', () => {
    for (const [file, expectedArmor, expectedExact] of [
      ['AC-2 Carrier.json', 3, 60],
      ['Hi-Scout Drone (NapFind).json', 0.04, 2.335],
      ['Outrider.json', 0.15, 1.272],
      ['Air Car.json', 2, 42],
    ] as const) {
      const state = mapToVehicleState(loadCatalogVehicle(file));
      const rt = inspectRoundTrip(state, file.replace(/[^a-z0-9]/gi, ''));
      expect(rt.live.state.armorTonnage).toBe(expectedArmor);
      expect(rt.live.weights.armor).toBe(expectedArmor);
      expect(rt.live.weights.exact).toBeCloseTo(expectedExact, 9);
      expect(rt.editor.weights.exact).toBeCloseTo(expectedExact, 9);
      expect(rt.portable.weights.exact).toBeCloseTo(expectedExact, 9);
      expect(rt.editor.validation.errors).toEqual(rt.live.validation.errors);
      expect(rt.portable.validation.errors).toEqual(rt.live.validation.errors);
      expect(rt.portable.bv).toBe(rt.live.bv);
    }

    // Fail-closed guards: Patchwork, disallowed BAR cell (BAR 10 @ Tech C), and NaN armorTonnage never wipe armorTonnage.
    const baseSv = createDefaultVehicleState({
      name: 'Guard SV',
      tonnage: 50,
      techBase: TechBase.INNER_SPHERE,
      motionType: GroundMotionType.TRACKED,
      unitType: UnitType.SUPPORT_VEHICLE,
    });
    const patchworkStore = createVehicleStore({
      ...baseSv,
      armorType: ArmorTypeEnum.PATCHWORK,
      usesBarArmor: false,
      armorTonnage: 2.5,
    });
    patchworkStore.getState().setLocationArmor(VehicleLocation.FRONT, 20);
    expect(patchworkStore.getState().armorTonnage).toBe(2.5);

    const disallowedBarStore = createVehicleStore({
      ...baseSv,
      armorType: ArmorTypeEnum.STANDARD,
      usesBarArmor: true,
      barRating: 10,
      armorTechRating: 2, // Tech C: BAR 10 not available
      armorTonnage: 2.5,
    });
    disallowedBarStore.getState().setLocationArmor(VehicleLocation.FRONT, 20);
    expect(disallowedBarStore.getState().armorTonnage).toBe(2.5);

    const nanTonnageStore = createVehicleStore({
      ...baseSv,
      armorType: ArmorTypeEnum.STANDARD,
      usesBarArmor: true,
      barRating: 6,
      armorTechRating: 4,
      armorTonnage: Number.NaN,
    });
    nanTonnageStore.getState().setLocationArmor(VehicleLocation.FRONT, 20);
    expect(Number.isNaN(nanTonnageStore.getState().armorTonnage)).toBe(true);
    expect(
      calculateWeightBreakdown(nanTonnageStore.getState(), true),
    ).toMatchObject({ remaining: null, isComplete: false });
  });
});
