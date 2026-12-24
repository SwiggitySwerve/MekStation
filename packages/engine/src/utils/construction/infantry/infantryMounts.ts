/**
 * Pinned MegaMek InfantryMount table and parser — single owner for beast-mounted
 * infantry construction mass, movement, damage divisor, and size limits.
 *
 * Authority: MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587
 * - InfantryMount.java:46-53 (record + BeastSize enum)
 * - InfantryMount.java:213-261 (InfantryMount.parse)
 * - InfantryMount.java:263-308 (sampleMounts)
 * - EntityMovementMode.java:49-74 (EntityMovementMode enum)
 * - ConvInfantry.java:2093-2103 (setMount movement mapping)
 */

import { isMovementModeName } from '@/services/conversion/blkConstructionFields';
import { parseJavaInt } from '@/services/conversion/BlkParserService.helpers';
import { itemAt } from '@/utils/indexed';

export type InfantryBeastSize = 'LARGE' | 'VERY_LARGE' | 'MONSTROUS';

export interface IInfantryBeastSizeSpec {
  readonly troopsPerCreature: number;
  readonly creaturesPerPlatoon: number;
  readonly supportWeaponsPerCreature: number;
  /** MP a building hex costs the beast on top (MoveStep.java:3622-3623). */
  readonly buildingMP: number;
  /** What attacks on the platoon add (ComputeTargetToHitMods.java:331-334). */
  readonly toHit: number;
}

/** InfantryMount.java:49-53 at 48fcb2f64a1b3f2d575707ce5653dad64927b587. */
export const INFANTRY_BEAST_SIZE_SPECS: Readonly<
  Record<InfantryBeastSize, IInfantryBeastSizeSpec>
> = {
  LARGE: {
    troopsPerCreature: 1,
    creaturesPerPlatoon: 21,
    supportWeaponsPerCreature: 0,
    buildingMP: 0,
    toHit: 0,
  },
  VERY_LARGE: {
    troopsPerCreature: 2,
    creaturesPerPlatoon: 7,
    supportWeaponsPerCreature: 2,
    buildingMP: 1,
    toHit: -1,
  },
  MONSTROUS: {
    troopsPerCreature: 4,
    creaturesPerPlatoon: 2,
    supportWeaponsPerCreature: 3,
    buildingMP: 2,
    toHit: -2,
  },
};

export interface IInfantryMountDefinition {
  readonly name: string;
  readonly size: InfantryBeastSize;
  readonly weight: number;
  readonly movementPoints: number;
  readonly movementMode: string;
  readonly damageDivisor: number;
  /** D6 of damage to conventional infantry at range 0. */
  readonly burstDamage: number;
  /** Damage to anything else at range 0. */
  readonly vehicleDamage: number;
  /** Deepest water the beast enters (InfantryMount.java:178). */
  readonly maxWaterDepth: number;
  readonly secondaryGroundMP: number;
  readonly custom: boolean;
}

/** InfantryMount.java:263-308 at 48fcb2f64a1b3f2d575707ce5653dad64927b587. */
export const INFANTRY_SAMPLE_MOUNTS: readonly IInfantryMountDefinition[] = [
  {
    name: 'Donkey',
    size: 'LARGE',
    weight: 0.15,
    movementPoints: 2,
    movementMode: 'INF_LEG',
    damageDivisor: 1.0,
    burstDamage: 0,
    vehicleDamage: 0,
    maxWaterDepth: 0,
    secondaryGroundMP: 0,
    custom: false,
  },
  {
    name: 'Coventry Kangaroo',
    size: 'LARGE',
    weight: 0.11,
    movementPoints: 3,
    movementMode: 'INF_LEG',
    damageDivisor: 1.0,
    burstDamage: 1,
    vehicleDamage: 1,
    maxWaterDepth: 0,
    secondaryGroundMP: 0,
    custom: false,
  },
  {
    name: 'Horse',
    size: 'LARGE',
    weight: 0.5,
    movementPoints: 3,
    movementMode: 'INF_LEG',
    damageDivisor: 1.0,
    burstDamage: 0,
    vehicleDamage: 0,
    maxWaterDepth: 0,
    secondaryGroundMP: 0,
    custom: false,
  },
  {
    name: 'Camel',
    size: 'LARGE',
    weight: 0.65,
    movementPoints: 2,
    movementMode: 'INF_LEG',
    damageDivisor: 1.0,
    burstDamage: 0,
    vehicleDamage: 0,
    maxWaterDepth: 0,
    secondaryGroundMP: 0,
    custom: false,
  },
  {
    name: 'Branth',
    size: 'LARGE',
    weight: 0.72,
    movementPoints: 6,
    movementMode: 'VTOL',
    damageDivisor: 1.0,
    burstDamage: 2,
    vehicleDamage: 1,
    maxWaterDepth: 0,
    secondaryGroundMP: 0,
    custom: false,
  },
  {
    name: 'Odessan Raxx',
    size: 'LARGE',
    weight: 2.4,
    movementPoints: 2,
    movementMode: 'INF_LEG',
    damageDivisor: 1.0,
    burstDamage: 1,
    vehicleDamage: 1,
    maxWaterDepth: 0,
    secondaryGroundMP: 0,
    custom: false,
  },
  {
    name: 'Tabiranth',
    size: 'LARGE',
    weight: 0.25,
    movementPoints: 2,
    movementMode: 'INF_LEG',
    damageDivisor: 1.0,
    burstDamage: 1,
    vehicleDamage: 1,
    maxWaterDepth: 0,
    secondaryGroundMP: 0,
    custom: false,
  },
  {
    name: 'Tariq',
    size: 'LARGE',
    weight: 0.51,
    movementPoints: 5,
    movementMode: 'INF_LEG',
    damageDivisor: 1.0,
    burstDamage: 0,
    vehicleDamage: 0,
    maxWaterDepth: 0,
    secondaryGroundMP: 0,
    custom: false,
  },
  {
    name: 'Elephant',
    size: 'VERY_LARGE',
    weight: 6.0,
    movementPoints: 2,
    movementMode: 'INF_LEG',
    damageDivisor: 2.0,
    burstDamage: 1,
    vehicleDamage: 1,
    maxWaterDepth: 1,
    secondaryGroundMP: 0,
    custom: false,
  },
  {
    name: 'Orca',
    size: 'VERY_LARGE',
    weight: 7.2,
    movementPoints: 5,
    movementMode: 'SUBMARINE',
    damageDivisor: 2.0,
    burstDamage: 2,
    vehicleDamage: 1,
    maxWaterDepth: 2147483647,
    secondaryGroundMP: 0,
    custom: false,
  },
  {
    name: 'Hipposaur',
    size: 'MONSTROUS',
    weight: 35.5,
    movementPoints: 2,
    movementMode: 'SUBMARINE',
    damageDivisor: 4.0,
    burstDamage: 10,
    vehicleDamage: 4,
    maxWaterDepth: 2147483647,
    secondaryGroundMP: 1,
    custom: false,
  },
];

