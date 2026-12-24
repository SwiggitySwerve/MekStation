import type { ContractTechSide } from '@/types/formats/ArmorTechSide';
import type { ISerializedEquipment } from '@/types/unit/UnitSerialization';

import { ARMOR_IDENTITY_ROWS } from '@/types/formats/ArmorIdentity';
import armorCodes from '@/types/formats/blk-armor-codes.json';
import vocabulary from '@/types/formats/mtf-component-vocabulary.json';
import { entryAt, itemAt } from '@/utils/indexed';

import {
  type MtfLine,
  MtfNumberFormatError,
  mtfLineError,
} from './MTFParser.types';

/** MTF adapter vocabulary, not a replacement for the canonical wire schema.
 * Sources: MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587,
 * Engine.java:317-346; MtfFile.java:387-466,867-905.
 * Gyro, cockpit, heat sink and rules level names live in
 * packages/engine/src/types/formats/mtf-component-vocabulary.json, which the catalog
 * converter also loads (see MTF_COMPONENT_VOCABULARY.md).
 */
const ENGINE_NAMES = [
  ['standard', 'FUSION', 'Fusion Engine'],
  ['xl', 'XL', 'XL Fusion Engine'],
  ['xl clan', 'CLAN_XL', 'XL Fusion Engine (Clan)'],
  ['xxl', 'XXL', 'XXL Fusion Engine'],
  ['light', 'LIGHT', 'Light Fusion Engine'],
  ['compact', 'COMPACT', 'Compact Fusion Engine'],
  ['ice', 'ICE', 'ICE Engine'],
  ['fuel cell', 'FUEL_CELL', 'Fuel Cell Engine'],
  ['fission', 'FISSION', 'Fission Engine'],
  ['battery', 'BATTERY', 'Battery Engine'],
] as const;

/** The `cockpitOrder` rows of the shared vocabulary as [full, short] pairs. */
const COCKPIT_ORDER = vocabulary.cockpitOrder.map(
  (row) => [itemAt(row, 0), itemAt(row, 1)] as const,
);

/** Exact native critical-system identities, separate from equipment aliases.
 * Bare tokens only: critical-cell decorations belong to parseCriticalSlotToken.
 */
const GYRO_SYSTEM_NAMES = Object.keys(vocabulary.gyro).filter((name) =>
  name.endsWith('Gyro'),
);
export const MTF_CRITICAL_SLOT_SYSTEM_NAMES: readonly string[] = [
  ...vocabulary.criticalSlotSystems,
  ...ENGINE_NAMES.map(([, , name]) => name),
  ...GYRO_SYSTEM_NAMES,
  ...COCKPIT_ORDER.map(([name]) => name),
];
const criticalSystemIdentities = new Map(
  MTF_CRITICAL_SLOT_SYSTEM_NAMES.map((name) => [
    name.toLowerCase(),
    name.toLowerCase().replace(/ actuator$/, ''),
  ]),
);
for (const [, , name] of ENGINE_NAMES)
  criticalSystemIdentities.set(name.toLowerCase(), 'engine');
for (const name of GYRO_SYSTEM_NAMES)
  criticalSystemIdentities.set(name.toLowerCase(), 'gyro');
for (const [name] of COCKPIT_ORDER)
  criticalSystemIdentities.set(name.toLowerCase(), 'cockpit');

/** Exact native system identity, including actuator and component-name aliases. */
export function getMTFCriticalSlotSystemIdentity(
  name: string,
): string | undefined {
  return criticalSystemIdentities.get(name.trim().toLowerCase());
}

/** The native writer's spelling of each non-engine fixed-system identity, as
 * every catalog grid writes it (Mek.java getMtf). Topology's short names stay
 * the editor's labels; saved grids use these tokens. */
const CRITICAL_SLOT_SYSTEM_TOKENS: Readonly<Record<string, string>> = {
  'life support': 'Life Support',
  sensors: 'Sensors',
  cockpit: 'Cockpit',
  gyro: 'Gyro',
  shoulder: 'Shoulder',
  'upper arm': 'Upper Arm Actuator',
  'lower arm': 'Lower Arm Actuator',
  hand: 'Hand Actuator',
  hip: 'Hip',
  'upper leg': 'Upper Leg Actuator',
  'lower leg': 'Lower Leg Actuator',
  foot: 'Foot Actuator',
};

