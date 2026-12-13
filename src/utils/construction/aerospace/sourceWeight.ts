import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { decodeBlkConstructionEngine } from '@/services/conversion/blkEngineIdentity';
import { isClanSourceChassis } from '@/services/conversion/ValueMappings';
import {
  EngineType,
  getEngineDefinition,
} from '@/types/construction/EngineType';
import { isClanTechLevel } from '@/types/formats/ArmorTechSide';
import {
  ceilToHalfTon as half,
  roundToHalfTon,
} from '@/utils/physical/weightUtils';

import {
  calculateEngineWeight,
  isFusionEngine,
  validateEngineRating,
} from '../engineCalculations';
import { isAmmunitionEquipmentId } from '../equipmentBV/catalogLoader';
import {
  getEquipmentEntry,
  getAmmunitionWeightEntry,
} from '../equipmentBVResolver';
import { aerospaceArmor, isPrimitiveAerospaceArmor } from './armor';
import {
  capitalDriveWeight,
  capitalGravDeckWeight,
  capitalLFBatteryWeight,
  capitalSailWeight,
} from './capitalStructure';
import { aerospaceFuelWeight } from './fuelCalculations';
import { aerospaceStructureTons } from './siCalculations';
import { aerospaceBays } from './sourceBays';
import {
  aerospaceControlsTons,
  dropshipEngineMultiplier,
  primitiveCapitalEngineMultiplier,
  smallCraftEngineMultiplier,
} from './sourceControls';

export { cockpitTons } from './sourceControls';
// ============================================================================
// Heat Sink Tonnage
// ============================================================================

/**
 * Aerospace baseline: 10 heat sinks are engine-integral and cost no tonnage.
 * Additional sinks each weigh 1 ton (SHS) or 1 ton (DHS — same weight, more dissipation).
 */
const ENGINE_FREE_HEAT_SINKS = 10;

/**
 * Return tonnage consumed by heat sinks above the engine-free baseline.
 */
export function heatSinkExtraTons(totalHeatSinks: number): number {
  return Math.max(0, totalHeatSinks - ENGINE_FREE_HEAT_SINKS);
}

export type Source = Pick<
  IBlkDocument,
  'unitType' | 'tonnage' | 'year' | 'type' | 'armor' | 'rawTags'
> &
  Partial<IBlkDocument>;

// Native-only physical facts missing from catalog: matching Java weapon classes,
// AmmoType.java:4301,4355,12457-12500,12631,12823,12879. Not BV overrides.
const WEAPONS: Readonly<Record<string, number>> = {
  'naval autocannon (nac/10)': 2000,
  'naval autocannon (nac/20)': 2500,
  'naval laser 55': 1100,
  'naval ppc (heavy)': 3000,
  'capital missile launcher (barracuda)': 90,
  'tele-operated missile (kraken t)': 220,
  'screen launcher': 40,
  'improved large laser': 4,
  islongtomcannon: 20,
};
const AMMO: Readonly<Record<string, number>> = {
  'ammo barracuda': 30,
  'ammo krakent': 100,
  'ammo screen': 10,
};
export type AerospaceEngineTonsInput =
  | {
      readonly family: 'aerospaceFighter';
      readonly tonnage: number;
      readonly safeThrust: number;
      readonly engineType: EngineType | null;
      readonly primitiveCockpit: boolean;
    }
  | {
      readonly family: 'conventionalFighter';
      readonly tonnage: number;
      readonly safeThrust: number;
      readonly engineType: EngineType | null;
    }
  | {
      readonly family: 'smallCraft' | 'dropShip';
      readonly tonnage: number;
      readonly safeThrust: number;
      readonly clan: boolean;
      readonly originalBuildYear: number;
    }
  | {
      readonly family: 'jumpShip' | 'warShip' | 'spaceStation';
      readonly tonnage: number;
      readonly safeThrust: number;
      readonly primitive: boolean;
      readonly originalBuildYear: number;
    }
  | { readonly family: 'fixedWingSupport' };

/**
 * Installed engine mass in tons; unsupported inputs have no mass estimate.
 * MegaMek 48fcb2f64: TestAero.java:369-387,510-519;
 * BLKAeroSpaceFighterFile.java:133-145; BLKConvFighterFile.java:118-122;
 * TestSmallCraft.java:198-209,236-252,272-288,373-379;
 * TestAdvancedAerospace.java:233-262,391-393; Jumpship.java:1217-1219;
 * Engine.java:67-81,409-438.
 */
