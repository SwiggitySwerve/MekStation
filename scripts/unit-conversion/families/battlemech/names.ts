/**
 * What the names in an MTF file mean in the unit contract.
 *
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587. The app's MTF parser reads
 * some names more leniently (MTFVocabulary.ts), so only its tables are used.
 */
import {
  MTF_LOCATION_CODES,
  mapStructureType,
} from '@/services/conversion/MTFParser.mapping';
import { ARMOR_IDENTITY_ROWS } from '@/types/formats/ArmorIdentity';
import armorCodes from '@/types/formats/blk-armor-codes.json';
import vocabulary from '@/types/formats/mtf-component-vocabulary.json';

import { SPACE, SourceError, repr, strip } from '../../python-values';

type Names = ReadonlyMap<string, string>;

const TECH_BASES: Names = new Map([
  ['CL', 'CLAN'],
  ['Mixed (IS Chassis)', 'MIXED'],
  ['1', 'CLAN'],
  ['2', 'MIXED'],
]);
const TECH_BASES_ANY_CASE: Names = new Map([
  ['clan', 'CLAN'],
  ['clan level 2', 'CLAN'],
  ['clan level 3', 'CLAN'],
  ['mixed', 'MIXED'],
  ['mixed (clan chassis)', 'MIXED'],
  ['both', 'BOTH'],
]);

/** The tech base; every name that is not listed is Inner Sphere. */
export function techBase(value: string): string {
  const name = strip(value);
  return (
    TECH_BASES.get(name) ??
    TECH_BASES_ANY_CASE.get(name.toLowerCase()) ??
    'INNER_SPHERE'
  );
}

const MIXED_CHASSIS = new RegExp(
  `^Mixed[${SPACE}]*\\((IS|Clan)[${SPACE}]+Chassis\\)$`,
  'i',
);

/** The chassis side of a Mixed unit that states one (MtfFile.java:867-902). */
export function chassisSide(value: string): string | undefined {
  const side = MIXED_CHASSIS.exec(strip(value))?.[1];
  return side && techBase(side);
}

/**
 * The engine side of such a unit: the engine line names the other side or it is
 * the chassis side (MtfFile.java:387-392, Entity.java:13668-13674).
 */
export function engineSide(chassis: string, engine: string): string {
  const line = engine.toLowerCase();
  const names = (...marks: string[]) =>
    marks.some((mark) => line.includes(mark));
  if (chassis === 'CLAN')
    return names('(is)', 'inner sphere') ? 'INNER_SPHERE' : 'CLAN';
  return names('(c)', 'clan') ? 'CLAN' : 'INNER_SPHERE';
}

const RULES_LEVELS: Names = new Map([
  ...Object.entries(vocabulary.rulesLevel),
  // An alias of the converters, not a level in the source.
  ['0', 'INTRODUCTORY'],
  ['Introductory', 'INTRODUCTORY'],
  ['Standard', 'STANDARD'],
  ['Advanced', 'ADVANCED'],
  ['Experimental', 'EXPERIMENTAL'],
  ['Unofficial', 'UNOFFICIAL'],
]);

/** A level by its name or its first digit (MtfFile.java:828-902). */
export function rulesLevel(value: string): string {
  const name = strip(value);
  const digit = /\p{Nd}/u.exec(name)?.[0] ?? '';
  return RULES_LEVELS.get(name) ?? RULES_LEVELS.get(digit) ?? 'STANDARD';
}

const ENGINES: Names = new Map([
  ['Extra-Light Engine', 'XL'],
  ['XXL Engine(Clan)', 'CLAN_XXL'],
  ['1', 'XL'],
  ['2', 'LIGHT'],
  ['3', 'COMPACT'],
  ['4', 'CLAN_XL'],
  ['5', 'XXL'],
]);
/** The first word that a name contains decides. */
const ENGINE_WORDS: readonly (readonly [word: RegExp, type: string])[] = [
  [/XXL/, 'XXL'],
  [/XL.*CLAN|CLAN.*XL/s, 'CLAN_XL'],
  [/XL/, 'XL'],
  [/LIGHT/, 'LIGHT'],
  [/COMPACT/, 'COMPACT'],
  [/ICE|COMBUSTION/, 'ICE'],
  [/FUEL|CELL/, 'FUEL_CELL'],
  [/FISSION/, 'FISSION'],
];

export function engineType(value: string): string {
  const name = strip(value);
  const listed = ENGINES.get(name);
  if (listed) return listed;
  const upper = name.toUpperCase();
  return ENGINE_WORDS.find(([word]) => word.test(upper))?.[1] ?? 'FUSION';
}

