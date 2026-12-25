/**
 * Characterization Tests for useUnitStore (createUnitStore)
 *
 * These tests capture CURRENT behavior before decomposition.
 * They are NOT prescriptive — they document what the code does today.
 *
 * Action groups covered:
 *   1. Armor allocation
 *   2. Equipment add/remove
 *   3. Engine changes
 *   4. Gyro changes
 *   5. Jump jet changes
 *   6. Heat sink changes
 *   7. Tech base switching
 *   8. Internal structure changes
 */

import { StoreApi } from 'zustand';

import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { HeatSinkType } from '@/types/construction/HeatSinkType';
import { InternalStructureType } from '@/types/construction/InternalStructureType';
import { MechConfiguration } from '@/types/construction/MechConfigurationSystem';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory, IEquipmentItem } from '@/types/equipment';
import {
  UnitStore,
  createDefaultUnitState,
  CreateUnitOptions,
} from '@/unit-editor/unitState';
import { JumpJetType } from '@/utils/construction/movementCalculations';

import { createUnitStore } from '../useUnitStore';

// =============================================================================
// Helpers
// =============================================================================

/** Standard 75-ton IS mech for most tests */
const DEFAULT_OPTIONS: CreateUnitOptions = {
  name: 'Test Mech',
  tonnage: 75,
  techBase: TechBase.INNER_SPHERE,
};

function makeStore(
  overrides?: Partial<CreateUnitOptions>,
): StoreApi<UnitStore> {
  const opts = { ...DEFAULT_OPTIONS, ...overrides };
  const state = createDefaultUnitState(opts);
  return createUnitStore(state);
}

/** Create a minimal IEquipmentItem for testing addEquipment */
function makeEquipmentItem(
  overrides?: Partial<IEquipmentItem>,
): IEquipmentItem {
  return {
    id: 'test-medium-laser',
    name: 'Medium Laser',
    category: EquipmentCategory.ENERGY_WEAPON,
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: 1 as never, // RulesLevel enum value
    weight: 1,
    criticalSlots: 1,
    costCBills: 40000,
    battleValue: 46,
    introductionYear: 2300,
    ...overrides,
  };
}

// =============================================================================
// 1. Armor Allocation
// =============================================================================

describe('useUnitStore - Armor Allocation', () => {
  let store: StoreApi<UnitStore>;

  beforeEach(() => {
    store = makeStore();
  });

  it('should set armor tonnage and clamp to minimum 0', () => {
    store.getState().setArmorTonnage(5);
    expect(store.getState().armorTonnage).toBe(5);

    store.getState().setArmorTonnage(-3);
    expect(store.getState().armorTonnage).toBe(0);
  });

  it('should set location armor with clamping', () => {
    store.getState().setLocationArmor(MechLocation.HEAD, 9);
    expect(store.getState().armorAllocation[MechLocation.HEAD]).toBe(9);

    // Head max for a 75-ton biped is 9 (head IS = 3, max armor = 3*3 = 9)
    store.getState().setLocationArmor(MechLocation.HEAD, 999);
    expect(store.getState().armorAllocation[MechLocation.HEAD]).toBe(9);
  });

  it('should set location armor with rear for torso', () => {
    store.getState().setLocationArmor(MechLocation.CENTER_TORSO, 20, 10);
    const alloc = store.getState().armorAllocation;
    expect(alloc[MechLocation.CENTER_TORSO]).toBe(20);
    expect(alloc.centerTorsoRear).toBe(10);
  });

  it('should clamp rear armor so front + rear <= location max', () => {
    // CT max for 75t = 23 * 2 = 46
    store.getState().setLocationArmor(MechLocation.CENTER_TORSO, 40, 999);
    const alloc = store.getState().armorAllocation;
    expect(alloc[MechLocation.CENTER_TORSO]).toBe(40);
    // Rear should be clamped to max - front
    expect(alloc.centerTorsoRear).toBe(46 - 40);
  });

  it('should clear all armor allocation', () => {
    store.getState().setLocationArmor(MechLocation.HEAD, 9);
    store.getState().clearAllArmor();
    const alloc = store.getState().armorAllocation;
    expect(alloc[MechLocation.HEAD]).toBe(0);
    expect(alloc[MechLocation.CENTER_TORSO]).toBe(0);
    expect(alloc.centerTorsoRear).toBe(0);
  });

  it('should mark state as modified after armor changes', () => {
    // Reset modified flag
    store.getState().markModified(false);
    store.getState().setArmorTonnage(5);
    expect(store.getState().isModified).toBe(true);
  });
});

