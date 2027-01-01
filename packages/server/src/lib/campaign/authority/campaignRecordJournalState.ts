/**
 * The saved campaign record and the journal's state, kept from erasing
 * each other (roadmap unit U35e, owner decision OD-u35d-server-and-host-fix,
 * server half).
 *
 * A record checkpoint snapshots the saved envelope, which does not represent
 * the journal's pilots, contracts or salvage pool; `readCampaignJournalState`
 * gives the checkpoint the journal's own values to carry forward. A campaign
 * command or a combat outcome appends without touching the saved record; on
 * a journal-native campaign `rewriteCampaignRecordAfterCommand` writes the
 * record back with the journal's balance, date and roster readiness at the
 * next version, inside the append's transaction, so a save built before the
 * append is refused (409) instead of checkpointing over it. For
 * a co-op GM funds correction (ApplyGmIntervention) the same write also
 * appends the correction to the record's intervention history.
 *
 * Both run synchronously on a journal writer's borrowed handle.
 */

import type Database from 'better-sqlite3';

import { createHash } from 'node:crypto';

import type {
  ICampaignAuthoritativeState,
  ICampaignEvent,
} from '@/types/campaign/CampaignSync';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';
import type { IGmCampaignFundsTransactionEffect } from '@/types/interventions';

import {
  addCampaignDays,
  campaignDaysBetween,
} from '@/lib/campaign/campaignCalendar';
import { withoutConsumedOffers } from '@/lib/campaign/coop/campaignMirrorProjection';
import { withOwedDayWork } from '@/lib/campaign/owedDayWork';
import { withoutCampaignHouseRules } from '@/lib/campaign/persistence/campaignEnvelope';
import { replayCampaignEvents } from '@/lib/campaign/sync/applyCampaignEvent';
import { ROOT_EVENT_BRANCH_ID } from '@/lib/events/journal/EventJournalContract';
import { readCampaignMigrationMarker } from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import { campaignRecordRow } from '@/services/campaignPersistence/CampaignPersistenceService';
import { TransactionType } from '@/types/campaign/Transaction';

import {
  CAMPAIGN_STREAM_TYPE,
  type ICampaignJournalEnvelope,
} from '../sync/JournalCampaignEventStore';
import {
  authoritativeStateFromSerializedCampaign,
  dayBetween,
} from './campaignSourceGenesis';
import { bodyWithHires, HIRE_NOT_SAVED } from './hiredRecruitBody';
import { bodyWithSignedContract } from './signedContractBody';

/** Per campaign: the hash of its stored payloads up to a replayed snapshot. */
const replayedSnapshots = new Map<string, string>();

/**
 * The campaign's journal state on `db`: the events of its stream on the
 * root branch (where campaign commands and snapshots append), in revision
 * order, replayed from an empty state. A snapshot replaces the whole state,
 * so while the stored payloads up to the last snapshot an earlier call
 * replayed are unchanged, it starts there instead of at the first event. It
 * parses the stored payloads as they are and does not re-verify each event's
 * digest, as the journal's async reader does. `through` is the last revision
 * to read.
 */
export function readCampaignJournalState(
  db: Database.Database,
  campaignId: string,
  through = Number.MAX_SAFE_INTEGER,
): ICampaignAuthoritativeState {
  const payloads = db
    .prepare(
      `SELECT payload_json FROM event_journal_events
        WHERE stream_type = ? AND stream_id = ? AND branch_id = ?
          AND stream_revision <= ?
        ORDER BY stream_revision`,
    )
    .pluck()
    .all(
      CAMPAIGN_STREAM_TYPE,
      campaignId,
      ROOT_EVENT_BRANCH_ID,
      through,
    ) as string[];
  const hash = createHash('sha256');
  const hashUpTo = payloads.map((payload) =>
    hash.update(`${payload.length}:`).update(payload).copy().digest('hex'),
  );
  const replayed = hashUpTo.lastIndexOf(
    replayedSnapshots.get(campaignId) ?? '',
  );
  const start = Math.max(0, replayed);
  const events = payloads
    .slice(start)
    .map(
      (payload) =>
        (JSON.parse(payload) as ICampaignJournalEnvelope).campaignEvent,
    );
  const state = replayCampaignEvents(campaignId, events);
  const snapshot = events.findLastIndex(
    (event) => event.type === 'CampaignSnapshotPublished',
  );
  const upToSnapshot = hashUpTo[start + snapshot];
  if (snapshot >= 0 && upToSnapshot !== undefined)
    replayedSnapshots.set(campaignId, upToSnapshot);
  return state;
}

