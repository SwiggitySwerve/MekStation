import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';

import type { AerospaceChassisFamily as AerospacePayloadFamily } from './sourceFamily';

import { isCapitalAerospaceFamily } from './sourceFamily';

/**
 * Narrowly scoped leaf helper for aerospace/capital BLK mount line parsing,
 * location/arc canonicalization, and `TestEntity.getWeightMiscEquip` exclusion
 * predicates (MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587).
 */

export type ParsedAerospaceBlkLine =
  | {
      readonly ok: true;
      readonly rawToken: string;
      readonly lookupToken: string;
      readonly isRearMounted: boolean;
      readonly startsBay: boolean;
      readonly isOmniPodMounted: boolean;
      readonly size?: number;
      readonly ammoShots?: number;
    }
  | {
      readonly ok: false;
      readonly code:
        | 'invalid-mount-syntax'
        | 'invalid-mount-size'
        | 'invalid-ammo-shots';
      readonly message: string;
      readonly rawToken: string;
    };

/**
 * Parse a single BLK equipment block line following MegaMek's loader order:
 * `BLKAeroSpaceFighterFile.java:239-270`, `BLKConvFighterFile.java:200-232`,
 * `BLKSmallCraftFile.java:229-261`, `BLKDropshipFile.java:275-304`,
 * `BLKJumpshipFile.java:293-315`, `BLKWarshipFile.java:330-352`,
 * `BLKSpaceStationFile.java:284-306`.
 */
export function parseAerospaceBlkMountLine(
  rawLine: string,
): ParsedAerospaceBlkLine | null {
  const rawToken = rawLine.trim();
  if (!rawToken) return null;

  let working = rawToken;
  let isOmniPodMounted = false;
  if (/:omni/i.test(working)) {
    isOmniPodMounted = true;
    working = working.replace(/:omni/gi, '').trim();
  }

  let size: number | undefined;
  const sizeIndex = working.toUpperCase().indexOf(':SIZE:');
  if (sizeIndex >= 0) {
    const rawSize = working.slice(sizeIndex + 6).trim();
    if (
      !rawSize ||
      !/^\d+(?:\.\d+)?$/.test(rawSize) ||
      !Number.isFinite(Number(rawSize))
    ) {
      return {
        ok: false,
        code: 'invalid-mount-size',
        message: `Invalid :SIZE: value "${rawSize}" in "${rawToken}"`,
        rawToken,
      };
    }
    size = Number(rawSize);
    working = working.slice(0, sizeIndex).trim();
  }

  let isRearMounted = false;
  if (/^\(R\)\s+/i.test(working)) {
    isRearMounted = true;
    working = working.replace(/^\(R\)\s+/i, '').trim();
  }

  let startsBay = false;
  if (/^\(B\)\s+/i.test(working)) {
    startsBay = true;
    working = working.replace(/^\(B\)\s+/i, '').trim();
  }

  // Strip optional VGL facing suffix `(FL)|(FR)|(RL)|(RR)` (BLKAeroSpaceFighterFile.java:255-270).
  working = working.replace(/\s*\((?:FL|FR|RL|RR)\)$/i, '').trim();

  let ammoShots: number | undefined;
  if (working.includes(':')) {
    const parts = working.split(':');
    if (parts.length !== 2) {
      return {
        ok: false,
        code: 'invalid-mount-syntax',
        message: `Unexpected colon syntax in "${rawToken}"`,
        rawToken,
      };
    }
    const [baseName, shotText] = [parts[0].trim(), parts[1].trim()];
    if (!baseName) {
      return {
        ok: false,
        code: 'invalid-mount-syntax',
        message: `Empty equipment name in "${rawToken}"`,
        rawToken,
      };
    }
    if (!/ammo|pod/i.test(baseName)) {
      return {
        ok: false,
        code: 'invalid-mount-syntax',
        message: `Unexpected mount qualifier ":${shotText}" on non-ammo token "${rawToken}"`,
        rawToken,
      };
    }
    if (!/^\d+$/.test(shotText) || !Number.isSafeInteger(Number(shotText))) {
      return {
        ok: false,
        code: 'invalid-ammo-shots',
        message: `Invalid ammunition shot count "${shotText}" in "${rawToken}"`,
        rawToken,
      };
    }
    ammoShots = Number(shotText);
    working = baseName;
  }

  if (!working) {
    return {
      ok: false,
      code: 'invalid-mount-syntax',
      message: `Empty equipment token "${rawToken}"`,
      rawToken,
    };
  }

  return {
    ok: true,
    rawToken,
    lookupToken: working,
    isRearMounted,
    startsBay,
    isOmniPodMounted,
    ...(size !== undefined ? { size } : {}),
    ...(ammoShots !== undefined ? { ammoShots } : {}),
  };
}

