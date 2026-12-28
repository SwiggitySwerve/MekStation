import type { AerospaceArcLabel } from '@/types/construction/aerospaceArcLabels';
import type { AerospaceMotionType } from '@/types/unit/BaseUnitInterfaces';
import type { IInfantryMP } from '@/types/unit/InfantryInterfaces';
import type { IBattleArmorCapabilities } from '@/types/unit/PersonnelInterfaces';

import type {
  IMechRecordSheetData,
  IRecordSheetEquipment,
  IRecordSheetHeader,
  IRecordSheetHeatSinks,
  IRecordSheetPilot,
  IRecordSheetSPAEntry,
} from './RecordSheetTypes';
import type {
  RecordSheetVehicleArmorLocation,
  RecordSheetVehicleMotionType,
  RecordSheetVehicleTurretConfig,
} from './RecordSheetVehicleTypes';

/**
 * Crew member on a vehicle (driver, gunner, commander).
 */
export interface IVehicleCrewMember {
  readonly role: 'driver' | 'gunner' | 'commander';
  readonly name?: string;
  readonly gunnery: number;
  readonly piloting: number;
  readonly specialAbilities?: readonly IRecordSheetSPAEntry[];
}

/**
 * Armor for a single vehicle location.
 */
export interface IVehicleLocationArmor {
  readonly location: RecordSheetVehicleArmorLocation;
  readonly current: number;
  /**
   * Printed only when a caller supplies a real per-location cap. Vehicles have
   * none: MegaMek and MML cap only the unit total (plus the VTOL rotor), so the
   * customizer builder leaves this absent rather than echoing `current`.
   */
  readonly maximum?: number;
  /** BAR (Barrier Armor Rating) for support vehicles — omitted for standard tanks. */
  readonly bar?: number;
}

/**
 * Vehicle record sheet data.
 *
 * Covers tracked, wheeled, hover, VTOL, and WiGE combat/support vehicles.
 */
export interface IVehicleRecordSheetData {
  readonly unitType: 'vehicle';
  readonly header: IRecordSheetHeader;
  /** Motion type governs movement rules and record-sheet layout variant. */
  readonly motionType: RecordSheetVehicleMotionType;
  /** Owner-supplied chassis class; legacy payloads default to standard. */
  readonly isSuperheavy?: boolean;
  /** Owner-supplied support-vehicle classification; never inferred from tonnage or BAR. */
  readonly isSupportVehicle?: boolean;
  /** Turret layout determines whether weapons render in turret or hull groups. */
  readonly turretConfig: RecordSheetVehicleTurretConfig;
  readonly cruiseMP: number;
  readonly flankMP: number;
  readonly jumpMP?: number;
  readonly armorType: string;
  readonly armorLocations: readonly IVehicleLocationArmor[];
  readonly crew: readonly IVehicleCrewMember[];
  /** Equipment keyed by location string for turret / hull split. */
  readonly equipment: readonly IRecordSheetEquipment[];
  /** BAR rating for the vehicle as a whole — present for support vehicles. */
  readonly barRating?: number;
  readonly pilot?: IRecordSheetPilot;
  readonly specialAbilities?: readonly IRecordSheetSPAEntry[];
}

/**
 * Armor arc labels. Fighters print wings; small craft print sides, per
 * SmallCraft.java LOCATION_NAMES. Derived from the shared label owner, so the
 * strings live in one place.
 */
export type RecordSheetAerospaceArc = `${AerospaceArcLabel}`;

export interface IAerospaceArcArmor {
  readonly arc: RecordSheetAerospaceArc;
  readonly current: number;
  /**
   * Printed only when a caller supplies a real per-arc cap. Aerospace has none
   * (MML UnitUtil.getMaxArmor returns null), so the builder leaves it absent.
   */
  readonly maximum?: number;
}

/**
 * Aerospace record sheet data (aerospace fighters and conventional fighters).
 */