/** Canonical native token for a fixed-system identity. */
export function getMTFCriticalSlotSystemToken(
  identity: string,
): string | undefined {
  return lookup(CRITICAL_SLOT_SYSTEM_TOKENS, identity);
}

export function isMTFCriticalSlotSystemName(name: string): boolean {
  return getMTFCriticalSlotSystemIdentity(name) !== undefined;
}

// Armor names are owned by the `armor` section of the shared vocabulary file
// (packages/engine/src/types/formats/ArmorIdentity.ts reads it); nothing here retypes them.
// MegaMek 48fcb2f64 ArmorType.java:521,1051,1108,1139,2069; Mek.java:5385-5403
// writes the `write` names, including Patchwork's distinct global header (its
// location records require additional context).
const ARMOR_MTF_ROWS = ARMOR_IDENTITY_ROWS.flatMap((row) =>
  row.mtf ? [{ tag: row.tag, enumKey: row.enum, mtf: row.mtf }] : [],
);
/** [parse key, tag, write name] for the rows the TypeScript parser reaches by name. */
const ARMOR_NAMES = ARMOR_MTF_ROWS.flatMap(({ tag, mtf }) =>
  mtf.parse === null ? [] : [[mtf.parse, tag, mtf.write] as const],
);

const ENGINE_PARSE_NAMES: Record<string, string> = Object.fromEntries(
  ENGINE_NAMES.map(([name, type]) => [name, type]),
);
ENGINE_PARSE_NAMES['fuel-cell'] = entryAt(ENGINE_PARSE_NAMES, 'fuel cell');
const ARMOR_PARSE_NAMES: Record<string, string> = Object.fromEntries(
  ARMOR_NAMES.map(([name, type]) => [name, type]),
);
ARMOR_PARSE_NAMES[''] = entryAt(ARMOR_PARSE_NAMES, 'standard');

const ENGINE_EXPORT_NAMES: Record<string, string> = Object.fromEntries(
  ENGINE_NAMES.map(([, type, name]) => [type, name]),
);
const ENGINE_EXPORT_ALIASES: Record<string, string> = {
  STANDARD: 'FUSION',
  XL_IS: 'XL',
  XL_CLAN: 'CLAN_XL',
};
// A tag with a `<tag>_CLAN` row in the owner has a Clan variant the parser
// reaches by the word "clan" in the name.
const CLAN_ARMOR_TYPES = ARMOR_MTF_ROWS.filter(({ tag }) =>
  tag.endsWith('_CLAN'),
).map(({ tag }) => tag.slice(0, -'_CLAN'.length));
const ARMOR_EXPORT_NAMES: Record<string, string> = Object.fromEntries(
  ARMOR_MTF_ROWS.map(({ tag, mtf }) => [tag, mtf.write]),
);

/** Canonical MTF armor identities; deliberate legacy aliases are separate. */
export function getMTFArmorIdentities(): readonly string[] {
  return Object.keys(ARMOR_EXPORT_NAMES);
}
// Deliberate legacy export aliases: the editor enum member key where it differs
// from the wire tag (FERRO_FIBROUS_IS, LIGHT_FERRO, HEAVY_FERRO).
const ARMOR_EXPORT_ALIASES: Record<string, string> = Object.fromEntries(
  ARMOR_MTF_ROWS.flatMap(({ tag, enumKey }) =>
    enumKey !== null && enumKey !== tag ? [[enumKey, tag]] : [],
  ),
);
// Export accepts wire identities and deliberate legacy aliases, never parser
// normalization or unknown fallbacks. Own-property checks also reject inherited
// Object names supplied as external component identities.
export function formatEngineType(type: string): string {
  const canonical = Object.prototype.hasOwnProperty.call(
    ENGINE_EXPORT_ALIASES,
    type,
  )
    ? entryAt(ENGINE_EXPORT_ALIASES, type)
    : type;
  if (!Object.prototype.hasOwnProperty.call(ENGINE_EXPORT_NAMES, canonical)) {
    throw new Error(`Unsupported MTF engine identity: ${type}`);
  }
  return entryAt(ENGINE_EXPORT_NAMES, canonical);
}

