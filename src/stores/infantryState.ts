import type { UnitIdentityActions } from '@/stores/unitStoreIdentityActions';
import type { IUnitTechBaseIdentity } from '@/types/construction/TechBaseConfiguration';
/**
 * Infantry State Interface
 *
 * Defines the complete state for Infantry platoon units.
 * Infantry are conventional troops with various weapon and armor configurations.
 *
 * @spec openspec/changes/add-multi-unit-type-support/tasks.md Phase 5.2
 * @spec openspec/changes/add-infantry-construction/specs/infantry-unit-system/spec.md
 */
import type { IUnitContract } from '@/types/contracts';
import type { IInfantryBVBreakdown } from '@/utils/construction/infantry/infantryBV';
import type { IInfantryMountedInstallation } from '@/utils/construction/infantry/infantrySourceMounts';

import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { IInfantryFieldGun } from '@/types/unit/InfantryInterfaces';
import {
  InfantryMotive,
  IPlatoonComposition,
  PLATOON_DEFAULTS,
  MOTIVE_MP,
} from '@/types/unit/InfantryInterfaces';
import {
  InfantryArmorKit,
  InfantrySpecialization,
} from '@/types/unit/PersonnelInterfaces';
import {
  computeInfantryCarryingWeightFromState,
  normalizeInfantryFieldGun,
  squadMotionTypeForMotive,
  type InfantrySourceConstructionResult,
  UnresolvedInfantryWeaponError,
} from '@/utils/construction/infantry';
import { computeInfantryBVFromState } from '@/utils/construction/infantry/infantryBVAdapter';
import { infantryLibraryBVInput } from '@/utils/construction/infantry/libraryMapping';
import { UnresolvedInfantryBVWeaponError } from '@/utils/construction/infantry/weaponTable';
import { composeUnitName } from '@/utils/unit/composeUnitName';
import { generateUnitId as generateUUID } from '@/utils/uuid';

import type { IUnitSaveMetadata } from './unitSaveState';

export type InfantryFieldGunAssignment = IInfantryFieldGun & {
  /** Exact assignment identity matching a mounted installation row. */
  readonly assignmentId?: string;
  /** 0-based source row index, or `null` when explicitly added in the editor. */
  readonly sourceRow?: number | null;
};

// =============================================================================
// Infantry State Interface
// =============================================================================

/**
 * Complete state for a single Infantry platoon
 */
