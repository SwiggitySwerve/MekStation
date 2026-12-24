/**
 * Hire one applicant between missions. The offer, its price and the person
 * come from the source; the fee, the roster entry and the pilot record are
 * saved together or not at all.
 */
import type { ISoloCampaignAccess } from '@/types/campaign/SoloCampaign';

import { SoloOperationConflict } from '@/lib/campaign/authority/soloOperationConflict';
import {
  betweenSoloMissions,
  soloRoster,
} from '@/lib/campaign/authority/soloRoster';
import { recruitRosterEntry } from '@/lib/campaign/markets/hiredRecruit';
import {
  hiredPilotId,
  hireTransactionId,
  marketFundsRefusal,
  personnelOfferRefusal,
} from '@/lib/campaign/markets/offerLifecycle';
import { soloPersonnelMarket } from '@/lib/campaign/markets/soloPersonnelMarket';
import { serializeRosterEntry } from '@/lib/campaign/persistence/rosterEntry';
import {
  deserializeCampaignBody,
  serializeFinances,
} from '@/lib/campaign/persistence/serializeCampaign';
import { campaignPilotRecords } from '@/lib/campaign/personnel/campaignPilotRecords';
import { recordTransaction } from '@/lib/finances/FinanceService';
import { readSoloOperation } from '@/services/campaignPersistence/SoloOperationStore';
import { applyCampaignPilotRecords } from '@/services/pilots/campaignPilotRecords';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';
import { soloHiringSchema } from '@/types/campaign/SoloHiring';

import {
  assertSoloOperationHead,
  readSoloSource,
  soloDatabase,
} from './soloAuthority';
import { saveSoloProgress } from './soloProgress';
import { assertSoloWorkspace } from './soloWorkspace';

/** Its message is one of the market's own refusals. */
export class SoloHiringRefused extends Error {}

export function hireSoloRecruit(
  access: ISoloCampaignAccess,
  input: unknown,
): void {
  const { expected, offerId } = soloHiringSchema.parse(input);
  const db = soloDatabase();
  db.transaction(() => {
    assertSoloWorkspace(access);
    const source = readSoloSource(db, access);
    const { body, campaignId } = source.record;
    const roster = soloRoster(body);
    // Already hired: a retry after a lost reply. Nothing to write.
    if (roster.pilots.some((p) => p.pilotId === hiredPilotId(offerId))) return;
    assertSoloOperationHead(source.head, expected);
    if (!betweenSoloMissions(body, !!readSoloOperation(db, campaignId)))
      throw new SoloOperationConflict('pending');

    const campaign = deserializeCampaignBody(body);
    const market = soloPersonnelMarket(campaign);
    const offer = market.find((one) => one.id === offerId);
    const refusal = personnelOfferRefusal(campaign, offer);
    if (refusal || !offer)
      throw new SoloHiringRefused(refusal ?? 'Offer not found');
    const price = new Money(offer.hireCost);
    const unpaid = marketFundsRefusal(campaign, price);
    if (unpaid) throw new SoloHiringRefused(unpaid);

    const recruit = recruitRosterEntry(offer, campaign.currentDate);
    // Before the save: afterwards the pilot belongs to this workspace, whose
    // records the shared route may not touch.
    applyCampaignPilotRecords(db, campaignPilotRecords(campaignId, [recruit]));
    saveSoloProgress(db, access, source, {
      ...body,
      updatedAt: new Date().toISOString(),
      personnelMarket: market.filter((one) => one.id !== offerId),
      finances: serializeFinances({
        ...campaign.finances,
        ...recordTransaction(campaign.finances, {
          id: hireTransactionId(offerId),
          type: TransactionType.Expense,
          amount: price,
          date: campaign.currentDate,
          description: `Hired ${offer.name} (${offer.role})`,
        }),
      }),
      rosterProjection: {
        ...roster,
        pilots: [...roster.pilots, serializeRosterEntry(recruit)],
      },
    });
  }).immediate();
}
