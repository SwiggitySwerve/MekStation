/**
 * Stores that restock themselves. Every Monday, with the option on, the
 * campaign orders the parts its open repairs lack and tops its spares up to a
 * share, one for each kind of part, of what its units carry. MekHQ e7adc2c6f
 * does this on Mondays (CampaignNewDayManager.java:540-552). Kinds and needed
 * numbers follow campaign/market/PartsInUseManager.java:245-303 and 620-642.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { StockKind } from '@/types/campaign/CampaignOptions';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';
import type {
  IUnitMaxState,
  IUnitMountedPart,
} from '@/types/campaign/UnitCombatState';

import { SUIT_ARMOR } from '@/lib/unit-cost/smallUnitParts';
import { getAllUnits } from '@/types/campaign/Campaign';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { campaignOptionSections } from '@/types/campaign/options/workingOptions';
import { isCenterTorso } from '@/types/campaign/UnitCombatState';
import {
  isTrooperLocation,
  trooperIndexOf,
} from '@/utils/gameplay/infantry/smallUnitLocations';

import { companyPartPrice } from '../contracts/employerSupport';
import {
  DayPhase,
  isMonday,
  type IDayEvent,
  type IDayProcessor,
} from '../dayPipeline';
import { WHOLE_SYSTEMS } from '../maintenance/maintenanceParts';
import { partIdFor } from '../partIdentity';
import { armorPartOf, componentPartOf } from '../repair/locationParts';
import { orderRating, type IOrderRating } from '../repair/orderedKind';
import { orderPriceRefusal, payForOrder } from '../repair/orderPayment';
import { displayPartNames } from '../repair/partDisplayName';
import { partsNeeded, type IPartNeed } from '../repair/partsNeeded';
import {
  supplyKindOf,
  supplyPrice,
  forUnitOf,
  unitPartOrder,
} from '../repair/supplyPrice';
import { partOrderRefusal } from './orderableParts';
import { asOrdered } from './searchPlaces';
import {
  addRequest,
  createAcquisitionRequest,
  DEFAULT_PART_AVAILABILITY,
  normalizeShoppingList,
} from './shoppingList';

/** PartsInUseManager.java:277-303: the kind each mounted item is stocked as. */
const MOUNTED_KINDS: Readonly<
  Record<IUnitMountedPart['componentType'], StockKind>
> = {
  heat_sink: 'HeatSink',
  jump_jet: 'JumpJet',
  actuator: 'Actuator',
  engine: 'Engine',
  gyro: 'Gyro',
  sensor: 'HeadComponent',
  life_support: 'HeadComponent',
  cockpit: 'HeadComponent',
  weapon: 'Weapon',
  equipment: 'Other',
};

const WHOLE: readonly string[] = WHOLE_SYSTEMS;

/** A part one unit has, under the name its repair asks for. */
interface ICarried {
  readonly kind: StockKind;
  readonly partName: string;
  readonly count: number;
}

/**
 * The structure points and mounted items of one unit that a repair can ask
 * parts for. Heat sinks inside the engine are not mounted items, as in MekHQ
 * (Unit.java:4824-4827).
 */
function carriedParts(limits: IUnitMaxState): readonly ICarried[] {
  const locations = Object.entries(limits.maxStructurePerLocation);
  // PartsInUseManager.java:248-269: only a 'Mech has a center torso, and every
  // vehicle location counts as one that is not repaired.
  const mech = locations.some(([location]) => isCenterTorso(location));
  // Suits are stocked as other parts (java:303); a platoon's soldiers are not
  // parts (java:324).
  const troopers = locations.filter(
    ([place]) => trooperIndexOf(place) !== undefined,
  );
  const suits =
    troopers.length > 0 && limits.newPrice?.suitPart
      ? [
          {
            kind: 'Other' as const,
            partName: limits.newPrice.suitPart,
            count: troopers.length,
          },
        ]
      : [];
  const frame = locations.filter(([location]) => !isTrooperLocation(location));
  const structure = frame.map(([location, count]) => ({
    kind: (!mech || isCenterTorso(location)
      ? 'NonRepairableLocation'
      : /^(?:head|hd)$/i.test(location)
        ? 'MekHead'
        : 'MekLocation') as StockKind,
    partName: `internal-structure-${location.toLowerCase()}`,
    count,
  }));
  const systems = new Set<string>();
  const mounted = (limits.mountedParts ?? []).flatMap(
    ({ componentType, componentName }) => {
      // A whole system is one part, however many slots it lists.
      if (WHOLE.includes(componentType)) {
        if (systems.has(componentType)) return [];
        systems.add(componentType);
      }
      return [
        {
          kind: MOUNTED_KINDS[componentType],
          // The name a repair ticket asks for (`repairQueueBuilder.ts`).
          partName: componentPartOf(
            { componentType, name: componentName },
            limits.newPrice,
          ),
          count: 1,
        },
      ];
    },
  );
  return [...structure, ...suits, ...mounted];
}

