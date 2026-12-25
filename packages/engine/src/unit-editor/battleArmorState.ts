import type { IUnitTechBaseIdentity } from '@/types/construction/TechBaseConfiguration';
/**
 * Battle Armor State Interface
 *
 * Defines the complete state for Battle Armor units.
 * Battle Armor are squad-based units with individual troopers.
 */
import type { IUnitContract } from '@/types/contracts';
import type { IEquipmentItem } from '@/types/equipment';
import type {
  ICarriedQuirks,
  ISmallUnitQuirkActions,
} from '@/types/unit/CarriedQuirks';
import type { UnitIdentityActions } from '@/unit-editor/unitStoreIdentityActions';
import type { IBABreakdown } from '@/utils/construction/battlearmor/battleArmorBV';

import { BattleArmorLocation } from '@/types/construction/UnitLocation';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import { BAArmorType } from '@/types/unit/BattleArmorInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  BattleArmorChassisType,
  BattleArmorWeightClass,
  ManipulatorType,
  type IBattleArmorMountedEquipment,
} from '@/types/unit/PersonnelInterfaces';
import { deriveBattleArmorSuitMassFromState } from '@/utils/construction/battlearmor/suitMass';
import { bareMountId } from '@/utils/construction/equipmentBV/sourceLookupAliases';
import { getAmmunitionEntry } from '@/utils/construction/equipmentBVResolver';
import { composeUnitName } from '@/utils/unit/composeUnitName';
import { generateUUID } from '@/utils/uuid';

import type { IUnitSaveMetadata } from './unitSaveState';

// =============================================================================
// Battle Armor Mounted Equipment
// =============================================================================

/**
 * Create mounted equipment instance for Battle Armor
 */
export function createBattleArmorMountedEquipment(
  item: IEquipmentItem,
  instanceId: string,
  location?: BattleArmorLocation,
): IBattleArmorMountedEquipment {
  const resolvedLocation = location ?? BattleArmorLocation.SQUAD;
  const isAmmunition = item.category === EquipmentCategory.AMMUNITION;
  const catalogId = bareMountId(item.id, isAmmunition);
  // A new bin holds the shots of its type (AmmoMounted.java:52, 48fcb2f64);
  // a suit has no weight while a bin does not say how many it holds.
  const shots = isAmmunition
    ? getAmmunitionEntry(catalogId)?.shotsPerTon
    : undefined;
  return {
    id: instanceId,
    sourceRow: null,
    equipmentId: shots ? `${catalogId}:Shots${shots}#` : catalogId,
    name: item.name,
    location: resolvedLocation,
    isAPMount: false,
    isTurretMounted: resolvedLocation === BattleArmorLocation.TURRET,
    isModular: false,
  };
}

// =============================================================================
// Battle Armor State Interface
// =============================================================================

/**
 * Complete state for a single Battle Armor unit (squad)
 */
