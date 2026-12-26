/**
 * MegaMek 48fcb2f64, TestInfantry.java:538-553,565-674. Transport mass
 * and the rounded verifier mass use different rounding sequences. Infantry
 * protection uses a damage divisor and contributes no original armor points
 * (Entity.java:1196,4632-4643 and BLKInfantryFile.java:73-344).
 */
import type { IBlkDocument } from '@/types/formats/BlkFormat';
import type { ITransportMass } from '@/types/gameplay/GameSessionStateTypes';

import {
  parseBlkMovementMode,
  readBlkFieldLines,
  readBlkInteger,
} from '@/services/conversion/blkConstructionFields';
import { parseJavaInt } from '@/services/conversion/BlkParserService.helpers';
import { isClanSourceChassis } from '@/services/conversion/ValueMappings';
import {
  ceilToHalfTon,
  ceilVerifierHalfTon,
} from '@/utils/physical/weightUtils';

import {
  isVariableCatalogWeight,
  isNativeMegaMekWeaponMount,
} from '../catalogWeight';
import { isAmmunitionEquipmentId } from '../equipmentBV/catalogLoader';
import {
  getAmmunitionWeightEntry,
  getEquipmentEntry,
} from '../equipmentBVResolver';
import { roundStandardConstructionMass } from '../roundedMass';
import {
  INFANTRY_BEAST_SIZE_SPECS,
  parseInfantryMount,
} from './infantryMounts';
import { isAntiMekGearName } from './infantrySourceMounts';
import {
  SPEC_COMBAT_ENGINEERS,
  SPEC_PARAMEDICS,
  SPEC_PARATROOPS,
} from './libraryMappingHelpers';

/** Parsed BLK document fields needed to derive infantry construction mass. */
export type InfantryBlkWeightSource = Pick<
  IBlkDocument,
  'unitType' | 'rawTags'
> &
  Partial<Pick<IBlkDocument, 'type' | 'motionType' | 'squadSize' | 'squadn'>>;

// Entity.java:1196,4632-4643. Damage divisors are independent of original armor.
export const INFANTRY_ORIGINAL_ARMOR_POINTS = 0;

export interface IInfantrySourceConstructionAvailable {
  readonly available: true;
  readonly weightExact: number;
  readonly weightRounded: number;
  /** Native TestInfantry.getWeight for direct reference comparisons. */
  readonly weightDesign: number;
  /** Transport cost after suppressing binary64 noise at a half-ton boundary. */
  readonly carryingTons: number;
  readonly armorPoints: typeof INFANTRY_ORIGINAL_ARMOR_POINTS;
  readonly terms: Readonly<Record<string, number>>;
  /** The same mass by what each part of it depends on in battle. */
  readonly transport: ITransportMass;
}

export interface IInfantrySourceConstructionUnavailable {
  readonly available: false;
  readonly reason: string;
  readonly unresolved?: readonly string[];
}

export type InfantrySourceConstructionResult =
  | IInfantrySourceConstructionAvailable
  | IInfantrySourceConstructionUnavailable;

// BLKFile.java:289-326 at 48fcb2f64: exact suffix strip order.
const BLK_MOUNT_TRAILING_SUFFIXES = [
  ':OMNI',
  '(PT)',
  '(ST)',
  '(F)',
  '(FL)',
  '(FR)',
  '(RL)',
  '(RR)',
  '(R)',
] as const;

const unavailable = (
  reason: string,
  unresolved?: readonly string[],
): IInfantrySourceConstructionUnavailable =>
  unresolved?.length
    ? { available: false, reason, unresolved }
    : { available: false, reason };

/** TestInfantry.java:601-629 at 48fcb2f64. */
function baseTrooperMultiplier(
  movementMode: string,
  hasMicrolite: boolean,
  isMotorizedScuba: boolean,
): number {
  switch (movementMode) {
    case 'INF_MOTORIZED':
      return 0.195;
    case 'HOVER':
    case 'TRACKED':
    case 'WHEELED':
      return 1.0;
    case 'VTOL':
      return hasMicrolite ? 1.4 : 1.9;
    case 'INF_JUMP':
      return 0.165;
    case 'INF_UMU':
      return isMotorizedScuba ? 0.295 : 0.135;
    case 'SUBMARINE':
      return 0.9;
    default:
      return 0.085;
  }
}

