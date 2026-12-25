/**
 * Tab Registry — canonical per-type tab sets
 *
 * This file is the SINGLE SOURCE OF TRUTH for which tabs appear in each unit
 * type's customizer.  Every construction proposal that wires real content into
 * a tab should update the component reference here; placeholder components
 * contain a "coming soon" stub.
 *
 * Visibility predicates (visibleWhen) implement the conditional-tab rules from
 * the spec:
 *   - Aerospace Bombs tab: hidden for conventional fighters
 *   - Infantry Field Guns tab: hidden for Jump / Mechanized motive types
 *
 * Tab sharing:
 *   - Fluff IS genuinely shared — `FluffTab` is store-decoupled, so one
 *     implementation works for every unit type.
 *   - Overview and Preview are NOT a single shared mech implementation. The
 *     mech `OverviewTab` / `PreviewTab` hard-call `useUnitStore` and would
 *     crash inside a non-mech customizer. Each tab set therefore registers a
 *     per-type DISPATCHER (`OverviewTabForType` / `PreviewTabForType`) bound to
 *     that set's unit type; the dispatcher switches on `UnitType` and renders
 *     the mech component for mechs and the per-type component for everything
 *     else.
 */

import React from 'react';

// Aerospace tabs
import { AerospaceArmorTab } from '@/components/customizer/aerospace/AerospaceArmorTab';
import { AerospaceBombTab } from '@/components/customizer/aerospace/AerospaceBombTab';
import { AerospaceEquipmentTab } from '@/components/customizer/aerospace/AerospaceEquipmentTab';
import { AerospaceStructureTab } from '@/components/customizer/aerospace/AerospaceStructureTab';
import { AerospaceVelocityTab } from '@/components/customizer/aerospace/AerospaceVelocityTab';
// BattleArmor tabs
import { BattleArmorAPWeaponsTab } from '@/components/customizer/battlearmor/BattleArmorAPWeaponsTab';
import { BattleArmorJumpUMUTab } from '@/components/customizer/battlearmor/BattleArmorJumpUMUTab';
import { BattleArmorManipulatorsTab } from '@/components/customizer/battlearmor/BattleArmorManipulatorsTab';
import { BattleArmorModularWeaponsTab } from '@/components/customizer/battlearmor/BattleArmorModularWeaponsTab';
import { BattleArmorSquadTab } from '@/components/customizer/battlearmor/BattleArmorSquadTab';
import { BattleArmorStructureTab } from '@/components/customizer/battlearmor/BattleArmorStructureTab';
// Infantry tabs
import { InfantryFieldGunsTab } from '@/components/customizer/infantry/InfantryFieldGunsTab';
import { InfantryPlatoonTab } from '@/components/customizer/infantry/InfantryPlatoonTab';
import { InfantryPrimaryWeaponTab } from '@/components/customizer/infantry/InfantryPrimaryWeaponTab';
import { InfantrySecondaryWeaponsTab } from '@/components/customizer/infantry/InfantrySecondaryWeaponsTab';
import { InfantrySpecializationTab } from '@/components/customizer/infantry/InfantrySpecializationTab';
// ProtoMech tabs
import { ProtoMechArmorTab } from '@/components/customizer/protomech/ProtoMechArmorTab';
import { ProtoMechEquipmentTab } from '@/components/customizer/protomech/ProtoMechEquipmentTab';
import { ProtoMechMainGunTab } from '@/components/customizer/protomech/ProtoMechMainGunTab';
import { ProtoMechStructureTab } from '@/components/customizer/protomech/ProtoMechStructureTab';
// Mech-specific tabs (used by mech registry)
import { ArmorTab } from '@/components/customizer/tabs/ArmorTab';
import { CriticalSlotsTab } from '@/components/customizer/tabs/CriticalSlotsTab';
import { EquipmentTab } from '@/components/customizer/tabs/EquipmentTab';
// Shared Fluff tab + per-type Overview / Preview dispatchers
import { FluffTab } from '@/components/customizer/tabs/FluffTab';
import { OverviewTabForType } from '@/components/customizer/tabs/OverviewTabForType';
import { PreviewTabForType } from '@/components/customizer/tabs/PreviewTabForType';
import { StructureTab } from '@/components/customizer/tabs/StructureTab';
// Vehicle tabs
import { VehicleArmorTab } from '@/components/customizer/vehicle/VehicleArmorTab';
import { VehicleEquipmentTab } from '@/components/customizer/vehicle/VehicleEquipmentTab';
import { VehicleStructureTab } from '@/components/customizer/vehicle/VehicleStructureTab';
import { VehicleTurretTab } from '@/components/customizer/vehicle/VehicleTurretTab';
import { AppIcon } from '@/components/ui/AppIcon';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { InfantryMotive } from '@/types/unit/InfantryInterfaces';
import { AerospaceState } from '@/unit-editor/aerospaceState';
import { InfantryState } from '@/unit-editor/infantryState';

