/**
 * The journal owns the campaign record's transaction. The genesis of a create
 * under journal authority, or the checkpoint of a whole-envelope PUT on a
 * journal-native campaign, commits in ONE immediate transaction the journal
 * writer owns: `prepare` plans the save and builds the snapshot of the record
 * it would store, reading only; `extend` writes the `campaigns` row on the
 * writer's handle and then appends. The writer forbids nesting `saveCampaign`
 * there, so the service exposes its plan and its row write separately.
 */

import type Database from 'better-sqlite3';

import type { ICampaignRepairOrigin } from '@/lib/campaign/authority/campaignCutoverMarker';
import type { SQLiteEventJournalWriter } from '@/lib/events/journal/SQLiteEventJournalWriter';
import type {
  ICampaignAuthoritativeState,
  ICampaignEvent,
} from '@/types/campaign/CampaignSync';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { newBattleResults } from '@/lib/campaign/coop/coopBattleResult';
import { freezeCampaignEvent } from '@/lib/campaign/sync/campaignEventScope';
import { ROOT_EVENT_BRANCH_ID } from '@/lib/events/journal/EventJournalContract';
import { writeCampaignMigrationMarker } from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import {
  campaignRecordRow,
  readCampaign,
  type CampaignSaveResult,
} from '@/services/campaignPersistence/CampaignPersistenceService';

import { countedBattles, type ICountedBattles } from '../battle/countedBattles';
import {
  CAMPAIGN_STREAM_TYPE,
  toJournalBatch,
  type ICampaignJournalEnvelope,
} from '../sync/JournalCampaignEventStore';
import { createJournalNativeMarker } from './campaignAuthorityMigration';
import { logForNewRecord } from './campaignLogWithoutMarker';
import {
  readCampaignJournalState,
  withJournalHouseRules,
  withOrdersSince,
} from './campaignRecordJournalState';
import { campaignSnapshotCommand, dayBetween } from './campaignSourceGenesis';
import {
  commitNewCampaignRules,
  isUnestablishedCampaign,
  withNewCampaignRules,
} from './newCampaignRules';

export type CampaignRecordJournalSaveResult =
  | CampaignSaveResult
  | { readonly kind: 'invalid-campaign-projection'; readonly reason: string }
  /** A create beside a log that may hold what it lacks: nothing is written. */
  | { readonly kind: 'unsettled-log'; readonly keepSeparate?: true };

/**
 * The campaign stream's root head revision on a borrowed handle, 0 when
 * there is no stream. Campaign events append on the root branch with
 * sequence N at revision N + 1, so this is also the next sequence.
 */
function campaignRootRevision(
  db: Database.Database,
  campaignId: string,
): number {
  const row = db
    .prepare(
      `SELECT stream_revision AS revision FROM event_journal_stream_heads
        WHERE stream_type = ? AND stream_id = ? AND branch_id = ?`,
    )
    .get(CAMPAIGN_STREAM_TYPE, campaignId, ROOT_EVENT_BRANCH_ID) as
    | { readonly revision: number }
    | undefined;
  return row?.revision ?? 0;
}

/**
 * The battles this co-op record counts and the stored row does not: what they
 * bring (`countedBattles`), then one `BattleResultRecorded` each, from
 * `sequence` on. Null without such battles. Read before the row is written.
 */
function newBattles(
  db: Database.Database,
  record: SerializedCampaign,
  state: ICampaignAuthoritativeState,
  sequence: number,
  ts: string,
): ICountedBattles | null {
  if (!record.body.coopSession) return null;
  const stored = readCampaign(record.campaignId);
  if (stored.kind !== 'ok') return null;
  const results = newBattleResults(stored.record.body, record.body);
  if (results.length === 0) return null;
  const { events, salvagePool, writeReceipts } = countedBattles(
    db,
    stored.record.body,
    record,
    state,
    sequence,
  );
  return {
    salvagePool,
    writeReceipts,
    events: [
      ...events,
      ...results.map(
        (payload, index): ICampaignEvent =>
          freezeCampaignEvent({
            sequence: sequence + events.length + index,
            campaignId: record.campaignId,
            ts,
            authorPlayerId: 'system',
            type: 'BattleResultRecorded',
            scope: 'campaign',
            payload,
          }),
      ),
    ],
  };
}

/**
 * The day a co-op save moves the log to, told after the save's snapshot: a
 * guest who gets the snapshot has the date and the day's work with one event,
 * and a guest who may not see the whole campaign still learns the date.
 */
