/**
 * Where MegaMek 48fcb2f64 keeps the technology facts of what the equipment
 * catalog has no record for: engines, gyros, cockpits, armor and structure.
 * Keys are `<system>/<our type name>`, the names of our construction types.
 * Sensors, life support, actuators and the places of vehicles are parts only
 * MekHQ knows; their keys are their names.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { advancementsIn, approximatesIn } from './availability/sources.mjs';

const MEKHQ = 'e7adc2c6f3b17ec8ad243d30843e22207fe935e4';
const MEKHQ_PARTS = 'MekHQ/src/mekhq/campaign/parts/';
/** `[file, constant]` of each part only MekHQ has. */
const MEKHQ_SYSTEMS = {
  Sensors: ['Part.java', 'TA_GENERIC'],
  'Life Support': ['Part.java', 'TA_GENERIC'],
  Actuator: ['meks/MekActuator.java', 'TA_STANDARD'],
  'Superheavy Actuator': ['meks/MekActuator.java', 'TA_SUPERHEAVY'],
  'Vehicle Location': ['TankLocation.java', 'TECH_ADVANCEMENT'],
  Rotor: ['Rotor.java', 'TECH_ADVANCEMENT'],
};
export const mekhqSource = `MekHQ ${MEKHQ} (${MEKHQ_PARTS}: ${[...new Set(Object.values(MEKHQ_SYSTEMS).map(([file]) => file))].join(', ')}), https://github.com/MegaMek/mekhq`;

/**
 * MekHQ's files by `mekhq/<file>`, from a checkout of it or from the pinned
 * commit, kept in the cache `loadSources` uses.
 */
export async function loadMekhqSources(root, checkout) {
  const read = async (file) => {
    if (checkout)
      return readFile(path.join(checkout, MEKHQ_PARTS, file), 'utf8');
    const cache = new URL(
      `../.cache/equipment-availability/mekhq-${MEKHQ}/${file}`,
      root,
    );
    try {
      return await readFile(cache, 'utf8');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    const response = await fetch(
      `https://raw.githubusercontent.com/MegaMek/mekhq/${MEKHQ}/${MEKHQ_PARTS}${file}`,
    );
    if (!response.ok)
      throw new Error(`MekHQ download failed: ${response.status}`);
    const java = await response.text();
    await mkdir(new URL('.', cache), { recursive: true });
    await writeFile(cache, java);
    return java;
  };
  const files = [
    ...new Set(Object.values(MEKHQ_SYSTEMS).map(([file]) => file)),
  ];
  return Object.fromEntries(
    await Promise.all(
      files.map(async (file) => [`mekhq/${file}`, await read(file)]),
    ),
  );
}

const ENGINE = 'equipment/Engine.java';
const MEK = 'units/Mek.java';
const ARMOR = 'equipment/ArmorType.java';
const MISC = 'equipment/MiscType.java';

/** Engine.java getTechAdvancement; a large engine is rated above 400 (:260). */
const ENGINES = {
  'Standard Fusion': ['STANDARD_FUSION_TA', 'LARGE_FUSION_TA'],
  'XL Engine (IS)': ['IS_XL_TA', 'LARGE_IS_XL_TA'],
  'XL Engine (Clan)': ['CLAN_XL_TA', 'LARGE_CLAN_XL_TA'],
  'Light Engine': ['LIGHT_FUSION_TA', 'LARGE_LIGHT_FUSION_TA'],
  'XXL Engine': ['IS_XXL_TA', 'LARGE_IS_XXL_TA'],
  'XXL Engine (Clan)': ['CLAN_XXL_TA', 'LARGE_CLAN_XXL_TA'],
  'Compact Engine': ['COMPACT_FUSION_TA'],
  'Internal Combustion': ['STANDARD_ICE_TA', 'LARGE_ICE_TA'],
  'Fuel Cell': ['FUEL_CELL_TA'],
  Fission: ['FISSION_TA'],
};

/** Mek.java GYRO_TA and COCKPIT_TA, by the constants that index them. */
const GYROS = {
  'Standard Gyro': 'GYRO_STANDARD',
  'XL Gyro': 'GYRO_XL',
  'Compact Gyro': 'GYRO_COMPACT',
  'Heavy-Duty Gyro': 'GYRO_HEAVY_DUTY',
  'Superheavy Gyro': 'GYRO_SUPERHEAVY',
};
const COCKPITS = {
  Standard: 'COCKPIT_STANDARD',
  Small: 'COCKPIT_SMALL',
  'Command Console': 'COCKPIT_COMMAND_CONSOLE',
  'Torso-Mounted': 'COCKPIT_TORSO_MOUNTED',
  Primitive: 'COCKPIT_PRIMITIVE',
  Industrial: 'COCKPIT_INDUSTRIAL',
  Superheavy: 'COCKPIT_SUPERHEAVY',
  Interface: 'COCKPIT_INTERFACE',
  'Virtual Reality Piloting Pod': 'COCKPIT_VRRP',
  'Primitive Industrial': 'COCKPIT_PRIMITIVE_INDUSTRIAL',
  Dual: 'COCKPIT_DUAL',
  Tripod: 'COCKPIT_TRIPOD',
  QuadVee: 'COCKPIT_QUADVEE',
  'Superheavy Tripod': 'COCKPIT_SUPERHEAVY_TRIPOD',
  'Superheavy Industrial': 'COCKPIT_SUPERHEAVY_INDUSTRIAL',
  'Superheavy Command Console': 'COCKPIT_SUPERHEAVY_COMMAND_CONSOLE',
  'Small Command Console': 'COCKPIT_SMALL_COMMAND_CONSOLE',
  'Tripod Industrial': 'COCKPIT_TRIPOD_INDUSTRIAL',
  'Superheavy Tripod Industrial': 'COCKPIT_SUPERHEAVY_TRIPOD_INDUSTRIAL',
};

const ARMORS = {
  Standard: 'createStandardArmor',
  'Ferro-Fibrous (IS)': 'createISFerroFibrous',
  'Ferro-Fibrous (Clan)': 'createClanFerroFibrous',
  'Ferro-Fibrous Prototype': 'createFerroFibrousPrototype',
  'Light Ferro-Fibrous': 'createLightFerroFibrous',
  'Heavy Ferro-Fibrous': 'createHeavyFerroFibrous',
  Stealth: 'createMekStealth',
  Reactive: 'createISReactive',
  'Reactive (Clan)': 'createClanReactive',
  Reflective: 'createISReflective',
  'Reflective (Clan)': 'createClanReflective',
  Hardened: 'createHardenedArmor',
  'Ferro-Lamellor': 'createFerroLamellorArmor',
  'Ballistic-Reinforced': 'createBallisticReinforced',
  Commercial: 'createCommercialArmor',
  Industrial: 'createIndustrialArmor',
  'Heavy Industrial': 'createHeavyIndustrialArmor',
  Primitive: 'createPrimitiveArmor',
  'Impact-Resistant': 'createImpactResistant',
  'Heat-Dissipating': 'createHeatDissipating',
  'Anti-Penetrative Ablation': 'createAntiPenetrativeAblation',
};

/** EquipmentType.java getStructureTechAdvancement (:1155). */
const STRUCTURES = {
  'Endo Steel (IS)': 'createISEndoSteel',
  'Endo Steel (Clan)': 'createCLEndoSteel',
  'Endo-Composite': 'createISEndoComposite',
  Reinforced: 'createReinforcedStructure',
  Composite: 'createISCompositeStructure',
  Industrial: 'createIndustrialStructure',
};

/** The text from `start` up to the next `end`. */
function between(java, start, end, what) {
  const from = java.search(start);
  const length = from < 0 ? -1 : java.slice(from + 1).search(end);
  if (length < 0) throw new Error(`Missing ${what}`);
  return java.slice(from, from + 1 + length);
}

const constant = (sources, file, name) =>
  between(
    sources[file],
    new RegExp(`static final TechAdvancement ${name} =`),
    /;/,
    `${file}#${name}`,
  );

const factory = (sources, file, name) =>
  between(
    sources[file],
    new RegExp(`static \\w+ ${name}\\(\\)`),
    /return \w+;/,
    `${file}#${name}`,
  );

/** One entry of an array of advancements, by the constant that indexes it. */
function indexed(sources, array, name) {
  const java = sources[MEK];
  const index = Number(
    java.match(new RegExp(`static final int ${name} = (\\d+);`))?.[1],
  );
  const text = between(
    java,
    new RegExp(`static final TechAdvancement\\[\\] ${array} =`),
    /\};/,
    `${MEK}#${array}`,
  );
  const entry = text.split('new TechAdvancement(').slice(1)[index];
  if (!entry) throw new Error(`Missing ${MEK}#${array}[${name}]`);
  return `new TechAdvancement(${entry}`;
}

