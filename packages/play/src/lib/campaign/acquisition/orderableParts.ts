/**
 * Which parts a campaign can order: the parts of the equipment catalog, less
 * those its options leave out. The order form lists by this rule, an order and
 * the weekly restock ask it, and the server asks it again on every save.
 *
 * Follows MekHQ e7adc2c6f Campaign.checkAcquisition (Campaign.java:4840-4860)
 * and RefitPurchaseCheck.canBuyTechBase (RefitPurchaseCheck.java:66-76). As
 * there, a campaign that finds parts without a roll has no limits, and a part
 * the catalog does not know (armor points, structure, a typed name of an older
 * save) has none either.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { SerializedCampaignBody } from '@/types/campaign/SerializedCampaign';
import type { EquipmentCatalogEntry } from '@/utils/construction/equipmentBV/types';

import { parseRulesLevel } from '@/services/units/EnumParserRegistry';
import { CampaignType } from '@/types/campaign/CampaignType';
import { withPartLimits } from '@/types/campaign/options/partLimits';
import { RULES_LEVEL_ORDER } from '@/types/enums/RulesLevel';
import {
  getEquipmentDependencyRevision,
  loadEquipmentCatalog,
} from '@/utils/construction/equipmentBV/catalogLoader';
import { getEquipmentEntry } from '@/utils/construction/equipmentBV/resolution';

import { partIdFor } from '../partIdentity';

export interface IOrderablePart {
  readonly partId: string;
  readonly partName: string;
  readonly techSide: 'Inner Sphere' | 'Clan' | 'Inner Sphere and Clan';
}

type Orderer = Pick<ICampaign, 'campaignType' | 'options'> & {
  readonly currentDate: Date | string;
};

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

function entryRefusal(
  { campaignType, currentDate, options: saved }: Orderer,
  part: EquipmentCatalogEntry,
): string | undefined {
  const options = withPartLimits(saved);
  if (!options.useAcquisitionSystem) return undefined;
  if (part.techBase === 'CLAN' && !options.allowClanEquipment)
    return `${part.name} is a Clan part, and the campaign's options do not allow Clan equipment.`;
  if (levelOf(part) > options.techLevel)
    return `${part.name} is above the technology level in the campaign's options.`;
  const introduced =
    campaignType === CampaignType.CLAN
      ? (part.clanIntroductionYear ?? part.introductionYear)
      : part.introductionYear;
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

/** Why the campaign's options do not let it order this part, if they do not. */
export function partOrderRefusal(
  campaign: Orderer,
  partId: string,
): string | undefined {
  const part = getEquipmentEntry(partIdFor(partId));
  return part && entryRefusal(campaign, part);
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

/** Every catalog part this campaign can order today, by name. */
export function orderableParts(campaign: Orderer): readonly IOrderablePart[] {
  if (catalogRevision !== getEquipmentDependencyRevision()) {
    catalog = readCatalog();
    // Reading loads the catalog, which moves the revision.
    catalogRevision = getEquipmentDependencyRevision();
  }
  return catalog
    .filter((part) => !entryRefusal(campaign, part))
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
  for (const { id, partId, status } of incoming.shoppingList?.items ?? []) {
    if (known.has(id) || status === 'delivered') continue;
    const refusal = partOrderRefusal(incoming, partId);
    if (refusal && partOrderRefusal(stored, partId))
      return `${refusal} Cancel the order on the Acquisitions page or change the option`;
  }
  return undefined;
}