export function formatArmorType(type: string): string {
  const canonical = Object.prototype.hasOwnProperty.call(
    ARMOR_EXPORT_ALIASES,
    type,
  )
    ? entryAt(ARMOR_EXPORT_ALIASES, type)
    : type;
  if (!Object.prototype.hasOwnProperty.call(ARMOR_EXPORT_NAMES, canonical)) {
    throw new Error(`Unsupported MTF armor identity: ${type}`);
  }
  return entryAt(ARMOR_EXPORT_NAMES, canonical);
}

function lookup(table: Readonly<Record<string, string>>, name: string) {
  return Object.prototype.hasOwnProperty.call(table, name)
    ? table[name]
    : undefined;
}

const unlocatedIds = new Map(
  Object.entries(vocabulary.unlocatedEquipment).map(([id, name]) => [
    name.toLowerCase(),
    id,
  ]),
);

/** MegaMek 48fcb2f64 MtfFile.java:550-551,1224-1235,1735-1737.
 * Unlocated mounts occur separately from both summary weapons and slots. */
export function parseUnlocatedEquipment(
  lines: readonly string[],
): ISerializedEquipment[] {
  const equipment: ISerializedEquipment[] = [];
  for (const line of lines) {
    const match = /^nocrit:([^:]+)(?::\s*(?:none)?)?$/i.exec(line);
    if (!match) continue;
    const id = unlocatedIds.get(itemAt(match, 1).trim().toLowerCase());
    if (id) equipment.push({ id, location: 'Unallocated' });
  }
  return equipment;
}

export function unlocatedEquipmentName(
  item: ISerializedEquipment,
): string | undefined {
  return item.location === 'Unallocated'
    ? lookup(vocabulary.unlocatedEquipment, item.id)
    : undefined;
}

/** A resolved component identity. `defaulted` is set when the pinned loader
 * substituted its default for a string it did not recognise, which the parser
 * reports as a warning and keeps on the unit. */
export interface IMappedComponent {
  readonly type: string;
  readonly defaulted?: boolean;
}

/** MtfFile.java:252-259: an absent, blank or unrecognised gyro loads as
 * Standard (exact full or short name, Mek.getGyroTypeForString). */
export function mapGyroType(gyro: string): IMappedComponent {
  const name = gyro.trim();
  const standard = vocabulary.gyro['Standard Gyro'];
  if (!name) return { type: standard };
  const identity = lookup(vocabulary.gyro, name);
  return identity ? { type: identity } : { type: standard, defaulted: true };
}

/** MtfFile.java:262-269 with Mek.getCockpitTypeForString (Mek.java:4935-4949):
 * (1) an exact full or short name, in Java index order; (2) otherwise the first
 * index whose full or short name is a prefix (how the writer's " (Adv. FCS)"
 * suffix reads back, so a suffixed "Superheavy Tripod Cockpit" matches the short
 * "Superheavy" at index 8 before index 9); (3) otherwise Standard, reported as
 * defaulted. The index order is `cockpitOrder` in the shared vocabulary. */
export function mapCockpitType(cockpit: string): IMappedComponent {
  const name = cockpit.trim();
  const standard = vocabulary.cockpit['Standard Cockpit'];
  if (!name) return { type: standard };
  const order = COCKPIT_ORDER;
  let index = order.findIndex(
    ([full, short]) => name === full || name === short,
  );
  if (index < 0) {
    index = order.findIndex(
      ([full, short]) => name.startsWith(full) || name.startsWith(short),
    );
  }
  if (index < 0) return { type: standard, defaulted: true };
  const identity = lookup(vocabulary.cockpit, itemAt(order, index)[0]);
  if (!identity) {
    throw new Error(
      `MTF vocabulary has no identity for ${itemAt(order, index)[0]}`,
    );
  }
  return { type: identity };
}

/** The pinned writer emits Single, Laser, Compact, IS Double and Clan Double
 * (Mek.java:5351-5362). The loader itself reads the line by keyword, in this
 * order: Laser, Double (Clan or IS from the text, else the unit's own tech
 * base), Compact, otherwise Single (MtfFile.java:366-368, 566-598). */