/**
 * What a platoon takes of an infantry bay: quarters for all of it, or for each
 * squad of a mechanized one (common/units/PlatoonType.java:43-80,
 * common/bays/InfantryBay.java:121-128).
 */
function bayCubicle(movementMode: string, squadCount: number): number {
  switch (movementMode) {
    case 'TRACKED':
    case 'WHEELED':
    case 'HOVER':
    case 'VTOL':
    case 'SUBMARINE':
      return 8 * squadCount;
    case 'INF_MOTORIZED':
      return 7;
    case 'INF_JUMP':
      return 6;
    default:
      return 5;
  }
}

/** TestEntity.java:355-357, 993-1003; TestInfantry.java:550-553 at 48fcb2f64. */
function finalizeInfantryResult(
  weightExact: number,
  terms: Readonly<Record<string, number>>,
  transport: ITransportMass,
): InfantrySourceConstructionResult {
  if (!Number.isFinite(weightExact) || weightExact < 0) {
    return unavailable(`Computed non-finite infantry weight: ${weightExact}`);
  }
  // TestEntity.calculateWeight: round to KILO then ceil to HALF_TON.
  const weightRounded = roundStandardConstructionMass(weightExact);
  // TestInfantry.getWeight: ceil to HALF_TON without intermediate KILO rounding.
  const weightDesign = ceilVerifierHalfTon(weightExact);
  const carryingTons = ceilToHalfTon(weightExact);
  return {
    available: true,
    weightExact,
    weightRounded,
    weightDesign,
    carryingTons,
    armorPoints: INFANTRY_ORIGINAL_ARMOR_POINTS,
    terms,
    transport,
  };
}

/** BLKFile.loadEquipment qualifier stripping (BLKFile.java:268-326 at 48fcb2f64). */
function parseBlkEquipmentName(raw: string): string | undefined {
  let equipName = raw.trim();
  const upper = equipName.toUpperCase();
  if (upper.indexOf(':SIZE:') > 0) return undefined;
  const shotsIndex = upper.indexOf(':SHOTS');
  if (shotsIndex > 0) {
    const rest = equipName.substring(shotsIndex);
    const shotsEndIndex = rest.indexOf('#');
    if (shotsEndIndex <= 0) return undefined;
    if (
      parseJavaInt(rest.substring(':SHOTS'.length, shotsEndIndex)) === undefined
    ) {
      return undefined;
    }
    equipName = equipName.substring(0, shotsIndex);
  }
  for (const suffix of BLK_MOUNT_TRAILING_SUFFIXES) {
    if (equipName.toUpperCase().endsWith(suffix)) {
      equipName = equipName
        .substring(0, equipName.length - suffix.length)
        .trim();
    }
  }
  return equipName;
}

// BLKFile.java:259-264, 328-333: exact name first, then tech-prefixed name.
const resolveWithTechFallback = <T>(
  name: string,
  isClan: boolean,
  lookup: (token: string) => T | undefined,
): T | undefined =>
  lookup(name) ?? lookup(`${isClan ? 'Clan ' : 'IS '}${name}`);

// AmmoMounted.java:172-179: ConvInfantry bin mass is full EquipmentType.tonnage.
function resolveAmmoBinWeight(
  name: string,
  isClan: boolean,
): number | undefined {
  const entry = resolveWithTechFallback(name, isClan, getAmmunitionWeightEntry);
  return entry?.weight !== undefined &&
    Number.isFinite(entry.weight) &&
    entry.weight >= 0
    ? entry.weight
    : undefined;
}

/**
 * Compute pinned-MegaMek conventional infantry construction quantities and
 * additive mass terms from a parsed BLK document. Explicitly reports
 * `{ available: false, reason, unresolved? }` for any unsupported or invalid case.
 */
