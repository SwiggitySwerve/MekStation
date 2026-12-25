/**
 * Give up a unit between missions: sell it, or choose between the employer's
 * money and the wreck. Price, refusals and what leaves with the unit are the
 * rules of any campaign (`unitSale.ts`, `battleLossCompensation.ts`). The
 * payment and the roster are saved together or not at all.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type {
  SerializedCampaignBody,
  SerializedCampaignRosterState,
} from '@/types/campaign/SerializedCampaign';
import type {
  ISoloCampaignAccess,
  SoloHead,
} from '@/types/campaign/SoloCampaign';
import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';

import { SoloOperationConflict } from '@/lib/campaign/authority/soloOperationConflict';
import {
  betweenSoloMissions,
  soloRoster,
} from '@/lib/campaign/authority/soloRoster';
import {
  isBattleLossPaid,
  keepBattleLossWreck,
  openBattleLossOffers,
  takeBattleLossMoney,
} from '@/lib/campaign/contracts/battleLossCompensation';
import {
  sellUnitFromCampaign,
  unitSaleId,
  unitSaleRefusal,
} from '@/lib/campaign/markets/unitSale';
import {
  deserializeCampaignBody,
  serializeCampaign,
} from '@/lib/campaign/persistence/serializeCampaign';
import { rosterWithoutUnit } from '@/lib/campaign/personnel/pilotSeats';
import { readSoloOperation } from '@/services/campaignPersistence/SoloOperationStore';
import { storedSaleQuote } from '@/services/campaignPersistence/storedSalePrice';
import {
  soloUnitSaleSchema,
  soloWreckChoiceSchema,
} from '@/types/campaign/SoloUnitSale';

import {
  assertSoloOperationHead,
  readSoloSource,
  soloDatabase,
} from './soloAuthority';
import { saveSoloProgress } from './soloProgress';
import { assertSoloWorkspace } from './soloWorkspace';

/** Its message is one of the shared rules' own refusals. */
export class SoloSaleRefused extends Error {}

const NO_PRICE = 'This unit has no price, so it cannot be sold.';

/** Between missions nothing is deployed and no result waits. */
const refusalFor = (campaign: ICampaign, unitId: string) =>
  unitSaleRefusal(campaign, unitId, {
    dayAdvanceInFlight: false,
    deployedUnitIds: [],
    battlePending: false,
  });

const unitOf = (body: SerializedCampaignBody, unitId: string) =>
  soloRoster(body).units.find((one) => one.unitId === unitId);

/** What each unit sells for or why not, and the wrecks awaiting a choice. */
export function soloUnitSales(
  body: SerializedCampaignBody,
  { units }: SerializedCampaignRosterState,
): Pick<ISoloOperationDesk, 'sales' | 'wrecks'> {
  const campaign = deserializeCampaignBody(body);
  const wrecks = openBattleLossOffers(campaign);
  return {
    sales: units.map((unit) => {
      const { unitId } = unit;
      const refusal = refusalFor(campaign, unitId);
      const quote = refusal ? undefined : storedSaleQuote(campaign, unit);
      return quote
        ? { unitId, quote }
        : { unitId, refusal: refusal ?? NO_PRICE };
    }),
    ...(wrecks.length && { wrecks }),
  };
}

/** The body with the campaign's change and without the unit, if it leaves. */
function changed(
  body: SerializedCampaignBody,
  campaign: ICampaign,
  change: Partial<ICampaign>,
  gone?: string,
): SerializedCampaignBody {
  const roster = soloRoster(body);
  return {
    ...body,
    ...serializeCampaign({ ...campaign, ...change }),
    rosterProjection: {
      ...roster,
      ...(gone !== undefined && rosterWithoutUnit(roster, gone)),
    },
  };
}

/** Saves what `change` makes of the campaign; undefined when it is a retry. */
function commit(
  access: ISoloCampaignAccess,
  expected: SoloHead,
  isDone: (body: SerializedCampaignBody) => boolean,
  change: (body: SerializedCampaignBody) => SerializedCampaignBody,
): void {
  const db = soloDatabase();
  db.transaction(() => {
    assertSoloWorkspace(access);
    const source = readSoloSource(db, access);
    const { body, campaignId } = source.record;
    if (isDone(body)) return;
    assertSoloOperationHead(source.head, expected);
    if (!betweenSoloMissions(body, !!readSoloOperation(db, campaignId)))
      throw new SoloOperationConflict('pending');
    saveSoloProgress(db, access, source, {
      ...change(body),
      updatedAt: new Date().toISOString(),
    });
  }).immediate();
}

export function sellSoloUnit(
  access: ISoloCampaignAccess,
  input: unknown,
): void {
  const { expected, unitId, price } = soloUnitSaleSchema.parse(input);
  commit(
    access,
    expected,
    (body) =>
      !unitOf(body, unitId) &&
      body.finances.transactions.some(({ id }) => id === unitSaleId(unitId)),
    (body) => {
      const campaign = deserializeCampaignBody(body);
      const unit = unitOf(body, unitId);
      if (!unit) throw new SoloSaleRefused('This unit is not on the roster.');
      const refusal = refusalFor(campaign, unitId);
      if (refusal) throw new SoloSaleRefused(refusal);
      const quote = storedSaleQuote(campaign, unit);
      if (!quote) throw new SoloSaleRefused(NO_PRICE);
      if (quote.price !== price)
        throw new SoloSaleRefused('The price has changed. Look at it again.');
      return changed(
        body,
        campaign,
        sellUnitFromCampaign(campaign, unit, price),
        unitId,
      );
    },
  );
}

export function chooseSoloWreck(
  access: ISoloCampaignAccess,
  input: unknown,
): void {
  const { expected, unitId, choice } = soloWreckChoiceSchema.parse(input);
  const offerOf = (campaign: ICampaign) =>
    openBattleLossOffers(campaign).find((one) => one.unitId === unitId);
  commit(
    access,
    expected,
    // The other choice, or none, is no repeat: it is refused below.
    (body) => {
      const paid = isBattleLossPaid(body.finances.transactions, unitId);
      const isHere = !!unitOf(body, unitId);
      return (
        !offerOf(deserializeCampaignBody(body)) &&
        (choice === 'money' ? paid && !isHere : isHere && !paid)
      );
    },
    (body) => {
      const campaign = deserializeCampaignBody(body);
      const offer = offerOf(campaign);
      if (!offer) throw new SoloSaleRefused('This offer is no longer open.');
      return choice === 'money'
        ? changed(body, campaign, takeBattleLossMoney(campaign, offer), unitId)
        : changed(body, campaign, keepBattleLossWreck(campaign, offer));
    },
  );
}
