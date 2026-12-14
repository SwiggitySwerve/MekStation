/**
 * Infantry BV Adapter
 *
 * Translates an infantry platoon store state into the well-typed
 * `InfantryBVInput` consumed by `calculateInfantryBV`. Keeps BV calculation
 * decoupled from Zustand store shape (store evolves independently of math).
 *
 * Trooper weapons:
 *   - With source facts (`bvOffense`), weapons are priced by name through
 *     `getInfantryBVWeapon` (InfantryBVCalculator.java at 48fcb2f64).
 *   - Without them, the editor's weapon resolves through
 *     `resolveInfantryWeapon`; an unknown weapon, or a catalog weapon with no
 *     editor divisor, is an `UnresolvedInfantryWeaponError`.
 *   - Secondary weapon is optional — omitted when the state has no secondary.
 *   - Field-gun ammo bins are synthesized from `ammoRounds` via a conventional
 *     id pattern; concrete projects wire real ammo ids via the field-gun
 *     catalog as they expand coverage.
 *
 * @spec openspec/changes/add-infantry-battle-value/specs/battle-value-system/spec.md
 * @spec openspec/changes/add-infantry-battle-value/specs/infantry-unit-system/spec.md
 */

import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import {
  INFANTRY_ARMOR_FLAG_TAGS,
  IInfantryFieldGun,
} from '@/types/unit/InfantryInterfaces';
import {
  InfantryMotive,
  IPlatoonComposition,
} from '@/types/unit/InfantryInterfaces';
import { IInfantry, InfantryArmorKit } from '@/types/unit/PersonnelInterfaces';

import {
  calculateInfantryBV,
  IInfantryBVBreakdown,
  InfantryBVInput,
  InfantryFieldGunMount,
  InfantryWeaponRef,
} from './infantryBV';
import { infantryBVArmorFlags } from './infantryBVFactors';
import { assertValidInfantryStateBVInputs } from './infantryBVInputGuard';
import { parseInfantryMount } from './infantryMounts';
import {
  infantryCatalogFacts,
  infantryCatalogState,
  infantrySourceFieldGuns,
} from './infantrySourceMounts';
import {
  resolveInfantryWeapon,
  UnresolvedInfantryWeaponError,
} from './infantryWeaponResolver';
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
 * Editor-scale weapon facts for BV without source facts: the divisor and
 * secondary ratio exist only on the editor's own weapons.
 */
function resolveTrooperWeapon(
  id: string | undefined,
  displayName: string | undefined,
): { damageDivisor: number; secondaryRatio: number; resolvedId: string } {
  const reference = { id, name: displayName };
  const editor = resolveInfantryWeapon(reference).editor;
  if (!editor)
    throw new UnresolvedInfantryWeaponError(
      reference,
      'has no editor damage divisor; catalog weapons are priced from source facts',
    );
  return {
    damageDivisor: editor.damageDivisor,
    secondaryRatio: editor.secondaryRatio,
    resolvedId: editor.id,
  };
}

/** Source facts price trooper weapons by name; divisor and ratio are unused. */
function sourceTrooperWeapon(name: string): InfantryWeaponRef {
  return { id: name, damageDivisor: 0 };
}

// Field gun ammo synthesis

/**
 * Infer the ammo id for a field gun.
 *
 * The field-gun catalog uses canonical weapon ids (`ac5`, `lrm15`, `mg`).
 * Mech-scale ammo uses the `is-ammo-<weapon>` family — we map the gun id to
 * the conventional IS ammo id so the equipment catalog resolver can supply
 * a BV. When the resolver fails, the adapter gracefully emits a 0-BV entry.
 */
const FIELD_GUN_AMMO_IDS = {
  mg: 'isammomg',
  ac2: 'isammoac2',
  ac5: 'isammoac5',
  ac10: 'isammoac10',
  ac20: 'isammoac20',
  srm2: 'isammosrm2',
  srm4: 'isammosrm4',
  srm6: 'isammosrm6',
  lrm5: 'isammolrm5',
  lrm10: 'isammolrm10',
  lrm15: 'isammolrm15',
  lrm20: 'isammolrm20',
  flamer: 'isammoflamer',
} as const satisfies Readonly<Record<string, string>>;

type FieldGunAmmoWeaponId = keyof typeof FIELD_GUN_AMMO_IDS;

function isKnownFieldGunAmmoWeaponId(
  gunId: string,
): gunId is FieldGunAmmoWeaponId {
  return Object.prototype.hasOwnProperty.call(FIELD_GUN_AMMO_IDS, gunId);
}

function ammoIdForFieldGun(gunId: string): string {
  if (isKnownFieldGunAmmoWeaponId(gunId)) {
    return FIELD_GUN_AMMO_IDS[gunId];
  }
  return `isammo${gunId.replace(/[^a-z0-9]/gi, '')}`;
}

/**
 * Build `InfantryFieldGunMount[]` from store-shape field guns.
 *
 * Each field gun gets a single ammo bin (the standard 1-ton bin). The ammo
 * excessive-cap in `calculateAmmoBVWithExcessiveCap` already handles scaling
 * when multiple guns of the same family share ammo.
 */
