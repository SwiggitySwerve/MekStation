/**
 * Infantry BV Adapter
 *
 * Translates an infantry platoon store state into the well-typed
 * `InfantryBVInput` consumed by `calculateInfantryBV`. Keeps BV calculation
 * decoupled from Zustand store shape (store evolves independently of math).
 *
 * Trooper weapons:
 *   - With source facts (`bvOffense`), as every editor and catalog platoon has,
 *     weapons are priced by name through `getInfantryBVWeapon`
 *     (InfantryBVCalculator.java at 48fcb2f64).
 *   - Older unit records without them use the legacy formula, with the same
 *     catalog BV per shooter.
 *   - A weapon that resolves nowhere, field guns included, is an
 *     `UnresolvedInfantryWeaponError`.
 *   - Secondary weapon is optional — omitted when the state has no secondary.
 *   - Records without `fieldGunEquipment` get the bins their saved file would
 *     list for each gun's `ammoRounds`.
 */

import type {
  IInfantry,
  InfantryArmorKit,
} from '@/types/unit/PersonnelInterfaces';

import {
  INFANTRY_ARMOR_FLAG_TAGS,
  InfantryMotive,
  type IInfantryFieldGun,
  type IPlatoonComposition,
} from '@/types/unit/InfantryInterfaces';

import { getAmmunitionEntry } from '../equipmentBVResolver';
import { fieldGunAmmoLines } from './fieldGuns';
import {
  calculateInfantryBV,
  type IInfantryBVBreakdown,
  type InfantryBVInput,
  type InfantryFieldGunMount,
  type InfantryWeaponRef,
} from './infantryBV';
import { infantryBVArmorFlags } from './infantryBVFactors';
import { assertValidInfantryStateBVInputs } from './infantryBVInputGuard';
import { parseInfantryMount } from './infantryMounts';
import {
  infantryCatalogFacts,
  infantryCatalogState,
  infantrySourceFieldGuns,
  unknownFieldGunLines,
} from './infantrySourceMounts';
import {
  resolveInfantryWeapon,
  UnresolvedInfantryWeaponError,
} from './infantryWeaponResolver';
import { infantryMotiveForMotionType } from './libraryMappingHelpers';
import {
  getInfantryKitDivisor,
  resolveInfantryArmorFlags,
} from './nativeArmorKits';
import { totalTroopers } from './platoonComposition';

// Store-shape contract

/**
 * Minimal subset of the infantry store state required to compute BV.
 *
 * We deliberately avoid importing `InfantryStore` here to keep the calculator
 * free of Zustand typing and a circular store <-> calculator dependency.
 */
export interface InfantryStateLike {
  hasArmorKit?: boolean;
  bvArmorFlags?: IInfantry['bvArmorFlags'];
  bvOffense?: IInfantry['bvOffense'];
  /** Effective incoming protection from the source boundary, when available. */
  damageDivisor?: number;
  hasPheromoneEffuser?: boolean;
  /** Granular construction motive (drives MP and composition defaults). */
  infantryMotive: InfantryMotive;
  /** Platoon composition — converted to a trooper count via `totalTroopers`. */
  platoonComposition: IPlatoonComposition;
  /** Armor kit drives per-trooper BV modifier. */
  armorKit: InfantryArmorKit;
  /** Anti-mech training flag → platoon × 1.1. */
  hasAntiMechTraining: boolean;
  /** Primary weapon display name (e.g. "Rifle"). */
  primaryWeapon: string;
  /** Primary weapon canonical equipment id (e.g. `inf-rifle`). */
  primaryWeaponId?: string;
  /** Secondary weapon display name (optional). */
  secondaryWeapon?: string;
  /** Secondary weapon canonical equipment id (optional). */
  secondaryWeaponId?: string;
  /** Number of secondary weapons in the platoon (0 when no secondary). */
  secondaryWeaponCount: number;
  /** Field guns crewed by the platoon. */
  fieldGuns: readonly IInfantryFieldGun[];
}

// Trooper weapon resolution

/**
 * A trooper weapon reference. Weapon BV is already per shooter, so the editor's
 * damage divisor plays no part (InfantryBVCalculator.java:117-158, 48fcb2f64).
 */
function trooperWeapon(
  id: string | undefined,
  name: string | undefined,
  sourced: boolean,
): InfantryWeaponRef {
  const weapon = resolveInfantryWeapon({ id, name });
  return { id: sourced ? (name ?? weapon.id) : weapon.id, damageDivisor: 1 };
}