// =============================================================================
// 2. Equipment Add/Remove
// =============================================================================

describe('useUnitStore - Equipment Add/Remove', () => {
  let store: StoreApi<UnitStore>;

  beforeEach(() => {
    store = makeStore();
  });

  it('should add equipment to the equipment list', () => {
    const item = makeEquipmentItem();
    const instanceId = store.getState().addEquipment(item);
    const eq = store.getState().equipment;
    const found = eq.find((e) => e.instanceId === instanceId);
    expect(found).toBeDefined();
    expect(found!.equipmentId).toBe('test-medium-laser');
    expect(found!.name).toBe('Medium Laser');
    expect(found!.weight).toBe(1);
    expect(found!.criticalSlots).toBe(1);
  });

  it('should remove equipment by instanceId', () => {
    const item = makeEquipmentItem();
    const instanceId = store.getState().addEquipment(item);
    expect(
      store.getState().equipment.some((e) => e.instanceId === instanceId),
    ).toBe(true);

    store.getState().removeEquipment(instanceId);
    expect(
      store.getState().equipment.some((e) => e.instanceId === instanceId),
    ).toBe(false);
  });

  it('should set equipment rear mounted', () => {
    const item = makeEquipmentItem();
    const instanceId = store.getState().addEquipment(item);

    store.getState().setEquipmentRearMounted(instanceId, true);
    const eq = store
      .getState()
      .equipment.find((e) => e.instanceId === instanceId);
    expect(eq!.isRearMounted).toBe(true);
  });

  it('should clear all removable equipment only', () => {
    const item = makeEquipmentItem();
    store.getState().addEquipment(item);
    store.getState().addEquipment(item);

    // clearAllEquipment removes only items with isRemovable=true
    store.getState().clearAllEquipment();
    const remaining = store.getState().equipment;
    // All user-added equipment has isRemovable=true, so they should be removed
    const userItems = remaining.filter((e) => e.isRemovable);
    expect(userItems.length).toBe(0);
  });
});

// =============================================================================
// 3. Engine Changes
// =============================================================================

describe('useUnitStore - Engine Changes', () => {
  let store: StoreApi<UnitStore>;

  beforeEach(() => {
    store = makeStore();
  });

  it('should default to standard engine with rating = tonnage * walkMP', () => {
    const state = store.getState();
    expect(state.engineType).toBe(EngineType.STANDARD);
    // Default walkMP=4, tonnage=75 → rating=300
    expect(state.engineRating).toBe(300);
  });

  it('should re-sync heat sink equipment when engine type changes', () => {
    const external = () =>
      store
        .getState()
        .equipment.filter((e) => e.equipmentId.includes('heat-sink')).length;
    // A rating 300 fusion engine holds 12 of the 15 sinks.
    store.getState().setHeatSinkCount(15);
    expect(external()).toBe(3);

    // An ICE engine holds none, so all 15 need slots.
    store.getState().setEngineType(EngineType.ICE);
    expect(external()).toBe(15);
  });
});

// =============================================================================
// 4. Gyro Changes
// =============================================================================

describe('useUnitStore - Gyro Changes', () => {
  let store: StoreApi<UnitStore>;

  beforeEach(() => {
    store = makeStore();
  });

  it('should default to standard gyro', () => {
    expect(store.getState().gyroType).toBe(GyroType.STANDARD);
  });
});