function adaptFieldGuns(
  guns: readonly IInfantryFieldGun[],
): InfantryFieldGunMount[] {
  return guns.map((gun) => {
    const ammoBins: InfantryFieldGunMount['ammo'] =
      gun.ammoRounds && gun.ammoRounds > 0
        ? [
            {
              id: ammoIdForFieldGun(gun.weaponId),
              weaponTypeOverride: gun.weaponId,
            },
          ]
        : [];
    return {
      id: gun.weaponId,
      ammo: ammoBins,
    };
  });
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

  let primary: InfantryWeaponRef;
  if (sourced) primary = sourceTrooperWeapon(state.primaryWeapon);
  else {
    const resolved = resolveTrooperWeapon(
      state.primaryWeaponId,
      state.primaryWeapon,
    );
    primary = {
      id: resolved.resolvedId,
      damageDivisor: resolved.damageDivisor,
    };
  }

  const hasSecondary = !!state.secondaryWeapon && secondaryWeaponCount > 0;
  let secondary: InfantryWeaponRef | undefined;
  if (hasSecondary && sourced && state.secondaryWeapon)
    secondary = sourceTrooperWeapon(state.secondaryWeapon);
  else if (hasSecondary) {
    const resolved = resolveTrooperWeapon(
      state.secondaryWeaponId,
      state.secondaryWeapon,
    );
    secondary = {
      id: resolved.resolvedId,
      damageDivisor: resolved.damageDivisor,
      secondaryRatio: resolved.secondaryRatio,
    };
  }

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
    fieldGuns: state.bvOffense?.fieldGunEquipment
      ? infantrySourceFieldGuns(state.bvOffense.fieldGunEquipment)
      : adaptFieldGuns(fieldGuns),
    gunnery: options.gunnery,
    piloting: options.piloting,
  };

  return calculateInfantryBV(input);
}

// IInfantry (handler-shape) adapter

/**
 * Map a handler-layer `SquadMotionType` to the BV-layer `InfantryMotive`.
 *
 * The handler uses the coarser `SquadMotionType` enum (Foot / Jump / Motorized /
 * Mechanized / Wheeled / Tracked / Hover / VTOL / Beast), while the BV
 * calculator needs the more granular `InfantryMotive` (which distinguishes the
 * four Mechanized sub-types used by the multiplier table).
 *
 * When the handler carries the plain `MECHANIZED` value (BLK files that did not
 * specify a hull sub-type), we fall back to `MECHANIZED_TRACKED` — all four
 * mechanized multipliers are 1.15, so the exact sub-type does not change the
 * numeric result. `WHEELED`/`TRACKED`/`HOVER`/`VTOL` map to their granular
 * mechanized counterparts. `UMU` and `BEAST` have no BV-layer equivalent and
 * map to `FOOT` (1.0×) — the safest baseline.
 */
const SQUAD_MOTION_TO_INFANTRY_MOTIVE = {
  [SquadMotionType.FOOT]: InfantryMotive.FOOT,
  [SquadMotionType.JUMP]: InfantryMotive.JUMP,
  [SquadMotionType.MOTORIZED]: InfantryMotive.MOTORIZED,
  [SquadMotionType.MECHANIZED]: InfantryMotive.MECHANIZED_TRACKED,
  [SquadMotionType.TRACKED]: InfantryMotive.MECHANIZED_TRACKED,
  [SquadMotionType.WHEELED]: InfantryMotive.MECHANIZED_WHEELED,
  [SquadMotionType.HOVER]: InfantryMotive.MECHANIZED_HOVER,
  [SquadMotionType.VTOL]: InfantryMotive.MECHANIZED_VTOL,
  [SquadMotionType.UMU]: InfantryMotive.FOOT,
  [SquadMotionType.BEAST]: InfantryMotive.FOOT,
} as const satisfies Readonly<Record<SquadMotionType, InfantryMotive>>;

function mapSquadMotionToInfantryMotive(
  motion: SquadMotionType,
): InfantryMotive {
  return SQUAD_MOTION_TO_INFANTRY_MOTIVE[motion] ?? InfantryMotive.FOOT;
}

/**
 * Compute the infantry BV breakdown from the handler-shape `IInfantry` unit.
 *
 * The handler populates `IInfantry` from parsed BLK documents; this adapter
 * bridges that shape into the store-shape consumed by `computeInfantryBVFromState`.
 *
 * Source facts retain actual weapon and ammo mounts. Older records keep
 * the editor-compatible one-bin-per-gun projection.
 *
 * @spec openspec/changes/add-infantry-battle-value/specs/battle-value-system/spec.md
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
  const motive = mapSquadMotionToInfantryMotive(unit.motionType);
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
        : (unit.fieldGuns as unknown as readonly IInfantryFieldGun[]);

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

export { getInfantryKitDivisor } from './nativeArmorKits';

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
