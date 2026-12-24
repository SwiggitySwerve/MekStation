import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { decodeBlkConstructionEngine } from '@/services/conversion/blkEngineIdentity';
import { isClanSourceChassis } from '@/services/conversion/ValueMappings';
import {
  EngineType,
  getEngineDefinition,
} from '@/types/construction/EngineType';
import { isClanTechLevel } from '@/types/formats/ArmorTechSide';
import { itemAt } from '@/utils/indexed';
import {
  ceilToHalfTon as half,
  isValidWeight,
  roundToHalfTon,
} from '@/utils/physical/weightUtils';

import { isNativeMegaMekWeaponMount } from '../catalogWeight';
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
import {
  constructionAllocation,
  roundStandardConstructionMass,
} from '../roundedMass';
import { aerospaceArmor, isPrimitiveAerospaceArmor } from './armor';
import {
  capitalDriveWeight,
  capitalGravDeckWeight,
  capitalLFBatteryWeight,
  capitalSailWeight,
} from './capitalStructure';
import { computeAerospaceEngineRating } from './engineRating';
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
  const rating = computeAerospaceEngineRating(
    input.family === 'conventionalFighter'
      ? { family: 'conventionalFighter', tonnage, safeThrust }
      : {
          family: 'aerospaceFighter',
          tonnage,
          safeThrust,
          primitiveCockpit: input.primitiveCockpit,
        },
  );
  if (rating === undefined || !validateEngineRating(rating).isValid) {
    return undefined;
  }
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
export interface IAerospaceSourceWeight {
  /** Raw unrounded sum of source weight contributions in tons. */
  readonly exact: number;
  /** Native MegaMek verifier weight (`TestEntity.java:339-341,355-357,993-1003,2069-2078`, 48fcb2f64a1b). */
  readonly rounded: number;
  /** MekStation local allocation (`0.01 t`, ties away from zero). */
  readonly charged: number;
}

export type AerospaceSourceWeightResolution =
  | { readonly kind: 'available'; readonly weight: IAerospaceSourceWeight }
  | { readonly kind: 'unsupported' }
  | { readonly kind: 'invalid'; readonly reason: string };

const badWeight = (reason: string): AerospaceSourceWeightResolution => ({
  kind: 'invalid',
  reason,
});
const UNSUPPORTED_FAMILIES = new Set([
  'convfighter',
  'conventionalfighter',
  'fixedwingsupport',
]);
const optWeight = (v?: number) => v === undefined || isValidWeight(v);
const optFinite = (v?: number) => v === undefined || Number.isFinite(v);

function invalidSourceField(s: Source): string | undefined {
  if (!isValidWeight(s.tonnage) || s.tonnage <= 0)
    return `Invalid aerospace tonnage: ${s.tonnage}`;
  if (!Array.isArray(s.armor) || !s.armor.every(isValidWeight))
    return 'Invalid aerospace armor allocation';
  if (
    !optWeight(s.safeThrust) ||
    !optWeight(s.structuralIntegrity) ||
    !optWeight(s.fuel) ||
    !optWeight(s.heatsinks) ||
    !optWeight(s.lifeBoat) ||
    !optWeight(s.escapePod) ||
    !optFinite(s.engineType) ||
    !optFinite(s.cockpitType)
  )
    return 'Invalid aerospace construction field';
  return undefined;
}

/**
 * Resolve raw exact sum, native verifier weight, and local 0.01 t allocation
 * for `TestAero` / `TestSmallCraft` / `TestAdvancedAerospace` source projections.
 * Invalid inputs stay unresolved (`kind: 'invalid'`) instead of fabricating 0.
 */