function dayAdvancedEvents(
  record: SerializedCampaign,
  before: ICampaignAuthoritativeState,
  sequence: number,
  ts: string,
): readonly ICampaignEvent[] {
  const { campaignStartDate, coopSession, currentDate } = record.body;
  const newDay = dayBetween(campaignStartDate, currentDate);
  if (!coopSession || newDay <= before.day) return [];
  return [
    freezeCampaignEvent({
      sequence,
      campaignId: record.campaignId,
      ts,
      authorPlayerId: 'system',
      type: 'CampaignDayAdvanced',
      scope: 'campaign',
      payload: { newDay },
    }),
  ];
}

/**
 * Save `envelope` at `baseVersion` and append its snapshot in one immediate
 * transaction the journal writer owns. The snapshot is the planned record's
 * projection with the journal's current pilots, contracts and salvage pool.
 * A refused plan or projection returns before anything is written. A
 * checkpoint appends at the stream's next
 * sequence; a genesis at sequence 0, and a committed genesis also writes
 * the journal-native marker on the same handle. A co-op record that counts
 * new battles appends what they bring and their results ahead of the
 * snapshot, and their receipts are written with it; one that moves the date
 * appends its day after it.
 *
 * A create asks for a genesis. `logForNewRecord` says, in the transaction,
 * what it finds: over a log that counts, or one of a stopped import, it is a
 * checkpoint instead, and the stopped import gets its marker with it; beside
 * an unsettled one it is refused. The live host that plays on from such a log
 * (`host`) saves a checkpoint with a marker instead, because a later order
 * could reach only one of the two otherwise. That takes a log in order, and a
 * save that says which of its orders it includes, if there are any. A genesis
 * still refused by the revision or command-identity guard stands beside a log
 * its marker does not name, or a marker that cannot be read. The row is kept
 * and the marker stays. Any other failed append rolls back the row, the append
 * and the marker.
 *
 * Only the ordinary item PUT passes `origin: 'ordinary-put'`. Its genesis
 * of an unestablished id carries the pinned v1 default, and SetHouseRules
 * then writes the row and its receipt after the append in the same
 * transaction; that genesis must commit or everything rolls back. An
 * adoption passes `'legacy-adoption'`, which captures no unit designs.
 */
