/** Reads the lines of an MTF file into its header values, weapon list and critical sections. */
import vocabulary from '@/types/formats/mtf-component-vocabulary.json';

import { appendWeaponQuirk } from '../../blk-fields';
import {
  SPACE,
  SourceError,
  parseFloatText,
  parseIntText,
  repr,
  strip,
  truncate,
} from '../../python-values';
import { armorCode, mechLocation } from './names';

export interface ListedWeapon {
  readonly name: string;
  readonly location: string;
}

export interface MtfSource {
  /** The last value of every `key: value` line, by key in lower case with `_` for a space. */
  readonly text: Map<string, string>;
  readonly weapons: ListedWeapon[];
  /** The slot lines of each critical section, by the name the file gives it. */
  readonly criticals: Map<string, string[]>;
  /** Background texts; a field that the contract does not have is kept too. */
  readonly fluff: Map<string, string>;
  /** Armor points by the location code of the line, for example `RTL`. */
  readonly armorPoints: Map<string, number>;
  /** The armor code of each location of a Patchwork unit. */
  readonly armorCodes: Map<string, number>;
  /** The `<code> structure` lines of a FrankenMek, by code in lower case. */
  readonly structures: Map<string, string>;
  readonly quirks: string[];
  readonly weaponQuirks: Map<string, string[]>;
  readonly systemManufacturers: Map<string, string>;
  /** The ids of equipment that has no location. */
  readonly unlocated: string[];
  tonnage: number;
  mulId?: number;
  clanName?: string;
  baseChassisHeatSinks?: number;
  riscHeatSinkOverrideKit?: boolean;
}

const FLUFF_HEADER =
  /^(overview|capabilities|deployment|history|variants|notable_pilots|notes):/i;

// MtfFile.java:277-282,1645-1648, Mek.java:233: the text after the colon must
// be exactly this, and the last of several lines counts.
const HEAT_SINK_KIT = 'heat sink kit:';
const RISC_KIT = 'RISC Heat Sink Override Kit';

const SECTIONS: ReadonlySet<string> = new Set([
  'Head',
  'Center Torso',
  'Left Torso',
  'Right Torso',
  'Left Arm',
  'Right Arm',
  'Left Leg',
  'Right Leg',
  'Center Leg',
]);
const QUAD_LEG = /^(?:FRONT|REAR)_(?:LEFT|RIGHT)_LEG$/;

function isSection(name: string): boolean {
  return SECTIONS.has(name) || QUAD_LEG.test(mechLocation(name));
}

const UNLOCATED: ReadonlyMap<string, string> = new Map(
  Object.entries(vocabulary.unlocatedEquipment).map(([id, name]) => [
    name.toLowerCase(),
    id,
  ]),
);

// The comma in "Rifle (Cannon, Heavy)" does not end the name.
const WEAPON_COMMA = new RegExp(`,[${SPACE}]*(?![^()]*\\))`);
const WEAPON_COUNT = new RegExp(`^(?:ammo|shots?)[${SPACE}]*:`, 'i');

/** Reads `Medium Laser, Left Arm, Ammo:12`; undefined for a line without a name. */
function readWeapon(line: string): ListedWeapon | undefined {
  const [name, ...rest] = line.split(WEAPON_COMMA).map(strip);
  if (!name) return undefined;
  const location = rest.find((part) => part && !WEAPON_COUNT.test(part));
  return { name, location: location ?? 'Unknown' };
}

/** Reads the points of a location, and in a Patchwork unit its type (MtfFile.java:478-483). */
function readArmor(source: MtfSource, key: string, value: string): void {
  const code = strip(key.replaceAll('_armor', '').replaceAll('armor', ''));
  const isPatchwork = source.text.get('armor')?.toLowerCase() === 'patchwork';
  const cut = isPatchwork ? value.lastIndexOf(':') : -1;
  const points = parseIntText(value.slice(cut + 1));
  if (points === undefined) return;
  source.armorPoints.set(code.toUpperCase(), points);
  if (cut >= 0)
    source.armorCodes.set(
      mechLocation(code.toUpperCase()),
      armorCode(value.slice(0, cut)),
    );
}

/** Splits a text at its first colon; the second part is empty without one. */
function splitColon(text: string): [string, string] {
  const colon = text.indexOf(':');
  if (colon < 0) return [text, ''];
  return [text.slice(0, colon), text.slice(colon + 1)];
}