export function resolveAerospaceSourceWeight(
  s: Source,
): AerospaceSourceWeightResolution {
  const fieldError = invalidSourceField(s);
  if (fieldError) return badWeight(fieldError);
  const family = familyOf(s);
  const armor = UNSUPPORTED_FAMILIES.has(family) ? undefined : sourceArmor(s);
  if (!armor) return { kind: 'unsupported' };
  if (!isValidWeight(armor.mass))
    return badWeight(`Invalid aerospace armor mass: ${armor.mass}`);
  const tons = s.tonnage,
    thrust = s.safeThrust ?? 0,
    si = s.structuralIntegrity ?? 0,
    points = s.fuel ?? 0,
    hs = s.heatsinks ?? 0,
    cockpit = s.cockpitType ?? 0,
    spheroid = s.motionType?.toLowerCase() === 'spheroid',
    clan = sourceClan(s),
    military = s.designType === 1,
    tags = s.rawTags,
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
      const parts = cleaned.split(':'),
        name = itemAt(parts, 0),
        quantity = parts[1],
        lower = name.toLowerCase(),
        entry = getEquipmentEntry(name);
      let mass = 0,
        weapon = false;
      if (isAmmunitionEquipmentId(name)) {
        if (quantity !== undefined && !isValidWeight(Number(quantity)))
          return badWeight(`Invalid ammo quantity for ${name}: ${quantity}`);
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
        weapon =
          WEAPONS[lower] !== undefined ||
          (entry !== undefined && isNativeMegaMekWeaponMount(entry));
        mass = WEAPONS[lower] ?? Math.max(0, entry?.weight ?? 0);
        if (entry?.id === 'case' && clan) mass = 0;
        if (entry?.id === 'nc3') {
          mass = tons * 0.01;
          nc3 = true;
        }
      }
      if (!isValidWeight(mass)) return badWeight(`Invalid mass for ${name}`);
      payload += mass;
      if (weapon) {
        const key = arc + (/^\(R\)|^r-/i.test(raw) ? ':rear' : '');
        const pool = arcs.get(key) ?? { count: 0, weight: 0 };
        pool.count++;
        pool.weight += mass;
        arcs.set(key, pool);
      }
    }
  let chassis = 0,
    extras = 0;
  const year = s.originalBuildYear ?? s.year;
  if (large(s)) {
    const drop = family === 'dropship';
    // Primitive/early DropShip drive variants remain outside this mass bound.
    if (drop && (primitive(s) || s.year < 2500)) return { kind: 'unsupported' };
    if (!Number.isFinite(year)) return badWeight(`Invalid build year: ${year}`);
    const isPrim = primitive(s);
    const largeCtx = {
      family: drop ? ('dropShip' as const) : ('smallCraft' as const),
      tonnage: tons,
      primitive: isPrim,
      originalBuildYear: year,
    };
    const engine =
      aerospaceEngineTons({ ...largeCtx, safeThrust: thrust, clan }) ?? 0;
    const sf = isPrim ? 1.3 : drop && military ? 6.8 : 1.6;
    const af = isPrim ? 75 : drop && military ? 20 : 60;
    const free = Math.floor(spheroid ? Math.sqrt(engine * sf) : engine / af);
    chassis =
      engine +
      aerospaceStructureTons({
        ...largeCtx,
        structuralIntegrity: si,
        spheroid,
      }) +
      aerospaceControlsTons(largeCtx) +
      aerospaceFuelWeight({ ...largeCtx, fuelPoints: points }) +
      Math.max(0, hs - free);
  } else if (family === 'warship' && !primitive(s)) {
    if (!Number.isFinite(year)) return badWeight(`Invalid build year: ${year}`);
    if (tags.kf_core !== undefined && !Number.isFinite(Number(tags.kf_core)))
      return badWeight(`Invalid kf_core tag: ${String(tags.kf_core)}`);
    const gravDecks = lines(tags.grav_decks).map(Number);
    if (gravDecks.some((d) => !isValidWeight(d)))
      return badWeight('Invalid grav_decks tag');
    const warCtx = {
      family: 'warShip' as const,
      tonnage: tons,
      primitive: false,
      originalBuildYear: year,
    };
    const engine = Math.round(tons * thrust * 0.06 * 2) / 2;
    chassis =
      engine +
      aerospaceStructureTons({ ...warCtx, structuralIntegrity: si }) +
      aerospaceControlsTons(warCtx) +
      aerospaceFuelWeight({ ...warCtx, fuelPoints: points }) +
      Math.max(0, hs - Math.floor(45 + Math.sqrt(engine * 2)));
    extras =
      capitalDriveWeight(tons, Number(tags.kf_core ?? 1)) +
      capitalSailWeight({ ...warCtx, hasSail: Number(tags.sail ?? 1) !== 0 }) +
      capitalLFBatteryWeight(tons, tags['lithium-fusion'] !== undefined) +
      capitalGravDeckWeight(gravDecks);
  } else if (!advanced(s)) {
    const type = decodeBlkConstructionEngine(s.engineType ?? 0, clan);
    const engine =
      aerospaceEngineTons({
        family: 'aerospaceFighter',
        tonnage: tons,
        safeThrust: thrust,
        engineType: type,
        primitiveCockpit: cockpit === 3,
      }) ?? 0;
    chassis =
      engine +
      aerospaceControlsTons({
        family: 'aerospaceFighter',
        cockpitType: cockpit,
      }) +
      aerospaceFuelWeight({ family: 'aerospaceFighter', fuelPoints: points }) +
      heatSinkExtraTons(hs);
  } else return { kind: 'unsupported' };
  if (large(s) || advanced(s)) {
    if (!bays.available || !isValidWeight(bays.weight))
      return badWeight(
        `Invalid transporter mass: ${bays.unresolved.join(', ')}`,
      );
    extras += 7 * ((s.lifeBoat ?? 0) + (s.escapePod ?? 0)) + bays.weight;
    const slots = advanced(s) ? 20 : 12;
    for (const { count, weight } of arcs.values())
      extras +=
        half((Math.trunc((count - 1) / slots) * weight) / 10) * (nc3 ? 2 : 1);
  }
  const exact = chassis + armor.mass + payload + extras;
  const rounded = roundStandardConstructionMass(exact);
  const charged = constructionAllocation(exact);
  if (![exact, rounded, charged].every(isValidWeight))
    return badWeight(`Non-finite or negative aerospace source mass: ${exact}`);
  return { kind: 'available', weight: { exact, rounded, charged } };
}

/** Raw exact, native verifier rounded, and local 0.01 t charged source mass; `undefined` when unsupported or invalid. */
export const measureAerospaceSourceWeight = (
  s: Source,
): IAerospaceSourceWeight | undefined => {
  const r = resolveAerospaceSourceWeight(s);
  return r.kind === 'available' ? r.weight : undefined;
};

/** Native verifier weight parity facade (`TestEntity.calculateWeight`, 48fcb2f64a1b). */
export const aerospaceSourceWeight = (s: Source): number | undefined =>
  measureAerospaceSourceWeight(s)?.rounded;