export interface BattleArmorState
  extends IUnitSaveMetadata, IUnitTechBaseIdentity, ICarriedQuirks {
  /** Original catalog facts not expressible by the editor. */
  librarySource?: IUnitContract;
  // =========================================================================
  // Identity
  // =========================================================================

  /** Unique unit identifier */
  readonly id: string;

  /** Display name (chassis + variant) */
  name: string;

  /** Base chassis name */
  chassis: string;

  /** Model/variant designation */
  model: string;

  /** Master Unit List ID (-1 for custom) */
  mulId: string;

  /** Introduction year */
  year: number;

  /** Rules level */
  rulesLevel: RulesLevel;

  // =========================================================================
  // Classification
  // =========================================================================

  /** Tech base */
  techBase: TechBase;

  /** Unit type (always BATTLE_ARMOR) */
  unitType: UnitType.BATTLE_ARMOR;

  /** Chassis type (Biped or Quad) */
  chassisType: BattleArmorChassisType;

  /** Weight class */
  weightClass: BattleArmorWeightClass;

  /** Weight per trooper in kg */
  weightPerTrooper: number;

  // =========================================================================
  // Squad Configuration
  // =========================================================================

  /** Number of troopers in squad (typically 4-6) */
  squadSize: number;

  /** Motion type */
  motionType: SquadMotionType;

  /** Ground MP */
  groundMP: number;

  /** Jump MP (0 if no jump capability) */
  jumpMP: number;

  /** Has mechanical jump boosters (instead of jump jets) */
  hasMechanicalJumpBoosters: boolean;

  /** UMU MP (underwater maneuvering unit) */
  umuMP: number;

  // =========================================================================
  // Manipulators
  // =========================================================================

  /** Left arm manipulator */
  leftManipulator: ManipulatorType;

  /** Right arm manipulator */
  rightManipulator: ManipulatorType;

  // =========================================================================
  // Armor
  // =========================================================================

  /** Armor type code (legacy numeric; use baArmorType for typed access) */
  armorType: number;

  /** Native armor tech level, independent of a mixed-tech chassis (`BLKFile.java:1950-1989`). */
  sourceArmorTech?: number;

  /** Typed armor type for construction validation */
  baArmorType: BAArmorType;

  /** Armor points per trooper */
  armorPerTrooper: number;

  // =========================================================================
  // Mount Options
  // =========================================================================

  /** Has anti-personnel weapon mount */
  hasAPMount: boolean;

  /** Has modular weapon mount */
  hasModularMount: boolean;

  /** Has turret mount */
  hasTurretMount: boolean;

  /** Turret slot capacity (`<turret>` tag, BLKBattleArmorFile.java:146-156). */
  turretSize?: number;

  /** Whether the turret is modular/configurable (`BLKBattleArmorFile.java:151-154`). */
  hasModularTurret?: boolean;

  /** Native exoskeleton flag (`BLKBattleArmorFile.java:69-71`). */
  isExoskeleton?: boolean;

  /** Native Clan exoskeleton without HarJel flag (`BLKBattleArmorFile.java:73-79`). */
  clanExoWithoutHarJel?: boolean;

  // =========================================================================
  // Special Systems
  // =========================================================================

  /** Has stealth system */
  hasStealthSystem: boolean;

  /** Stealth system type */
  stealthType?: string;

  /** Has mimetic armor */
  hasMimeticArmor: boolean;

  /** Has fire-resistant armor */
  hasFireResistantArmor: boolean;

  // =========================================================================
  // Equipment
  // =========================================================================

  /** Equipment mounted on this BA */
  equipment: IBattleArmorMountedEquipment[];

  // =========================================================================
  // Derived
  // =========================================================================

  /**
   * Latest BV breakdown derived from the construction inputs above.
   *
   * Kept on the store (and therefore on the unit snapshot) so UI and
   * downstream consumers can read BV directly without having to recompute
   * locally. Recomputed reactively whenever any BV input changes via the
   * action middleware in `useBattleArmorStore.ts`.
   *
   * Optional at the type level for back-compat with test fixtures and
   * rehydrated legacy snapshots, but always populated by the store factory
   * (`createBattleArmorStore` seeds it and re-derives on every mutation).
   */
  bvBreakdown?: IBABreakdown;

  // =========================================================================
  // Metadata
  // =========================================================================

  /** Unit has been modified from original */
  isModified: boolean;

  /** Timestamp when unit was created */
  createdAt: number;

  /** Timestamp of last modification */
  lastModifiedAt: number;
}

// =============================================================================
// Battle Armor Store Actions
// =============================================================================

/**
 * Actions available on a Battle Armor store
 */
export interface BattleArmorStoreActions
  extends ISmallUnitQuirkActions, UnitIdentityActions<BattleArmorState> {
  // Classification Actions
  setTechBase: (techBase: TechBase) => void;
  setChassisType: (type: BattleArmorChassisType) => void;
  setWeightClass: (wc: BattleArmorWeightClass) => void;
  setWeightPerTrooper: (weight: number) => void;

  // Squad Actions
  setSquadSize: (size: number) => void;
  setMotionType: (type: SquadMotionType) => void;
  setGroundMP: (mp: number) => void;
  setJumpMP: (mp: number) => void;
  setMechanicalJumpBoosters: (value: boolean) => void;
  setUmuMP: (mp: number) => void;

  // Manipulator Actions
  setLeftManipulator: (type: ManipulatorType) => void;
  setRightManipulator: (type: ManipulatorType) => void;

  // Armor Actions
  setArmorType: (type: number) => void;
  /** Set the typed BA armor type used by construction validation */
  setBaArmorType: (type: BAArmorType) => void;
  setArmorPerTrooper: (points: number) => void;

  // Mount Actions
  setAPMount: (value: boolean) => void;
  setModularMount: (value: boolean) => void;
  setTurretMount: (value: boolean) => void;
  setTurretSize: (size: number) => void;
  setModularTurret: (modular: boolean) => void;

  // Special System Actions
  setStealthSystem: (value: boolean, type?: string) => void;
  setMimeticArmor: (value: boolean) => void;
  setFireResistantArmor: (value: boolean) => void;

  // Equipment Actions
  addEquipment: (
    item: IEquipmentItem,
    location?: BattleArmorLocation,
  ) => string;
  removeEquipment: (instanceId: string) => void;
  updateEquipmentLocation: (
    instanceId: string,
    location: BattleArmorLocation,
  ) => void;
  setEquipmentAPMount: (instanceId: string, isAPMount: boolean) => void;
  setEquipmentTurretMount: (instanceId: string, isTurret: boolean) => void;
  setEquipmentModular: (instanceId: string, isModular: boolean) => void;
  /** Set how many shots an ammunition bin holds. */
  setEquipmentShots: (instanceId: string, shots: number) => void;
  clearAllEquipment: () => void;

  // Metadata Actions
  markModified: (modified?: boolean) => void;
}

