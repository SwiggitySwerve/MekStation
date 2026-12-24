/**
 * BLK transporter line parser and normalizer for aerospace, small craft,
 * fixed-wing support, and capital ship construction.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 * - `BLKFile.java:95,102,110-112,1547-1743,1750-1940` (`addTransports`, `ParsedBayInfo`)
 * - `BLKJumpshipFile.java:255-259`, `BLKWarshipFile.java:289-293` (legacy `<docking_collar>`)
 * - `BLKSpaceStationFile.java:249` (no `<docking_collar>` reader)
 */

import { itemAt } from '@/utils/indexed';

export type InfantryPlatoonKind = 'foot' | 'jump' | 'motorized' | 'mechanized';

export type SupportDelegatedTransporterKind =
  | 'battlearmorhandles - troopers'
  | 'troopspace'
  | 'cargobay'
  | 'liquidcargobay'
  | 'insulatedcargobay'
  | 'refrigeratedcargobay'
  | 'livestockcargobay'
  | 'lightvehiclebay'
  | 'battlearmorbay'
  | 'infantrybay'
  | 'crewquarters'
  | '1stclassquarters'
  | '2ndclassquarters'
  | 'steeragequarters'
  | 'standardseats'
  | 'pillionseats'
  | 'ejectionseats';

export type AerospaceOwnedBayKind =
  | 'bay'
  | 'asfbay'
  | 'artsasfbay'
  | 'smallcraftbay'
  | 'artssmallcraftbay'
  | 'mekbay'
  | 'mechbay'
  | 'protomekbay'
  | 'heavyvehiclebay'
  | 'superheavyvehiclebay'
  | 'dropshuttlebay'
  | 'navalrepairpressurized'
  | 'navalrepairunpressurized'
  | 'artsnavalrepairpressurized'
  | 'artsnavalrepairunpressurized'
  | 'reinforcedrepairfacility';

export type ParsedAerospaceTransporter =
  | {
      readonly category: 'support';
      readonly raw: string;
      readonly kind: SupportDelegatedTransporterKind;
      readonly normalizedLine: string;
      readonly capacity: number;
      readonly doors: number;
      readonly platoonType: InfantryPlatoonKind;
      readonly isPod: boolean;
    }
  | {
      readonly category: 'aerospace';
      readonly raw: string;
      readonly kind: AerospaceOwnedBayKind;
      readonly capacity: number;
      readonly doors: number;
      readonly facing: number;
      readonly isPod: boolean;
    }
  | {
      readonly category: 'dockingCollar';
      readonly raw: string;
      readonly isPod: boolean;
    }
  | {
      readonly category: 'unresolved';
      readonly raw: string;
      readonly reason: string;
    };

const TRANSPORTER_FIELDS = 6;
const COMSTAR_BIT = 1;
const TECH_CLAN_BASE = 2;
const UNSET_BAY = '-1';
const LOC_NONE = '-1';

const SUPPORT_BAY_KINDS = new Set<string>([
  'cargobay',
  'liquidcargobay',
  'insulatedcargobay',
  'refrigeratedcargobay',
  'livestockcargobay',
  'lightvehiclebay',
  'battlearmorbay',
  'infantrybay',
  'crewquarters',
  '1stclassquarters',
  '2ndclassquarters',
  'steeragequarters',
  'standardseats',
  'pillionseats',
  'ejectionseats',
]);

const AEROSPACE_BAY_KINDS = new Set<string>([
  'bay',
  'asfbay',
  'artsasfbay',
  'smallcraftbay',
  'artssmallcraftbay',
  'mekbay',
  'mechbay',
  'protomekbay',
  'heavyvehiclebay',
  'superheavyvehiclebay',
  'dropshuttlebay',
  'navalrepairpressurized',
  'navalrepairunpressurized',
  'artsnavalrepairpressurized',
  'artsnavalrepairunpressurized',
  'reinforcedrepairfacility',
]);

const PLATOON_KINDS = new Set<InfantryPlatoonKind>([
  'foot',
  'jump',
  'motorized',
  'mechanized',
]);

function parseStrictFinite(token: string): number | undefined {
  const trimmed = token.trim();
  if (!trimmed) return undefined;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : undefined;
}

function parseStrictInt(token: string): number | undefined {
  const trimmed = token.trim();
  if (!/^-?\d+$/.test(trimmed)) return undefined;
  const value = Number(trimmed);
  return Number.isSafeInteger(value) ? value : undefined;
}

function decodePlatoonType(token: string): InfantryPlatoonKind | undefined {
  const lower = token.trim().toLowerCase();
  if (!lower) return 'foot';
  return PLATOON_KINDS.has(lower as InfantryPlatoonKind)
    ? (lower as InfantryPlatoonKind)
    : undefined;
}

/** The six canonical fields of a bay payload. */
type BayFields = readonly [string, string, string, string, string, string];

/** Whether a split payload already has all six fields. */
function isBayFields(parts: readonly string[]): parts is BayFields {
  return parts.length === TRANSPORTER_FIELDS;
}

/**
 * Port of `BLKFile.ParsedBayInfo.normalizeTransporterNumbers` (`BLKFile.java:1847-1922`).
 * Converts legacy 2/3/4-field bay payloads into MegaMek's canonical 6-field format:
 * `[size, doors, bayNumber, platoonType, facing, bitmap]`.
 */