// =============================================================================
// 5. Jump Jet Changes
// =============================================================================

describe('useUnitStore - Jump Jet Changes', () => {
  let store: StoreApi<UnitStore>;

  beforeEach(() => {
    store = makeStore();
  });

  it('should default to 0 jump MP with standard jump jets', () => {
    expect(store.getState().jumpMP).toBe(0);
    expect(store.getState().jumpJetType).toBe(JumpJetType.STANDARD);
  });

  it('should set jump MP and create jump jet equipment', () => {
    store.getState().setJumpMP(4);
    expect(store.getState().jumpMP).toBe(4);

    const jumpJets = store
      .getState()
      .equipment.filter((e) => e.equipmentId.includes('jump-jet'));
    expect(jumpJets.length).toBe(4);
  });

  it('should change jump jet type and re-sync equipment', () => {
    store.getState().setJumpMP(3);
    store.getState().setJumpJetType(JumpJetType.IMPROVED);
    expect(store.getState().jumpJetType).toBe(JumpJetType.IMPROVED);

    const jumpJets = store
      .getState()
      .equipment.filter((e) => e.equipmentId.includes('jump-jet'));
    // Should have 3 improved jump jets (or clamped if improved has different max)
    expect(jumpJets.length).toBeLessThanOrEqual(3);
  });

  it('should remove all jump jet equipment when setting jumpMP to 0', () => {
    store.getState().setJumpMP(3);
    expect(
      store
        .getState()
        .equipment.filter((e) => e.equipmentId.includes('jump-jet')).length,
    ).toBeGreaterThan(0);

    store.getState().setJumpMP(0);
    const jumpJets = store
      .getState()
      .equipment.filter((e) => e.equipmentId.includes('jump-jet'));
    expect(jumpJets.length).toBe(0);
  });
});

// =============================================================================
// 6. Heat Sink Changes
// =============================================================================

describe('useUnitStore - Heat Sink Changes', () => {
  let store: StoreApi<UnitStore>;

  beforeEach(() => {
    store = makeStore();
  });

  it('should default to 10 single heat sinks', () => {
    expect(store.getState().heatSinkType).toBe(HeatSinkType.SINGLE);
    expect(store.getState().heatSinkCount).toBe(10);
  });

  it('should change heat sink type to double IS', () => {
    store.getState().setHeatSinkType(HeatSinkType.DOUBLE_IS);
    expect(store.getState().heatSinkType).toBe(HeatSinkType.DOUBLE_IS);
  });

  it('should change heat sink count and sync equipment', () => {
    // floor(300/25) = 12 integral heat sinks for standard engine rating 300
    store.getState().setHeatSinkCount(15);
    expect(store.getState().heatSinkCount).toBe(15);

    // 15 - 12 = 3 external heat sinks
    const heatSinks = store
      .getState()
      .equipment.filter((e) => e.equipmentId.includes('heat-sink'));
    expect(heatSinks.length).toBe(3);
  });

  it('should have 0 external heat sinks when count <= integral capacity', () => {
    // floor(300/25) = 12 integral for standard engine
    store.getState().setHeatSinkCount(12);
    const heatSinks = store
      .getState()
      .equipment.filter((e) => e.equipmentId.includes('heat-sink'));
    expect(heatSinks.length).toBe(0);
  });

  it('should re-sync equipment when switching heat sink type', () => {
    // floor(300/25) = 12 integral; 13 - 12 = 1 external
    store.getState().setHeatSinkCount(13);
    store.getState().setHeatSinkType(HeatSinkType.DOUBLE_IS);
    const heatSinks = store
      .getState()
      .equipment.filter((e) => e.equipmentId.includes('heat-sink'));
    expect(heatSinks.length).toBe(1);
  });
});

// =============================================================================
// 7. Tech Base Switching
// =============================================================================