export async function saveCampaignRecordThroughJournal(
  journal: Pick<
    SQLiteEventJournalWriter<ICampaignJournalEnvelope>,
    'appendPreparedWithExtension'
  >,
  input: {
    readonly purpose: 'genesis' | 'checkpoint';
    readonly envelope: SerializedCampaign;
    readonly baseVersion: number;
    readonly hostInstanceId: string;
    readonly occurredAt: string;
    readonly origin?: 'ordinary-put' | 'legacy-adoption';
    /** The id of that PUT, kept with the rules of the campaign it creates. */
    readonly writeId?: string;
    /**
     * The live host of the campaign sends this. Its copy has the orders of the
     * log up to `foldSequence`, when it says so.
     */
    readonly host?: { readonly foldSequence?: number };
    /** Writes that stand or fall with the row; it throws to undo both. */
    readonly alongside?: (
      db: Database.Database,
      record: SerializedCampaign,
    ) => void;
    /**
     * The envelope is an earlier save: the snapshot takes what only the
     * journal holds from this revision, except the house rules, and
     * `before` runs ahead of the row write. `salvageChange` is added to the
     * salvage pool of that revision.
     */
    readonly goingBack?: {
      readonly journalRevision: number;
      readonly before: () => void;
      readonly salvageChange: number;
    };
    /**
     * A genesis for a copy of another campaign: its log starts from
     * `journalState`, `before` runs ahead of the row write, and the designs
     * `before` wrote are the copy's.
     */
    readonly copy?: {
      readonly journalState: ICampaignAuthoritativeState;
      readonly before: () => ICampaignRepairOrigin;
    };
  },
): Promise<CampaignRecordJournalSaveResult> {
  const campaignId = input.envelope.campaignId;
  return journal.appendPreparedWithExtension<
    {
      readonly record: SerializedCampaign;
      readonly pin: boolean;
      readonly genesis: boolean;
      readonly isUnmarked: boolean;
      readonly battles: ICountedBattles | null;
    },
    CampaignRecordJournalSaveResult
  >(
    (db) => {
      const plan = campaignRecordRow.plan(
        db,
        input.envelope,
        input.baseVersion,
        input.hostInstanceId,
      );
      if (plan.kind !== 'ok') return { kind: 'refused', result: plan };
      const found =
        input.purpose === 'genesis' && !input.copy
          ? logForNewRecord(db, campaignId, input.host)
          : null;
      const through =
        found === 'host-orders' ? input.host?.foldSequence : undefined;
      const isUnmarked =
        found === 'stopped-import' ||
        found === 'host-opening' ||
        found === 'host-orders';
      const genesis =
        input.purpose === 'genesis' && !isUnmarked && found !== 'marked';
      const next = genesis ? 0 : campaignRootRevision(db, campaignId);
      // A host cannot have applied an order the source has yet to record.
      if (
        (found === 'host-opening' || found === 'host-orders') &&
        input.host?.foldSequence !== undefined &&
        input.host.foldSequence >= next
      )
        return { kind: 'refused', result: { kind: 'unsettled-log' } };
      const pin =
        genesis &&
        input.origin === 'ordinary-put' &&
        isUnestablishedCampaign(db, campaignId);
      // The snapshot is of the record the row becomes (instance id and
      // authority pinned, migrated), not of the incoming envelope, and it
      // keeps the pilots, contracts and salvage pool the journal holds,
      // which the record does not represent. A genesis can only commit on
      // an empty stream, so it carries nothing.
      const latest =
        input.copy?.journalState ?? readCampaignJournalState(db, campaignId);
      const { goingBack } = input;
      const earlier =
        goingBack &&
        readCampaignJournalState(db, campaignId, goingBack.journalRevision);
      const journalState = earlier
        ? {
            ...earlier,
            houseRules: latest.houseRules,
            salvagePool: Math.max(
              0,
              earlier.salvagePool + goingBack.salvageChange,
            ),
          }
        : latest;
      const record = pin
        ? withNewCampaignRules(plan.record)
        : withJournalHouseRules(
            through === undefined
              ? plan.record
              : withOrdersSince(db, plan.record, through, latest),
            journalState,
          );
      const battles =
        genesis || input.goingBack
          ? null
          : newBattles(db, record, journalState, next, input.occurredAt);
      const results = battles?.events ?? [];
      const snapshot = campaignSnapshotCommand({
        envelope: record,
        purpose: genesis ? 'genesis' : 'checkpoint',
        sequence: next + results.length,
        occurredAt: input.occurredAt,
        journalState: pin
          ? { ...journalState, houseRules: record.body.houseRules }
          : {
              ...journalState,
              salvagePool: battles?.salvagePool ?? journalState.salvagePool,
            },
      });
      if (snapshot.kind !== 'ready') {
        return { kind: 'refused', result: snapshot };
      }
      if (found === 'unsettled')
        return {
          kind: 'refused',
          result: {
            kind: 'unsettled-log',
            ...(input.host && { keepSeparate: true as const }),
          },
        };
      const day =
        genesis || input.goingBack
          ? []
          : dayAdvancedEvents(
              record,
              latest,
              next + results.length + snapshot.events.length,
              input.occurredAt,
            );
      return {
        kind: 'ready',
        context: { record, pin, battles, genesis, isUnmarked },
        raw: toJournalBatch({
          ...snapshot,
          events: [...results, ...snapshot.events, ...day],
        }),
      };
    },
    (db, { record, pin, battles, genesis, isUnmarked }, append) => {
      input.goingBack?.before();
      const repairOf = input.copy?.before();
      if (!pin)
        campaignRecordRow.write(
          db,
          record,
          input.copy
            ? 'copy'
            : input.origin === 'legacy-adoption'
              ? 'legacy-adoption'
              : 'save',
        );
      input.alongside?.(db, record);
      const appended = append();
      if (appended.kind === 'committed') {
        battles?.writeReceipts(appended.receipt);
        if (genesis || isUnmarked) {
          writeCampaignMigrationMarker(
            {
              ...createJournalNativeMarker(campaignId),
              ...(repairOf && { repairOf }),
            },
            db,
          );
        }
        if (pin) commitNewCampaignRules(db, record, 'journal', input.writeId);
        return { kind: 'ok', record };
      }
      if (
        genesis &&
        !pin &&
        !input.copy &&
        (appended.kind === 'revision-conflict' ||
          appended.kind === 'command-identity-conflict')
      ) {
        return { kind: 'ok', record };
      }
      // A checkpoint's head was read in this same immediate transaction, so
      // this is not expected; throwing keeps the row from standing ahead of
      // a journal that refused it.
      throw new Error(
        `Campaign ${input.purpose} append did not commit: ${appended.kind}`,
      );
    },
  );
}