/**
 * Complete Battle Armor store type
 */
export type BattleArmorStore = BattleArmorState & BattleArmorStoreActions;

// =============================================================================
// Factory Functions
// =============================================================================

/**
 * Options for creating a new Battle Armor
 */
export interface CreateBattleArmorOptions {
  id?: string;
  name?: string;
  chassis?: string;
  model?: string;
  techBase?: TechBase;
  chassisType?: BattleArmorChassisType;
  weightClass?: BattleArmorWeightClass;
  squadSize?: number;
}

/**
 * Create a default Battle Armor state
 */
export function createDefaultBattleArmorState(
  options: CreateBattleArmorOptions = {},
): BattleArmorState {
  const now = Date.now();
  const id = options.id ?? generateUUID();
  const chassis = options.chassis ?? 'New Battle Armor';
  const model = options.model ?? '';
  const weightClass = options.weightClass ?? BattleArmorWeightClass.MEDIUM;

  const draft: BattleArmorState = {
    // Identity
    id,
    name: composeUnitName(chassis, model),
    chassis,
    model,
    mulId: '-1',
    year: 3050,
    rulesLevel: RulesLevel.STANDARD,

    // Classification
    techBase: options.techBase ?? TechBase.INNER_SPHERE,
    unitType: UnitType.BATTLE_ARMOR,
    chassisType: options.chassisType ?? BattleArmorChassisType.BIPED,
    weightClass,
    weightPerTrooper: Number.NaN,

    // Squad Configuration
    squadSize: options.squadSize ?? 4,
    motionType: SquadMotionType.JUMP,
    groundMP: 1,
    jumpMP: 3,
    hasMechanicalJumpBoosters: false,
    umuMP: 0,

    // Manipulators
    leftManipulator: ManipulatorType.BATTLE,
    rightManipulator: ManipulatorType.BATTLE,

    // Armor
    armorType: 0, // Standard BA armor
    baArmorType: BAArmorType.STANDARD,
    armorPerTrooper: 5,

    // Mount Options
    hasAPMount: false,
    hasModularMount: false,
    hasTurretMount: false,

    // Special Systems
    hasStealthSystem: false,
    stealthType: undefined,
    hasMimeticArmor: false,
    hasFireResistantArmor: false,

    // Equipment
    equipment: [],

    // Derived — placeholder breakdown; the store wraps set() so this is
    // refreshed whenever any BV input changes. Seeded here to keep the
    // initial state typed without ever being `undefined`.
    bvBreakdown: {
      perTrooper: {
        defensive: {
          armorBV: 0,
          defensiveEquipmentBV: 0,
          moveBV: 0,
          jumpBV: 0,
          antiMechBonus: 0,
          total: 0,
        },
        offensive: {
          weaponBV: 0,
          ammoBV: 0,
          manipulatorBV: 0,
          offensiveEquipmentBV: 0,
          total: 0,
        },
        total: 0,
      },
      squadSize: options.squadSize ?? 4,
      squadTotal: 0,
      pilotMultiplier: 1,
      final: 0,
    },

    // Metadata
    isModified: false,
    createdAt: now,
    lastModifiedAt: now,
  };

  return {
    ...draft,
    weightPerTrooper: deriveBattleArmorSuitMassFromState(draft).perSuitMassKg,
  };
}