/** A spare the stores should hold, and the units that carry it. */
interface IStockLevel extends IPartNeed {
  readonly kind: StockKind;
  readonly carriers: readonly string[];
}

/** The spare parts the campaign wants to keep in stores. */
function stockLevels(campaign: ICampaign): readonly IStockLevel[] {
  const percents = new Map(
    campaignOptionSections(campaign.options).flatMap(({ fields }) =>
      fields.map((field) => [field.id, field.value] as const),
    ),
  );
  const percent = (kind: StockKind): number =>
    Number(percents.get(`restock${kind}Percent`) ?? 0);
  const levels: IStockLevel[] = [];
  // Counted items are rounded once, over all units (java:626).
  const counted = new Map<string, ICarried & { carriers: string[] }>();
  for (const unitId of getAllUnits(campaign)) {
    const full = campaign.unitMaxStates?.[unitId];
    if (!full) continue;
    const armor = Object.values(full.maxArmorPerLocation);
    const armorPart = armorPartOf(
      Object.keys(full.maxArmorPerLocation)[0] ?? '',
    );
    const spare = (
      kind: StockKind,
      part: string,
      partName: string,
      quantity: number,
    ): IStockLevel => ({
      kind,
      partId: partIdFor(part),
      partName,
      quantity: Math.ceil((percent(kind) / 100) * quantity),
      isConsumable: kind === 'Ammunition',
      carriers: [unitId],
    });
    // Armor and ammunition are rounded unit by unit.
    levels.push(
      spare(
        'Armor',
        armorPart,
        armorPart === SUIT_ARMOR ? displayPartNames(armorPart) : 'Armor Points',
        armor.reduce((sum, one) => sum + one, 0),
      ),
      ...Object.entries(full.maxAmmoPerBin).map(([bin, rounds]) =>
        spare(
          'Ammunition',
          `ammo-${bin}`,
          displayPartNames(`Ammo Rounds (${bin})`),
          rounds,
        ),
      ),
    );
    for (const part of carriedParts(full)) {
      const partId = partIdFor(part.partName);
      const known = counted.get(partId);
      counted.set(partId, {
        ...part,
        count: part.count + (known?.count ?? 0),
        carriers: [...(known?.carriers ?? []), unitId],
      });
    }
  }
  for (const [partId, { kind, partName, count, carriers }] of Array.from(
    counted,
  ))
    levels.push({
      kind,
      partId,
      partName: displayPartNames(partName),
      quantity: Math.ceil((percent(kind) / 100) * count),
      isConsumable: false,
      carriers,
    });
  return levels.filter(({ quantity }) => quantity > 0);
}

/** One part, asked for as a repair of the unit would, to price it by. */
const asRepairOf = (partId: string, unitId: string): IRepairTicket => ({
  ticketId: `stock-${unitId}-${partId}`,
  unitId,
  kind: 'component',
  expectedHours: 0,
  partsRequired: [{ partId, quantity: 1, matched: false }],
  source: 'combat',
  matchId: null,
  createdAt: '',
  status: 'parts-needed',
});

/**
 * The price of one order, or why it cannot be priced. A part priced by the
 * unit that no open repair needs takes the price its repair on a carrying unit
 * would (`unitPartOrder`). `carriers` is empty for an older save's level.
 */
