import { parseJavaInt, trimBlkWhitespace } from './BlkParserService.helpers';

type BlkTags = Readonly<Record<string, string | readonly string[]>>;

/** MegaMek 48fcb2f64, BuildingBlock.java:99–121,148,184. */
export function findBlkField(
  tags: BlkTags | undefined,
  name: string,
): readonly string[] | undefined {
  if (!tags) return undefined;
  const key = name.toLowerCase();
  for (const [tag, value] of Object.entries(tags)) {
    if (tag.toLowerCase() !== key) continue;
    const lines = typeof value === 'string' ? value.split(/\r\n?|\n/) : value;
    return lines.map(trimBlkWhitespace).filter(Boolean);
  }
  return undefined;
}

export function readBlkFieldLines(
  tags: BlkTags | undefined,
  name: string,
): readonly string[] {
  return findBlkField(tags, name) ?? [];
}

/**
 * Decode a scalar at the construction boundary. A malformed present field
 * cannot fall back to a permissive parseFloat prefix or an editor default.
 * BuildingBlock.java:245–291 strips commas before Integer.parseInt.
 */
export function readBlkInteger(
  tags: BlkTags | undefined,
  name: string,
  typed?: number,
): { readonly present: boolean; readonly value?: number } {
  const lines = findBlkField(tags, name);
  if (lines) {
    return {
      present: true,
      value: parseJavaInt((lines[0] ?? '').replace(/,/g, '')),
    };
  }
  if (typed === undefined) return { present: false };
  return { present: true, value: parseJavaInt(String(typed)) };
}

/**
 * MegaMek 48fcb2f64 BLKFile.java:1950-1958. An explicit armor_tech_level
 * takes precedence even when malformed. Callers can distinguish that case
 * from a genuinely absent field and choose their own chassis fallback.
 */
export function readBlkArmorTechLevel(
  tags: BlkTags | undefined,
  armorTech?: number,
): ReturnType<typeof readBlkInteger> {
  const level = readSupportArmorTechLevel(tags);
  return level.present ? level : readBlkInteger(tags, 'armor_tech', armorTech);
}

/**
 * MegaMek 48fcb2f64 BLKFile.java:484-525. Uniform support armor only
 * consumes armor_tech_level. The parser's armorTech mirrors armor_tech,
 * which the ordinary loader accepts but loadSVArmor ignores.
 */
export function readSupportArmorTechLevel(
  tags: BlkTags | undefined,
): ReturnType<typeof readBlkInteger> {
  return readBlkInteger(tags, 'armor_tech_level');
}

// MegaMek 48fcb2f64, EntityMovementMode.java:50–74,256–305.
// Custom infantry mounts require an exact enum token. BLK motion_type also
// accepts lower case and the older aliases below.
const movementModes = new Set([
  'NONE',
  'BIPED',
  'TRIPOD',
  'QUAD',
  'TRACKED',
  'WHEELED',
  'HOVER',
  'VTOL',
  'NAVAL',
  'HYDROFOIL',
  'SUBMARINE',
  'INF_LEG',
  'INF_MOTORIZED',
  'INF_JUMP',
  'BIPED_SWIM',
  'QUAD_SWIM',
  'WIGE',
  'AERODYNE',
  'SPHEROID',
  'INF_UMU',
  'AEROSPACE',
  'AIRSHIP',
  'STATION_KEEPING',
  'RAIL',
  'MAGLEV',
]);

export function isMovementModeName(value: string): boolean {
  return movementModes.has(value);
}

const aliases = new Map([
  ['MICROCOPTER', 'VTOL'],
  ['MICRO-COPTER', 'VTOL'],
  ['MICROLITE', 'VTOL'],
  ['LEG', 'INF_LEG'],
  ['MOTORIZED', 'INF_MOTORIZED'],
  ['JUMP', 'INF_JUMP'],
  ['GLIDER', 'WIGE'],
  ['UMU', 'INF_UMU'],
  ['SCUBA', 'INF_UMU'],
  ['MOTORIZED SCUBA', 'INF_UMU'],
  ['STATION', 'STATION_KEEPING'],
  ['SATELLITE', 'STATION_KEEPING'],
  ['STATION-KEEPING', 'STATION_KEEPING'],
]);

export function parseBlkMovementMode(value: string | undefined): string {
  const name = trimBlkWhitespace(value ?? '').toUpperCase();
  return isMovementModeName(name) ? name : (aliases.get(name) ?? 'NONE');
}