export function aerospaceEngineTons(
  input: AerospaceEngineTonsInput,
): number | undefined {
  if (input.family === 'fixedWingSupport') return undefined;
  const { tonnage, safeThrust } = input;
  if (
    !Number.isFinite(tonnage) ||
    tonnage <= 0 ||
    !Number.isInteger(safeThrust) ||
    safeThrust < 0
  )
    return undefined;

  if (input.family === 'smallCraft' || input.family === 'dropShip') {
    if (!Number.isFinite(input.originalBuildYear)) return undefined;
    const multiplier = input.clan
      ? 0.061
      : input.family === 'dropShip'
        ? dropshipEngineMultiplier(input.originalBuildYear)
        : smallCraftEngineMultiplier(input.originalBuildYear);
    return half(tonnage * safeThrust * multiplier);
  }

  if (
    input.family === 'jumpShip' ||
    input.family === 'warShip' ||
    input.family === 'spaceStation'
  ) {
    if (!Number.isFinite(input.originalBuildYear)) return undefined;
    // Jumpship.hasStationKeepingDrive (Jumpship.java:1217-1219): walkMP == 0.
    if (safeThrust === 0) {
      return roundToHalfTon(tonnage * 0.012);
    }
    const multiplier = input.primitive
      ? primitiveCapitalEngineMultiplier(input.originalBuildYear)
      : 0.06;
    return roundToHalfTon(tonnage * safeThrust * multiplier);
  }

  if (!('engineType' in input)) return undefined;
  const { engineType } = input;
  if (!engineType || !getEngineDefinition(engineType)) return undefined;
  const rating =
    input.family === 'conventionalFighter'
      ? tonnage * safeThrust
      : Math.ceil(
          (tonnage * (safeThrust - 2) * (input.primitiveCockpit ? 1.2 : 1)) / 5,
        ) * 5;
  if (!validateEngineRating(rating).isValid) return undefined;
  const tons = calculateEngineWeight(rating, engineType);
  // Engine.java:428-430: the generic owner still lacks the fission minimum.
  // Decline that unsupported result until the shared rule is corrected.
  if (engineType === EngineType.FISSION && tons < 5) return undefined;
  return input.family === 'conventionalFighter' &&
    (isFusionEngine(engineType) || engineType === EngineType.FISSION)
    ? half(tons * 1.5)
    : tons;
}

export const sourceClan = (s: Source): boolean => isClanSourceChassis(s.type);
const lines = (v: string | string[] = []) =>
  Array.isArray(v) ? v : v.split(/\r?\n/).filter(Boolean);
const sourceEquipment = (s: Source) =>
  Object.entries(s.rawTags).filter(([k]) => /equipment$/i.test(k));
export const sourcePoints = (s: Source): number =>
  s.armor.reduce((a, b) => a + b, 0);
const familyOf = (s: Source) => s.unitType.toLowerCase().replace(/\s/g, '');
export const large = (s: Source): boolean =>
  /^(smallcraft|dropship)$/.test(familyOf(s));
export const advanced = (s: Source): boolean =>
  ['warship', 'jumpship', 'spacestation'].includes(familyOf(s));
