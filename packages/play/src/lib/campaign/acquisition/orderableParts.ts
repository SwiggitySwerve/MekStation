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
import {
  RULES_LEVEL_ORDER,
  UNOFFICIAL_LEVEL_ORDER,
} from '@/types/enums/RulesLevel';
import { isNativeMegaMekWeaponMount } from '@/utils/construction/catalogWeight';
import {
  getEquipmentDependencyRevision,
  loadAmmunitionCatalog,
  loadEquipmentCatalog,
} from '@/utils/construction/equipmentBV/catalogLoader';
import {
  getAmmunitionEntry,
  getEquipmentEntry,
} from '@/utils/construction/equipmentBV/resolution';
import { AMMUNITION_CATALOG_FILES } from '@/utils/construction/equipmentBVCatalogData';

import { looseRoundsId, partIdFor } from '../partIdentity';
import { unitPartOrder } from '../repair/supplyPrice';
import { factionIntroductionYear, partRulesLevel } from './partTechnology';

export interface IOrderablePart {
  readonly partId: string;
  readonly partName: string;
  readonly techSide: 'Inner Sphere' | 'Clan' | 'Inner Sphere and Clan';
  /** Ordered by the round, into stores. */
  readonly isAmmunition?: boolean;
}

type Orderer = Pick<ICampaign, 'campaignType' | 'factionId' | 'options'> & {
  readonly currentDate: Date | string;
};

/**
 * An engine, gyro, cockpit, armor or structure. The equipment catalog has no
 * entry for these, so whoever asks says what the limits need to know.
 */
export interface ISystemPart {
  /** The id its price goes by, for example `engine`. */
  readonly partId: string;
  /** The name stores give it, which says its type (`partTechnology.ts`). */
  readonly ratedAs?: string;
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

/**
 * MegaMek's rules level of the part, in `year` when one is given; the catalog's
 * own mark for a part partTechnology.json does not have.
 */
const levelOf = (part: EquipmentCatalogEntry, year?: number): number =>
  partRulesLevel(part.id, year) ??
  RULES_LEVEL_ORDER[parseRulesLevel(part.rulesLevel ?? '')];

/**
 * The Mackie. The year limit does not apply to a campaign dated before it,
 * older saves among them: it would leave nothing to order.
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

/**
 * MekHQ's variableTechLevel (CampaignOption.java:302): the level follows the
 * year. As with the year limit, not before the first BattleMech.
 */
function levelYear({ currentDate, options }: Orderer): number | undefined {
  const year = new Date(currentDate).getUTCFullYear();
  return options.variableTechLevel && year >= FIRST_BATTLEMECH_YEAR
    ? year
    : undefined;
}

const entryRefusal = (
  campaign: Orderer,
  part: EquipmentCatalogEntry,
): string | undefined =>
  limitRefusal(
    campaign,
    {
      id: part.id,
      name: part.name,
      level: levelOf(part, levelYear(campaign)),
      introduced:
        factionIntroductionYear(campaign, part.id) ??
        (campaign.campaignType === CampaignType.CLAN
          ? (part.clanIntroductionYear ?? part.introductionYear)
          : part.introductionYear),
    },
    // Only rounds need this: an equipment id says its own technology.
    { techBase: part.techBase },
  );

/** Catalog ammunition as the part its rounds are stored as. */
const asRounds = (ammo: EquipmentCatalogEntry): EquipmentCatalogEntry => ({
  ...ammo,
  id: looseRoundsId(ammo.id),
});

/** The catalog ammunition of a `looseRoundsId` part. */
function looseRounds(id: string): EquipmentCatalogEntry | undefined {
  const prefix = looseRoundsId('');
  const ammo = id.startsWith(prefix)
    ? getAmmunitionEntry(id.slice(prefix.length))
    : undefined;
  return ammo && asRounds(ammo);
}

/** The same limits for a part the equipment catalog does not hold. */
export function systemPartRefusal(
  campaign: Orderer,
  part: ISystemPart,
): string | undefined {
  const { partId, ratedAs = partId, name, rulesLevel } = part;
  const year = levelYear(campaign);
  const tabled = partRulesLevel(ratedAs, year);
  // A level that does not follow the year is the system's own, except that an
  // unofficial one, the Dual cockpit, is so in every year.
  const byTable = year !== undefined || tabled === UNOFFICIAL_LEVEL_ORDER;
  return limitRefusal(
    campaign,
    {
      id: partId,
      name,
      level: (byTable ? tabled : undefined) ?? RULES_LEVEL_ORDER[rulesLevel],
      introduced:
        factionIntroductionYear(campaign, ratedAs) ?? part.introductionYear,
    },
    part.technology,
  );
}

/** Why the campaign's options do not let it order this part, if they do not. */
export function partOrderRefusal(
  campaign: Orderer,
  partId: string,
): string | undefined {
  const id = partIdFor(partId);
  const part = getEquipmentEntry(id) ?? looseRounds(id);
  if (part) return entryRefusal(campaign, part);
  const rule = buyingRule(campaign, id);
  return rule.group && !rule.mayBuy
    ? closedGroup(rule.tech, rule.group)
    : undefined;
}

/** Gear of foot soldiers and battle armor, hull types and freight. */
const NOT_A_SPARE_PART = /chassis mod|\[BA\]|^BA |battlearmor|^cargo/i;

const VEHICLES = ['BattleMech', 'Vehicle', 'Aerospace'];

/**
 * An entry without unit types counts as usable, and so does a bomb, which no
 * unit mounts and whose list is empty. A weapon must fit one of `VEHICLES`;
 * other gear and ammunition also serve battle armor, ProtoMechs and ships, and
 * only what foot soldiers alone use is left out.
 */
const isForVehicles = (entry: EquipmentCatalogEntry): boolean =>
  !entry.allowedUnitTypes?.length ||
  entry.allowedUnitTypes.some((one) =>
    isNativeMegaMekWeaponMount(entry)
      ? VEHICLES.includes(one)
      : one !== 'Infantry',
  );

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
    entries.some(
      ({ allowedUnitTypes }) =>
        allowedUnitTypes?.length &&
        allowedUnitTypes.every((one) => one === 'Infantry'),
    )
  )
    return undefined;
  return (
    usable.find((one) => partIdFor(one.name) === one.id) ??
    usable.toSorted((a, b) => levelOf(a) - levelOf(b))[0]
  );
}

