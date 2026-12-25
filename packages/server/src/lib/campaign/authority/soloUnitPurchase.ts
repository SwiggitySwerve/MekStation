/**
 * Buy one offered unit between missions. The offer, its price and its design
 * come from the source; the payment, the offer's removal, the roster row, the
 * unit's limits and force membership are saved together or not at all. The
 * rules are `purchaseUnit`'s, the same as in any campaign. The design is copied
 * by the campaign save once the unit is on the roster. Limits are kept from the
 * purchase on, so the days before a unit arrives need no design.
 */
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { IUnitDelivery } from '@/types/campaign/markets/marketTypes';
import type { SerializedCampaignBody } from '@/types/campaign/SerializedCampaign';
import type { ISoloCampaignAccess } from '@/types/campaign/SoloCampaign';

import { SoloOperationConflict } from '@/lib/campaign/authority/soloOperationConflict';
import {
  betweenSoloMissions,
  soloRoster,
} from '@/lib/campaign/authority/soloRoster';
import {
  boughtUnitId,
  purchaseTransactionId,
} from '@/lib/campaign/markets/offerLifecycle';
import { campaignWithArrivals } from '@/lib/campaign/markets/unitDelivery';
import { purchaseUnit } from '@/lib/campaign/markets/unitMarket';
import { UNIT_MARKET_DESIGNS } from '@/lib/campaign/markets/unitMarketDesigns';
import {
  deserializeCampaignBody,
  serializeFinances,
} from '@/lib/campaign/persistence/serializeCampaign';
import { readSoloOperation } from '@/services/campaignPersistence/SoloOperationStore';
import { deriveRosterReadiness } from '@/types/campaign/RosterUnitProjection';
import { soloUnitPurchaseSchema } from '@/types/campaign/SoloUnitPurchase';

import {
  assertSoloOperationHead,
  readSoloSource,
  soloDatabase,
} from './soloAuthority';
import { enrollDesign } from './soloEnrollment';
import { saveSoloProgress } from './soloProgress';
import { assertSoloWorkspace } from './soloWorkspace';

/** Its message is one of the market's own refusals. */
export class SoloPurchaseRefused extends Error {}

type MarketUnit = Pick<
  IUnitDelivery,
  'unitId' | 'unitRef' | 'unitName' | 'chassisVariant'
>;

/**
 * The body with a market unit's limits and, once it is here, its roster row.
 * Both are read from the server's own design, checked as at enrollment.
 */
function withMarketUnit(
  body: SerializedCampaignBody,
  { unitId, unitRef, unitName, chassisVariant }: MarketUnit,
  arrived: boolean,
): SerializedCampaignBody {
  const { unit, maxState } = enrollDesign(
    { id: unitId, unitRef, name: unitName },
    '',
  );
  const roster = soloRoster(body);
  const { pilotId: _unmanned, ...row } = unit;
  const condition = body.unitCombatStates[unitId];
  return {
    ...body,
    unitMaxStates: { ...body.unitMaxStates, [unitId]: maxState },
    ...(arrived && {
      rosterProjection: {
        ...roster,
        units: [
          ...roster.units,
          {
            ...row,
            chassisVariant,
            ...(condition && {
              readiness: deriveRosterReadiness(condition, maxState),
            }),
          },
        ],
      },
    }),
  };
}

/** An order's result with the units that arrived by its last day. */
export function withArrivedUnits(
  body: SerializedCampaignBody,
  arrivals: readonly IUnitDelivery[],
): SerializedCampaignBody {
  const joined: ICampaignWithCommand = campaignWithArrivals(
    deserializeCampaignBody(body),
  );
  return arrivals.reduce<SerializedCampaignBody>(
    (current, delivery) => withMarketUnit(current, delivery, true),
    {
      ...body,
      forces: Array.from(joined.forces.entries()),
      // A day's check may already have run for an arrived unit.
      unitMaintenance: {
        ...joined.unitMaintenance,
        ...body.unitMaintenance,
      },
      unitDeliveries: joined.unitDeliveries,
    },
  );
}

export function buySoloUnit(access: ISoloCampaignAccess, input: unknown): void {
  const { expected, offerId } = soloUnitPurchaseSchema.parse(input);
  const db = soloDatabase();
  db.transaction(() => {
    assertSoloWorkspace(access);
    const source = readSoloSource(db, access);
    const { body, campaignId } = source.record;
    const unitId = boughtUnitId(offerId);
    // Already bought: a retry after a lost reply. Nothing to write.
    if (
      body.finances.transactions.some(
        (row) => row.id === purchaseTransactionId(offerId),
      ) ||
      body.unitDeliveries?.some((one) => one.unitId === unitId) ||
      soloRoster(body).units.some((one) => one.unitId === unitId)
    )
      return;
    assertSoloOperationHead(source.head, expected);
    if (!betweenSoloMissions(body, !!readSoloOperation(db, campaignId)))
      throw new SoloOperationConflict('pending');

    const campaign = deserializeCampaignBody(body);
    const offers = body.unitMarket ?? [];
    const bought = purchaseUnit(campaign, offerId, offers);
    if (!bought.success || !bought.campaign)
      throw new SoloPurchaseRefused(
        bought.reason ?? 'This unit is no longer for sale.',
      );
    const after: ICampaignWithCommand = bought.campaign;
    let next: SerializedCampaignBody = {
      ...body,
      updatedAt: new Date().toISOString(),
      forces: Array.from(bought.campaign.forces.entries()),
      finances: serializeFinances(bought.campaign.finances),
      unitMarket: after.unitMarket,
      unitDeliveries: after.unitDeliveries,
      unitMaintenance: bought.campaign.unitMaintenance,
    };
    if (!bought.swindled) {
      const design = UNIT_MARKET_DESIGNS.find(
        ({ id }) => id === offers.find((one) => one.id === offerId)!.unitId,
      );
      if (!design)
        throw new SoloPurchaseRefused('This unit is no longer for sale.');
      next = withMarketUnit(
        next,
        {
          unitId,
          unitRef: design.id,
          unitName: design.name,
          chassisVariant: design.variant,
        },
        !bought.arrivesOn,
      );
    }
    saveSoloProgress(db, access, source, next);
  }).immediate();
}
