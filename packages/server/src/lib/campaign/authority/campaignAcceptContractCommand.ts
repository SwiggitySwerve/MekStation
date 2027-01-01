/**
 * The durable accept-contract command.
 *
 * An acceptance's validation input is not known until a SOURCE read has
 * happened: the compact fact it commits is derived from the offer the persisted
 * `SerializedCampaign` body holds, never from the contract object the caller
 * sent. Everything that ordering needs - the market read, the refusal taxonomy,
 * and the prepared-transaction plumbing - lives here, so the shared pipeline
 * keeps describing the shared path.
 */

import type Database from 'better-sqlite3';

import type { IEventJournal } from '@/lib/events/journal/EventJournalContract';
import type { SQLiteEventJournalWriter } from '@/lib/events/journal/SQLiteEventJournalWriter';
import type { ICampaignContractMarket } from '@/types/campaign/CampaignCommandExtensions';
import type {
  ICampaignAuthoritativeState,
  ICampaignEvent,
  ICampaignIntent,
} from '@/types/campaign/CampaignSync';
import type {
  SerializedCampaign,
  SerializedCampaignBody,
} from '@/types/campaign/SerializedCampaign';

import { buildCampaignSourcePrivateEnvelope } from '@/lib/campaign/authority/campaignSourcePrivateEnvelope';
import { authoritativeContractOfferOf } from '@/lib/campaign/markets/authoritativeOffers';
import { rehydrateContractMarket } from '@/lib/campaign/persistence/missionSerialization';
import { replayCampaignEvents } from '@/lib/campaign/sync/applyCampaignEvent';
import { freezeCampaignEvent } from '@/lib/campaign/sync/campaignEventScope';
import { computeCampaignStateDigest } from '@/lib/campaign/sync/campaignStateDigest';
import { EXPECTED_HEAD_RESYNC_ACTION } from '@/lib/events/journal/EventHistoryExpectedHead';
import { ROOT_EVENT_BRANCH_ID } from '@/lib/events/journal/EventJournalContract';
import { validateCampaignIntent } from '@/lib/multiplayer/server/CampaignMatchHostIntent';
import { loadStarMap } from '@/lib/starmap/starMap';
import { applyCampaignSourceRow } from '@/services/campaignPersistence/campaignSourceMaterialization';
import { isContractInert } from '@/types/campaign/ContractLifecycleRules';
import { isContract, type IContract } from '@/types/campaign/Mission';

import type {
  CampaignCommandResult,
  ICampaignCommandRequest,
} from './campaignCommandPipeline';

import {
  toJournalBatch,
  type ICampaignJournalEnvelope,
} from '../sync/JournalCampaignEventStore';
import { campaignWorkFingerprint } from './campaignCommandProjection';
import { canWriteCampaignMarket } from './campaignHealth';
import { bodyWithSignedContract } from './signedContractBody';
import { asRecord, readStoredSourceRecord } from './storedSourceRecord';

/**
 * Why an accept-contract command could not use an offer: a persistence or
 * capability fault to an operator, or an offer that is absent or inert.
 */
export type CampaignOfferDurabilityReason =
  /**
   * The `campaigns` row does not exist, cannot be read, or is not a record
   * this command may write - a replica, per D2's source-mutation gate.
   */
  | 'source-record-absent'
  /**
   * The market reads fine and holds no USABLE contract under this
   * `contractId` - absent, or present as something that is not a faithfully
   * serialized offer.
   */
  | 'offer-absent'
  /**
   * The offer needs contract rules newer than this build processes (S1b), so
   * it must not be signed: it would be terminalized and paid the legacy way.
   */
  | 'offer-inert'
  /** This journal exposes no prepared transaction to read the source in. */
  | 'source-read-unavailable';

/**
 * A command that lost the race at the append.
 *
 * The head comes from the FAILED APPEND, never from the replay above: by
 * definition something committed in between, so the replayed revision is
 * already history and sending a client back to it would send it somewhere
 * that no longer exists. `actualNextSequence` carries the journal's
 * `actualRevision`, and for a campaign stream the next sequence and the
 * revision are the same number (sequence N lives at revision N + 1).
 */