function orderPrice(
  campaign: ICampaign,
  { partId, quantity }: IPartNeed,
  carriers: readonly string[],
  year: number,
): {
  readonly price: number;
  readonly refusal?: string;
  readonly unitTonnage?: number;
  readonly rating: IOrderRating;
} {
  const price = () => companyPartPrice(campaign, partId, quantity);
  const rated = orderRating(campaign, partId, year);
  const { refusal } = unitPartOrder(campaign, partId);
  if (!refusal)
    return { price: price(), rating: rated, ...forUnitOf(campaign, partId) };
  const asRepairs = {
    ...campaign,
    repairQueue: carriers.map((unitId) => asRepairOf(partId, unitId)),
  };
  const { unit, listed } = unitPartOrder(asRepairs, partId);
  if (listed === undefined) return { price: price(), refusal, rating: rated };
  // No open repair needs it, so no employer pays a part of it.
  return {
    ...forUnitOf(asRepairs, partId),
    rating: orderRating(asRepairs, partId, year),
    price: supplyPrice(
      campaign.options,
      supplyKindOf(partId),
      partId,
      quantity,
      unit,
      listed,
    ),
  };
}

export const restockProcessor: IDayProcessor = {
  id: 'restock',
  phase: DayPhase.EVENTS,
  displayName: 'Restock Stores',

  process(campaign, date) {
    if (!campaign.options.restockParts || !isMonday(date))
      return { events: [], campaign };
    let finances = campaign.finances;
    let shoppingList = normalizeShoppingList(
      campaign.shoppingList,
      date,
      campaign.partsInventory,
    ) ?? { items: [] };
    const events: IDayEvent[] = [];
    const levels = stockLevels(campaign);
    for (const need of partsNeeded(
      campaign.repairQueue,
      campaign.partsInventory,
      shoppingList,
      levels,
      campaign.options.compatibleAmmunition,
    )) {
      // The same day run again finds its own order and does not pay twice.
      const id = `req-restock-${date.toISOString().slice(0, 10)}-${need.partId}`;
      if (shoppingList.items.some((order) => order.id === id)) continue;
      // Only a level the campaign has saved is priced by its carriers, so an
      // older save orders what it did.
      const carriers = levels.flatMap(({ partId, kind, carriers }) =>
        partId === need.partId &&
        campaign.options[`restock${kind}Percent`] !== undefined
          ? carriers
          : [],
      );
      const priced = orderPrice(
        { ...campaign, shoppingList },
        need,
        carriers,
        date.getUTCFullYear(),
      );
      const { price, unitTonnage, rating } = priced;
      const refusal =
        partOrderRefusal({ ...campaign, currentDate: date }, need.partId) ??
        priced.refusal ??
        orderPriceRefusal({ finances }, price);
      const what = `${need.quantity} ${need.partName}`;
      if (refusal) {
        events.push({
          type: 'restock',
          description: `Could not restock ${what}. ${refusal}`,
          severity: 'warning',
        });
        continue;
      }
      finances = payForOrder(
        { finances, currentDate: date },
        {
          orderId: id,
          price,
          type: TransactionType.PartPurchase,
          description: `Restocked ${what}`,
        },
      );
      shoppingList = addRequest(shoppingList, {
        ...asOrdered(
          campaign,
          createAcquisitionRequest({
            // Named one by one: a need from a stock level holds more than these.
            partId: need.partId,
            partName: need.partName,
            quantity: need.quantity,
            isConsumable: need.isConsumable,
            // An unknown part takes the rating the order form starts with.
            availability: DEFAULT_PART_AVAILABILITY,
            ...rating,
            ...(price > 0 ? { price } : {}),
            ...(unitTonnage !== undefined && { unitTonnage }),
          }),
          date,
        ),
        id,
      });
      events.push({
        type: 'restock',
        description: `Ordered ${what} for stores`,
        severity: 'info',
        data: { requestId: id, price },
      });
    }
    return events.length === 0
      ? { events, campaign }
      : { events, campaign: { ...campaign, finances, shoppingList } };
  },
};