const GYROS: Names = new Map([
  ...Object.entries(vocabulary.gyro),
  ['Extra-Light Gyro', 'XL'],
  ['Heavy-Duty Gyro', 'HEAVY_DUTY'],
  ['Super Heavy Gyro', 'SUPERHEAVY'],
  ['0', 'STANDARD'],
  ['1', 'XL'],
  ['2', 'COMPACT'],
  ['3', 'HEAVY_DUTY'],
  ['4', 'SUPERHEAVY'],
]);
const COCKPITS: Names = new Map([
  ...Object.entries(vocabulary.cockpit),
  ['Torso Cockpit', 'TORSO_MOUNTED'],
  ['VRRP', 'VRRP'],
]);
const HEAT_SINKS: Names = new Map([
  ...Object.entries(vocabulary.heatSink),
  // MegaMek takes the side of a bare "Double" from the unit (MtfFile.java:581-594).
  ['Double', 'DOUBLE'],
  ['Single Heat Sink', 'SINGLE'],
  ['Single Heat Sinks', 'SINGLE'],
  ['Double Heat Sink', 'DOUBLE'],
  ['Double Heat Sinks', 'DOUBLE'],
  ['Double (IS)', 'DOUBLE'],
  ['Double (Clan)', 'DOUBLE_CLAN'],
  ['Clan Double Heat Sink', 'DOUBLE_CLAN'],
  ['Compact Heat Sink', 'COMPACT'],
  ['Laser Heat Sink', 'LASER'],
]);
const ARMORS: Names = new Map(
  ARMOR_IDENTITY_ROWS.flatMap(({ tag, mtf }) =>
    (mtf?.spellings ?? []).map((spelling) => [spelling, tag] as const),
  ),
);

/** A listed name, or `blank` for an empty one. Any other name is an error, never a guess. */
function listed(names: Names, value: string, part: string, blank?: string) {
  const name = strip(value);
  const type = name ? names.get(name) : blank;
  if (type === undefined)
    throw new SourceError(`UNSUPPORTED_${part}: ${repr(value)}`);
  return type;
}

/** Only a blank name is Standard (MtfFile.java:252-259). */
export function gyroType(value: string): string {
  return listed(GYROS, value, 'GYRO', 'STANDARD');
}

/** Only a blank name is Standard (MtfFile.java:262-269). */
export function cockpitType(value: string): string {
  return listed(COCKPITS, value, 'COCKPIT', 'STANDARD');
}

/** Only a blank name is Single; the names of Mek.java:5351-5362. */
export function heatSinkType(value: string): string {
  return listed(HEAT_SINKS, value, 'HEAT_SINK', 'SINGLE');
}

/** MtfFile.java:414-483, EquipmentType.java:85-111. */
export function armorType(value: string): string {
  return listed(ARMORS, value, 'ARMOR');
}

/** The first armor code of a name; Clan armor has the code of its Inner Sphere type. */
export function armorCode(value: string): number {
  const type = armorType(value).replace(/_CLAN$/, '');
  const row = Object.entries(armorCodes).find(([, name]) => name === type);
  if (!row) throw new SourceError(`${type} has no armor code`);
  return Number(row[0]);
}

/** The structure of the whole unit, or of one FrankenMek location when `code` names it. */
export function structureType(
  value: string,
  code?: string,
  clan?: boolean,
): string {
  try {
    return mapStructureType(value, code, clan);
  } catch (error) {
    throw new SourceError(error instanceof Error ? error.message : '');
  }
}

const FRONT_CODES: Names = new Map(Object.entries(MTF_LOCATION_CODES));
const LOCATION_CODES: Names = new Map([
  ...FRONT_CODES,
  ['CTR', 'CENTER_TORSO_REAR'],
  ['RTC', 'CENTER_TORSO_REAR'],
  ['LTR', 'LEFT_TORSO_REAR'],
  ['RTL', 'LEFT_TORSO_REAR'],
  ['RTR', 'RIGHT_TORSO_REAR'],
]);
/** The codes that count in any letter case; the codes of quad legs do not. */
const ANY_CASE_CODE = /^((?:la|ra|[lrc]t|hd|[lrc]l)|rt[lrc])(?: armor)?$/i;

/** The location of a code in any letter case, without the rear codes of armor. */
export function codeLocation(code: string): string | undefined {
  return FRONT_CODES.get(code.toUpperCase());
}

/** The contract name of a location that a file writes as a name or a code. */
export function mechLocation(value: string): string {
  const name = strip(value);
  const code = ANY_CASE_CODE.exec(name)?.[1]?.toUpperCase() ?? name;
  const rear = /^(Center|Left|Right) Torso \(Rear\)$/.exec(name)?.[1];
  if (rear) return `${rear.toUpperCase()}_TORSO_REAR`;
  return LOCATION_CODES.get(code) ?? name.toUpperCase().replaceAll(' ', '_');
}

/** The first of these words in the text decides (MtfFile.java:283-310). */
export function configuration(value: string): string {
  const words = ['QuadVee', 'Quad', 'LAM', 'Tripod'];
  return words.find((word) => value.includes(word)) ?? 'Biped';
}