// Field gun ammo synthesis

/**
 * Build `InfantryFieldGunMount[]` from store-shape field guns, each with the
 * bins its saved file would list, so a save and reopen keeps the value.
 */
function adaptFieldGuns(
  guns: readonly IInfantryFieldGun[],
): InfantryFieldGunMount[] {
  return guns.map((gun) => ({
    id: gun.weaponId,
    ammo: fieldGunAmmoLines([gun]).map((line) => ({
      id: getAmmunitionEntry(line.replace(/:Shots\d+#/i, ''))!.id,
      weaponTypeOverride: gun.weaponId,
    })),
  }));
}

// Main adapter

/**
 * Compute the infantry BV breakdown from a store-shaped state.
 *
 * Extra options allow callers (tests, fixtures, parity harness) to pass a
 * gunnery / piloting skill pair. Defaults: 4 / 5 (baseline pilot).
 */
export function computeInfantryBVFromState(
  state: InfantryStateLike,
  options: { gunnery?: number; piloting?: number } = {},
): IInfantryBVBreakdown {
  const {
    squads,
    troopersPerSquad,
    secondaryWeaponCount,
    damageDivisor,
    fieldGuns,
  } = assertValidInfantryStateBVInputs(state);
  const troopers = totalTroopers({ squads, troopersPerSquad });
  const sourced = state.bvOffense !== undefined;
  const sourceGuns = state.bvOffense?.fieldGunEquipment;

  const primary = trooperWeapon(
    state.primaryWeaponId,
    state.primaryWeapon,
    sourced,
  );
  const secondary =
    state.secondaryWeapon && secondaryWeaponCount > 0
      ? {
          ...trooperWeapon(
            state.secondaryWeaponId,
            state.secondaryWeapon,
            sourced,
          ),
          secondaryRatio: troopersPerSquad / secondaryWeaponCount,
        }
      : undefined;

  const input: InfantryBVInput = {
    armorFlags: state.bvArmorFlags,
    hasArmorKit: state.hasArmorKit,
    sourceOffense: state.bvOffense,
    damageDivisor,
    hasPheromoneEffuser: state.hasPheromoneEffuser,
    motive: state.infantryMotive,
    totalTroopers: troopers,
    primaryWeapon: primary,
    secondaryWeapon: secondary,
    armorKit: state.armorKit,
    hasAntiMechTraining: state.hasAntiMechTraining,
    fieldGuns: sourceGuns
      ? infantrySourceFieldGuns(sourceGuns)
      : adaptFieldGuns(fieldGuns),
    gunnery: options.gunnery,
    piloting: options.piloting,
  };

  const breakdown = calculateInfantryBV(input);
  // Thrown last, so reading the guns has logged the name first.
  const [unknownGun] = unknownFieldGunLines(sourceGuns ?? []);
  if (unknownGun) {
    throw new UnresolvedInfantryWeaponError({ name: unknownGun });
  }
  return breakdown;
}

// IInfantry (handler-shape) adapter

/**
 * Compute the infantry BV breakdown from the handler-shape `IInfantry` unit.
 *
 * The handler populates `IInfantry` from parsed BLK documents; this adapter
 * bridges that shape into the store-shape consumed by `computeInfantryBVFromState`.
 *
 * Source facts retain actual weapon and ammo mounts. Older records keep
 * the editor-compatible one-bin-per-gun projection.
 */
export function calculateInfantryBVFromUnit(
  unit: IInfantry,
  options: { gunnery?: number; piloting?: number } = {},
): IInfantryBVBreakdown {
  const catalog = infantryCatalogFacts(unit);
  if (catalog)
    return computeInfantryBVFromState(
      infantryCatalogState(catalog, resolveInfantryProtection(catalog.tags)),
      options,
    );
  // Plain MECHANIZED (no hull sub-type) reads as tracked: all four mechanized
  // multipliers are 1.15, so the sub-type does not change the result.
  const motive = infantryMotiveForMotionType(unit.motionType);
  const platoonComposition: IPlatoonComposition = {
    squads: unit.numberOfSquads,
    troopersPerSquad: unit.squadSize,
  };

  // Synthesize handler-level field guns into store-shape guns with one ammo
  // bin each — the BV layer only needs equipmentId + a non-zero ammoRounds
  // flag to emit an ammo entry.
  const fieldGuns: readonly IInfantryFieldGun[] =
    unit.fieldGuns === undefined
      ? []
      : Array.isArray(unit.fieldGuns)
        ? unit.fieldGuns.map((gun) => ({
            weaponId: gun.equipmentId,
            crewCount: gun.crew,
            equipmentId: gun.equipmentId,
            name: gun.name,
            crew: gun.crew,
            ammoRounds: 1,
          }))
        : (unit.fieldGuns as readonly IInfantryFieldGun[]);

  const state: InfantryStateLike = {
    bvArmorFlags: unit.bvArmorFlags,
    hasArmorKit: unit.hasArmorKit,
    bvOffense: unit.bvOffense,
    damageDivisor: unit.damageDivisor,
    hasPheromoneEffuser: unit.hasPheromoneEffuser,
    infantryMotive: motive,
    platoonComposition,
    armorKit: unit.armorKit,
    hasAntiMechTraining: unit.hasAntiMechTraining,
    primaryWeapon: unit.primaryWeapon,
    primaryWeaponId: unit.primaryWeaponId,
    secondaryWeapon: unit.secondaryWeapon,
    secondaryWeaponId: unit.secondaryWeaponId,
    secondaryWeaponCount: unit.secondaryWeaponCount,
    fieldGuns,
  };

  return computeInfantryBVFromState(state, options);
}

/** Incoming protection for the defensive structure term only.
 * MegaMek 48fcb2f64: ConvInfantry.java:1297-1334; InfantryBVCalculator.java:65-80.
 * Kit facts: MiscType.create*InfArmor; mount facts: InfantryMount.sampleMounts.
 * Separate from weapon damage divisors and from the remaining BV modifiers.
 */
type SourceTags = Readonly<Record<string, string | string[]>>;

function values(tags: SourceTags, key: string): string[] {
  const raw = tags[key];
  return (
    Array.isArray(raw) ? raw : raw === undefined ? [] : raw.split('\n')
  ).map((value) => value.trim());
}

// BLKInfantryFile.java:183-191,230,242-246 (48fcb2f64): legacy <armorKit>
// is equipped before <Troopers Equipment>; the first F_ARMOR_KIT applies.
export function resolveInfantryArmorKitNames(tags: SourceTags): string[] {
  return [
    ...values(tags, 'armorKit'),
    ...values(tags, 'Troopers Equipment'),
  ].filter((name) => getInfantryKitDivisor(name) !== undefined);
}

export function resolveInfantryProtection(tags: SourceTags): {
  damageDivisor: number;
  hasPheromoneEffuser: boolean;
  isArmorEncumbering: boolean;
  hasArmorKit: boolean;
  armorKitCount: number;
  bvArmorFlags: readonly string[];
} {
  const custom = Number(tags.armordivisor ?? tags.InfantryArmor ?? 1);
  if (!Number.isFinite(custom) || custom <= 0)
    throw new Error('Invalid infantry damage divisor');
  const kitNames = resolveInfantryArmorKitNames(tags);
  const kitName = kitNames[0];
  const kit = kitName ? getInfantryKitDivisor(kitName) : undefined;
  let divisor = kit ?? custom;
  const augmentations = values(tags, 'augmentation');
  const hasArmor =
    kit !== undefined ||
    custom !== 1 ||
    values(tags, 'armor_name').some(Boolean) ||
    INFANTRY_ARMOR_FLAG_TAGS.some((flag) => flag in tags);
  if (!hasArmor && augmentations.includes('tsm_implant')) divisor = 0.5;
  if (divisor === 0.5 && augmentations.includes('dermal_camo_armor'))
    divisor = 1;
  if (augmentations.includes('dermal_armor')) divisor += 1;
  const motion = values(tags, 'motion_type')[0] ?? '';
  if (motion.startsWith('Beast:')) {
    const mount = parseInfantryMount(motion);
    const multiplier = mount?.damageDivisor ?? NaN;
    if (!Number.isFinite(multiplier) || multiplier <= 0)
      throw new Error('Invalid infantry mount divisor');
    divisor *= multiplier;
  }
  return {
    damageDivisor: divisor,
    hasArmorKit: kitName !== undefined,
    armorKitCount: kitNames.length,
    bvArmorFlags: infantryBVArmorFlags(tags, kitName),
    hasPheromoneEffuser: augmentations.includes('gas_effuser_pheromone'),
    isArmorEncumbering: kitName
      ? resolveInfantryArmorFlags(kitName).includes('encumberingarmor')
      : 'encumberingarmor' in tags,
  };
}
