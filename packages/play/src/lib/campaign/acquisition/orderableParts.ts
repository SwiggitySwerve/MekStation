/**
 * Which parts a campaign can order: the parts of the equipment catalog, less
 * those its options leave out. The order form lists by this rule, an order and
 * the weekly restock ask it, and the server asks it again on every save.
 *
 * Follows MekHQ e7adc2c6f Campaign.checkAcquisition (Campaign.java:4840-4860)
 * and RefitPurchaseCheck.canBuyTechBase (RefitPurchaseCheck.java:66-76). As
 * there, a campaign that finds parts without a roll has none of those limits,
 * and a part the catalog does not know (armor points, structure, a typed name
 * of an older save) has none either. A price group a player closed is ours: it
 * holds for every campaign and every part, known or not.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { SerializedCampaignBody } from '@/types/campaign/SerializedCampaign';
import type { RulesLevel } from '@/types/enums/RulesLevel';
import type { EquipmentCatalogEntry } from '@/utils/construction/equipmentBV/types';

import {
  partPriceTech,
  type IDesignTechnology,
} from '@/lib/finances/equipmentPrice';
import { partPriceGroup } from '@/lib/finances/partPriceGroup';
import { groupMayBuy } from '@/lib/finances/priceSettings';
import { parseRulesLevel } from '@/services/units/EnumParserRegistry';
import { CampaignType } from '@/types/campaign/CampaignType';
import { withPartLimits } from '@/types/campaign/options/partLimits';
import {
  priceGroup,
  type PriceTech,
} from '@/types/campaign/options/priceGroups';
import { RULES_LEVEL_ORDER } from '@/types/enums/RulesLevel';
import {
  getEquipmentDependencyRevision,
  loadEquipmentCatalog,
} from '@/utils/construction/equipmentBV/catalogLoader';
import { getEquipmentEntry } from '@/utils/construction/equipmentBV/resolution';

import { partIdFor } from '../partIdentity';
import { unitPartOrder } from '../repair/supplyPrice';

export interface IOrderablePart {
  readonly partId: string;
  readonly partName: string;
  readonly techSide: 'Inner Sphere' | 'Clan' | 'Inner Sphere and Clan';
}

type Orderer = Pick<ICampaign, 'campaignType' | 'options'> & {
  readonly currentDate: Date | string;
};

/**
 * An engine, gyro, cockpit, armor or structure. The equipment catalog has no
 * entry for these, so whoever asks says what the limits need to know.
 */
export interface ISystemPart {
  /** The id its price goes by, for example `engine`. */
  readonly partId: string;
  readonly name: string;
  readonly rulesLevel: RulesLevel;
  readonly introductionYear?: number;
  readonly technology: IDesignTechnology;
}

interface ILimitedPart {
  readonly id: string;
  readonly name: string;
  readonly level: number;
  readonly introduced?: number;
}

const TECH_SIDES: Readonly<Record<string, IOrderablePart['techSide']>> = {
  INNER_SPHERE: 'Inner Sphere',
  CLAN: 'Clan',
};

const levelOf = (part: EquipmentCatalogEntry): number =>
  RULES_LEVEL_ORDER[parseRulesLevel(part.rulesLevel ?? '')];

/**
 * The Mackie. A new campaign starts on the real date (`createCampaign`), long
 * before it, and the year limit would leave such a campaign nothing to order.
 */
const FIRST_BATTLEMECH_YEAR = 2439;

const TECH_WORDS: Readonly<Record<PriceTech, string>> = {
  innerSphere: 'Inner Sphere',
  clan: 'Clan',
  shared: 'common',
};

/**
 * What the price groups and the two technology switches say about a part.
 * `group` names the group whose own setting decided, if one did.
 */
function buyingRule(
  { options }: Pick<Orderer, 'options'>,
  partId: string,
  technology?: IDesignTechnology,
) {
  const tech = partPriceTech(partId, technology);
  const { value, from } = groupMayBuy(options, partPriceGroup(partId), tech);
  const decided = priceGroup(from);
  return {
    mayBuy: value,
    tech: TECH_WORDS[tech],
    group: decided?.parent ? decided.label : undefined,
  };
}

const closedGroup = (tech: string, group: string): string =>
  `The campaign's price settings do not allow buying ${tech} ${group}.`;

function limitRefusal(
  { currentDate, options: saved }: Orderer,
  part: ILimitedPart,
  technology?: IDesignTechnology,
): string | undefined {
  const options = withPartLimits(saved);
  const rule = buyingRule({ options: saved }, part.id, technology);
  if (rule.group && !rule.mayBuy)
    return `${part.name}: ${closedGroup(rule.tech, rule.group)}`;
  if (!options.useAcquisitionSystem) return undefined;
  if (!rule.group && !rule.mayBuy)
    return `${part.name} is ${rule.tech === 'Clan' ? 'a' : 'an'} ${rule.tech} part, and the campaign's options do not allow ${rule.tech} equipment.`;
  if (part.level > options.techLevel)
    return `${part.name} is above the technology level in the campaign's options.`;
  const { introduced } = part;
  const year = new Date(currentDate).getUTCFullYear();
  if (
    options.limitByYear &&
    year >= FIRST_BATTLEMECH_YEAR &&
    introduced !== undefined &&
    introduced > year
  )
    return `${part.name} is not made before ${introduced}, and the campaign's options limit parts by year.`;
  return undefined;
}