const primitive = (s: Source) => isPrimitiveAerospaceArmor(s.armorType ?? 0);
export function sourceArmor(s: Source): ReturnType<typeof aerospaceArmor> {
  return aerospaceArmor({
    armorCode: s.armorType ?? 0,
    clan:
      s.rawTags.armor_tech_level === undefined
        ? sourceClan(s)
        : isClanTechLevel(Number(s.rawTags.armor_tech_level)),
    structuralIntegrity: s.structuralIntegrity ?? 0,
    spheroid: s.motionType?.toLowerCase() === 'spheroid',
    large: large(s),
    advanced: advanced(s),
    tonnage: s.tonnage,
    allocated: sourcePoints(s),
  });
}
/** TestAero/TestSmallCraft/TestAdvancedAerospace: omitted unknown mass stays a bound. */
export function aerospaceSourceWeight(s: Source): number | undefined {
  const {
    tonnage: tons,
    safeThrust: thrust = 0,
    structuralIntegrity: si = 0,
    fuel: points = 0,
  } = s;
  const spheroid = s.motionType?.toLowerCase() === 'spheroid';
  const clan = sourceClan(s),
    hs = s.heatsinks ?? 0,
    cockpit = s.cockpitType ?? 0,
    military = s.designType === 1,
    tags = s.rawTags;
  const family = familyOf(s),
    bays = aerospaceBays(s.transporters ?? [], clan);
  let payload = 0,
    nc3 = false;
  const arcs = new Map<string, { count: number; weight: number }>();
  for (const [arc, mounts] of sourceEquipment(s))
    for (const raw of lines(mounts)) {
      const cleaned = raw
        .replace(/^(?:(?:\(R\)|\(B\))\s*)+/i, '')
        .replace(/^(?:r-|b-)+/i, '')
        .replace(/:OMNI$/i, '');
      const [name, quantity] = cleaned.split(':'),
        lower = name.toLowerCase(),
        entry = getEquipmentEntry(name);
      let mass = 0,
        weapon = false;
      if (isAmmunitionEquipmentId(name)) {
        const nac = /^ammo nac\/(\d+)$/i.exec(name),
          cruise = /^iscruisemissile(\d+)ammo$/i.exec(name),
          ammo = getAmmunitionWeightEntry(name);
        const perShot = nac
          ? Number(nac[1]) * 0.02
          : cruise
            ? Number(cruise[1]) / 2
            : AMMO[lower];
        const bins =
          quantity === undefined
            ? 1
            : Math.ceil(Number(quantity) / (ammo?.shotsPerTon ?? 1));
        mass =
          perShot === undefined
            ? bins * (ammo?.weight ?? 0)
            : perShot * Number(quantity ?? 1);
        if (advanced(s)) mass = half(mass);
      } else {
        const category = entry?.category ?? '';
        weapon =
          WEAPONS[lower] !== undefined ||
          /^(Energy|Ballistic|Missile|Artillery|Capital)$/.test(category);
        mass = WEAPONS[lower] ?? Math.max(0, entry?.weight ?? 0);
        if (entry?.id === 'case' && clan) mass = 0;
        if (entry?.id === 'nc3') {
          mass = tons * 0.01;
          nc3 = true;
        }
      }
      payload += mass;
      if (weapon) {
        const key = arc + (/^\(R\)|^r-/i.test(raw) ? ':rear' : '');
        const pool = arcs.get(key) ?? { count: 0, weight: 0 };
        pool.count++;
        pool.weight += mass;
        arcs.set(key, pool);
      }
    }
  const armor = sourceArmor(s);
  if (
    !armor ||
    ['convfighter', 'conventionalfighter', 'fixedwingsupport'].includes(family)
  )
    return undefined;
  let engine = 0,
    structure = 0,
    control = 0,
    fuel = 0,
    sinks = 0,
    extras = 0;
  if (large(s)) {
    const drop = family === 'dropship';
    // Primitive/early DropShip drive variants remain outside this mass bound.
    if (drop && (primitive(s) || s.year < 2500)) return undefined;
    const year = s.originalBuildYear ?? s.year;
    const largeFamily = drop ? 'dropShip' : 'smallCraft';
    const isPrim = primitive(s);
    engine =
      aerospaceEngineTons({
        family: largeFamily,
        tonnage: tons,
        safeThrust: thrust,
        clan,
        originalBuildYear: year,
      }) ?? 0;
    control = aerospaceControlsTons({
      family: largeFamily,
      tonnage: tons,
      primitive: isPrim,
      originalBuildYear: year,
    });
    structure = aerospaceStructureTons({
      family: largeFamily,
      tonnage: tons,
      structuralIntegrity: si,
      spheroid,
    });
    fuel = aerospaceFuelWeight({
      family: largeFamily,
      tonnage: tons,
      fuelPoints: points,
      primitive: isPrim,
      originalBuildYear: year,
    });
    const sf = isPrim ? 1.3 : drop && military ? 6.8 : 1.6;
    const af = isPrim ? 75 : drop && military ? 20 : 60;
    const free = Math.floor(spheroid ? Math.sqrt(engine * sf) : engine / af);
    sinks = Math.max(0, hs - free);
  } else if (family === 'warship' && !primitive(s)) {
    const year = s.originalBuildYear ?? s.year;
    engine = Math.round(tons * thrust * 0.06 * 2) / 2;
    structure = aerospaceStructureTons({
      family: 'warShip',
      tonnage: tons,
      structuralIntegrity: si,
    });
    control = aerospaceControlsTons({
      family: 'warShip',
      tonnage: tons,
      primitive: false,
      originalBuildYear: year,
    });
    fuel = aerospaceFuelWeight({
      family: 'warShip',
      tonnage: tons,
      fuelPoints: points,
      primitive: false,
      originalBuildYear: year,
    });
    sinks = Math.max(0, hs - Math.floor(45 + Math.sqrt(engine * 2)));
    extras =
      capitalDriveWeight(tons, Number(tags.kf_core ?? 1)) +
      capitalSailWeight({
        family: 'warShip',
        tonnage: tons,
        hasSail: Number(tags.sail ?? 1) !== 0,
        primitive: false,
        originalBuildYear: year,
      }) +
      capitalLFBatteryWeight(tons, tags['lithium-fusion'] !== undefined) +
      capitalGravDeckWeight(lines(tags.grav_decks).map(Number));
  } else if (!advanced(s)) {
    const type = decodeBlkConstructionEngine(s.engineType ?? 0, clan);
    engine =
      aerospaceEngineTons({
        family: 'aerospaceFighter',
        tonnage: tons,
        safeThrust: thrust,
        engineType: type,
        primitiveCockpit: cockpit === 3,
      }) ?? 0;
    control = aerospaceControlsTons({
      family: 'aerospaceFighter',
      cockpitType: cockpit,
    });
    fuel = aerospaceFuelWeight({
      family: 'aerospaceFighter',
      fuelPoints: points,
    });
    sinks = heatSinkExtraTons(hs);
  } else return undefined;
  if (large(s) || advanced(s)) {
    extras += 7 * ((s.lifeBoat ?? 0) + (s.escapePod ?? 0)) + bays.weight;
    const slots = advanced(s) ? 20 : 12;
    for (const { count, weight } of arcs.values())
      extras +=
        half((Math.trunc((count - 1) / slots) * weight) / 10) * (nc3 ? 2 : 1);
  }
  const chassis = engine + structure + control + fuel + sinks;
  const total = chassis + armor.mass + payload + extras;
  return half(Math.round(total * 1000) / 1000);
}