describe('useUnitStore - Tech Base Switching', () => {
  let store: StoreApi<UnitStore>;

  beforeEach(() => {
    store = makeStore();
  });

  it('should switch to Clan tech base mode', () => {
    store.getState().setTechBaseMode(TechBaseMode.CLAN);
    expect(store.getState().techBaseMode).toBe(TechBaseMode.CLAN);
    expect(store.getState().techBase).toBe(TechBase.CLAN);
  });

  it('should switch to Mixed tech base mode preserving current tech base', () => {
    store.getState().setTechBaseMode(TechBaseMode.MIXED);
    expect(store.getState().techBaseMode).toBe(TechBaseMode.MIXED);
    // Mixed mode preserves the underlying techBase
    expect(store.getState().techBase).toBe(TechBase.INNER_SPHERE);
  });
});

// =============================================================================
// 8. Internal Structure Changes
// =============================================================================

describe('useUnitStore - Internal Structure Changes', () => {
  let store: StoreApi<UnitStore>;

  beforeEach(() => {
    store = makeStore();
  });

  it('should default to standard internal structure', () => {
    expect(store.getState().internalStructureType).toBe(
      InternalStructureType.STANDARD,
    );
  });

  it('should sync equipment when changing to endo steel', () => {
    store
      .getState()
      .setInternalStructureType(InternalStructureType.ENDO_STEEL_IS);
    const structureEquip = store
      .getState()
      .equipment.filter((e) =>
        e.equipmentId.startsWith('internal-structure-slot'),
      );
    // Endo Steel IS = 14 crit slots
    expect(structureEquip.length).toBe(14);
  });

  it('should remove old structure equipment when switching types', () => {
    store
      .getState()
      .setInternalStructureType(InternalStructureType.ENDO_STEEL_IS);
    store.getState().setInternalStructureType(InternalStructureType.STANDARD);
    const structureEquip = store
      .getState()
      .equipment.filter((e) =>
        e.equipmentId.startsWith('internal-structure-slot'),
      );
    expect(structureEquip.length).toBe(0);
  });
});

// =============================================================================
// Identity Actions
// =============================================================================

describe('useUnitStore - Identity Actions', () => {
  let store: StoreApi<UnitStore>;

  beforeEach(() => {
    store = makeStore();
  });

  it('should set name', () => {
    store.getState().setName('Atlas II');
    expect(store.getState().name).toBe('Atlas II');
  });

  it('should set chassis and derive name', () => {
    store.getState().setModel('AS7-D');
    store.getState().setChassis('Atlas');
    // Name should be derived: chassis + model
    expect(store.getState().name).toBe('Atlas AS7-D');
  });

  it('should set model and derive name', () => {
    store.getState().setChassis('Timber Wolf');
    store.getState().setModel('Prime');
    expect(store.getState().name).toBe('Timber Wolf Prime');
  });

  it('should handle empty model in name derivation', () => {
    store.getState().setChassis('Atlas');
    store.getState().setModel('');
    expect(store.getState().name).toBe('Atlas');
  });
});

// =============================================================================
// Chassis / Tonnage Actions
// =============================================================================

describe('useUnitStore - Chassis Actions', () => {
  let store: StoreApi<UnitStore>;

  beforeEach(() => {
    store = makeStore();
  });

  it('should change tonnage and recalculate engine rating', () => {
    // Initial: 75t, rating 300 → walkMP = 4
    store.getState().setTonnage(50);
    // walkMP should be preserved: 4 * 50 = 200
    expect(store.getState().tonnage).toBe(50);
    expect(store.getState().engineRating).toBe(200);
  });

  it('should set configuration', () => {
    store.getState().setConfiguration(MechConfiguration.QUAD);
    expect(store.getState().configuration).toBe(MechConfiguration.QUAD);
  });
});

// =============================================================================
// Armor Type Changes
// =============================================================================