const entryRefusal = (
  campaign: Orderer,
  part: EquipmentCatalogEntry,
): string | undefined =>
  limitRefusal(campaign, {
    id: part.id,
    name: part.name,
    level: levelOf(part),
    introduced:
      campaign.campaignType === CampaignType.CLAN
        ? (part.clanIntroductionYear ?? part.introductionYear)
        : part.introductionYear,
  });

/** The same limits for a part the equipment catalog does not hold. */
export const systemPartRefusal = (
  campaign: Orderer,
  part: ISystemPart,
): string | undefined =>
  limitRefusal(
    campaign,
    {
      id: part.partId,
      name: part.name,
      level: RULES_LEVEL_ORDER[part.rulesLevel],
      introduced: part.introductionYear,
    },
    part.technology,
  );

/** Why the campaign's options do not let it order this part, if they do not. */
export function partOrderRefusal(
  campaign: Orderer,
  partId: string,
): string | undefined {
  const id = partIdFor(partId);
  const part = getEquipmentEntry(id);
  if (part) return entryRefusal(campaign, part);
  const rule = buyingRule(campaign, id);
  return rule.group && !rule.mayBuy
    ? closedGroup(rule.tech, rule.group)
    : undefined;
}

/** Gear of foot soldiers and battle armor, hull types and freight. */
const NOT_A_SPARE_PART = /chassis mod|\[BA\]|^BA |battlearmor|^cargo/i;

const VEHICLES = ['BattleMech', 'Vehicle', 'Aerospace'];

/** The catalog states no unit types for most entries; those count as usable. */
const isForVehicles = ({ allowedUnitTypes }: EquipmentCatalogEntry): boolean =>
  !allowedUnitTypes || allowedUnitTypes.some((one) => VEHICLES.includes(one));

/**
 * One entry of several with the same name and technology: the one a repair of
 * that name asks for, else the simplest. None when it is an infantry item that
 * an older catalog entry repeats without saying who may use it.
 */
function onePart(
  entries: readonly EquipmentCatalogEntry[],
): EquipmentCatalogEntry | undefined {
  const usable = entries.filter(isForVehicles);
  if (
    entries.some(({ allowedUnitTypes }) =>
      allowedUnitTypes?.every((one) => one === 'Infantry'),
    )
  )
    return undefined;
  return (
    usable.find((one) => partIdFor(one.name) === one.id) ??
    usable.toSorted((a, b) => levelOf(a) - levelOf(b))[0]
  );
}

/**
 * Ammunition is left out: a repair asks for rounds of one unit's own bin
 * (`ammo-lt-1-ammo-lrm-20`), which the repairs list and the restock order, and
 * nothing takes a catalog round from stores.
 */
function readCatalog(): readonly EquipmentCatalogEntry[] {
  const groups = new Map<string, EquipmentCatalogEntry[]>();
  for (const part of Array.from(loadEquipmentCatalog().values())) {
    if (NOT_A_SPARE_PART.test(part.name)) continue;
    const key = `${part.name}|${part.techBase}`;
    groups.set(key, [...(groups.get(key) ?? []), part]);
  }
  return Array.from(groups.values())
    .flatMap((entries) => onePart(entries) ?? [])
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
}

let catalog: readonly EquipmentCatalogEntry[] = [];
let catalogRevision = -1;

/**
 * Every catalog part this campaign can order today, by name. A part priced by
 * the unit is listed only while `unitPartOrder` allows ordering it.
 */
export function orderableParts(
  campaign: Orderer & Partial<Pick<ICampaign, 'repairQueue' | 'unitMaxStates'>>,
): readonly IOrderablePart[] {
  if (catalogRevision !== getEquipmentDependencyRevision()) {
    catalog = readCatalog();
    // Reading loads the catalog, which moves the revision.
    catalogRevision = getEquipmentDependencyRevision();
  }
  return catalog
    .filter(
      (part) =>
        !entryRefusal(campaign, part) &&
        !unitPartOrder(campaign, part.id).refusal,
    )
    .map(({ id, name, techBase }) => ({
      partId: id,
      partName: name,
      techSide: TECH_SIDES[techBase] ?? 'Inner Sphere and Clan',
    }));
}

type SavedOrders = Pick<
  SerializedCampaignBody,
  'campaignType' | 'currentDate' | 'options' | 'shoppingList'
>;

/**
 * Why a save cannot be taken: it holds an order the stored campaign does not,
 * for a part its options leave out. The options may have changed since the
 * order was placed, so the stored ones allow it too. A delivered part is in
 * use and no longer asked about.
 */
export function savedOrderRefusal(
  stored: SavedOrders,
  incoming: SavedOrders,
): string | undefined {
  const known = new Set(stored.shoppingList?.items.map(({ id }) => id));
  for (const item of incoming.shoppingList?.items ?? []) {
    const { id, partId, status, refitOrderId } = item;
    // A refit's parts were admitted with it (`refitPartLimits`), and what
    // arrives for it never enters stores.
    if (known.has(id) || status === 'delivered' || refitOrderId) continue;
    const refusal = partOrderRefusal(incoming, partId);
    if (refusal && partOrderRefusal(stored, partId))
      return `${refusal} Cancel the order on the Acquisitions page or change the option`;
  }
  return undefined;
}
