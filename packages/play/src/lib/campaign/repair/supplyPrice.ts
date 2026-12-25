/**
 * What a campaign pays for repair supplies and refits. The one owner of these
 * prices: the Solo workshop, part orders, restocking, part sales, employer
 * support, salvage values and refit orders all ask here.
 *
 * A component costs its equipment catalog price, and a round its share of its
 * bin's price. Armor, structure and frame parts are priced from the unit they
 * are for (`systemPartCost.ts`), and a replacement trooper as a recruit, who
 * for a squad comes on top of his suit. What neither catalog nor unit prices,
 * and any such part ordered for no unit, takes a flat stand-in rate, which `isStandInPrice` tells.
 * Prices come from the catalog files built into the app, so the browser and the
 * server agree. Labor is free and parts already in stores cost nothing.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type {
  IRepairTicket,
  RepairTicketKind,
} from '@/types/campaign/RepairTicket';
import type { IUnitNewPrice } from '@/types/campaign/UnitCombatState';

import { partPriceMultiplier } from '@/lib/finances/equipmentPrice';
import {
  getBaseSalaryForRole,
  RECRUIT_SALARY_MONTHS,
} from '@/lib/finances/salaryRoles';
import { catalogPrice } from '@/lib/unit-cost/catalogPrice';
import { ratedActuatorPrice } from '@/lib/unit-cost/ratedActuator';
import { ratedEnginePrice } from '@/lib/unit-cost/ratedEngine';
import {
  isSuit,
  isSuitArmor,
  REPLACEMENT_TROOPER,
} from '@/lib/unit-cost/smallUnitParts';
import { isArmorPoints, spareSystemPrice } from '@/lib/unit-cost/spareSystem';
import {
  systemPartCost,
  type IPartDesign,
} from '@/lib/unit-cost/systemPartCost';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import {
  AMMUNITION_CATALOG_FILES,
  ELECTRONICS_CATALOG_FILES,
  MISCELLANEOUS_CATALOG_FILES,
  WEAPON_CATALOG_FILES,
} from '@/utils/construction/equipmentBVCatalogData';

import { BIN_PART, partIdFor } from '../partIdentity';
import { isActiveRepairTicket } from './repairTicketLifecycle';

/** Stand-in C-bills per point, round or component where nothing prices it. */
export const SUPPLY_RATES = {
  armor: 625,
  structure: 1250,
  ammo: 100,
  component: 10_000,
} as const satisfies Record<Exclude<RepairTicketKind, 'heat-recovery'>, number>;

/** A later file wins, so weapons come last, as in the loaded catalog. */
const CATALOG_ITEMS = [
  ...ELECTRONICS_CATALOG_FILES,
  ...MISCELLANEOUS_CATALOG_FILES,
  ...AMMUNITION_CATALOG_FILES,
  ...WEAPON_CATALOG_FILES,
].flatMap((file) => (file.items ?? []) as unknown as IBin[]);

/** The catalog's "per ton" fields are those of one bin, whatever it weighs. */
interface IBin {
  readonly id: string;
  readonly weight?: number;
  readonly shotsPerTon?: number;
}

const BINS = new Map(
  CATALOG_ITEMS.flatMap((bin) =>
    bin.shotsPerTon ? [[bin.id, bin] as const] : [],
  ),
);

/** C-bills for one bin of this ammunition and the rounds in it. */
function binOf(ammoId: string) {
  const price = catalogPrice(ammoId, 'ammunition');
  const { shotsPerTon: rounds, weight = 1 } = BINS.get(ammoId) ?? {};
  return price && rounds ? { price, rounds, weight } : undefined;
}

export interface IAmmunitionLoad {
  readonly price: number;
  readonly rounds: number;
  readonly roundsPerBin: number;
}

/**
 * What `tons` of this ammunition cost and hold, before the campaign's price
 * settings. MegaMek 48fcb2f64 prices a bin, also one of half a ton
 * (AmmoType.java:6649-6671), and MekHQ e7adc2c6f its rounds as their share
 * (AmmoStorage.java:148-175).
 */
export function ammunitionLoad(
  ammoId: string,
  tons: number,
): IAmmunitionLoad | undefined {
  const bin = binOf(ammoId);
  if (!bin) return undefined;
  const bins = tons / bin.weight;
  return {
    price: bin.price * bins,
    rounds: Math.round(bin.rounds * bins),
    roundsPerBin: bin.rounds,
  };
}

