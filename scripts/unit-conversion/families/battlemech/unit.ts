import { mixedEngineSide } from '@/services/conversion/MTFVocabulary';

/**
 * Builds a BattleMech from the lines of its MTF file.
 *
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587, MtfFile.java.
 */
import type { Unit, Warn } from '../../catalog';
import type { JsonObject, JsonValue } from '../../json';
import type { ListedWeapon, MtfSource } from './lines';
import type { Mount } from './weapons';

import { SPACE, SourceError, parseIntText, strip } from '../../python-values';
import { equipmentId, eraOfYear, unitId } from '../../tables';
import { readMtf } from './lines';
import {
  armorType,
  chassisSide,
  cockpitType,
  codeLocation,
  configuration,
  engineType,
  gyroType,
  heatSinkType,
  mechLocation,
  rulesLevel,
  structureType,
  techBase,
} from './names';
import { addSlotWeapons, nameKey } from './weapons';

/** The slot lines of each section by contract location, and as many as the file has. */
type Sections = ReadonlyMap<string, readonly string[]>;

const ENGINE = new RegExp(`^(\\d+)[${SPACE}]*([^\\n]*?)(?:\\(([^)]+)\\))?$`);

/** Reads `300 Fusion Engine(IS)`. */
function readEngine(line: string | undefined, side: string | undefined) {
  const [, rating, name = '', maker] = ENGINE.exec(line ?? '') ?? [];
  const written = maker ? `${strip(name)}(${maker})` : name;
  const type = engineType(rating ? written : (line ?? 'Fusion'));
  // The side rule decides for XL, so that the engine and its side agree.
  const isXl = type === 'XL' || type === 'CLAN_XL';
  const sideType = side === 'CLAN' ? 'CLAN_XL' : 'XL';
  return {
    type: side && isXl ? sideType : type,
    rating: parseIntText(rating ?? '') ?? 0,
  };
}

const HEAT_SINKS = new RegExp(`^(\\d+)[${SPACE}]*([^\\n]*)`);

/** Reads `20 Single`; ten Single ones without a count. */
function readHeatSinks(line: string | undefined): JsonObject {
  const [, count = '10', type = ''] = HEAT_SINKS.exec(line ?? '') ?? [];
  return { type: heatSinkType(type), count: parseIntText(count) };
}

const CLAN_CHASSIS = new RegExp(
  `^(?:Clan|Mixed[${SPACE}]*\\(Clan Chassis\\))$`,
  'i',
);

/**
 * The structure. A FrankenMek also has the tonnage and type that each location
 * comes from (MtfFile.java:362-411,669-702): `<type>:<tonnage>`, or only the
 * tonnage. With Hybrid structure a tonnage alone states no type.
 */
function readStructure({ text, structures }: MtfSource): JsonObject {
  const name = text.get('structure') ?? 'Standard';
  const type = structureType(name);
  if (!text.get('config')?.includes('FrankenMek')) return { type };
  const isHybrid = name.toLowerCase() === 'hybrid';
  const isClan = CLAN_CHASSIS.test(text.get('techbase') ?? '');
  const tonnages = new Map<string, number>();
  const types = new Map<string, string>();
  for (const [code, value] of structures) {
    const location = codeLocation(code);
    if (!location || !value) continue;
    const colon = value.lastIndexOf(':');
    const raw = value.slice(colon + 1);
    const tonnage = parseIntText(raw);
    if (tonnage === undefined)
      throw new SourceError(
        `Invalid FrankenMek structure tonnage for ${code}: ${raw}`,
      );
    tonnages.set(location, tonnage);
    if (colon >= 0 || !isHybrid) {
      const donor = colon >= 0 ? strip(value.slice(0, colon)) : name;
      types.set(location, structureType(donor, code, isClan));
    }
  }
  return {
    type,
    locationTonnage: tonnages.size > 0 ? tonnages : undefined,
    typeByLocation: types,
  };
}

/** The codes with a contract name; a quad leg keeps its code, as the catalog has it. */
const ARMOR_CODE = /^(?:[LR]A|[LRC]T|HD|[LRC]L|RT[LRC])$/;