import { TabSpec } from './TabSpec';

// =============================================================================
// Inline SVG icon helpers
// =============================================================================
// These small SVGs follow the same pattern as the icons in CustomizerTabs.tsx.
// Using inline JSX keeps the registry self-contained with zero extra icon deps.

// =============================================================================
// Per-type Overview / Preview specs and the genuinely-shared Fluff spec
// =============================================================================
//
// Fluff is the ONLY genuinely shared tab — `FluffTab` is store-decoupled.
//
// Overview and Preview are dispatched per unit type. The registry renders a
// tab component with only a `readOnly` prop, so each tab set binds its unit
// type at registry-build time via the factory helpers below: the produced
// `TabSpec.component` is a thin wrapper that forwards `readOnly` to the
// dispatcher with the bound `unitType`. The dispatcher then renders the mech
// component for mech types and the per-type component for everything else.

/**
 * Build an Overview `TabSpec` bound to a unit type. The component wrapper
 * renders `OverviewTabForType` so the mech branch keeps the mech Overview
 * editor and non-mech branches render the graceful placeholder.
 */
function overviewSpecFor(unitType: UnitType): TabSpec {
  return {
    id: 'overview',
    label: 'Overview',
    icon: <AppIcon name="chart" size="inline" />,
    component: ({ readOnly, className }) => (
      <OverviewTabForType
        unitType={unitType}
        readOnly={readOnly}
        className={className}
      />
    ),
  };
}

/**
 * Build a Preview `TabSpec` bound to a unit type. The component wrapper
 * renders `PreviewTabForType` so the mech branch keeps the mech Preview tab
 * and non-mech branches render their per-type preview component.
 */
function previewSpecFor(unitType: UnitType): TabSpec {
  return {
    id: 'preview',
    label: 'Preview',
    icon: <AppIcon name="eye" size="inline" />,
    component: ({ readOnly, className }) => (
      <PreviewTabForType
        unitType={unitType}
        _readOnly={readOnly}
        className={className}
      />
    ),
  };
}

/** Fluff tab — genuinely shared (store-decoupled), always visible. */
const SHARED_FLUFF: TabSpec = {
  id: 'fluff',
  label: 'Fluff',
  icon: <AppIcon name="document" size="inline" />,
  component: FluffTab,
};

// =============================================================================
// Mech tab registry (reference — canonical tab set unchanged)
// =============================================================================

/**
 * Canonical BattleMech tab set.
 *
 * Overview / Structure / Armor / Equipment / Critical Slots / Preview / Fluff
 *
 * These are the existing mech tabs, now expressed as a typed TabSpec[].
 * UnitEditorWithRouting uses DEFAULT_CUSTOMIZER_TABS directly (the old array)
 * for backward compatibility; this registry lets future tooling enumerate tabs.
 */
export const MECH_TABS: TabSpec[] = [
  overviewSpecFor(UnitType.BATTLEMECH),
  {
    id: 'structure',
    label: 'Structure',
    icon: <AppIcon name="structure" size="inline" />,
    component: StructureTab,
  },
  {
    id: 'armor',
    label: 'Armor',
    icon: <AppIcon name="shield" size="inline" />,
    component: ArmorTab,
  },
  {
    id: 'equipment',
    label: 'Equipment',
    icon: <AppIcon name="equipment" size="inline" />,
    component: EquipmentTab,
  },
  {
    id: 'criticals',
    label: 'Critical Slots',
    ariaLabel: 'Critical Slots',
    icon: <AppIcon name="criticals" size="inline" />,
    component: CriticalSlotsTab,
  },
  previewSpecFor(UnitType.BATTLEMECH),
  SHARED_FLUFF,
];

// =============================================================================
// Vehicle tab registry
// =============================================================================

/**
 * Canonical Vehicle / VTOL tab set.
 *
 * Overview / Structure / Armor / Turret / Equipment / Preview / Fluff
 */