export interface IAerospaceRecordSheetData {
  readonly unitType: 'aerospace';
  readonly header: IRecordSheetHeader;
  /**
   * True for conventional fighters, false (or omitted) for aerospace
   * fighters. Mirrors MegaMekLab `PrintAero` branching on
   * `aero instanceof ConvFighter` — drives canonical-template
   * selection (`fighter_conventional` vs `fighter_aerospace`).
   */
  readonly isConventional?: boolean;
  /** Owner-supplied Fixed-Wing Support classification; never inferred from tonnage or BAR. */
  readonly isFixedWingSupport?: boolean;
  /** Present only for small craft; selects the pinned hull-specific sheet. */
  readonly smallCraftMotionType?: AerospaceMotionType;
  /** Structural Integrity — the aerospace equivalent of internal structure. */
  readonly structuralIntegrity: number;
  readonly fuelPoints: number;
  /** Safe Thrust (2/3 of max thrust, rounded up). */
  readonly safeThrust: number;
  /** Maximum Thrust (full engine output). */
  readonly maxThrust: number;
  readonly heatSinks: IRecordSheetHeatSinks;
  readonly armorType: string;
  /** BAR rating of a fixed-wing support craft with BAR armor (MML prints "BAR: n"). */
  readonly barRating?: number;
  readonly armorArcs: readonly IAerospaceArcArmor[];
  readonly equipment: readonly IRecordSheetEquipment[];
  /** Number of bomb bay slots (0 when no bomb bay). */
  readonly bombBaySlots: number;
  readonly pilot?: IRecordSheetPilot;
  readonly specialAbilities?: readonly IRecordSheetSPAEntry[];
}

/**
 * Per-trooper data within a BattleArmor point.
 */
export interface IBattleArmorTrooper {
  /** 1-based trooper index within the point. */
  readonly index: number;
  readonly armorPips: number;
  readonly maximumArmorPips: number;
  /** Currently-selected modular weapon, if any. */
  readonly modularWeapon?: string;
  /** Anti-personnel weapon mounted on this suit. */
  readonly apWeapon?: string;
  readonly gunnery: number;
  /** Anti-mech skill (replaces piloting for BA). */
  readonly antiMech: number;
  readonly specialAbilities?: readonly IRecordSheetSPAEntry[];
}

/**
 * BattleArmor record sheet data.
 */
export interface IBattleArmorRecordSheetData {
  readonly unitType: 'battlearmor';
  readonly header: IRecordSheetHeader;
  readonly squadSize: number;
  readonly troopers: readonly IBattleArmorTrooper[];
  /** Absent on legacy sheets. Missing facts must not imply a positive check. */
  readonly armorType?: string;
  readonly capabilities?: IBattleArmorCapabilities;
  /** Legacy squad sheets omit the mounted inventory. */
  readonly equipment?: readonly IRecordSheetEquipment[];
  /** Manipulator types (left, right). */
  readonly manipulators: { readonly left: string; readonly right: string };
  /** Movement mode and points. */
  readonly jumpMP: number;
  readonly walkMP: number;
  readonly umuMP: number;
  readonly vtolMP: number;
  /**
   * The squad's movement mode, which picks the second movement line
   * (MML `PrintBattleArmor.writeTextFields`): jump prints "Jump MP:", VTOL
   * prints "VTOL MP:" with the jump MP, UMU prints "UW MP:", and ground modes
   * print none. Absent on legacy payloads, which fall back to the first
   * non-zero of jump, VTOL, UMU.
   */
  readonly movementMode?: 'ground' | 'jump' | 'vtol' | 'umu';
  readonly specialAbilities?: readonly IRecordSheetSPAEntry[];
}

/**
 * Field gun entry for infantry platoons (1 gun per 7 troopers).
 *
 * Named `IInfantryFieldGunSheet` to avoid collision with the construction-
 * domain `IInfantryFieldGun` in `packages/engine/src/types/unit/PersonnelInterfaces.ts`.
 */
export interface IInfantryFieldGunSheet {
  readonly name: string;
  readonly count: number;
  readonly damage: number | string;
  /** Ranges the source does not carry stay absent; never substitute 0. */
  readonly minimumRange?: number;
  readonly shortRange?: number;
  readonly mediumRange?: number;
  readonly longRange?: number;
  /** Rounds the platoon carries for this kind of gun. */
  readonly ammoRounds?: number;
  /** Troopers who work one gun. */
  readonly crew?: number;
}

export type InfantryRecordSheetMotiveType =
  | 'Foot'
  | 'Motorized'
  | 'Jump'
  | 'Mechanized'
  | 'Beast';

export interface IInfantryPlatoonCompositionSheet {
  readonly squads: number;
  readonly troopersPerSquad: number;
}