/** Armor points by location; a torso with a rear line has front and rear points. */
function readArmorPoints(
  points: ReadonlyMap<string, number>,
): ReadonlyMap<string, JsonValue> {
  const named = [...points].map(
    ([code, value]) =>
      [ARMOR_CODE.test(code) ? mechLocation(code) : code, value] as const,
  );
  const armor = new Map<string, JsonValue>(
    named.filter(([location]) => !location.includes('REAR')),
  );
  for (const [location, rear] of named) {
    const front = armor.get(location.replaceAll('_REAR', ''));
    if (location.includes('REAR') && typeof front === 'number')
      armor.set(location.replaceAll('_REAR', ''), { front, rear });
  }
  return armor;
}

const REAR_MARK = new RegExp(`[${SPACE}]*\\((?:r|rear)\\)[${SPACE}]*`, 'gi');
const SLOT_MARK = new RegExp(
  `[${SPACE}]*\\((?:omnipod|armored)\\)[${SPACE}]*`,
  'gi',
);
const ONE_SHOT_SRM = new RegExp(`^(IS|CL)SRM4[${SPACE}]*\\(?OS\\)?$`, 'i');

function slotName(text: string): string {
  return strip(text.replace(SLOT_MARK, ' '));
}

/** The list writes `SRM 4 (OS)` for both sides; the slots of the location tell which one it is. */
function oneShotSrm(slots: readonly string[]): string | undefined {
  const sides = new Set(
    slots.flatMap(
      (text) => ONE_SHOT_SRM.exec(slotName(text))?.[1]?.toLowerCase() ?? [],
    ),
  );
  const [side] = sides;
  return sides.size === 1 ? `${side}srm4-os` : undefined;
}

function readListed(weapon: ListedWeapon, sections: Sections): Mount {
  const location = mechLocation(weapon.location);
  const id = equipmentId(strip(weapon.name.replace(REAR_MARK, ' ')));
  const sided =
    id === 'srm-4-os' ? oneShotSrm(sections.get(location) ?? []) : undefined;
  return {
    id: sided ?? id,
    location,
    isRearMounted: /\((?:r|rear)\)/i.test(weapon.name) || undefined,
  };
}

function isChaffPod(name: string): boolean {
  return /^(?:is)?chaffpod$/.test(name);
}

/** One chaff pod for each location that has one in its slots and none in the list. */
function addChaffPods(listed: readonly Mount[], sections: Sections): Mount[] {
  const known = new Set(
    listed
      .filter(
        ({ id, isRearMounted }) => !isRearMounted && isChaffPod(nameKey(id)),
      )
      .map(({ location }) => location),
  );
  const added = [...sections]
    .filter(
      ([location, slots]) =>
        !known.has(location) &&
        slots
          .flatMap((text) => text.split('|'))
          .some((text) =>
            isChaffPod(slotName(text).toLowerCase().replaceAll(' ', '')),
          ),
    )
    .map(([location]) => ({ id: 'chaffpod', location }));
  return [...listed, ...added];
}

const SIX_SLOTS = /^HEAD$|_LEG$/;

/** The slots of one location, cut or filled up to the number it has. */
function fillSlots(location: string, slots: readonly string[]) {
  const size = SIX_SLOTS.test(location) ? 6 : 12;
  return Array.from({ length: size }, (_, index) => {
    const text = slots[index];
    return text === undefined || text === '-Empty-' ? null : text;
  });
}

/** The background texts, or undefined for a file without any; the makers alone do not count. */
function readFluff({ fluff, text, systemManufacturers }: MtfSource) {
  if (fluff.size === 0) return undefined;
  return {
    overview: fluff.get('overview'),
    capabilities: fluff.get('capabilities'),
    history: fluff.get('history'),
    deployment: fluff.get('deployment'),
    manufacturer: text.get('manufacturer'),
    primaryFactory: text.get('primaryfactory'),
    systemManufacturer:
      systemManufacturers.size > 0 ? systemManufacturers : undefined,
  };
}

/**
 * These files state jump MP and have no jet. MegaMek counts a mek's jets
 * (Mek.java:2013-2019), so the owner had the catalog hold 0 for these two.
 */
