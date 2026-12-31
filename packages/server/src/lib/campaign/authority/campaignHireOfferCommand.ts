/**
 * The durable hire-offer command (K14b).
 *
 * The hire twin of `campaignAcceptContractCommand`, and lifted out of the
 * shared pipeline for the same reason: its validation input - the recruit
 * and the price - is not known until a SOURCE read has happened. Both come
 * from the personnel offer the persisted `SerializedCampaign` body holds,
 * never from the caller. Otherwise a co-op guest could name an invented
 * recruit and an invented cost.
 *
 * The market read, the append and the source-row write share one immediate
 * transaction, so a whole-envelope PUT cannot change the offer between the
 * read that priced the hire and the commit that records it.
 *
 * Rules: MekHQ e7adc2c `ForceHumanResources.recruitPerson`
 * (MekHQ/src/mekhq/campaign/ForceHumanResources.java:2548-2575) debits the
 * recruitment cost FIRST and enrols nobody when the debit fails.
 */

import type Database from 'better-sqlite3';

import type { IEventJournal } from '@/lib/events/journal/EventJournalContract';
import type {
  ICampaignAuthoritativeState,
  ICampaignEvent,
  ICampaignIntent,
} from '@/types/campaign/CampaignSync';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { authoritativePersonnelOfferOf } from '@/lib/campaign/markets/authoritativeOffers';
import { replayCampaignEvents } from '@/lib/campaign/sync/applyCampaignEvent';
import { freezeCampaignEvent } from '@/lib/campaign/sync/campaignEventScope';
import { computeCampaignStateDigest } from '@/lib/campaign/sync/campaignStateDigest';
import { validateCampaignIntent } from '@/lib/multiplayer/server/CampaignMatchHostIntent';
import { applyCampaignSourceRow } from '@/services/campaignPersistence/campaignSourceMaterialization';

import type { ICampaignCommandRequest } from './campaignCommandPipeline';

import {
  toJournalBatch,
  type ICampaignJournalEnvelope,
} from '../sync/JournalCampaignEventStore';
import {
  lostRaceConflict,
  preparedJournalOf,
  refusePrepared,
  type PreparedSourceOutcome,
} from './campaignAcceptContractCommand';
import { campaignWorkFingerprint } from './campaignCommandProjection';
import { canWriteCampaignMarket } from './campaignHealth';
import { bodyWithHires } from './hiredRecruitBody';
import { asRecord, readStoredSourceRecord } from './storedSourceRecord';

/** A stored personnel offer, still in its JSON form. */
type StoredOffer = Readonly<Record<string, unknown>>;

/** The persisted source record, as one hire's prepare step sees it. */
export interface ICampaignSourcePersonnelRead {
  /** The `campaigns` row `version` the body was read at (the CAS token). */
  readonly sourceRowVersion: number;
  /** The source's campaign clock, verbatim as the body stores it. */
  readonly campaignDate: string;
  readonly storedRecord: Readonly<Record<string, unknown>>;
  readonly storedBody: Readonly<Record<string, unknown>>;
  readonly storedOffers: readonly StoredOffer[];
}

/**
 * Read the campaign's persisted personnel market on a BORROWED handle - the
 * prepared transaction's own, for the reason `readCampaignSourceMarket`
 * documents.
 *
 * `null` means the source holds nothing a hire can be judged against: no
 * row, an unreadable body, a non-source row (D2's source-mutation gate), a
 * body with no readable clock, or a market or ledger in a shape the row
 * write could not put back faithfully. An ABSENT market is an empty one:
 * the offer is then simply not found.
 */
export function readCampaignSourcePersonnelMarket(
  db: Database.Database,
  campaignId: string,
): ICampaignSourcePersonnelRead | null {
  const source = readStoredSourceRecord(db, campaignId);
  if (source === null) return null;
  const { version, storedRecord, storedBody } = source;
  const campaignDate = storedBody.currentDate;
  if (
    typeof campaignDate !== 'string' ||
    Number.isNaN(new Date(campaignDate).getTime())
  ) {
    return null;
  }
  const storedFinances = asRecord(storedBody.finances);
  if (storedFinances === null) return null;
  const transactions = storedFinances.transactions ?? [];
  if (!Array.isArray(transactions)) return null;
  const market = storedBody.personnelMarket ?? [];
  if (!Array.isArray(market)) return null;
  const storedOffers = market.map((one) => asRecord(one));
  if (storedOffers.some((one) => one === null)) return null;
  return {
    sourceRowVersion: version,
    campaignDate,
    storedRecord,
    storedBody,
    storedOffers: storedOffers as readonly StoredOffer[],
  };
}

/**
 * The `campaigns` row the source record becomes once the hire in `events`
 * commits (`bodyWithHires`), with the journal's post-hire balance. Everything
 * else rides along as stored. The fence is stamped by
 * `materializeCampaignSourceRow`, which performs the write.
 */