export function computeInfantrySourceConstruction(
  document: InfantryBlkWeightSource,
): InfantrySourceConstructionResult {
  if (document.unitType.trim() !== 'Infantry') {
    return unavailable(
      `Expected Infantry BLK document, got "${document.unitType}"`,
    );
  }

  const tags = document.rawTags ?? {};
  // BLKInfantryFile.java:78-85; ConvInfantry.java:2724-2726; TestInfantry.java:581
  const squadSize = readBlkInteger(
    tags,
    'squad_size',
    document.squadSize,
  ).value;
  if (squadSize === undefined || squadSize < 1) {
    return unavailable('Missing or invalid Infantry squad_size tag');
  }
  const squadCount = readBlkInteger(tags, 'squadn', document.squadn).value;
  if (squadCount === undefined || squadCount < 1) {
    return unavailable('Missing or invalid Infantry squadn tag');
  }
  const activeTroopers = squadSize * squadCount;

  // BLKInfantryFile.java:93-96
  const motionRaw =
    readBlkFieldLines(tags, 'motion_type')[0] ?? document.motionType?.trim();
  if (!motionRaw) return unavailable('Missing Infantry motion_type tag');

  // Beast-mounted: BLKInfantryFile.java:98-99; TestInfantry.java:584-596;
  // ConstructionReference.java:40-49 (no specializations, field weapons, or ammo).
  if (motionRaw.startsWith('Beast:')) {
    const mount = parseInfantryMount(motionRaw);
    if (!mount) {
      return unavailable(`Unsupported or invalid beast mount: ${motionRaw}`);
    }
    const spec = INFANTRY_BEAST_SIZE_SPECS[mount.size];
    if (spec.troopsPerCreature > 1) {
      return finalizeInfantryResult(
        (mount.weight + 0.2 * squadSize) * squadCount,
        {
          'mount.weight': mount.weight * squadCount,
          'mount.trooperGear': 0.2 * squadSize * squadCount,
        },
        {
          perTrooper: 0,
          fixed: (mount.weight + 0.2 * squadSize) * squadCount,
          cubicle: bayCubicle(mount.movementMode, squadCount),
        },
      );
    }
    return finalizeInfantryResult(
      (mount.weight + 0.2) * activeTroopers,
      {
        'mount.weight': mount.weight * activeTroopers,
        'mount.trooperGear': 0.2 * activeTroopers,
      },
      {
        perTrooper: mount.weight + 0.2,
        fixed: 0,
        cubicle: bayCubicle(mount.movementMode, squadCount),
      },
    );
  }

  // Non-mounted: BLKInfantryFile.java:97, 100-111
  const hasMicrolite = motionRaw.toLowerCase() === 'microlite';
  const movementMode = parseBlkMovementMode(motionRaw);
  if (movementMode === 'NONE') {
    return unavailable(`Invalid Infantry motion_type: ${motionRaw}`);
  }
  const isMotorizedScuba =
    movementMode === 'INF_UMU' && motionRaw.toLowerCase().includes('motorized');

  // Specializations (BLKInfantryFile.java:234-240) & legacy <antimek> (:250-260)
  const spec = readBlkInteger(tags, 'specialization');
  if (spec.present && spec.value === undefined)
    return unavailable('Invalid Infantry specialization tag');
  const specializations = spec.value ?? 0;

  const antiMek = readBlkInteger(tags, 'antimek');
  if (antiMek.present && antiMek.value === undefined)
    return unavailable('Invalid Infantry antimek tag');
  let hasAntiMekGear = antiMek.present && antiMek.value !== 8;

  const isClan = isClanSourceChassis(
    readBlkFieldLines(tags, 'type')[0] ?? document.type ?? '',
  );
  const fieldWeaponWeights: number[] = [];
  const ammoWeights: number[] = [];
  const unresolved: string[] = [];

  // BLKInfantryFile.java:230 (<Troopers Equipment> -> LOC_INFANTRY)
  for (const rawLine of readBlkFieldLines(tags, 'Troopers Equipment')) {
    const cleanName = parseBlkEquipmentName(rawLine);
    if (cleanName === undefined) {
      unresolved.push(rawLine);
      continue;
    }
    if (isAntiMekGearName(cleanName)) {
      hasAntiMekGear = true;
      continue;
    }
    // Entity.getAmmo() includes AmmoMounted from any location (Entity.java:5524-5526).
    if (isAmmunitionEquipmentId(cleanName)) {
      const weight = resolveAmmoBinWeight(cleanName, isClan);
      if (weight === undefined) unresolved.push(rawLine);
      else ammoWeights.push(weight);
    }
  }

  // BLKInfantryFile.java:229 (<Field Guns Equipment> -> LOC_FIELD_GUNS)
  for (const rawLine of readBlkFieldLines(tags, 'Field Guns Equipment')) {
    const cleanName = parseBlkEquipmentName(rawLine);
    if (cleanName === undefined) {
      unresolved.push(rawLine);
      continue;
    }
    const genericEntry = resolveWithTechFallback(
      cleanName,
      isClan,
      getEquipmentEntry,
    );
    if (
      isAmmunitionEquipmentId(cleanName) ||
      genericEntry?.shotsPerTon !== undefined
    ) {
      const weight = resolveAmmoBinWeight(cleanName, isClan);
      if (weight === undefined) unresolved.push(rawLine);
      else ammoWeights.push(weight);
      continue;
    }
    if (!genericEntry) {
      unresolved.push(rawLine);
      continue;
    }
    // ConvInfantry.isFieldWeapon (ConvInfantry.java:2066-2068)
    // ConvInfantry.java:2066-2067 tests WeaponType, including TAG.
    if (!isNativeMegaMekWeaponMount(genericEntry)) continue;
    if (
      genericEntry.weight === undefined ||
      !Number.isFinite(genericEntry.weight) ||
      genericEntry.weight < 0 ||
      isVariableCatalogWeight(genericEntry)
    ) {
      unresolved.push(rawLine);
      continue;
    }
    fieldWeaponWeights.push(genericEntry.weight);
  }

  if (unresolved.length > 0) {
    return unavailable(
      `Unresolved Infantry field equipment mass: ${unresolved.join(', ')}`,
      unresolved,
    );
  }

  // TestInfantry.java:601-658 & ConstructionReference.java:50-67
  const base = baseTrooperMultiplier(
    movementMode,
    hasMicrolite,
    isMotorizedScuba,
  );
  let multiplier = base;
  const terms: Record<string, number> = {
    'trooper.base': activeTroopers * base,
  };
  if ((specializations & SPEC_COMBAT_ENGINEERS) > 0) {
    multiplier += 0.1;
    terms['trooper.combatEngineers'] = activeTroopers * 0.1;
  }
  if ((specializations & SPEC_PARATROOPS) > 0) {
    multiplier += 0.05;
    terms['trooper.paratroops'] = activeTroopers * 0.05;
  }
  if ((specializations & SPEC_PARAMEDICS) > 0) {
    multiplier += 0.05;
    terms['trooper.paramedics'] = activeTroopers * 0.05;
  }
  if (hasAntiMekGear) {
    multiplier += 0.015;
    terms['trooper.antiMekGear'] = activeTroopers * 0.015;
  }

  let weightExact = activeTroopers * multiplier;
  for (const [i, weight] of fieldWeaponWeights.entries()) {
    weightExact += weight;
    terms[`fieldWeapon.${i}`] = weight;
  }
  for (const [i, weight] of ammoWeights.entries()) {
    weightExact += weight;
    terms[`ammo.${i}`] = weight;
  }

  return finalizeInfantryResult(weightExact, terms, {
    perTrooper: multiplier,
    fixed: ammoWeights.reduce((sum, weight) => sum + weight, 0),
    ...(fieldWeaponWeights.length > 0 && { guns: fieldWeaponWeights }),
    cubicle: bayCubicle(movementMode, squadCount),
  });
}