/**
 * After a campaign command or a combat outcome committed on `db` (and inside
 * its transaction, so a throw here rolls the append back): write the
 * campaign's stored record back at version + 1 with the balance, current
 * date and roster readiness of the journal's post-append state and, when
 * `batch` carries a GM intervention id, that intervention's history entries
 * (`withGmInterventionEntries`). A batch that commits a journey also records
 * the journey the moved days belong to (`withOwedJourney`); one that hires puts
 * the recruit and the payment of the saved offer in the record, once, because
 * only its own events are read (`bodyWithHires`). Writes nothing when the campaign has no
 * saved record, or when its cutover marker is not in journal state (then the
 * record, not the journal, is the campaign's authority and a save does not
 * checkpoint over the journal). A hire needs both: it throws instead, or its
 * money would go without a recruit.
 */
export function rewriteCampaignRecordAfterCommand(
  db: Database.Database,
  campaignId: string,
  batch?: {
    readonly events: readonly ICampaignEvent[];
    readonly gmInterventionId?: string;
    readonly travelToSystemId?: string;
  },
): void {
  const leaveAsIs = (): void => {
    if (batch?.events.some(({ type }) => type === 'PilotHired'))
      throw new Error(HIRE_NOT_SAVED);
  };
  const marker = readCampaignMigrationMarker(campaignId, db);
  if (marker.kind !== 'ok' || marker.marker.state !== 'journal')
    return leaveAsIs();
  const row = db
    .prepare('SELECT version, payload FROM campaigns WHERE id = ?')
    .get(campaignId) as
    | { readonly version: number; readonly payload: string }
    | undefined;
  if (row === undefined) return leaveAsIs();
  const stored = JSON.parse(row.payload) as SerializedCampaign;
  const record = withOwedJourney(
    recordAtJournalState(
      { ...stored, body: bodyWithHires(stored.body, batch?.events ?? []) },
      row.version + 1,
      readCampaignJournalState(db, campaignId),
    ),
    stored.body.currentDate,
    batch?.travelToSystemId,
  );
  campaignRecordRow.write(
    db,
    batch?.gmInterventionId === undefined
      ? record
      : withGmInterventionEntries(record, batch.gmInterventionId, batch.events),
  );
}

/**
 * `record`, whose date a journey to `systemId` moved from `departs`, with
 * that journey recorded: its fee and destination are owed with its days.
 */
function withOwedJourney(
  record: SerializedCampaign,
  departs: string,
  systemId: string | undefined,
): SerializedCampaign {
  const days = campaignDaysBetween(
    new Date(departs),
    new Date(record.body.currentDate),
  );
  if (systemId === undefined || days <= 0) return record;
  return {
    ...record,
    body: { ...record.body, owedJourney: { systemId, departs, days } },
  };
}

/**
 * `record` with one intervention history entry appended to
 * `gmInterventionEvents` per FundsChanged in `events` (an ApplyGmIntervention
 * commits exactly one). The entry is a funds-transaction effect built from
 * the committed event only: its reason as the public summary, its signed
 * delta as `after.transaction.amountCents` (cents), `interventionId`, and its
 * commit sequence in the transaction id
 * `campaign-event:<campaignId>:<sequence>` (also `transactionId`). The
 * balances are the event's resulting balance and that minus the delta, in
 * cents; the transaction list stays empty because the host keeps none; the
 * date is the record's current date. It carries no GM-private metadata,
 * which the host never receives.
 */
function withGmInterventionEntries(
  record: SerializedCampaign,
  interventionId: string,
  events: readonly ICampaignEvent[],
): SerializedCampaign {
  const entries = events.flatMap(
    (event): IGmCampaignFundsTransactionEffect[] => {
      if (event.type !== 'FundsChanged') return [];
      const { delta, reason, balance } = event.payload;
      const transactionId = `campaign-event:${record.campaignId}:${event.sequence}`;
      return [
        {
          type: 'gm.campaign.funds_transaction_corrected',
          domain: 'economy',
          family: 'funds-transaction',
          interventionId,
          transactionId,
          changedStateRefs: [`campaign:${record.campaignId}:finances`],
          publicSummary: reason,
          before: { balanceCents: (balance - delta) * 100, transactionIds: [] },
          after: {
            balanceCents: balance * 100,
            transaction: {
              id: transactionId,
              type: TransactionType.Miscellaneous,
              amountCents: delta * 100,
              date: record.body.currentDate,
              description: reason,
            },
          },
        },
      ];
    },
  );
  return {
    ...record,
    body: {
      ...record.body,
      gmInterventionEvents: [
        ...(record.body.gmInterventionEvents ?? []),
        ...entries,
      ],
    },
  };
}