function nextSourceRecordAfterHire(
  source: ICampaignSourcePersonnelRead,
  events: readonly ICampaignEvent[],
  balance: number,
): {
  readonly expectedRowVersion: number;
  readonly version: number;
  readonly balance: number;
  readonly record: SerializedCampaign;
} {
  const version = source.sourceRowVersion + 1;
  const body = bodyWithHires(
    source.storedBody as unknown as SerializedCampaign['body'],
    events,
  );
  return {
    expectedRowVersion: source.sourceRowVersion,
    version,
    balance,
    record: {
      ...source.storedRecord,
      version,
      body: { ...body, finances: { ...body.finances, balance } },
    } as unknown as SerializedCampaign,
  };
}

/** What `prepare` carries to `extend` across the one transaction. */
interface IPreparedHireContext {
  readonly events: readonly ICampaignEvent[];
  readonly digest: string;
  readonly sourceRecord: ReturnType<typeof nextSourceRecordAfterHire>;
  /** The journal revision the materialized row will stand at. */
  readonly fenceRevision: number;
}

/** What the prepared hire path hands back to the shared acknowledgement. */
export type PreparedHireOutcome = PreparedSourceOutcome;

function rejectHire(reason: string): PreparedHireOutcome {
  return refusePrepared({ kind: 'rejected', reason });
}

/**
 * Hire a personnel-market offer against the offer the SOURCE holds, in one
 * transaction. The caller's intent names the offer id and nothing else.
 */
export async function appendDurableHireOffer(
  journal: IEventJournal<ICampaignJournalEnvelope>,
  request: ICampaignCommandRequest,
  intent: Extract<ICampaignIntent, { kind: 'HireOffer' }>,
  priorEvents: readonly ICampaignEvent[],
  priorState: ICampaignAuthoritativeState,
): Promise<PreparedHireOutcome> {
  const offerId = intent.payload.offerId;
  const prepared = preparedJournalOf(journal);
  if (prepared === null) return rejectHire('offer-source-unavailable');
  // A retry of a hire that committed must read as the duplicate it is. The
  // committed hire consumed the offer, so the source read below would
  // otherwise answer `offer-not-found` and tell the caller its hire failed.
  if ((await journal.getCommandReceipt(request.commandId)) !== null) {
    return refusePrepared({ kind: 'duplicate', commandId: request.commandId });
  }

  return prepared.appendPreparedWithExtension<
    IPreparedHireContext,
    PreparedHireOutcome
  >(
    (db) => {
      const source = readCampaignSourcePersonnelMarket(db, request.campaignId);
      if (source === null || !canWriteCampaignMarket(db, request.campaignId)) {
        return {
          kind: 'refused',
          result: rejectHire('offer-source-unavailable'),
        };
      }
      const stored =
        source.storedOffers.find((one) => one.id === offerId) ?? null;
      const offer =
        stored === null
          ? null
          : authoritativePersonnelOfferOf(
              stored,
              source.campaignDate,
              // The saved campaign's own options, never the caller's.
              asRecord(source.storedBody.options) ?? undefined,
            );

      // The one validator every authority shares, handed the offer THIS
      // transaction read. An unusable stored offer reads as not found.
      const validation = validateCampaignIntent(
        intent,
        priorState,
        request.authorPlayerId,
        request.ts,
        undefined,
        { personnelOffer: (id) => (id === offerId ? offer : null) },
      );
      if (!validation.ok) {
        return { kind: 'refused', result: rejectHire(validation.reason) };
      }
      if (validation.events.length === 0 || stored === null || offer === null) {
        return { kind: 'refused', result: rejectHire('no-derived-events') };
      }

      const sequenced = validation.events.map((event, index) =>
        freezeCampaignEvent({ ...event, sequence: priorEvents.length + index }),
      ) as readonly ICampaignEvent[];
      const postState = replayCampaignEvents(request.campaignId, [
        ...priorEvents,
        ...sequenced,
      ]);
      const digest = computeCampaignStateDigest(postState);
      return {
        kind: 'ready',
        context: {
          events: sequenced,
          digest,
          fenceRevision: priorEvents.length + sequenced.length,
          sourceRecord: nextSourceRecordAfterHire(
            source,
            sequenced,
            postState.balance,
          ),
        },
        raw: toJournalBatch({
          campaignId: request.campaignId,
          commandId: request.commandId,
          events: sequenced,
          expectedPostStateDigest: digest,
          intentFingerprint: campaignWorkFingerprint(intent),
        }),
      };
    },
    (db, context, append) => {
      const appended = append();
      if (appended.kind === 'revision-conflict') {
        return refusePrepared(
          lostRaceConflict(appended.expectedRevision, appended.actualRevision),
        );
      }
      if (appended.kind === 'command-identity-conflict') {
        return refusePrepared({
          kind: 'duplicate',
          commandId: appended.commandId,
        });
      }
      if (appended.kind !== 'committed') {
        return rejectHire('journal-rejected-batch');
      }
      // Same handle, same transaction: the ledger's hire and the row's
      // consumed offer are one write, so neither can exist without the other.
      applyCampaignSourceRow(db, request.campaignId, context);
      // Repair may read the balance column; keep it in step with the payload.
      db.prepare('UPDATE campaigns SET balance = ? WHERE id = ?').run(
        context.sourceRecord.balance,
        request.campaignId,
      );
      return {
        kind: 'appended',
        events: context.events,
        expectedDigest: context.digest,
      };
    },
  );
}