const FIGHTER_LOCATION_MAP: Readonly<Record<string, string>> = {
  nose: 'Nose',
  'left wing': 'Left Wing',
  'right wing': 'Right Wing',
  aft: 'Aft',
  wings: 'Wings',
  fuselage: 'Fuselage',
};

const SMALL_CRAFT_LOCATION_MAP: Readonly<Record<string, string>> = {
  nose: 'Nose',
  'left side': 'Left Side',
  'right side': 'Right Side',
  aft: 'Aft',
  hull: 'Hull',
};

const JUMPSHIP_LOCATION_MAP: Readonly<Record<string, string>> = {
  nose: 'Nose',
  'left front side': 'Left Front Side',
  'front left side': 'Left Front Side',
  fl: 'Left Front Side',
  'right front side': 'Right Front Side',
  'front right side': 'Right Front Side',
  fr: 'Right Front Side',
  aft: 'Aft',
  'aft left side': 'Aft Left Side',
  al: 'Aft Left Side',
  'aft right side': 'Aft Right Side',
  ar: 'Aft Right Side',
  hull: 'Hull',
};

const WARSHIP_LOCATION_MAP: Readonly<Record<string, string>> = {
  ...JUMPSHIP_LOCATION_MAP,
  'left broadsides': 'Left Broadsides',
  'left broadside': 'Left Broadsides',
  lbs: 'Left Broadsides',
  'right broadsides': 'Right Broadsides',
  'right broadside': 'Right Broadsides',
  rbs: 'Right Broadsides',
};

/**
 * Canonicalize a BLK equipment block location key to MegaMek's firing arc name.
 * On spheroid SmallCraft/DropShips, rear-mounted Left/Right Side weapons map
 * to separate aft-side arcs (`TestSmallCraft.java:167-169`).
 */
export function canonicalizeAerospaceArc(
  locationKey: string,
  family: AerospacePayloadFamily,
  isSpheroid: boolean,
  isRearMounted: boolean,
): string | undefined {
  const normalized = locationKey
    .trim()
    .replace(/\s+equipment$/i, '')
    .toLowerCase();

  let base: string | undefined;
  if (family === 'aerospaceFighter' || family === 'conventionalFighter') {
    base = FIGHTER_LOCATION_MAP[normalized];
  } else if (family === 'smallCraft' || family === 'dropShip') {
    base = SMALL_CRAFT_LOCATION_MAP[normalized];
  } else if (family === 'warShip') {
    base = WARSHIP_LOCATION_MAP[normalized];
  } else {
    base = JUMPSHIP_LOCATION_MAP[normalized];
  }

  if (!base) return undefined;
  if (
    !isCapitalAerospaceFamily(family) &&
    (family === 'smallCraft' || family === 'dropShip') &&
    isSpheroid &&
    isRearMounted &&
    (base === 'Left Side' || base === 'Right Side')
  ) {
    return `${base} (R)`;
  }
  return base;
}

/**
 * Excluded armor/structure/heat-sink placeholder items in
 * `TestEntity.getWeightMiscEquip` (`TestEntity.java:636-662`) and
 * `BLKAeroSpaceFighterFile.java:282-284` / `BLKConvFighterFile.java:242-244`.
 */