export type SupplyKind = keyof typeof SUPPLY_RATES;

/**
 * Which rate an ordered part takes, by the ids repair tickets give their
 * supplies (`repairQueueBuilder.ts`). Anything else is a component.
 */
export function supplyKindOf(part: string): SupplyKind {
  const partId = partIdFor(part);
  if (
    partId === partIdFor('standard-armor-pt') ||
    isArmorPoints(partId) ||
    isSuitArmor(partId)
  )
    return 'armor';
  if (
    partId.startsWith('internal-structure-') ||
    partId === REPLACEMENT_TROOPER ||
    isSuit(partId)
  )
    return 'structure';
  return /(?:^|-)ammo(?:-|$)/.test(partId) ? 'ammo' : 'component';
}

/** The price the catalog or the unit gives one of a part, if either does. */
function knownPrice(
  kind: SupplyKind,
  part: string,
  design: IPartDesign | undefined,
): number | undefined {
  const partId = partIdFor(part);
  if (kind === 'ammo') {
    const bin = binOf(BIN_PART.exec(partId)?.[1] ?? '');
    return bin && bin.price / bin.rounds;
  }
  if (isArmorPoints(partId)) return spareSystemPrice(partId);
  // An engine, gyro, cockpit, frame or actuator of known weight is priced by
  // its own name.
  const listed =
    kind === 'component'
      ? (catalogPrice(partId, 'equipment') ??
        ratedEnginePrice(partId) ??
        ratedActuatorPrice(partId) ??
        spareSystemPrice(partId))
      : undefined;
  return listed || (design && systemPartCost(partId, design));
}

/**
 * C-bills for one of a part before the campaign's price settings. A catalog
 * price of 0 is no price. `design` is the unit the part is for.
 */
export function listPrice(
  kind: SupplyKind,
  part: string,
  design?: IPartDesign,
): number {
  return knownPrice(kind, part, design) ?? SUPPLY_RATES[kind];
}

/** Whether `listPrice` answers with a flat stand-in rate and not a price. */
export function isStandInPrice(part: string, design?: IPartDesign): boolean {
  return knownPrice(supplyKindOf(part), part, design) === undefined;
}

/**
 * What unnamed recruits of one trade cost: two months of its salary each, as
 * MekHQ e7adc2c6f prices a recruit (RecruitmentCosts.java:42), and nothing
 * where the campaign does not pay for hiring. Like a recruit's price it reads
 * the salary table even where the campaign pays everyone alike.
 */
function recruitsPrice(
  options: ICampaignOptions,
  role: CampaignPersonnelRole,
  quantity: number,
): number {
  if (options.payForRecruitment === false) return 0;
  const salary = getBaseSalaryForRole(role, options);
  return Math.round(quantity * RECRUIT_SALARY_MONTHS * salary);
}

/** `supplyPrice` of a part itself, without anyone who comes with it. */
function goodsPrice(
  options: ICampaignOptions,
  kind: SupplyKind,
  partId: string,
  quantity: number,
  design: IPartDesign,
  listed?: number,
): number {
  const pays =
    kind === 'ammo' ? options.payForAmmunition : options.payForRepairs;
  return pays
    ? Math.round(
        quantity *
          (listed ?? listPrice(kind, partId, design)) *
          options.acquisitionCostMultiplier *
          partPriceMultiplier(options, partId, design),
      )
    : 0;
}

/**
 * Whole C-bills for `quantity` of one part. `design` is the unit the part is
 * for; an order for stores has none, so only the part's own technology raises
 * the price and a part priced by the unit takes its stand-in. A battle suit
 * also pays for the recruit who wears it, as MekHQ hires one for each dead
 * trooper (Unit.java:6546-6554).
 */
export function supplyPrice(
  options: ICampaignOptions,
  kind: SupplyKind,
  partId: string,
  quantity: number,
  design: IPartDesign = {},
  listed?: number,
): number {
  const id = partIdFor(partId);
  if (id === REPLACEMENT_TROOPER)
    return recruitsPrice(options, CampaignPersonnelRole.SOLDIER, quantity);
  const goods = goodsPrice(options, kind, partId, quantity, design, listed);
  return isSuit(id)
    ? goods +
        recruitsPrice(options, CampaignPersonnelRole.BATTLE_ARMOUR, quantity)
    : goods;
}