/**
 * The record readiness of each journal roster status: the inverse of the
 * checkpoint projection's readiness-to-status map (campaignSourceGenesis).
 */
const STATUS_READINESS = {
  operational: 'Ready',
  damaged: 'Damaged',
  destroyed: 'Destroyed',
} as const;

/** Journal checkpoints and command materialization use the same authority. */
export function withJournalHouseRules(
  record: SerializedCampaign,
  state: Pick<ICampaignAuthoritativeState, 'houseRules'>,
): SerializedCampaign {
  if (state.houseRules === undefined && record.body.houseRules === undefined)
    return record;
  const body = withoutCampaignHouseRules(record.body);
  return {
    ...record,
    body: state.houseRules ? { ...body, houseRules: state.houseRules } : body,
  };
}

/**
 * `body` with each offer the journal holds as accepted signed into the
 * missions. The journal keeps only a contract's id, name and employer, so the
 * offer in the saved market is the last place that holds its terms.
 */
function withSignedContracts(
  body: SerializedCampaign['body'],
  state: ICampaignAuthoritativeState,
): SerializedCampaign['body'] {
  const saved = new Set(body.missions?.map(([id]) => id));
  return (body.contractMarket?.offers ?? [])
    .filter(({ id }) => state.contracts[id] !== undefined && !saved.has(id))
    .reduce(bodyWithSignedContract, body);
}

/**
 * `record`, which has the orders of its log up to `sequence`, with what the
 * later ones did to the money and the date added to its own. They can move
 * nothing else in it before it is stored: hires, contracts and battles are
 * judged by the stored record.
 */
export function withOrdersSince(
  db: Database.Database,
  record: SerializedCampaign,
  sequence: number,
  now: ICampaignAuthoritativeState,
): SerializedCampaign {
  const own = authoritativeStateFromSerializedCampaign(record);
  const then = readCampaignJournalState(db, record.campaignId, sequence + 1);
  return recordAtJournalState(record, record.version, {
    ...own,
    balance: own.balance + (now.balance - then.balance),
    day: own.day + (now.day - then.day),
    // The record says more about a unit than its state in the log.
    rosterUnits: {},
  });
}

/**
 * `stored` at `version` with `state`'s balance and, when the stored date
 * does not already map to `state.day`, the campaign start date plus
 * `state.day` calendar days (the inverse of the projection's day). A record
 * with no start date keeps its date: its projected day is always 0. The days
 * the date moves over are recorded as owing their work (owedDayWork). Each
 * roster projection unit the journal also holds takes the readiness of its
 * journal status; a projection unit the journal lacks, the projection's
 * other fields and force membership are kept, and a record without a roster
 * projection gains none. A contract the journal holds as accepted is signed
 * from the saved offer, which also moves the standings; every other field is
 * kept as stored.
 */
function recordAtJournalState(
  stored: SerializedCampaign,
  version: number,
  state: ICampaignAuthoritativeState,
): SerializedCampaign {
  const body = withSignedContracts(
    withJournalHouseRules(stored, state).body,
    state,
  );
  const start = body.campaignStartDate;
  const currentDate =
    start !== undefined && dayBetween(start, body.currentDate) !== state.day
      ? addCampaignDays(new Date(start), state.day).toISOString()
      : body.currentDate;
  const owedDayWork = withOwedDayWork(
    body.owedDayWork,
    new Date(body.currentDate),
    new Date(currentDate),
  );
  const roster = body.rosterProjection;
  return {
    ...stored,
    version,
    body: {
      ...body,
      currentDate,
      ...(owedDayWork === undefined ? {} : { owedDayWork }),
      finances: { ...body.finances, balance: state.balance },
      ...withoutConsumedOffers(body, state),
      ...(roster === undefined
        ? {}
        : {
            rosterProjection: {
              ...roster,
              units: roster.units.map((unit) => {
                const journal = state.rosterUnits[unit.unitId];
                return journal === undefined
                  ? unit
                  : { ...unit, readiness: STATUS_READINESS[journal.status] };
              }),
            },
          }),
    },
  };
}
