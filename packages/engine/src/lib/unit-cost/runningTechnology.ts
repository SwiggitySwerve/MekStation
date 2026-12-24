/**
 * The facts of a design that MekHQ e7adc2c6f's extended parts modifier reads
 * (unit/Unit.java:9056-9105). The year and the force's side are the
 * campaign's, applied by `lib/finances/peacetimeCost.ts`.
 *
 * MegaMek's tech rating is the highest of the chassis, the systems and every
 * mounted item (CompositeTechLevel.java applyComponent, Entity.java
 * addSystemTechAdvancement). Item ratings come from the generated
 * `runningTechnologyRatings.ts`.
 */
import type { IUnitRunningTechnology } from '@/types/campaign/UnitCombatState';

import {
  EngineType,
  type VehicleEngineType,
} from '@/types/construction/EngineType';
import { resolveUnitChassisTechBase } from '@/types/construction/TechBaseConfiguration';
import { TechBase } from '@/types/enums/TechBase';
import {
  getAmmunitionEntry,
  getAmmunitionWeightEntry,
} from '@/utils/construction/equipmentBV/resolution';

import {
  isSystemSlot,
  mechCostSlots,
  type IMechCostUnit,
} from './mechCostSlots';
import { AMMUNITION, catalogItem } from './mechEquipmentCost';
import { TECH_RATINGS } from './runningTechnologyRatings';

interface ITechnologyDesign {
  readonly techBase: string;
  readonly clanChassis?: boolean;
  readonly componentTechBases?: { readonly chassis?: string };
  readonly configuration?: string;
  readonly lamType?: string;
  readonly isOmni?: boolean;
  readonly engine?: { readonly type?: string };
  readonly gyro?: { readonly type?: string };
  readonly cockpit?: unknown;
  readonly heatSinks?: { readonly type?: string };
  readonly armor?: { readonly type?: string };
  readonly structure?: { readonly type?: string };
  readonly equipment?: readonly {
    readonly id?: string;
    readonly name?: string;
    readonly location?: string;
  }[];
  readonly primaryWeapon?: { readonly id?: string; readonly name?: string };
  readonly secondaryWeapon?: { readonly id?: string; readonly name?: string };
  readonly armorKit?: string;
  readonly fieldGuns?: readonly { readonly name?: string }[];
}

/** E and F change the price; D stands for D or any lower rating. */
export type TechRating = 'D' | 'E' | 'F';
type Rating = 'E' | 'F' | undefined;

const tag = (value: string | undefined): string =>
  (value ?? '').toUpperCase().replace(/[^A-Z0-9]+/g, '_');

/** Engine ratings, common/equipment/Engine.java:858-938. */
function engineRating(type: VehicleEngineType | undefined): Rating {
  if (type === EngineType.XXL || type === EngineType.XL_CLAN) return 'F';
  return type === EngineType.XL_IS || type === EngineType.COMPACT
    ? 'E'
    : undefined;
}

/** Structure ratings, common/equipment/MiscType.java createStructure methods. */
function structureRating(type: string, clan: boolean): Rating {
  if (type === 'ENDO_STEEL_CLAN' || (type === 'ENDO_STEEL' && clan)) return 'F';
  return /^(ENDO_STEEL|ENDO_COMPOSITE|COMPOSITE|REINFORCED)$/.test(type)
    ? 'E'
    : undefined;
}

/**
 * Armor ratings, common/equipment/ArmorType.java. Every battle armor armor is
 * E at least. `clan` is true only for an all-Clan design, whose armor is Clan.
 */
function armorRating(
  type: string,
  clan: boolean,
  battleArmor: boolean,
): Rating {
  if (/^(FERRO_FIBROUS_CLAN|FERRO_LAMELLOR|ELECTRIC_DISCHARGE)$/.test(type))
    return 'F';
  const reactive = /^(REACTIVE|REFLECTIVE)$/.test(type);
  if (battleArmor) return reactive || type === 'FIRE_RESISTANT' ? 'F' : 'E';
  if (clan && (reactive || /^FERRO_(FIBROUS|ALUMINUM)$/.test(type))) return 'F';
  return reactive ||
    /FERRO|STEALTH|BALLISTIC|IMPACT|HEAT_DISSIPATING|ABLATION/.test(type)
    ? 'E'
    : undefined;
}