export function mapHeatSinkType(
  heatSink: string,
  clanUnit: boolean,
): IMappedComponent {
  const name = heatSink.trim();
  if (!name) return { type: vocabulary.heatSink.Single };
  const identity = lookup(vocabulary.heatSink, name);
  if (identity) return { type: identity };
  if (name.includes('Laser')) return { type: vocabulary.heatSink.Laser };
  if (name.includes('Double')) {
    const clan = name.includes('Clan')
      ? true
      : name.includes('IS')
        ? false
        : clanUnit;
    return {
      type: clan
        ? vocabulary.heatSink['Clan Double']
        : vocabulary.heatSink['IS Double'],
    };
  }
  if (name.includes('Compact')) return { type: vocabulary.heatSink.Compact };
  return { type: vocabulary.heatSink.Single, defaulted: true };
}

/** MtfFile.java:828-905 refuses any level outside 1-5. (It also refuses
 * level 1 for a Clan or Mixed tech base; that is not checked here.) With the
 * source `line`, the refusal names it. */
export function mapRulesLevel(level: string, line?: MtfLine): string {
  const rulesLevel = lookup(vocabulary.rulesLevel, level);
  if (rulesLevel !== undefined) return rulesLevel;
  if (line) throw mtfLineError(line, 'rules level must be 1 to 5');
  throw new MtfNumberFormatError(
    `rules level: '${level}' is not a supported level`,
  );
}

/** The engine's side in a Mixed file: the side the engine line names when it is
 * not the chassis side (MtfFile.java:426-466), else the chassis side. */
export function mixedEngineSide(
  chassis: ContractTechSide,
  engine: string,
): ContractTechSide {
  const line = engine.toLowerCase();
  if (chassis === 'CLAN')
    return line.includes('(is)') || line.includes('inner sphere')
      ? 'INNER_SPHERE'
      : 'CLAN';
  return line.includes('(c)') || line.includes('clan')
    ? 'CLAN'
    : 'INNER_SPHERE';
}

/** The numeric code of an armor tag; both sides of one armor share a code. */
export function armorCodeOfType(type: string): number | undefined {
  const tag = type.replace(/_CLAN$/, '');
  const row = Object.entries(armorCodes).find(([, name]) => name === tag);
  return row && Number(row[0]);
}

/** One Patchwork location's armor as Mek.java:5398-5402 writes it. */
export function formatPatchworkArmor(
  code: number,
  side: ContractTechSide,
): string {
  const tag = (armorCodes as Readonly<Record<string, string>>)[String(code)];
  if (!tag) throw new Error(`Unsupported MTF armor code: ${code}`);
  const clan = side === 'CLAN';
  // The global writer names carry their side for Standard; a location says it
  // before the name and in the brackets after it.
  const name = formatArmorType(tag).replace(/\((?:Clan|Inner Sphere)\)$/, '');
  return `${clan ? 'Clan' : 'IS'} ${name}(${clan ? 'Clan' : 'Inner Sphere'})`;
}

export function mapEngineType(engineType: string): string {
  const lower = engineType.toLowerCase();
  const normalized = lower
    .replace(/\./g, '')
    .replace(/^\d+\s+/, '')
    .replace(/\((?:clan|is|inner sphere)\)/g, '')
    .replace(/\b(?:clan|is|inner sphere|large|fusion|engine)\b/g, '')
    .trim()
    .replace(/\s+/g, ' ');
  if (normalized === 'xl')
    return entryAt(
      ENGINE_PARSE_NAMES,
      lower.includes('clan') ? 'xl clan' : 'xl',
    );
  const types = ENGINE_PARSE_NAMES;
  if (Object.prototype.hasOwnProperty.call(types, normalized))
    return entryAt(types, normalized);
  if (!normalized && /\bfusion\b/.test(lower))
    return entryAt(ENGINE_PARSE_NAMES, 'standard');
  return `UNSUPPORTED_ENGINE:${engineType}`;
}

export function mapArmorType(armorType: string): string {
  const lower = armorType.toLowerCase();
  const name = lower
    .replace(/\((?:clan|inner sphere)\)\s*$/, '')
    .replace(/^(?:clan|is)\s+/, '')
    .trim();
  // MtfFile resolves the complete armor name, not a substring. Prototype,
  // patchwork and unrepresented armor must not masquerade as ordinary ferro.
  const types = ARMOR_PARSE_NAMES;
  const type = Object.prototype.hasOwnProperty.call(types, name)
    ? types[name]
    : undefined;
  if (!type) return `UNSUPPORTED_ARMOR:${armorType}`;
  if (lower.includes('clan') && CLAN_ARMOR_TYPES.includes(type)) {
    return `${type}_CLAN`;
  }
  return type;
}