/**
 * A family entry, such as `lrm-ammo` for every rack size, or a capability
 * label: no unit's bin carries either (`UnitHydrationAmmo.ts`).
 */
const FAMILY_AMMO: ReadonlySet<string> = new Set(
  AMMUNITION_CATALOG_FILES.flatMap(({ items = [] }) =>
    items.flatMap(({ id, compatibleWeaponIds }) => {
      if (typeof id !== 'string' || /\d/.test(id)) return [];
      const racks = new Set(
        (Array.isArray(compatibleWeaponIds) ? compatibleWeaponIds : []).map(
          (one) => /\d+/.exec(String(one))?.[0],
        ),
      );
      return racks.size > 1 ? [id] : [];
    }),
  ),
);

const isNoBinsAmmo = ({ id }: EquipmentCatalogEntry): boolean =>
  FAMILY_AMMO.has(id) || id.includes('-capable');

function readCatalog(): readonly ICatalogPart[] {
  const onePerName = (entries: Iterable<EquipmentCatalogEntry>) => {
    const groups = new Map<string, EquipmentCatalogEntry[]>();
    for (const part of Array.from(entries)) {
      if (NOT_A_SPARE_PART.test(part.name)) continue;
      const key = `${part.name}|${part.techBase}`;
      groups.set(key, [...(groups.get(key) ?? []), part]);
    }
    return Array.from(groups.values()).flatMap((same) => onePart(same) ?? []);
  };
  const rounds = Array.from(loadAmmunitionCatalog().values()).filter(
    (ammo) => !isNoBinsAmmo(ammo),
  );
  return [
    ...onePerName(loadEquipmentCatalog().values()),
    ...onePerName(rounds).map((ammo) => ({
      ...asRounds(ammo),
      isAmmunition: true,
    })),
  ].sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
}

type ICatalogPart = EquipmentCatalogEntry & {
  readonly isAmmunition?: boolean;
};

let catalog: readonly ICatalogPart[] = [];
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
    .map(({ id, name, techBase, isAmmunition }) => ({
      partId: id,
      partName: name,
      techSide: TECH_SIDES[techBase] ?? 'Inner Sphere and Clan',
      ...(isAmmunition ? { isAmmunition } : {}),
    }));
}

type SavedOrders = Pick<
  SerializedCampaignBody,
  'campaignType' | 'currentDate' | 'factionId' | 'options' | 'shoppingList'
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
  const known = new Map(
    stored.shoppingList?.items.map(({ id, partId }) => [id, partId]),
  );
  for (const order of incoming.shoppingList?.items ?? []) {
    const { id, partId, status, splitFrom, refitOrderId } = order;
    // Units found for a stored order are part of it, not a new one.
    const found = splitFrom !== undefined && known.get(splitFrom) === partId;
    // A refit's parts were admitted with it (`refitPartLimits`), and what
    // arrives for it never enters stores.
    if (known.has(id) || found || status === 'delivered' || refitOrderId)
      continue;
    const refusal = partOrderRefusal(incoming, partId);
    if (refusal && partOrderRefusal(stored, partId))
      return `${refusal} Cancel the order on the Acquisitions page or change the option`;
  }
  return undefined;
}