export function lostRaceConflict(
  expectedSequence: number,
  actualSequence: number,
): CampaignCommandResult {
  return {
    kind: 'conflict',
    reason: 'lost-race',
    // Campaign commands always commit to the root branch.
    head: { branchId: ROOT_EVENT_BRANCH_ID, revision: actualSequence },
    // A lost race is not a field collision: this command never got to be
    // compared against anything. Resync is the honest advice.
    recoveryAction: EXPECTED_HEAD_RESYNC_ACTION,
    conflictingFields: [],
    expectedSequence,
    actualSequence,
  };
}

/** A stored offer, still in its JSON form - never rehydrated. */
type StoredOffer = Readonly<Record<string, unknown>>;

/**
 * The persisted source record, as one command's prepare step sees it.
 *
 * `sourceRecordBody` is the `SerializedCampaign` body re-serialized from the
 * stored payload - the exact string the private baseline records and the one
 * its digest is taken over, so the baseline stays self-consistent.
 *
 * `market` is REHYDRATED (its `Money` fields are objects) because that is
 * what validation and the private envelope consume. The `stored*` fields are
 * the raw JSON the row holds, and they are what the row write puts back, so
 * an untouched field round-trips byte-identically instead of being
 * re-serialized through a rehydration this command never needed.
 */
export interface ICampaignSourceMarketRead {
  readonly sourceRecordBody: string;
  /** The `campaigns` row `version` the body was read at (the CAS token). */
  readonly sourceRowVersion: number;
  readonly market: ICampaignContractMarket;
  /** The stored envelope, parsed - everything outside `body` rides along. */
  readonly storedRecord: Readonly<Record<string, unknown>>;
  readonly storedBody: Readonly<Record<string, unknown>>;
  readonly storedOffers: readonly StoredOffer[];
}

/**
 * Whether the stored `missions` map can be read.
 *
 * Absent is tolerated (`rehydrateMissionMap` already treats it as empty),
 * but a `missions` that is not an array of pair arrays is NOT: the row write
 * below indexes every entry's key, and a body that cannot answer "which
 * mission is this" is a body this command must refuse rather than rewrite.
 */
function missionsAreReadable(body: Readonly<Record<string, unknown>>): boolean {
  const { missions } = body;
  return (
    missions === undefined ||
    (Array.isArray(missions) && missions.every((entry) => Array.isArray(entry)))
  );
}

/**
 * A stored payment amount `rehydrateMoney` reads as an AMOUNT rather than
 * silently defaulting to zero. Mirrors that function's accepted shapes
 * (`missionSerialization.ts:19-27`) instead of narrowing to the `number`
 * `Money.toJSON` emits, so a legacy row it can already read stays readable.
 */
function isStoredMoney(value: unknown): boolean {
  if (typeof value === 'number') return true;
  const record = asRecord(value);
  return (
    record !== null &&
    (typeof record.amount === 'number' || typeof record.centsValue === 'number')
  );
}

/** Every field `IPaymentTerms` declares as an amount. */
const STORED_PAYMENT_AMOUNT_FIELDS = [
  'basePayment',
  'successPayment',
  'partialPayment',
  'failurePayment',
  'transportPayment',
  'supportPayment',
] as const;

/**
 * True when the RAW stored offer is a faithfully serialized contract.
 *
 * `isContract` alone is not enough here, and the reason is specific to this
 * command: the raw offer is copied VERBATIM into the source record, so
 * whatever it omits becomes a mission the campaign claims to have accepted.
 * `isContract` accepts any non-null `paymentTerms` object, so `{}` passes it
 * - and rehydration then turns every missing amount into `Money.ZERO`, which
 * is a contract worth nothing presented as one the campaign signed. A field
 * that would be silently invented is exactly the "must be refused rather
 * than rewritten" case the source read already takes on.
 */
export function isStoredContractOffer(offer: StoredOffer): boolean {
  if (!isContract(offer)) return false;
  const terms = asRecord(offer.paymentTerms);
  if (terms === null) return false;
  return (
    typeof terms.salvagePercent === 'number' &&
    STORED_PAYMENT_AMOUNT_FIELDS.every((field) => isStoredMoney(terms[field]))
  );
}

/**
 * The source record's campaign clock, or `null` when its body holds no
 * readable `currentDate`. Expiry is judged against THIS date - the one the
 * source saved - never against the server's wall clock or the caller's.
 */