export interface IInfantryWeaponSheet {
  readonly name: string;
  readonly damage: number | string;
  /**
   * Canonical damage per trooper for this weapon, from
   * `resolveInfantryWeapon` (`InfantryWeapon.getInfantryDamage()`). A
   * non-negative number consumed by the infantry record sheet's
   * damage-per-trooper formula (MegaMek `Infantry.getDamagePerTrooper()`).
   * Distinct from the display `damage` field, which is a `1/divisor`
   * string. Absent, like the ranges, only for an `unresolved` weapon.
   */
  readonly infantryDamage?: number;
  readonly minimumRange?: number;
  readonly shortRange?: number;
  readonly mediumRange?: number;
  readonly longRange?: number;
  /**
   * The `UnresolvedInfantryWeaponError` message for a reference the resolver
   * could not resolve. The sheet names the weapon and prints no number for it.
   */
  readonly unresolved?: string;
  readonly ammoType?: string;
  readonly heat?: number;
  readonly special?: readonly string[];
}

export interface IInfantrySecondaryWeaponSheet extends IInfantryWeaponSheet {
  readonly perTrooperRatio: number;
  readonly count?: number;
}

/** Effective declaration and current editor values. A missing UMU count stays unknown. */
export interface IInfantrySheetMovement extends IInfantryMP {
  readonly declaration: string;
  readonly umuMP?: number;
}

/** Infantry record sheet data. */
export interface IInfantryRecordSheetData {
  readonly unitType: 'infantry';
  readonly header: IRecordSheetHeader;
  readonly platoonSize: number;
  readonly platoonComposition: IInfantryPlatoonCompositionSheet;
  readonly motiveType: InfantryRecordSheetMotiveType;
  readonly movement?: IInfantrySheetMovement;
  readonly armorKit: string;
  readonly primaryWeapon: IInfantryWeaponSheet;
  /** Secondary weapons with anti-personnel ratio. */
  readonly secondaryWeapons: readonly IInfantrySecondaryWeaponSheet[];
  /** Crew-served weapons, one entry per kind of gun; empty without any. */
  readonly fieldGuns: readonly IInfantryFieldGunSheet[];
  /** Specialization badge (anti-mech, marine, scuba, mountain, XCT). */
  readonly specialization?: string;
  readonly antiMechTraining: boolean;
  readonly gunnery: number;
  readonly antiMech: number;
  readonly specialAbilities?: readonly IRecordSheetSPAEntry[];
}

/**
 * Per-proto data within a ProtoMech point.
 */
export interface IProtoMechUnit {
  /** 1-based index within the point (1–5). */
  readonly index: number;
  readonly armorByLocation: Record<
    'Head' | 'Torso' | 'Left Arm' | 'Right Arm' | 'Legs' | 'Main Gun',
    { readonly current: number; readonly maximum: number }
  >;
}

/**
 * ProtoMech record sheet data.
 */
export interface IProtoMechRecordSheetData {
  readonly unitType: 'protomech';
  readonly header: IRecordSheetHeader;
  /** Point composition (1–5 ProtoMechs per point). */
  readonly pointSize: number;
  readonly protos: readonly IProtoMechUnit[];
  /** Main gun designation (name), if equipped. */
  readonly mainGun?: string;
  /** Mount presence, including an empty mount. Omitted legacy data uses the name. */
  readonly hasMainGun?: boolean;
  readonly mainGunAmmo?: number;
  readonly hasUMU: boolean;
  readonly isGlider: boolean;
  /**
   * True for quad ProtoMechs (no arm locations). Mirrors MegaMekLab
   * `PrintProtoMek` branching on `proto.isQuad()` — drives
   * canonical-template selection (`protomek_quad`). Defaults false.
   */
  readonly isQuad?: boolean;
  readonly walkMP: number;
  /** Base and enhanced movement. Older sheet payloads only carry walk/jump. */
  readonly runMP?: number;
  readonly boostedRunMP?: number;
  readonly umuMP?: number;
  readonly jumpMP: number;
  readonly equipment: readonly IRecordSheetEquipment[];
  readonly pilot?: IRecordSheetPilot;
  readonly specialAbilities?: readonly IRecordSheetSPAEntry[];
}

/**
 * Discriminated union of all supported record sheet data variants.
 *
 * Consumers narrow to the correct variant via `data.unitType`:
 *   if (data.unitType === 'vehicle') { ... IVehicleRecordSheetData ... }
 */
export type IRecordSheetData =
  | IMechRecordSheetData
  | IVehicleRecordSheetData
  | IAerospaceRecordSheetData
  | IBattleArmorRecordSheetData
  | IInfantryRecordSheetData
  | IProtoMechRecordSheetData;

export type INonMechRecordSheetData = Exclude<
  IRecordSheetData,
  IMechRecordSheetData
>;