export interface InfantryState
  extends IUnitSaveMetadata, IUnitTechBaseIdentity {
  /** Original catalog facts not expressible by the legacy editor enums. */
  librarySource?: IUnitContract;
  /** Explicit mounted installations (`TROOPERS` and `FIELD_GUNS`) with per-row assignment identities. */
  mountedInstallations?: IInfantryMountedInstallation[];
  /** Exact non-beast BLK motive declaration (`Leg`, `Microcopter`, `Microlite`, `SCUBA`, `Motorized SCUBA`, `Submarine`). */
  motiveDeclaration?: string;
  /** Exact MegaMek specialization bitmask (`0..8191`, `ConvInfantry.java:106-125`). */
  specializationMask?: number;
  /** Exact MegaMek `F_ARMOR_KIT` name when a named kit is worn (`BLKInfantryFile.java:183-191,243-246`). */
  armorKitName?: string;
  /** Custom armor damage divisor (`BLKInfantryFile.java:197-203`, `ConvInfantry.java:1309`). */
  customArmorDamageDivisor?: number;
  /** Custom armor display name (`BLKInfantryFile.java:193-195`). */
  customArmorName?: string;
  /** Explicit MegaMek armor flags (`encumberingarmor`, `spacesuit`, `dest`, `sneakcamo`, `sneakir`, `sneakecm`). */
  armorFlags?: readonly string[];
  /** Prosthetic enhancement slot assignments (`BLKInfantryFile.java:277-339`). */
  prostheticEnhancements?: Readonly<Record<string, string>>;
  /** Prosthetic enhancement slot counts (`BLKInfantryFile.java:285-320`). */
  prostheticEnhancementCounts?: Readonly<Record<string, number>>;
  /** One-shot disposable trooper weapon (`BLKInfantryFile.java:357-375`). */
  disposableWeapon?: string;
  /** Pre-battle SRM munition declaration (`BLKInfantryFile.java:383-388`). */
  srmMunition?: string;
  /** True when the user explicitly overrode MP via `setGroundMP`/`setJumpMP`. */
  manualMPOverride?: boolean;
  umuMP?: number;
  // =========================================================================
  // Identity
  // =========================================================================

  /** Unique unit identifier */
  readonly id: string;

  /** Display name */
  name: string;

  /** Base designation */
  chassis: string;

  /** Variant designation */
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

  /** Unit type (always INFANTRY) */
  unitType: UnitType.INFANTRY;

  // =========================================================================
  // Platoon Configuration
  // =========================================================================

  /** Squad size (soldiers per squad) */
  squadSize: number;

  /** Number of squads in platoon */
  numberOfSquads: number;

  /** Motion type (legacy SquadMotionType for UI compat) */
  motionType: SquadMotionType;

  /**
   * Infantry motive type — construction-layer granular classification.
   * Drives default composition, MP derivation, and VAL-INF-* rules.
   */
  infantryMotive: InfantryMotive;

  /** Native beast mount spec (`Beast:*`, BLKInfantryFile.java:98-99). */
  beastMount?: string;

  /**
   * Platoon composition: squads × troopersPerSquad.
   * Defaults are derived from infantryMotive via PLATOON_DEFAULTS.
   */
  platoonComposition: IPlatoonComposition;

  /** Ground MP */
  groundMP: number;

  /** Jump MP (0 if no jump capability) */
  jumpMP: number;

  // =========================================================================
  // Weapons
  // =========================================================================

  /** Primary weapon type name */
  primaryWeapon: string;

  /** Primary weapon equipment ID */
  primaryWeaponId?: string;

  /** Secondary weapon (if any) */
  secondaryWeapon?: string;

  /** Secondary weapon equipment ID */
  secondaryWeaponId?: string;

  /** Number of secondary weapons in squad */
  secondaryWeaponCount: number;

  // =========================================================================
  // Protection
  // =========================================================================

  /** Armor kit type */
  armorKit: InfantryArmorKit;

  /** Damage divisor (typically 1 for unarmored, higher for armored) */
  damageDivisor: number;

  // =========================================================================
  // Specialization
  // =========================================================================

  /** Specialization type */
  specialization: InfantrySpecialization;

  /** Has anti-mech training */
  hasAntiMechTraining: boolean;

  /** Is augmented (cybernetics) */
  isAugmented: boolean;

  /** Augmentation type */
  augmentationType?: string;

  // =========================================================================
  // Field Guns
  // =========================================================================

  /** Field guns (if any) */
  fieldGuns: InfantryFieldGunAssignment[];

  // =========================================================================
  // Computed Battle Value
  // =========================================================================

  /**
   * Computed BV breakdown — recomputed reactively by the store on every action
   * that changes a BV input (motive, composition, weapons, armor kit, field
   * guns, anti-mech training).
   *
   * May be `undefined` during initial state creation before the first
   * reactive recomputation runs. Consumers (e.g., `InfantryStatusBar`) should
   * handle the undefined case gracefully.
   *
   * @spec openspec/changes/add-infantry-battle-value/specs/infantry-unit-system/spec.md
   */
  bvBreakdown?: IInfantryBVBreakdown;

  /** Why `bvBreakdown` is absent, e.g. the weapon BV could not price. */
  bvUnavailableReason?: string;

  /** The weapon field whose selection BV cannot price, when one is known. */
  bvUnavailableWeapon?: IInfantryBVUnavailableWeapon;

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
// Infantry Store Actions
// =============================================================================

/**
 * Actions available on an Infantry store
 */
export interface InfantryStoreActions extends UnitIdentityActions<InfantryState> {
  // Classification Actions
  setTechBase: (techBase: TechBase) => void;

  // Platoon Actions
  setSquadSize: (size: number) => void;
  setNumberOfSquads: (count: number) => void;
  setMotionType: (type: SquadMotionType) => void;
  setBeastMount: (beastMount: string | undefined) => void;
  setGroundMP: (mp: number) => void;
  setJumpMP: (mp: number) => void;

  // Weapon Actions
  setPrimaryWeapon: (weapon: string, equipmentId?: string) => void;
  setSecondaryWeapon: (
    weapon: string | undefined,
    equipmentId?: string,
  ) => void;
  setSecondaryWeaponCount: (count: number) => void;

  // Protection Actions
  setArmorKit: (kit: InfantryArmorKit) => void;
  setDamageDivisor: (divisor: number) => void;

  // Specialization Actions
  setSpecialization: (spec: InfantrySpecialization) => void;
  setAntiMechTraining: (value: boolean) => void;
  setAugmented: (value: boolean, type?: string) => void;

  // Infantry Motive / Composition Actions
  /**
   * Change the platoon motive type.
   * Re-derives platoonComposition from TechManual defaults and re-sets
   * groundMP / jumpMP from MOTIVE_MP — all in a single atomic update.
   */
  setInfantryMotive: (motive: InfantryMotive) => void;
  /**
   * Override the platoon composition (squads × troopersPerSquad).
   * Does not change the motive type or MP values.
   */
  setPlatoonComposition: (comp: IPlatoonComposition) => void;
  /**
   * Update ammo rounds for a field gun at the given index.
   * No-op if idx is out of range.
   */
  setFieldGunAmmo: (idx: number, rounds: number) => void;

  // Field Gun Actions
  addFieldGun: (gun: IInfantryFieldGun) => void;
  removeFieldGun: (equipmentId: string) => void;
  removeFieldGunAssignment: (assignmentId: string) => void;
  removeMountedInstallation: (id: string) => void;
  clearFieldGuns: () => void;

  // Metadata Actions
  markModified: (modified?: boolean) => void;
}

/**
 * Complete Infantry store type
 */
export type InfantryStore = InfantryState & InfantryStoreActions;

// =============================================================================
// Factory Functions
// =============================================================================

/**
 * Options for creating new Infantry
 */
export interface CreateInfantryOptions {
  id?: string;
  name?: string;
  chassis?: string;
  model?: string;
  techBase?: TechBase;
  motionType?: SquadMotionType;
  infantryMotive?: InfantryMotive;
  platoonComposition?: IPlatoonComposition;
  squadSize?: number;
  numberOfSquads?: number;
}

/**
 * Create a default Infantry state
 */
export function createDefaultInfantryState(
  options: CreateInfantryOptions = {},
): InfantryState {
  const now = Date.now();
  const id = options.id ?? generateUUID();
  const chassis = options.chassis ?? 'Rifle Platoon';
  const model = options.model ?? '';
  const infantryMotive = options.infantryMotive ?? InfantryMotive.FOOT;
  const platoonComposition =
    options.platoonComposition ?? PLATOON_DEFAULTS[infantryMotive];
  const squadSize = options.squadSize ?? platoonComposition.troopersPerSquad;
  const numberOfSquads = options.numberOfSquads ?? platoonComposition.squads;

  return {
    // Identity
    id,
    name: composeUnitName(chassis, model),
    chassis,
    model,
    mulId: '-1',
    year: 3025,
    rulesLevel: RulesLevel.INTRODUCTORY,

    // Classification
    techBase: options.techBase ?? TechBase.INNER_SPHERE,
    unitType: UnitType.INFANTRY,

    // Platoon Configuration
    squadSize,
    numberOfSquads,
    motionType: options.motionType ?? squadMotionTypeForMotive(infantryMotive),
    infantryMotive,
    platoonComposition,
    groundMP: MOTIVE_MP[infantryMotive].groundMP,
    jumpMP: MOTIVE_MP[infantryMotive].jumpMP,

    // Weapons
    primaryWeapon: 'Rifle',
    primaryWeaponId: undefined,
    secondaryWeapon: undefined,
    secondaryWeaponId: undefined,
    secondaryWeaponCount: 0,

    // Protection
    armorKit: InfantryArmorKit.NONE,
    damageDivisor: 1,

    // Specialization
    specialization: InfantrySpecialization.NONE,
    hasAntiMechTraining: false,
    isAugmented: false,
    augmentationType: undefined,

    // Field Guns
    fieldGuns: [],

    // Metadata
    isModified: false,
    createdAt: now,
    lastModifiedAt: now,
  };
}

/**
 * Normalize newly hydrated or externally provided infantry state.
 *
 * Keeps legacy squad fields synchronized with the construction composition
 * and fills field-gun spec aliases introduced by add-infantry-construction.
 */
export function normalizeInfantryState(state: InfantryState): InfantryState {
  const platoonComposition = state.platoonComposition ?? {
    squads: state.numberOfSquads,
    troopersPerSquad: state.squadSize,
  };

  return {
    ...state,
    platoonComposition,
    squadSize: platoonComposition.troopersPerSquad,
    numberOfSquads: platoonComposition.squads,
    groundMP: state.groundMP ?? MOTIVE_MP[state.infantryMotive].groundMP,
    jumpMP: state.jumpMP ?? MOTIVE_MP[state.infantryMotive].jumpMP,
    fieldGuns: state.fieldGuns.map(normalizeInfantryFieldGun),
  };
}

/**
 * Calculate platoon strength (total soldiers)
 */
export function calculatePlatoonStrength(state: InfantryState): number {
  return state.squadSize * state.numberOfSquads;
}

/**
 * Compute pinned-MegaMek carrying/transport weight details (`TestInfantry.getWeight`)
 * for the platoon, returning `{ available: false, reason, unresolved? }` when
 * required inputs are incomplete or unresolved.
 *
 * Pinned authority (`megamek@48fcb2f64a1b`): `ConvInfantry.java:2153-2155`,
 * `TestInfantry.java:550-553,565-674`.
 */
export function computeInfantryStateCarryingWeight(
  state: InfantryState,
): InfantrySourceConstructionResult {
  return computeInfantryCarryingWeightFromState(state);
}

/**
 * Carrying/transport weight for the platoon in tons, rounded up to the nearest
 * half-ton per pinned MegaMek (`ConvInfantry.java:2153`, `TestInfantry.java:550-553`).
 * Returns `Number.NaN` when carrying weight cannot be computed; never fabricates
 * a fallback weight or adds armor-kit mass.
 */
export function calculateInfantryTransportWeight(state: InfantryState): number {
  const result = computeInfantryCarryingWeightFromState(state);
  return result.available ? result.carryingTons : Number.NaN;
}

/**
 * Recompute the infantry BV breakdown from the current store state.
 *
 * Delegates to `computeInfantryBVFromState` in the adapter. Kept on the state
 * module (rather than the Zustand factory) so tests and snapshot code can
 * derive the same breakdown without instantiating a store.
 *
 * Throws what the calculator throws, such as `UnresolvedInfantryWeaponError`
 * naming a weapon it cannot price, so every caller keeps the cause. Display
 * callers use `infantryStateBVForDisplay`.
 *
 * @spec openspec/changes/add-infantry-battle-value/specs/infantry-unit-system/spec.md
 */
export function computeInfantryStateBV(
  state: InfantryState,
): IInfantryBVBreakdown {
  return computeInfantryBVFromState(
    infantryLibraryBVInput(state) ?? {
      ...(state.beastMount !== undefined
        ? { damageDivisor: state.damageDivisor }
        : {}),
      infantryMotive: state.infantryMotive,
      platoonComposition: state.platoonComposition,
      armorKit: state.armorKit,
      hasAntiMechTraining: state.hasAntiMechTraining,
      primaryWeapon: state.primaryWeapon,
      primaryWeaponId: state.primaryWeaponId,
      secondaryWeapon: state.secondaryWeapon,
      secondaryWeaponId: state.secondaryWeaponId,
      secondaryWeaponCount: state.secondaryWeaponCount,
      fieldGuns: state.fieldGuns,
    },
  );
}

export enum InfantryBVWeaponField {
  Primary = 'primary',
  Secondary = 'secondary',
}

export interface IInfantryBVUnavailableWeapon {
  readonly field: InfantryBVWeaponField;
}

/** A weapon BV cannot price: the editor or catalog resolver, or the source BV table. */
export function isInfantryBVWeaponError(
  error: unknown,
): error is UnresolvedInfantryWeaponError | UnresolvedInfantryBVWeaponError {
  return (
    error instanceof UnresolvedInfantryWeaponError ||
    error instanceof UnresolvedInfantryBVWeaponError
  );
}

function sameWeapon(reference: string | undefined, value: string | undefined) {
  return (
    reference !== undefined &&
    value !== undefined &&
    reference.toLowerCase() === value.toLowerCase()
  );
}

/** Which selected weapon field the typed error's reference names, if any. */
function unavailableWeaponField(
  state: InfantryState,
  error: UnresolvedInfantryWeaponError | UnresolvedInfantryBVWeaponError,
): IInfantryBVUnavailableWeapon | undefined {
  const references: readonly (string | undefined)[] =
    error instanceof UnresolvedInfantryBVWeaponError
      ? [error.weaponName]
      : [error.reference.id, error.reference.name];
  const fields = [
    [InfantryBVWeaponField.Primary, state.primaryWeaponId, state.primaryWeapon],
    [
      InfantryBVWeaponField.Secondary,
      state.secondaryWeaponId,
      state.secondaryWeapon,
    ],
  ] as const;
  const match = fields.find(([, id, name]) =>
    references.some(
      (reference) => sameWeapon(reference, id) || sameWeapon(reference, name),
    ),
  );
  return match ? { field: match[0] } : undefined;
}

/**
 * The store's BV fields: the breakdown, or why BV is unavailable. The editor
 * shows an unavailable BV with its cause instead of failing; a typed weapon
 * error also names the weapon field to change.
 */
export function infantryStateBVForDisplay(
  state: InfantryState,
): Pick<
  InfantryState,
  'bvBreakdown' | 'bvUnavailableReason' | 'bvUnavailableWeapon'
> {
  try {
    return {
      bvBreakdown: computeInfantryStateBV(state),
      bvUnavailableReason: undefined,
      bvUnavailableWeapon: undefined,
    };
  } catch (error) {
    return {
      bvBreakdown: undefined,
      bvUnavailableReason:
        error instanceof Error ? error.message : String(error),
      bvUnavailableWeapon: isInfantryBVWeaponError(error)
        ? unavailableWeaponField(state, error)
        : undefined,
    };
  }
}

export {
  buildInfantryAntiMechPatch,
  buildInfantryArmorKitPatch,
  buildInfantryAugmentedPatch,
  buildInfantryBeastMountPatch,
  buildInfantryDamageDivisorPatch,
  buildInfantryMotionTypePatch,
  buildInfantryMotivePatch,
  buildInfantrySpecializationPatch,
  getArmorKitDivisor,
} from './infantryStatePatches';