export function storedCampaignDate(
  body: Readonly<Record<string, unknown>>,
): Date | null {
  if (typeof body.currentDate !== 'string') return null;
  const date = new Date(body.currentDate);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Read the campaign's persisted contract market on a BORROWED handle.
 *
 * `null` means the source holds no market to look an offer up in - no row,
 * an unreadable body, or a body with no `contractMarket` - and the caller
 * must refuse. There is deliberately no fallback to anything the caller
 * supplied: accepting the caller's contract object is precisely the
 * "browser-generated offer persistence is NOT assumed" failure D13 forbids.
 *
 * The handle is the one the journal's prepared transaction already holds,
 * so this read and the append are one immediate transaction rather than two
 * a rival PUT can slip between. Opening a handle here (`getSQLiteService()`)
 * would reintroduce that window while looking identical at the call site.
 *
 * Synchronous and read-only by construction, as the prepared-transaction
 * contract requires: one `SELECT`, no writes, no retained statement.
 *
 * NOT a call into `replayCampaignSourceContracts`: that refuses with
 * `no-private-payload` when a stream holds no prior private row, which is
 * the state of every campaign before its FIRST acceptance - so a
 * stored-baseline read would deadlock exactly the case that must work.
 *
 * TOTAL by construction: an unparseable payload, a body that is not an
 * object, a market whose `offers` is not an array of objects, and a
 * `missions` that is not the serialized map all return `null` and become the
 * typed `source-record-absent` refusal. Throwing out of the
 * prepared transaction would be an untyped 500, which tells a caller nothing
 * and looks like a server fault rather than an unusable source record.
 */
export function readCampaignSourceMarket(
  db: Database.Database,
  campaignId: string,
): ICampaignSourceMarketRead | null {
  const source = readStoredSourceRecord(db, campaignId);
  if (source === null) return null;
  const { version, storedRecord, storedBody } = source;
  const storedMarket = asRecord(storedBody.contractMarket);
  if (storedMarket === null) return null;
  const rawOffers = storedMarket.offers;
  if (!Array.isArray(rawOffers)) return null;
  const storedOffers = rawOffers.map((one) => asRecord(one));
  if (storedOffers.some((one) => one === null)) return null;
  if (!missionsAreReadable(storedBody)) return null;
  const market = rehydrateContractMarket(
    storedBody.contractMarket as ICampaignContractMarket,
  );
  if (market === undefined) return null;
  return {
    sourceRecordBody: JSON.stringify(storedBody),
    sourceRowVersion: version,
    market,
    storedRecord,
    storedBody,
    storedOffers: storedOffers as readonly StoredOffer[],
  };
}

/**
 * The `campaigns` row the source record becomes once the acceptance commits.
 *
 * Built from the RAW stored offer rather than the rehydrated one, so the
 * mission the row gains is byte-for-byte the offer it already held plus what
 * signing adds (`bodyWithSignedContract`).
 *
 * `version` advances because that column IS the whole-envelope PUT's
 * compare-and-swap token, and it lives in two places a client can see - the
 * row and the envelope GET returns - which must agree. A client still
 * holding the pre-acceptance version therefore loses the CAS and takes the
 * existing 409 path. Closing that window is task 6.4's bridge, not this
 * write's job; this write is what makes the window honest.
 *
 * The record is handed back unserialized and WITHOUT a fence: stamping the
 * `sourceReplayFence` belongs to `materializeCampaignSourceRow`, which is the
 * thing that actually performs the write and therefore the only thing that
 * can record a watermark guaranteed to match it.
 */
function nextSourceRecordAfterAccept(
  source: ICampaignSourceMarketRead,
  acceptedOffer: StoredOffer,
): {
  readonly expectedRowVersion: number;
  readonly version: number;
  readonly record: SerializedCampaign;
} {
  const version = source.sourceRowVersion + 1;
  return {
    expectedRowVersion: source.sourceRowVersion,
    version,
    record: {
      ...source.storedRecord,
      version,
      body: bodyWithSignedContract(
        source.storedBody as unknown as SerializedCampaignBody,
        acceptedOffer as unknown as IContract,
      ),
    } as unknown as SerializedCampaign,
  };
}

/**
 * A journal that can run a caller's read inside its own append transaction.
 *
 * Structural, and the signature is borrowed from the concrete writer rather
 * than restated, so the two cannot drift. `appendPreparedWithExtension` is
 * deliberately NOT on `IEventJournal` - an in-memory journal has no source
 * record to read and no transaction to read it in.
 */
type PreparedCampaignJournal = IEventJournal<ICampaignJournalEnvelope> &
  Pick<
    SQLiteEventJournalWriter<ICampaignJournalEnvelope>,
    'appendPreparedWithExtension' | 'hasCommandId'
  >;

export function preparedJournalOf(
  journal: IEventJournal<ICampaignJournalEnvelope>,
): PreparedCampaignJournal | null {
  const candidate = journal as Partial<PreparedCampaignJournal>;
  return typeof candidate.appendPreparedWithExtension === 'function' &&
    typeof candidate.hasCommandId === 'function'
    ? (journal as PreparedCampaignJournal)
    : null;
}

/** What `prepare` carries to `extend` across the one transaction. */
interface IPreparedAcceptContext {
  readonly events: readonly ICampaignEvent[];
  readonly digest: string;
  /** The row the source record becomes, applied only after the append. */
  readonly sourceRecord: {
    readonly expectedRowVersion: number;
    readonly version: number;
    readonly record: SerializedCampaign;
  };
  /**
   * The journal revision the materialized row will stand AT: every prior
   * campaign event plus the ones this acceptance appends. Strictly greater
   * than any fence the row can already carry, which is why a committing
   * acceptance never meets its own no-op or stale-replay guard.
   */
  readonly fenceRevision: number;
}

/** What a prepared source path hands back to the shared acknowledgement. */
export type PreparedSourceOutcome =
  | { readonly kind: 'refused'; readonly result: CampaignCommandResult }
  | {
      readonly kind: 'appended';
      readonly events: readonly ICampaignEvent[];
      readonly expectedDigest: string;
    };

export function refusePrepared(
  result: CampaignCommandResult,
): PreparedSourceOutcome {
  return { kind: 'refused', result };
}

/**
 * A competing copy can consume the offer after the pipeline's first read.
 * Check again under the same write lock as the market. The pipeline checks
 * the campaign, author and work before acknowledging a taken id.
 */
export function recordedOfferCommand(
  journal: PreparedCampaignJournal,
  commandId: string,
) {
  if (!journal.hasCommandId(commandId)) return null;
  return {
    kind: 'refused',
    result: refusePrepared({ kind: 'duplicate', commandId }),
  } as const;
}

/**
 * Accept a contract against the offer the SOURCE holds, in one transaction.
 *
 * The market read and the append share a single immediate transaction, so a
 * whole-envelope PUT cannot rewrite the market between the lookup that
 * authorised this acceptance and the commit that records it. The compact
 * fact is then derived from the stored offer - `employerFactionId` is the
 * exact opaque `IContract.employerId`, with no alias table and no case
 * folding - and the full contract plus the reduced market go to the
 * journal-private envelope, which no wire read path can reach.
 *
 * The caller's own `contract` object is used for nothing but naming the id
 * to look up. Deriving the committed name or employer from it would let a
 * browser mint a contract the source never stored.
 */
export async function appendDurableAcceptContract(
  journal: IEventJournal<ICampaignJournalEnvelope>,
  request: ICampaignCommandRequest,
  intent: Extract<ICampaignIntent, { kind: 'AcceptContract' }>,
  priorEvents: readonly ICampaignEvent[],
  priorState: ICampaignAuthoritativeState,
): Promise<PreparedSourceOutcome> {
  const contractId = intent.payload.contract.contractId;
  const notDurable = (
    reason: CampaignOfferDurabilityReason,
  ): PreparedSourceOutcome =>
    refusePrepared({ kind: 'offer-not-durable', contractId, reason });

  const prepared = preparedJournalOf(journal);
  if (prepared === null) return notDurable('source-read-unavailable');

  // The contract starts when the company can be there, which the map tells.
  await loadStarMap();

  return prepared.appendPreparedWithExtension<
    IPreparedAcceptContext,
    PreparedSourceOutcome
  >(
    (db) => {
      const recorded = recordedOfferCommand(prepared, request.commandId);
      if (recorded) return recorded;
      const source = readCampaignSourceMarket(db, request.campaignId);
      if (source === null || !canWriteCampaignMarket(db, request.campaignId)) {
        return { kind: 'refused', result: notDurable('source-record-absent') };
      }
      const offer =
        source.market.offers.find((one) => one.id === contractId) ?? null;
      const storedOffer =
        source.storedOffers.find((one) => one.id === contractId) ?? null;
      // `offer-absent` rather than `source-record-absent` for an entry that
      // is present but unusable, and the choice is deliberate: the record
      // and its market READ FINE - rows (c)/(c2)/(c3) own the case where
      // they do not - and only this one entry fails to be an offer. Telling
      // the caller the source record is absent would send an operator to
      // investigate a record that is perfectly readable, while
      // `offer-absent` names what is true and points at the recovery that
      // can actually work: get a usable offer to the source, then retry.
      if (
        offer === null ||
        storedOffer === null ||
        !isStoredContractOffer(storedOffer)
      ) {
        return { kind: 'refused', result: notDurable('offer-absent') };
      }
      if (isContractInert(storedOffer)) {
        return { kind: 'refused', result: notDurable('offer-inert') };
      }
      const sourceDate = storedCampaignDate(source.storedBody);
      // A dated offer against a row with no readable clock cannot be
      // judged, and guessing "not expired" would sign a contract the
      // source may consider finished. A durability fault, not a rules one.
      if (offer.endDate && sourceDate === null) {
        return { kind: 'refused', result: notDurable('source-record-absent') };
      }

      // Validation reads the SOURCE's offer through the shared reader, so
      // the declined and expiry rules (K14b; MekHQ removes a declined offer
      // from the board, ChaosContractMarketDialog.java:686-695 at e7adc2c)
      // and the standing gate judge what the source stored, never what the
      // caller typed. Rules refusals, not durability ones.
      const validation = validateCampaignIntent(
        intent,
        priorState,
        request.authorPlayerId,
        request.ts,
        undefined,
        {
          contractOffer: (id) =>
            id === contractId
              ? authoritativeContractOfferOf(
                  offer,
                  source.market.declinedOfferIds,
                  sourceDate?.toISOString(),
                )
              : null,
        },
      );
      if (!validation.ok) {
        return {
          kind: 'refused',
          result: refusePrepared({
            kind: 'rejected',
            reason: validation.reason,
          }),
        };
      }
      if (validation.events.length === 0) {
        return {
          kind: 'refused',
          result: refusePrepared({
            kind: 'rejected',
            reason: 'no-derived-events',
          }),
        };
      }

      const sequenced = validation.events.map((event, index) =>
        freezeCampaignEvent({ ...event, sequence: priorEvents.length + index }),
      ) as readonly ICampaignEvent[];
      const digest = computeCampaignStateDigest(
        replayCampaignEvents(request.campaignId, [
          ...priorEvents,
          ...sequenced,
        ]),
      );
      return {
        kind: 'ready',
        context: {
          events: sequenced,
          digest,
          fenceRevision: priorEvents.length + sequenced.length,
          // Computed here, where the source read is in hand, and APPLIED
          // below only once the append has committed - `prepare` stays
          // read-only, and the row never moves for a command that did not.
          sourceRecord: nextSourceRecordAfterAccept(source, storedOffer),
        },
        raw: toJournalBatch({
          campaignId: request.campaignId,
          commandId: request.commandId,
          events: sequenced,
          expectedPostStateDigest: digest,
          intentFingerprint: campaignWorkFingerprint(intent),
          sourcePrivate: buildCampaignSourcePrivateEnvelope({
            baseline: {
              sourceRecordBody: source.sourceRecordBody,
              sourceRowVersion: source.sourceRowVersion,
              rootPublicRevision: priorEvents.length,
            },
            acceptedContract: offer,
            remainingMarket: {
              ...source.market,
              offers: source.market.offers.filter(
                (one) => one.id !== contractId,
              ),
            },
          }),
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
        return refusePrepared({
          kind: 'rejected',
          reason: 'journal-rejected-batch',
        });
      }
      // The source record follows the commit, on the SAME handle and inside
      // the SAME transaction: the compact ledger entry and the row's mission
      // plus reduced market are one write, so the state the spec calls
      // unreachable - a ledger holding an acceptance the source record does
      // not - has no window to exist in.
      //
      // Routed through the service's fenced writer rather than
      // written raw, so the write carries the compare-and-swap predicate and
      // leaves the durable `sourceReplayFence` a later replay is judged by.
      applyCampaignSourceRow(db, request.campaignId, context);
      return {
        kind: 'appended',
        events: context.events,
        expectedDigest: context.digest,
      };
    },
  );
}