describe('useUnitStore - Armor Type Changes', () => {
  let store: StoreApi<UnitStore>;

  beforeEach(() => {
    store = makeStore();
  });

  it('should default to standard armor', () => {
    expect(store.getState().armorType).toBe(ArmorTypeEnum.STANDARD);
  });

  it('should change armor type and sync equipment', () => {
    store.getState().setArmorType(ArmorTypeEnum.FERRO_FIBROUS_IS);
    expect(store.getState().armorType).toBe(ArmorTypeEnum.FERRO_FIBROUS_IS);
    // FF IS = 14 crit slots via armor-slot equipment
    const armorEquip = store
      .getState()
      .equipment.filter((e) => e.equipmentId.startsWith('armor-slot'));
    expect(armorEquip.length).toBe(14);
  });

  it('should remove old armor equipment when switching types', () => {
    store.getState().setArmorType(ArmorTypeEnum.FERRO_FIBROUS_IS);
    store.getState().setArmorType(ArmorTypeEnum.STANDARD);
    const armorEquip = store
      .getState()
      .equipment.filter((e) => e.equipmentId.startsWith('armor-slot'));
    expect(armorEquip.length).toBe(0);
  });
});

// =============================================================================
// OmniMech Actions
// =============================================================================

describe('useUnitStore - OmniMech Actions', () => {
  let store: StoreApi<UnitStore>;

  beforeEach(() => {
    store = makeStore();
    store.getState().setIsOmni(true);
  });

  it('should reset chassis removing only pod-mounted equipment', () => {
    const item = makeEquipmentItem();
    const id1 = store.getState().addEquipment(item);
    const id2 = store.getState().addEquipment(item);

    store.getState().setEquipmentPodMounted(id1, true);
    // id2 stays fixed (isOmniPodMounted = false)

    store.getState().resetChassis();
    const remaining = store.getState().equipment;
    expect(remaining.some((e) => e.instanceId === id1)).toBe(false);
    expect(remaining.some((e) => e.instanceId === id2)).toBe(true);
  });

  it('should not reset chassis on non-OmniMech', () => {
    store.getState().setIsOmni(false);
    const item = makeEquipmentItem();
    const instanceId = store.getState().addEquipment(item);
    store.getState().setEquipmentPodMounted(instanceId, true);

    store.getState().resetChassis();
    // Should be no-op for non-Omni
    expect(
      store.getState().equipment.some((e) => e.instanceId === instanceId),
    ).toBe(true);
  });
});

// =============================================================================
// Metadata Actions
// =============================================================================

describe('useUnitStore - Metadata', () => {
  let store: StoreApi<UnitStore>;

  beforeEach(() => {
    store = makeStore();
  });

  it('should mark as modified', () => {
    store.getState().markModified(false);
    expect(store.getState().isModified).toBe(false);
    store.getState().markModified(true);
    expect(store.getState().isModified).toBe(true);
  });

  it('should set MUL ID', () => {
    store.getState().setMulId('12345');
    expect(store.getState().mulId).toBe('12345');
  });
});

// =============================================================================
// Edge Cases & Cross-Cutting
// =============================================================================

describe('useUnitStore - Edge Cases', () => {
  it('should create store with custom walkMP', () => {
    const store = makeStore({ walkMP: 6 });
    // 75 * 6 = 450, but engine rating capped at 400 by createDefaultUnitState
    // NOTE: characterization test - createDefaultUnitState does NOT clamp
    expect(store.getState().engineRating).toBe(450);
  });

  it('should handle setting tonnage that re-creates jump jet equipment', () => {
    const store = makeStore();
    store.getState().setJumpMP(3);
    const jjBefore = store
      .getState()
      .equipment.filter((e) => e.equipmentId.includes('jump-jet'));
    expect(jjBefore.length).toBe(3);

    // Change tonnage - jump jets should be re-created with new weights
    store.getState().setTonnage(50);
    const jjAfter = store
      .getState()
      .equipment.filter((e) => e.equipmentId.includes('jump-jet'));
    expect(jjAfter.length).toBe(3);
  });
});