const EXCLUDED_MISC_IDS: ReadonlySet<string> = new Set([
  'is-vehicular-stealth-registry',
  'stealth-armor',
  'reactive-armor',
  'is-reflective-registry',
  'clan-reflective-registry',
  'clan-ferro-lamellor-registry',
  'single-heat-sink',
  'double-heat-sink',
  'clan-double-heat-sink',
  'double-heat-sink-prototype',
  'double-heat-sink-freezers',
  '1-compact-heat-sink',
  '2-compact-heat-sinks',
]);

const EXCLUDED_ARMOR_OR_STRUCTURE_PATTERNS: readonly RegExp[] = [
  /^(?:is|clan)-?(?:endo-?(?:steel|composite)|ferro-?(?:fibrous|lamellor|alum)|light-ferro|heavy-ferro|reactive|reflective|hardened|stealth|ballistic-reinforced|impact-resistant|heat-dissipating|anti-penetrative|electric-discharge)(?:-registry)?$/i,
];

export function isExcludedAerospaceMiscPlaceholder(item: {
  readonly id: string;
  readonly category: string;
}): boolean {
  if (item.category === 'Heat Sink' || EXCLUDED_MISC_IDS.has(item.id)) {
    return true;
  }
  return EXCLUDED_ARMOR_OR_STRUCTURE_PATTERNS.some((pattern) =>
    pattern.test(item.id),
  );
}

export function isStealthArmorMount(item: { readonly id: string }): boolean {
  return (
    item.id === 'is-vehicular-stealth-registry' || item.id === 'stealth-armor'
  );
}

/**
 * `MiscType.F_CARGO` equipment IDs (`MiscType.java:7522-7560`).
 * Excluded from `TestAero.getWeightMiscEquip` when the `internal_bomb` quirk
 * is present (`TestAero.java:1132-1140`).
 */
const CARGO_MISC_IDS: ReadonlySet<string> = new Set([
  'cargo',
  'cargo-container-10-tons',
]);

export function isAerospaceCargoMisc(equipmentId: string): boolean {
  return CARGO_MISC_IDS.has(equipmentId);
}

/**
 * Guard for `TestEntity.java:763-765`: `BombType` ammunition on `Aero` units
 * is excluded from `getWeightAmmo()`.
 */
export function isAerospaceBombAmmo(item: {
  readonly id: string;
  readonly subType?: string;
}): boolean {
  return (
    item.subType === 'BombType' ||
    /(?:^|-)bomb(?:s|-ammo)?(?:-registry)?$/i.test(item.id)
  );
}

/**
 * Adapt BV catalog category strings to the `EquipmentCategory` enum required by
 * shared owners (`countsTowardTargetingComputer`, `isPowerAmplifierEnergyWeapon`).
 */
export function toEquipmentCategory(
  category: string,
  isAmmo: boolean,
): EquipmentCategory {
  if (isAmmo) return EquipmentCategory.AMMUNITION;
  switch (category) {
    case 'Energy':
    case EquipmentCategory.ENERGY_WEAPON:
      return EquipmentCategory.ENERGY_WEAPON;
    case 'Ballistic':
    case EquipmentCategory.BALLISTIC_WEAPON:
      return EquipmentCategory.BALLISTIC_WEAPON;
    case 'Missile':
    case EquipmentCategory.MISSILE_WEAPON:
      return EquipmentCategory.MISSILE_WEAPON;
    case 'Artillery':
    case EquipmentCategory.ARTILLERY:
      return EquipmentCategory.ARTILLERY;
    case 'Capital':
    case EquipmentCategory.CAPITAL_WEAPON:
      return EquipmentCategory.CAPITAL_WEAPON;
    case 'TAG':
    case 'ECM':
    case 'Active Probe':
    case 'C3 System':
    case 'Targeting':
    case 'Communications':
    case EquipmentCategory.ELECTRONICS:
      return EquipmentCategory.ELECTRONICS;
    default:
      return EquipmentCategory.MISC_EQUIPMENT;
  }
}