/** One mounted weapon, item or bin that a design's rating looks at. */
export interface ITechnologyMount {
  readonly token: string;
  readonly ammo: boolean;
  readonly armored: boolean;
  readonly omniPod: boolean;
}

export const technologyKey = (token: string): string =>
  token.toLowerCase().replace(/[^a-z0-9+]/g, '');

/** A name without the file's pod, size, shot count and "(B)"/"(R)" marks. */
const bare = (name: string): string =>
  name
    .replace(/^\((?:B|R)\)\s*/, '')
    .replace(/\s*\(OMNIPOD\)|\(ST\)|:OMNI|:SIZE:[\d.]+|:Shots\d+#|:\d+$/gi, '')
    .trim();

const mount = (
  name: string,
  armored = false,
  omniPod = false,
): ITechnologyMount => {
  const token = bare(name);
  return {
    token,
    ammo: AMMUNITION.test(technologyKey(token)),
    armored,
    omniPod,
  };
};

/**
 * A 'Mech's items are its critical slots (and the unallocated list); any other
 * unit's are its equipment list and infantry's own weapons.
 */
export function technologyMounts(
  design: object,
  kind: string,
): readonly ITechnologyMount[] {
  const unit = design as ITechnologyDesign;
  const slots =
    kind === 'mech' ? mechCostSlots(design as IMechCostUnit) : undefined;
  const listed = (unit.equipment ?? [])
    .filter((one) => !slots || one.location === 'Unallocated')
    .map((one) => one.name ?? one.id);
  const infantry = [
    ...[unit.primaryWeapon, unit.secondaryWeapon].map(
      (one) => one?.name ?? one?.id,
    ),
    unit.armorKit,
    ...(unit.fieldGuns ?? []).map((gun) => gun.name),
  ];
  return [
    ...(slots ?? [])
      .filter((slot) => !isSystemSlot(slot))
      .map((slot) => mount(slot.token, slot.armored, slot.omniPod)),
    ...[...listed, ...infantry].flatMap((token) =>
      typeof token === 'string' && token ? [mount(token)] : [],
    ),
  ];
}

/** The catalog id a mount stands for; bins are kept apart from launchers. */
export function technologyCatalogKey(
  { token, ammo }: Pick<ITechnologyMount, 'token' | 'ammo'>,
  techBase: string,
): string | undefined {
  if (!ammo) return catalogItem(token, { techBase })?.id;
  const bin = getAmmunitionWeightEntry(token) ?? getAmmunitionEntry(token);
  return bin && `a:${bin.id}`;
}

let table: ReadonlyMap<string, TechRating> | undefined;

/** A name the generator had to list wins over the catalog item it resolves to. */
function mountRating(
  one: ITechnologyMount,
  techBase: string,
): TechRating | undefined {
  table ??= new Map(
    (Object.entries(TECH_RATINGS) as [TechRating, string][]).flatMap(
      ([rating, keys]) => keys.split(' ').map((key) => [key, rating] as const),
    ),
  );
  const name = `n:${technologyKey(one.token)}`;
  const clanName = techBase === 'CLAN' ? table.get(`c${name}`) : undefined;
  return (
    clanName ??
    table.get(name) ??
    table.get(technologyCatalogKey(one, techBase) ?? '')
  );
}

/**
 * Ratings of what is not a mounted item: the chassis, gyro, cockpit, heat
 * sinks (Mek.java COCKPIT_TA, GYRO_TA; ProtoMek.java:345-390;
 * QuadVee.java:147; LandAirMek.java:1114-1131; Warship.java) and the Omni
 * configuration (TA_OMNI).
 */
function systemRatings(
  unit: ITechnologyDesign,
  kind: string,
  engine: VehicleEngineType | undefined,
  omni: boolean,
): readonly Rating[] {
  const allClan = tag(unit.techBase) === 'CLAN';
  const cockpit = tag(
    typeof unit.cockpit === 'string' ? unit.cockpit : undefined,
  );
  // Only a 'Mech mounts its heat sinks as equipment, so only its own count.
  const sinks = kind === 'mech' ? tag(unit.heatSinks?.type) : '';
  const doubled = /^(DOUBLE|DOUBLE_IS|DOUBLE_CLAN)$/.test(sinks);
  return [
    kind === 'protoMech' || tag(unit.configuration) === 'QUADVEE'
      ? 'F'
      : // A primitive WarShip hull is not rated E.
        (kind === 'warShip' && tag(unit.armor?.type) !== 'PRIMITIVE_AERO') ||
          tag(unit.lamType) === 'BIMODAL'
        ? 'E'
        : undefined,
    engineRating(engine),
    structureRating(tag(unit.structure?.type), allClan),
    armorRating(tag(unit.armor?.type), allClan, kind === 'battleArmor'),
    omni ? 'E' : undefined,
    /^(XL|COMPACT|HEAVY_DUTY)$/.test(tag(unit.gyro?.type)) ? 'E' : undefined,
    /^(TRIPOD|QUADVEE)$/.test(cockpit)
      ? 'F'
      : /^(SMALL|SUPERHEAVY|SUPERHEAVY_TRIPOD|INTERFACE|VRRP)$/.test(cockpit)
        ? 'E'
        : undefined,
    sinks === 'DOUBLE_CLAN' || (doubled && allClan)
      ? 'F'
      : doubled || sinks === 'LASER' || sinks === 'COMPACT'
        ? 'E'
        : undefined,
  ];
}

/** The highest rating the design proves, and the items no rating is known for. */
export function designTechRating(
  design: object,
  kind: string,
  engine: VehicleEngineType | undefined,
): { readonly rating: TechRating; readonly unknown: readonly string[] } {
  const unit = design as ITechnologyDesign;
  const mounts = technologyMounts(design, kind);
  const omni = unit.isOmni === true || mounts.some((one) => one.omniPod);
  const ratings: (TechRating | undefined)[] = [
    ...systemRatings(unit, kind, engine, omni),
    // An armored component is rated E (Entity.java TA_ARMORED_COMPONENT).
    mounts.some((one) => one.armored) ? 'E' : undefined,
  ];
  const unknown: string[] = [];
  for (const one of mounts) {
    const rating = mountRating(one, unit.techBase);
    if (rating) ratings.push(rating);
    else unknown.push(one.token);
  }
  const rating = ratings.includes('F')
    ? 'F'
    : ratings.includes('E')
      ? 'E'
      : 'D';
  return { rating, unknown };
}

/**
 * The side the chassis was built by, as MegaMek's `Entity.isClan`: a mixed
 * design says so in `componentTechBases.chassis`, battle armor in `clanChassis`.
 */
export function designIsClan(design: object, kind: string): boolean {
  const unit = design as ITechnologyDesign;
  return (
    tag(unit.techBase) === 'CLAN' ||
    unit.clanChassis === true ||
    resolveUnitChassisTechBase(
      kind === 'battleArmor' ? 'battlearmor' : 'battlemechs',
      unit,
    ) === TechBase.CLAN
  );
}

/** Undefined when none of the facts applies to the design. */
export function unitRunningTechnology(
  design: object,
  kind: string,
  engine: VehicleEngineType | undefined,
): IUnitRunningTechnology | undefined {
  const unit = design as ITechnologyDesign;
  const clan = designIsClan(design, kind);
  const { rating: known, unknown } = designTechRating(design, kind, engine);
  // An item of unknown rating could be F, so only F is then certain.
  const rating =
    known === 'F' || (known === 'E' && unknown.length === 0)
      ? known
      : undefined;
  const vehicle = kind === 'vehicle' || kind === 'supportVehicle';
  // MekHQ's Engine.NORMAL_ENGINE is standard fusion, not combustion.
  const engineFactor =
    engine === EngineType.XL_IS ||
    engine === EngineType.XL_CLAN ||
    engine === EngineType.XXL
      ? ('xl' as const)
      : engine === EngineType.LIGHT
        ? ('light' as const)
        : vehicle &&
            engine === EngineType.STANDARD &&
            /^(FUSION|STANDARD)/.test(tag(unit.engine?.type))
          ? ('standardFusionVehicle' as const)
          : undefined;
  if (!rating && !engineFactor && !clan) return undefined;
  return {
    ...(rating && { rating }),
    ...(engineFactor && { engine: engineFactor }),
    ...(clan && { clan: true as const }),
  };
}