function normalizeBayFields(
  numbers: string,
  clanTechBase: boolean,
): BayFields | undefined {
  const parts = numbers.split(':');
  if (isBayFields(parts)) return parts;
  if (parts.length < 2 || parts.length > TRANSPORTER_FIELDS) return undefined;

  const temp: [string, string, string, string, string, string] = [
    itemAt(parts, 0),
    itemAt(parts, 1),
    UNSET_BAY,
    '',
    LOC_NONE,
    '0',
  ];
  // BLKFile.java:1872-1874: 2-field format keeps default bitmap "0" even for Clan units.
  if (parts.length === 2) return temp;

  const third = itemAt(parts, 2);
  if (parseStrictInt(third) !== undefined) {
    temp[2] = String(parseStrictInt(third));
  }

  let bitmap = clanTechBase ? TECH_CLAN_BASE : 0;
  let indicator = '';
  if (parts.length === 3) {
    indicator = third;
  } else if (parts.length === 4) {
    indicator = itemAt(parts, 3);
    temp[2] = third;
  }

  if (indicator) {
    const lower = indicator.toLowerCase();
    if (lower === 'c*') {
      bitmap |= COMSTAR_BIT;
    } else if (PLATOON_KINDS.has(lower as InfantryPlatoonKind)) {
      temp[3] = lower;
      if (temp[2].toLowerCase() === lower) temp[2] = UNSET_BAY;
    } else if (lower.startsWith('f')) {
      temp[4] = lower.slice(1);
    }
  }

  temp[5] = String(bitmap);
  return temp;
}

/** Parse and validate one raw `<transporters>` line per `BLKFile.java:1553-1738`. */
export function parseAerospaceTransporter(
  raw: string,
  clan: boolean,
): ParsedAerospaceTransporter {
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      category: 'unresolved',
      raw,
      reason: 'Empty transporter entry',
    };
  }

  const lower = trimmed.toLowerCase();
  const isPod = lower.endsWith(':omni');
  const clean = lower.replace(':omni', '');
  const sep = clean.indexOf(':');
  const kind = sep === -1 ? clean : clean.slice(0, sep);
  const numbers = sep === -1 ? '' : clean.slice(sep + 1);

  // BLKFile.java:1729-1732; supportTransport.ts:17
  if (kind === 'battlearmorhandles - troopers') {
    return {
      category: 'support',
      raw,
      kind,
      normalizedLine: sep === -1 ? kind : `${kind}:${numbers}`,
      capacity: 0,
      doors: 0,
      platoonType: 'foot',
      isPod,
    };
  }

  // BLKFile.java:1723-1728: DockingCollar has no numeric payload and no ARTS variant.
  if (kind === 'dockingcollar') {
    return { category: 'dockingCollar', raw, isPod };
  }

  // BLKFile.java:1570-1574: troopspace carries a single scalar tonnage after ':'.
  if (kind === 'troopspace') {
    const size = parseStrictFinite(numbers);
    if (size === undefined || size < 0) {
      return {
        category: 'unresolved',
        raw,
        reason: `Malformed troopspace tonnage: ${raw}`,
      };
    }
    return {
      category: 'support',
      raw,
      kind,
      normalizedLine: `troopspace:${size}`,
      capacity: size,
      doors: 0,
      platoonType: 'foot',
      isPod,
    };
  }

  const isSupport = SUPPORT_BAY_KINDS.has(kind);
  const isAerospace = AEROSPACE_BAY_KINDS.has(kind);
  if (!isSupport && !isAerospace) {
    return {
      category: 'unresolved',
      raw,
      reason: `Unsupported transporter bay: ${kind}`,
    };
  }

  const normalized = normalizeBayFields(
    numbers,
    kind === 'battlearmorbay' && clan,
  );
  if (!normalized) {
    return {
      category: 'unresolved',
      raw,
      reason: `Malformed transporter bay fields: ${raw}`,
    };
  }

  const size = parseStrictFinite(normalized[0]);
  const doors = parseStrictInt(normalized[1]);
  const bayNumber = parseStrictInt(normalized[2]);
  const platoonType = decodePlatoonType(normalized[3]);
  const facing = parseStrictInt(normalized[4]);
  const bitmap = parseStrictInt(normalized[5]);

  if (
    size === undefined ||
    size < 0 ||
    doors === undefined ||
    doors < 0 ||
    bayNumber === undefined ||
    platoonType === undefined ||
    facing === undefined ||
    bitmap === undefined
  ) {
    return {
      category: 'unresolved',
      raw,
      reason: `Invalid transporter bay values: ${raw}`,
    };
  }

  if (isSupport) {
    return {
      category: 'support',
      raw,
      kind: kind as SupportDelegatedTransporterKind,
      normalizedLine: `${kind}:${normalized.join(':')}`,
      capacity: size,
      doors,
      platoonType,
      isPod,
    };
  }

  return {
    category: 'aerospace',
    raw,
    kind: kind as AerospaceOwnedBayKind,
    capacity: size,
    doors,
    facing,
    isPod,
  };
}

/**
 * Read legacy `<docking_collar>` count for JumpShip and WarShip BLK sources.
 * `BLKJumpshipFile.java:255-259`, `BLKWarshipFile.java:289-293`.
 * Returns `undefined` when absent or for families that ignore the tag
 * (`BLKSpaceStationFile.java:249`, DropShip, SmallCraft, Fighters), and `NaN`
 * if present on JumpShip/WarShip with a non-integer or negative value.
 */
export function readLegacyDockingCollars(
  unitType: string,
  rawTags: Readonly<Record<string, string | string[]>>,
): number | undefined {
  const family = unitType.toLowerCase().replace(/\s/g, '');
  if (family !== 'jumpship' && family !== 'warship') return undefined;
  const raw = rawTags.docking_collar;
  if (raw === undefined) return undefined;
  const first = Array.isArray(raw) ? raw[0] : raw.split(/\r?\n/)[0];
  if (first === undefined || !first.trim()) return undefined;
  const parsed = parseStrictInt(first);
  return parsed !== undefined && parsed >= 0 ? parsed : Number.NaN;
}