/**
 * What `quantity` of a part in stores is worth as an order, which a sale pays
 * from. A suit is sold without the recruit who came with it. Without the
 * `design` of a unit, a part priced by the unit takes its stand-in.
 */
export function orderedPartPrice(
  options: ICampaignOptions,
  part: string,
  quantity: number,
  design?: IPartDesign,
): number {
  const partId = partIdFor(part);
  const kind = supplyKindOf(partId);
  return isSuit(partId)
    ? goodsPrice(options, kind, partId, quantity, design ?? {})
    : supplyPrice(options, kind, partId, quantity, design);
}

type Orderer = Pick<ICampaign, 'options'> &
  Partial<Pick<ICampaign, 'repairQueue' | 'unitMaxStates'>>;

/** How an order prices a part that only the unit it goes in can price. */
export interface IUnitPartOrder {
  /** The unit whose price is taken, and its price for one before settings. */
  readonly unit?: IUnitNewPrice;
  readonly listed?: number;
  readonly refusal?: string;
}

/** The open repairs that lack this part. */
export const needingTickets = (
  { repairQueue }: Orderer,
  partId: string,
): readonly IRepairTicket[] =>
  (repairQueue ?? []).filter(
    (ticket) =>
      isActiveRepairTicket(ticket) &&
      ticket.partsRequired.some(
        (need) =>
          !need.matched &&
          need.quantity > 0 &&
          partIdFor(need.partId) === partId,
      ),
  );

/**
 * The tons an actuator is for that is ordered without them, as tickets of older
 * saves ask for one (MekHQ e7adc2c6f MekActuator.java:130-133): those of the unit
 * that prices it or, where the campaign pays nothing, of the heaviest that needs
 * it.
 */
export function forUnitOf(
  campaign: Orderer,
  part: string,
): { readonly unitTonnage?: number } {
  const partId = partIdFor(part);
  if (!/-actuator$/.test(partId)) return {};
  const tons = needingTickets(campaign, partId).map(
    ({ unitId }) => campaign.unitMaxStates?.[unitId]?.newPrice?.upkeep?.tons,
  );
  const unitTonnage =
    unitPartOrder(campaign, partId).unit?.upkeep?.tons ??
    Math.max(0, ...tons.map((one) => one ?? 0));
  return unitTonnage > 0 ? { unitTonnage } : {};
}

/**
 * An order names no unit, so a part priced by the unit takes the dearest price
 * among the units whose open repairs need it, and is refused when no open
 * repair does. An empty answer is the ordinary price (`orderedPartPrice`): for
 * a part that needs no unit, a campaign that pays nothing for repairs, a save
 * without part prices, and a needed part its unit cannot price either, which
 * the repair buys at the same stand-in.
 */
export function unitPartOrder(campaign: Orderer, part: string): IUnitPartOrder {
  const { options, unitMaxStates } = campaign;
  const partId = partIdFor(part);
  if (
    !options.payForRepairs ||
    partId === REPLACEMENT_TROOPER ||
    supplyKindOf(partId) === 'ammo' ||
    !isStandInPrice(partId) ||
    !Object.values(unitMaxStates ?? {}).some((one) => one.newPrice?.partPrices)
  )
    return {};
  const needing = needingTickets(campaign, partId);
  if (needing.length === 0)
    return {
      refusal:
        'The price of this part depends on the unit it goes in, and no open repair needs it. Order it from the repair.',
    };
  const priced = needing.flatMap(({ unitId }) => {
    const unit = unitMaxStates?.[unitId]?.newPrice;
    const listed = unit?.partPrices?.[partId];
    return unit && listed !== undefined ? [{ unit, listed }] : [];
  });
  const cost = ({ unit, listed }: (typeof priced)[number]): number =>
    listed * partPriceMultiplier(options, partId, unit);
  return priced.toSorted((a, b) => cost(b) - cost(a))[0] ?? {};
}

/**
 * Whole C-bills for a refit, from the fixed estimate of its order.
 * `planetShare` is what a planet's cost reduction leaves to pay
 * (planetaryCostShare); 1 is all.
 */
export function refitPrice(
  options: ICampaignOptions,
  estimatedCost: number,
  planetShare: number,
): number {
  return options.payForRepairs
    ? Math.round(estimatedCost * options.repairCostMultiplier * planetShare)
    : 0;
}