/** The records of all systems, in the shape `factsOf` reads. */
export function systemRecords(sources) {
  const constants = new Map(
    Array.from(
      sources['interfaces/ITechnology.java'].matchAll(
        /\bint\s+(DATE_\w+)\s*=\s*(-?\d+)\s*;/g,
      ),
      ([, name, value]) => [`ITechnology.${name}`, value],
    ),
  );
  const record = (key, java) => {
    const text = java.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, ' ');
    return {
      key,
      java: text,
      tech: [...text.matchAll(/TechBase\.(IS|CLAN|ALL)\b/g)].at(-1)?.[1],
      advancements: advancementsIn(text, constants, key),
      approximates: approximatesIn(text, key),
    };
  };
  const all = (table, read) =>
    Object.entries(table).map(([type, name]) => [type, read(name)]);
  return [
    ...Object.entries(ENGINES).flatMap(([type, names]) =>
      names.map((name, large) =>
        record(
          `engine/${type}${large ? '/large' : ''}`,
          constant(sources, ENGINE, name),
        ),
      ),
    ),
    ...all(GYROS, (name) => indexed(sources, 'GYRO_TA', name)).map(
      ([type, java]) => record(`gyro/${type}`, java),
    ),
    ...all(COCKPITS, (name) => indexed(sources, 'COCKPIT_TA', name)).map(
      ([type, java]) => record(`cockpit/${type}`, java),
    ),
    ...all(ARMORS, (name) => factory(sources, ARMOR, name)).map(
      ([type, java]) => record(`armor/${type}`, java),
    ),
    record(
      'structure/Standard',
      constant(
        sources,
        'equipment/EquipmentType.java',
        'TA_STANDARD_STRUCTURE',
      ),
    ),
    ...all(STRUCTURES, (name) => factory(sources, MISC, name)).map(
      ([type, java]) => record(`structure/${type}`, java),
    ),
    ...Object.entries(MEKHQ_SYSTEMS).map(([name, [file, field]]) =>
      record(name, constant(sources, `mekhq/${file}`, field)),
    ),
  ];
}
