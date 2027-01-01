/**
 * What a whole-campaign save may claim about its refits. The page works out an
 * order's hours, difficulty, spares and price; the server works them out again
 * from the designs it keeps and refuses an order that claims less work or more
 * spares, or that paid less. What it leaves alone, and why:
 * ../finances/savedMoneyRefusal.RULES.md.
 */
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type { IRefitOrder, ISavedRefitDesign } from '@/types/campaign/Refit';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type { SerializedCampaignBody } from '@/types/campaign/SerializedCampaign';

import { TechBase } from '@/types/enums/TechBase';

import type { IRefitWork } from './refitWork';

import { deliveredLot } from '../acquisition/shoppingList';
import { partIdFor } from '../partIdentity';
import { deserializeCampaignBody } from '../persistence/serializeCampaign';
import { REFUND } from '../repair/orderPayment';
import { refitPrice } from '../repair/supplyPrice';
import { refitDifficulty } from './refitCheck';
import { refitCostsQuality } from './refitClass';
import { refitPartsCost } from './refitParts';
import { refitSupply } from './refitStores';

/** The work between two designs the server holds; undefined if it lacks one. */
export type StoredRefitWork = (
  campaignId: string,
  unit: IRosterUnitProjection,
  target: ISavedRefitDesign,
) => Promise<IRefitWork | undefined>;

type OrderClaims = Pick<
  IRefitOrder,
  'estimatedHours' | 'difficulty' | 'costsQuality' | 'toStores'
>;

/** What a planet's cost reduction leaves at the least (planetaryCostShare). */
const LOWEST_PLANET_SHARE = 0.5;

const sameDesign = (
  a: Partial<ISavedRefitDesign> | undefined,
  b: Partial<ISavedRefitDesign> | undefined,
): boolean =>
  a?.unitRef === b?.unitRef && a?.sourceVersion === b?.sourceVersion;

const spareCounts = ({ toStores = [] }: OrderClaims) => {
  const counts = new Map<string, number>();
  for (const { partId, quantity } of toStores)
    counts.set(
      partIdFor(partId),
      (counts.get(partIdFor(partId)) ?? 0) + quantity,
    );
  return counts;
};

/** `spareRounds`: what may be left of the last ton of each ammunition bought. */
function claimsTooMuch(
  order: OrderClaims,
  due: OrderClaims,
  spareRounds: ReadonlyMap<string, number> = new Map(),
): boolean {
  const allowed = spareCounts(due);
  return (
    (order.estimatedHours ?? 0) < (due.estimatedHours ?? 0) ||
    (order.difficulty ?? 0) < (due.difficulty ?? 0) ||
    (due.costsQuality === true && order.costsQuality !== true) ||
    Array.from(spareCounts(order)).some(
      ([partId, quantity]) =>
        !(
          quantity <=
          (allowed.get(partId) ?? 0) + (spareRounds.get(partId) ?? 0)
        ),
    )
  );
}

function roundsLeftOver({ parts }: IRefitWork): ReadonlyMap<string, number> {
  return new Map(
    parts.flatMap(({ stock }) =>
      stock?.soldBy ? [[partIdFor(stock.partId), stock.soldBy - 1]] : [],
    ),
  );
}

/**
 * The least the page can have asked: the parts the order did not take from
 * stores or from an order on its way, at the lower price when options changed
 * in the same save. A mixed design can lose the label of its technology when it
 * is saved, so there the cheaper technology counts.
 */
function leastPrice(
  work: IRefitWork,
  order: IRefitOrder,
  incoming: SerializedCampaignBody,
  options: readonly ICampaignOptions[],
): number {
  const { toBuy } = refitSupply(
    work.parts,
    order.storedParts,
    (incoming.shoppingList?.items ?? [])
      .filter((one) => one.refitOrderId === order.id && one.takenOver)
      .map((one) => deliveredLot(one, new Date(0))),
  );
  const { technology } = work;
  const technologies =
    technology.techBaseMode === 'mixed'
      ? [TechBase.INNER_SPHERE, TechBase.CLAN].map((techBase) => ({
          ...technology,
          techBase,
        }))
      : [technology];
  return Math.min(
    ...options.flatMap((one) =>
      technologies.map((tech) =>
        refitPrice(
          one,
          refitPartsCost(one, { parts: toBuy, technology: tech }),
          one.usePlanetaryCostReductions ? LOWEST_PLANET_SHARE : 1,
        ),
      ),
    ),
  );
}

/** What the ledger says was paid for the order and not given back. */
function paidFor(
  { finances }: SerializedCampaignBody,
  { id }: IRefitOrder,
): number {
  const amount = (entry: string): number =>
    finances.transactions.find((one) => one.id === entry)?.amount ?? 0;
  return amount(`tx-order-${id}`) - amount(`${REFUND}${id}`);
}

/** Why the refits of a save cannot be taken, if they cannot. */
export async function savedRefitCheck(
  campaignId: string,
  stored: SerializedCampaignBody,
  incoming: SerializedCampaignBody,
  workBetween: StoredRefitWork,
): Promise<string | undefined> {
  const known = new Map((stored.refitOrders ?? []).map((one) => [one.id, one]));
  const claimed = (incoming.refitOrders ?? []).filter(
    (one) =>
      one.targetDesign &&
      (one.status === 'in-progress' ||
        (one.status === 'completed' &&
          known.get(one.id)?.status !== 'completed')),
  );
  const unitIn = (body: SerializedCampaignBody, unitId: string) =>
    body.rosterProjection?.units.find((one) => one.unitId === unitId);
  for (const order of claimed) {
    const { id, unitId, targetDesign } = order;
    const before = known.get(id);
    if (
      before?.status === 'in-progress' &&
      sameDesign(before.targetDesign, targetDesign)
    ) {
      if (claimsTooMuch(order, before))
        return 'The work of a refit changed after it was ordered. Load the campaign again.';
      continue;
    }
    const unit = unitIn(stored, unitId);
    const unitNow = unitIn(incoming, unitId);
    if (
      !unit ||
      !unitNow ||
      !targetDesign ||
      !(sameDesign(unitNow, unit) || sameDesign(unitNow, targetDesign)) ||
      // Another refit finished since the stored save, so the design this one
      // started from is not the stored one.
      claimed.some(
        (one) =>
          one.unitId === unitId && one.id !== id && one.status === 'completed',
      )
    )
      continue;
    const work = await workBetween(campaignId, unit, targetDesign);
    if (!work) continue;
    const { refitClass, hours, toStores } = work;
    const due = {
      estimatedHours: hours,
      difficulty: refitClass && refitDifficulty(refitClass),
      ...(refitClass && refitCostsQuality(refitClass)
        ? { costsQuality: true as const }
        : {}),
      toStores,
    };
    if (claimsTooMuch(order, due, roundsLeftOver(work)))
      return `The refit of ${unit.unitName} claims less work than its design needs. Reload the page and order it again.`;
    if (
      stored.currentDate === incoming.currentDate &&
      paidFor(incoming, order) <
        leastPrice(
          work,
          order,
          incoming,
          [stored, incoming].map(
            (body) => deserializeCampaignBody(body).options,
          ),
        )
    )
      return `The refit of ${unit.unitName} was not paid for in full. Reload the page and order it again.`;
  }
  return undefined;
}