const SAMPLE_MOUNTS_BY_EXACT_NAME = new Map<string, IInfantryMountDefinition>(
  INFANTRY_SAMPLE_MOUNTS.map((mount) => [mount.name, mount]),
);

const SAMPLE_MOUNTS_BY_LOWER_NAME = new Map<string, IInfantryMountDefinition>(
  INFANTRY_SAMPLE_MOUNTS.map((mount) => [mount.name.toLowerCase(), mount]),
);

function parseStrictFiniteDouble(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return undefined;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function isInfantryBeastSize(value: string): value is InfantryBeastSize {
  return value === 'LARGE' || value === 'VERY_LARGE' || value === 'MONSTROUS';
}

/**
 * Mirrors InfantryMount.parse(String) (InfantryMount.java:213-261 at 48fcb2f64).
 * Accepts either `Beast:<SampleName>` or `Beast:Custom:<11 comma-separated fields>`.
 * Returns `undefined` when the string is not a valid pinned mount definition.
 */
export function parseInfantryMount(
  motionType: string,
): IInfantryMountDefinition | undefined {
  const toParse = motionType.trim().replaceAll('Beast:', '');
  if (toParse.startsWith('Custom:')) {
    const fields = toParse.replaceAll('Custom:', '').split(',');
    if (fields.length < 11) return undefined;
    const field = (index: number): string => itemAt(fields, index);
    const size = field(1);
    if (!isInfantryBeastSize(size)) return undefined;
    const weight = parseStrictFiniteDouble(field(2));
    const movementPoints = parseJavaInt(field(3));
    const movementMode = field(4);
    const burstDamage = parseJavaInt(field(5));
    const vehicleDamage = parseJavaInt(field(6));
    const damageDivisor = parseStrictFiniteDouble(field(7));
    const maxWaterDepth = parseJavaInt(field(8));
    const secondaryGroundMP = parseJavaInt(field(9));
    const uwEndurance = parseJavaInt(field(10));
    if (
      weight === undefined ||
      movementPoints === undefined ||
      !isMovementModeName(movementMode) ||
      burstDamage === undefined ||
      vehicleDamage === undefined ||
      damageDivisor === undefined ||
      maxWaterDepth === undefined ||
      secondaryGroundMP === undefined ||
      uwEndurance === undefined
    ) {
      return undefined;
    }
    return {
      name: field(0),
      size,
      weight,
      movementPoints,
      movementMode,
      damageDivisor,
      burstDamage,
      vehicleDamage,
      maxWaterDepth,
      secondaryGroundMP,
      custom: true,
    };
  }
  return SAMPLE_MOUNTS_BY_EXACT_NAME.get(toParse);
}

/** Case-insensitive lookup for pre-lowercased sample mount names. */
export function findInfantrySampleMountByName(
  name: string,
): IInfantryMountDefinition | undefined {
  return SAMPLE_MOUNTS_BY_LOWER_NAME.get(name.trim().toLowerCase());
}

/**
 * Derive [walk, jump, umu] MP tuple for a mount per ConvInfantry.setMount
 * (ConvInfantry.java:2093-2103 at 48fcb2f64).
 */
export function getInfantryMountMovementTuple(
  mount: Pick<
    IInfantryMountDefinition,
    'movementMode' | 'movementPoints' | 'secondaryGroundMP'
  >,
): readonly [number, number, number] {
  if (mount.movementMode === 'INF_LEG') {
    return [mount.movementPoints, 0, 0];
  }
  if (mount.movementMode === 'SUBMARINE') {
    return [mount.secondaryGroundMP, 0, mount.movementPoints];
  }
  return [mount.secondaryGroundMP, mount.movementPoints, 0];
}