const NO_JET_DESIGNS: ReadonlySet<string> = new Set([
  'hatamoto-kaeru-htm-35x',
  'spindrift-aquatic-securitymech-sdt-1a',
]);

/** Converts the lines of one file; undefined for a file without a chassis name. */
export function convertMtf(
  lines: readonly string[],
  warn: Warn,
): Unit | undefined {
  const source = readMtf(lines);
  const { text, tonnage } = source;
  const chassis = text.get('chassis') ?? 'Unknown';
  const model = text.get('model') ?? 'Unknown';
  if (chassis === 'Unknown') return undefined;

  const config = text.get('config') ?? 'Biped';
  const tech = text.get('techbase') ?? 'Inner Sphere';
  const year = parseIntText(text.get('era') ?? '') ?? 3025;
  const mixedChassis = chassisSide(tech);
  const engineLine = text.get('engine');
  const mixedEngine =
    mixedChassis && engineLine
      ? mixedEngineSide(mixedChassis, engineLine)
      : undefined;
  const sections: Sections = new Map(
    [...source.criticals].map(([name, slots]) => [mechLocation(name), slots]),
  );

  // This order decides which error is reported.
  const components = {
    engine: readEngine(engineLine, mixedEngine),
    gyro: { type: gyroType(text.get('gyro') ?? '') },
    cockpit: cockpitType(text.get('cockpit') ?? ''),
    structure: readStructure(source),
  };
  const heatSinks = readHeatSinks(text.get('heat_sinks'));
  const armor = {
    // Any letter case is good for Patchwork, but not for the other names.
    type:
      text.get('armor')?.toLowerCase() === 'patchwork'
        ? 'PATCHWORK'
        : armorType(text.get('armor') ?? 'Standard'),
    allocation: readArmorPoints(source.armorPoints),
    typeByLocation: source.armorCodes.size > 0 ? source.armorCodes : undefined,
  };
  const listed = addChaffPods(
    source.weapons.map((weapon) => readListed(weapon, sections)),
    sections,
  );
  const isClan = techBase(tech) === 'CLAN';
  const id = unitId(chassis, model);

  return {
    id,
    chassis,
    model,
    // Every MTF file holds a mek; the Omni suffix has a field of its own.
    unitType: 'BattleMech',
    configuration: configuration(config),
    techBase: techBase(tech),
    rulesLevel: rulesLevel(text.get('rules_level') ?? '1'),
    era: eraOfYear(year),
    year,
    tonnage,
    ...components,
    armor,
    heatSinks,
    movement: {
      walk: parseIntText(text.get('walk_mp') ?? '') ?? 0,
      jump: NO_JET_DESIGNS.has(id)
        ? 0
        : (parseIntText(text.get('jump_mp') ?? '') ?? 0),
    },
    equipment: [
      ...addSlotWeapons(listed, sections, { tonnage, isClan }, warn),
      ...source.unlocated.map((id) => ({ id, location: 'Unallocated' })),
    ],
    criticalSlots: new Map(
      [...sections].map(([location, slots]) => [
        location,
        fillSlots(location, slots),
      ]),
    ),
    quirks: source.quirks.length > 0 ? source.quirks : undefined,
    weaponQuirks:
      source.weaponQuirks.size > 0 ? source.weaponQuirks : undefined,
    fluff: readFluff(source),
    mulId: source.mulId,
    role: text.get('role'),
    source: text.get('source'),
    lamType: text.get('lam'),
    componentTechBases: mixedChassis
      ? { chassis: mixedChassis, engine: mixedEngine }
      : undefined,
    // MtfFile.java:358-359.
    isOmni: config.includes('Omni') || undefined,
    baseChassisHeatSinks: source.baseChassisHeatSinks,
    clanName: source.clanName,
    riscHeatSinkOverrideKit: source.riscHeatSinkOverrideKit || undefined,
    // MtfFile.java:273: only this exact text of the `ejection:` line counts.
    fullHeadEjection:
      text.get('ejection') === 'Full Head Ejection System' || undefined,
  };
}