export const VEHICLE_TABS: TabSpec[] = [
  overviewSpecFor(UnitType.VEHICLE),
  {
    id: 'structure',
    label: 'Structure',
    icon: <AppIcon name="structure" size="inline" />,
    component: VehicleStructureTab,
  },
  {
    id: 'armor',
    label: 'Armor',
    icon: <AppIcon name="shield" size="inline" />,
    component: VehicleArmorTab,
  },
  {
    id: 'turret',
    label: 'Turret',
    icon: <AppIcon name="turret" size="inline" />,
    component: VehicleTurretTab,
  },
  {
    id: 'equipment',
    label: 'Equipment',
    icon: <AppIcon name="equipment" size="inline" />,
    component: VehicleEquipmentTab,
  },
  previewSpecFor(UnitType.VEHICLE),
  SHARED_FLUFF,
];

// =============================================================================
// Aerospace tab registry
// =============================================================================

/** Shape of the state snapshot passed to aerospace visibleWhen predicates */
type AerospaceVisibilityState = Pick<AerospaceState, 'unitType'>;

/**
 * Canonical Aerospace Fighter tab set.
 *
 * Overview / Structure / Armor / Equipment / Velocity / Bombs / Preview / Fluff
 *
 * Bombs tab is hidden for conventional fighters (visibleWhen predicate).
 */
export const AEROSPACE_TABS: TabSpec<AerospaceVisibilityState>[] = [
  overviewSpecFor(UnitType.AEROSPACE),
  {
    id: 'structure',
    label: 'Structure',
    icon: <AppIcon name="structure" size="inline" />,
    component: AerospaceStructureTab,
  },
  {
    id: 'armor',
    label: 'Armor',
    icon: <AppIcon name="shield" size="inline" />,
    component: AerospaceArmorTab,
  },
  {
    id: 'equipment',
    label: 'Equipment',
    icon: <AppIcon name="equipment" size="inline" />,
    component: AerospaceEquipmentTab,
  },
  {
    id: 'velocity',
    label: 'Velocity',
    icon: <AppIcon name="movement" size="inline" />,
    component: AerospaceVelocityTab,
  },
  {
    id: 'bombs',
    label: 'Bombs',
    icon: <AppIcon name="bomb" size="inline" />,
    component: AerospaceBombTab,
    // Conventional fighters cannot carry external ordnance
    visibleWhen: (s) => s.unitType !== UnitType.CONVENTIONAL_FIGHTER,
  },
  previewSpecFor(UnitType.AEROSPACE),
  SHARED_FLUFF,
];

// =============================================================================
// BattleArmor tab registry
// =============================================================================

/**
 * Canonical BattleArmor tab set.
 *
 * Overview / Chassis / Squad / Manipulators / Modular Weapons / AP Weapons /
 * Jump/UMU / Preview / Fluff
 */
export const BATTLE_ARMOR_TABS: TabSpec[] = [
  overviewSpecFor(UnitType.BATTLE_ARMOR),
  {
    id: 'chassis',
    label: 'Chassis',
    icon: <AppIcon name="structure" size="inline" />,
    component: BattleArmorStructureTab,
  },
  {
    id: 'squad',
    label: 'Squad',
    icon: <AppIcon name="force" size="inline" />,
    component: BattleArmorSquadTab,
  },
  {
    id: 'manipulators',
    label: 'Manipulators',
    icon: <AppIcon name="hand" size="inline" />,
    component: BattleArmorManipulatorsTab,
  },
  {
    id: 'modularWeapons',
    label: 'Modular Weapons',
    icon: <AppIcon name="weapon" size="inline" />,
    component: BattleArmorModularWeaponsTab,
  },
  {
    id: 'apWeapons',
    label: 'AP Weapons',
    icon: <AppIcon name="weapon" size="inline" />,
    component: BattleArmorAPWeaponsTab,
  },
  {
    id: 'jumpUMU',
    label: 'Jump/UMU',
    icon: <AppIcon name="jump" size="inline" />,
    component: BattleArmorJumpUMUTab,
  },
  previewSpecFor(UnitType.BATTLE_ARMOR),
  SHARED_FLUFF,
];

// =============================================================================
// Infantry tab registry
// =============================================================================

/** Shape of the state snapshot passed to infantry visibleWhen predicates */
type InfantryVisibilityState = Pick<InfantryState, 'infantryMotive'>;