/** Reads one `key: value` line. A malformed value is ignored where Python ignores it. */
function readValue(source: MtfSource, key: string, value: string): void {
  source.text.set(key, value);
  if (key === 'nocrit') {
    // MtfFile.java:1224-1235. CASE with a location goes another way.
    const [name, location] = splitColon(value).map((part) =>
      strip(part).toLowerCase(),
    );
    const id = UNLOCATED.get(name);
    if (id && (location === '' || location === 'none'))
      source.unlocated.push(id);
  } else if (key === 'mass') {
    const mass = parseFloatText(value) ?? 0;
    source.tonnage = Number.isNaN(mass) ? 0 : truncate(mass);
  } else if (key === 'mul_id') {
    source.mulId = parseIntText(value) ?? source.mulId;
  } else if (key === 'clanname') {
    // A blank name is no name (Mek.java:5155).
    source.clanName = value || source.clanName;
  } else if (key === 'base_chassis_heat_sinks') {
    // MtfFile.java:371 fails on such a line too.
    const count = parseIntText(value);
    if (count === undefined)
      throw new SourceError(
        `Invalid base chassis heat sinks value: ${repr(value)}`,
      );
    source.baseChassisHeatSinks = count;
  } else if (key.endsWith('_structure')) {
    source.structures.set(key.slice(0, -'_structure'.length), value);
  } else if (key !== 'armor' && key.endsWith('armor')) {
    readArmor(source, key, value);
  } else if (key === 'quirk') {
    source.quirks.push(value);
  } else if (key === 'weaponquirk') {
    appendWeaponQuirk(source.weaponQuirks, value);
  } else if (key === 'systemmanufacturer' && value.includes(':')) {
    const [system, maker] = splitColon(value).map(strip);
    source.systemManufacturers.set(system, maker);
  }
}

/** Reads a whole file; the order of the checks for one line decides what the line is. */
export function readMtf(lines: readonly string[]): MtfSource {
  const source: MtfSource = {
    text: new Map(),
    weapons: [],
    criticals: new Map(),
    fluff: new Map(),
    armorPoints: new Map(),
    armorCodes: new Map(),
    structures: new Map(),
    quirks: [],
    weaponQuirks: new Map(),
    systemManufacturers: new Map(),
    unlocated: [],
    tonnage: 0,
  };
  let section: string | undefined;
  let slots: string[] = [];
  let inWeapons = false;
  let fluff: { readonly field: string; readonly lines: string[] } | undefined;

  const saveSection = () => {
    if (section && slots.length > 0) source.criticals.set(section, slots);
  };
  const endFluff = () => {
    if (fluff) source.fluff.set(fluff.field, strip(fluff.lines.join('\n')));
    fluff = undefined;
  };

  for (const line of lines.map(strip)) {
    if (!line || line.startsWith('#')) {
      endFluff();
      continue;
    }
    const field = FLUFF_HEADER.exec(line)?.[1];
    if (field) {
      endFluff();
      const first = strip(line.slice(field.length + 1));
      fluff = { field: field.toLowerCase(), lines: [first] };
    } else if (fluff) {
      fluff.lines.push(line);
    } else if (line.toLowerCase().startsWith(HEAT_SINK_KIT)) {
      source.riscHeatSinkOverrideKit =
        line.slice(HEAT_SINK_KIT.length) === RISC_KIT;
    } else if (line.indexOf(':') === line.length - 1) {
      // Another header ends nothing: the lines after it still belong to the section.
      saveSection();
      const name = line.slice(0, -1);
      if (isSection(name)) {
        section = name;
        slots = [];
        inWeapons = false;
      }
    } else if (line.toLowerCase().startsWith('weapons:')) {
      saveSection();
      section = undefined;
      slots = [];
      inWeapons = true;
    } else if (inWeapons) {
      const weapon = line.includes(',') ? readWeapon(line) : undefined;
      if (weapon) source.weapons.push(weapon);
    } else if (
      line.includes(':') &&
      // `Tool:SIZE:3.0` is a slot.
      !(section && line.toUpperCase().includes(':SIZE:'))
    ) {
      const [key, value] = splitColon(line).map(strip);
      readValue(source, key.toLowerCase().replaceAll(' ', '_'), value);
    } else if (section) {
      slots.push(line);
    }
  }
  saveSection();
  endFluff();
  return source;
}