/**
 * Canonical Infantry tab set.
 *
 * Overview / Platoon / Primary Weapon / Secondary Weapons / Field Guns /
 * Specialization / Preview / Fluff
 *
 * Field Guns tab hidden for Jump and Mechanized motive types.
 */
export const INFANTRY_TABS: TabSpec<InfantryVisibilityState>[] = [
  overviewSpecFor(UnitType.INFANTRY),
  {
    id: 'platoon',
    label: 'Platoon',
    icon: <AppIcon name="force" size="inline" />,
    component: InfantryPlatoonTab,
  },
  {
    id: 'primaryWeapon',
    label: 'Primary Weapon',
    icon: <AppIcon name="weapon" size="inline" />,
    component: InfantryPrimaryWeaponTab,
  },
  {
    id: 'secondaryWeapons',
    label: 'Secondary Weapons',
    icon: <AppIcon name="weapon" size="inline" />,
    component: InfantrySecondaryWeaponsTab,
  },
  {
    id: 'fieldGuns',
    label: 'Field Guns',
    icon: <AppIcon name="cannon" size="inline" />,
    component: InfantryFieldGunsTab,
    // Only Foot and Motorized platoons can deploy field guns
    visibleWhen: (s) =>
      s.infantryMotive === InfantryMotive.FOOT ||
      s.infantryMotive === InfantryMotive.MOTORIZED,
  },
  {
    id: 'specialization',
    label: 'Specialization',
    icon: <AppIcon name="award" size="inline" />,
    component: InfantrySpecializationTab,
  },
  previewSpecFor(UnitType.INFANTRY),
  SHARED_FLUFF,
];

// =============================================================================
// ProtoMech tab registry
// =============================================================================

/**
 * Canonical ProtoMech tab set.
 *
 * Overview / Structure / Armor / Main Gun / Equipment / Preview / Fluff
 *
 * There is no Glider tab: MegaMekLab 62bf193 PMMainUI has none, and glider is the
 * motive choice in PMChassisView, which the Structure tab's chassis radio mirrors.
 */
export const PROTOMECH_TABS: TabSpec[] = [
  overviewSpecFor(UnitType.PROTOMECH),
  {
    id: 'structure',
    label: 'Structure',
    icon: <AppIcon name="structure" size="inline" />,
    component: ProtoMechStructureTab,
  },
  {
    id: 'armor',
    label: 'Armor',
    icon: <AppIcon name="shield" size="inline" />,
    component: ProtoMechArmorTab,
  },
  {
    id: 'mainGun',
    label: 'Main Gun',
    icon: <AppIcon name="cannon" size="inline" />,
    component: ProtoMechMainGunTab,
  },
  {
    id: 'equipment',
    label: 'Equipment',
    icon: <AppIcon name="equipment" size="inline" />,
    component: ProtoMechEquipmentTab,
  },
  previewSpecFor(UnitType.PROTOMECH),
  SHARED_FLUFF,
];

const TAB_SPECS_BY_UNIT_TYPE = new Map<UnitType, TabSpec<unknown>[]>([
  [UnitType.VEHICLE, VEHICLE_TABS as TabSpec<unknown>[]],
  [UnitType.VTOL, VEHICLE_TABS as TabSpec<unknown>[]],
  [UnitType.AEROSPACE, AEROSPACE_TABS as TabSpec<unknown>[]],
  [UnitType.CONVENTIONAL_FIGHTER, AEROSPACE_TABS as TabSpec<unknown>[]],
  [UnitType.BATTLE_ARMOR, BATTLE_ARMOR_TABS as TabSpec<unknown>[]],
  [UnitType.INFANTRY, INFANTRY_TABS as TabSpec<unknown>[]],
  [UnitType.PROTOMECH, PROTOMECH_TABS as TabSpec<unknown>[]],
]);

// =============================================================================
// Lookup helper
// =============================================================================

/**
 * Return the canonical tab spec array for a given unit type.
 *
 * Returns MECH_TABS for unrecognised types so callers always get a valid array.
 *
 * Note: the return type is `TabSpec<unknown>[]` because each per-type array has
 * a different TState.  Callers that need typed predicates should import the
 * specific constant (e.g. AEROSPACE_TABS) directly.
 */
export function getTabSpecsForUnitType(unitType: UnitType): TabSpec<unknown>[] {
  return TAB_SPECS_BY_UNIT_TYPE.get(unitType) ?? MECH_TABS;
}
