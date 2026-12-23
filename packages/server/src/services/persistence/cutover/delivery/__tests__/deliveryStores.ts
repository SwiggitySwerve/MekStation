/**
 * Disposable campaign and match stores for the delivery verifier. Every
 * delivery record is written by its owner where the owner can run offline:
 * `DurableMatchStore` commits batches (events, publication outbox, command
 * receipts, the terminal outcome outbox), marks publications and moves a
 * rewound tail aside; the journal campaign store and `CampaignMatchHost`
 * commit an outcome's consequences with its inbox receipt; the delivery
 * epoch store assigns sequences; the private-record and action-audit
 * repositories write their rows. Rows whose live writer needs a verified
 * viewer (epoch, cursor, access audit) are plain inserts that satisfy the
 * owner's schema and triggers.
 * @spec openspec/specs/campaign-replication/spec.md
 */
import Database from 'better-sqlite3';
import { copyFileSync } from 'node:fs';
import path from 'node:path';

import { reconcileCoopBattle } from '@/lib/campaign/coop/reconcileCoopBattle';
import {
  type ICampaignJournalEnvelope,
  JournalCampaignEventStore,
} from '@/lib/campaign/sync/JournalCampaignEventStore';
import { SQLiteActionAuditRepository } from '@/lib/events/audit/SQLiteActionAuditRepository';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { SQLitePrivateRecordRepository } from '@/lib/events/privacy/SQLitePrivateRecordRepository';
import { CampaignMatchHost } from '@/lib/multiplayer/server/CampaignMatchHost';
import { SQLiteDeliveryEpochStore } from '@/lib/multiplayer/server/delivery/SQLiteDeliveryEpochStore';
import { DurableMatchStore } from '@/lib/multiplayer/server/DurableMatchStore';
import { supersedeMatchStoreFrom } from '@/lib/multiplayer/server/DurableMatchStore.supersede';
import { type IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
import { type ICombatOutcome } from '@/types/combat/CombatOutcome';
import {
  GameSide,
  type IGameEvent,
} from '@/types/gameplay/GameSessionInterfaces';
import { DEFAULT_HOUSE_RULES_DRAFT } from '@/types/gameplay/HouseRules';
import {
  createGameSession,
  endGame,
  startGame,
} from '@/utils/gameplay/gameSessionCore';
import { reviewHouseRules } from '@/utils/gameplay/houseRules';

export const AT = '2026-12-14T00:00:00.000Z';
export const CAMPAIGN = 'camp-delivery';
export const SESSION = 'session-delivery';
/** Two commands: the first published, the second still pending. */
export const PARTIAL = 'match-partial';
/** A completed coop battle whose outcome the campaign received. */
export const DELIVERED = 'match-delivered';
/** A completed coop battle whose outcome is published and received. */
export const MARKED = 'match-marked';
/** Created through the legacy path: events only, no outbox or receipts. */
export const LEGACY = 'match-legacy';
/** Rewound after its second command. */
export const REWOUND = 'match-rewound';
export const EPOCH = 'a'.repeat(32);
export const PRIVATE_PAYLOAD = 'GM-PRIVATE-PAYLOAD-MARKER';
export const OUTCOME_COMMAND = `campaign-outcome:${CAMPAIGN}:${DELIVERED}:1`;

/** A real session history: opening, start, and optionally its end. */
export function sessionEvents(
  matchId: string,
  options: { campaignId?: string; finished?: boolean } = {},
): IGameEvent[] {
  const started = startGame(
    createGameSession(
      {
        mapRadius: 7,
        turnLimit: 10,
        victoryConditions: ['elimination'],
        optionalRules: [],
        ...(options.campaignId
          ? {
              campaignId: options.campaignId,
              seed: 73,
              houseRules: reviewHouseRules({
                ...DEFAULT_HOUSE_RULES_DRAFT,
                revision: 1,
              }).recorded,
            }
          : {}),
      },
      [],
      { id: matchId, createdAt: AT },
    ),
    GameSide.Player,
  );
  const session =
    options.finished === false
      ? started
      : endGame(started, GameSide.Opponent, 'destruction');
  return [...session.events];
}

function meta(matchId: string, coop: boolean): IMatchMeta {
  return {
    matchId,
    hostPlayerId: 'p1',
    playerIds: ['p1', 'p2'],
    sideAssignments: [
      { playerId: 'p1', side: 'player' },
      { playerId: 'p2', side: 'opponent' },
    ],
    status: 'active',
    createdAt: AT,
    updatedAt: AT,
    config: { mapRadius: 8, turnLimit: 20 },
    ...(coop
      ? {
          coopCampaign: {
            campaignId: CAMPAIGN,
            state: createEmptyCampaignState(CAMPAIGN),
          },
        }
      : {}),
  } as IMatchMeta;
}

function outcome(matchId: string): ICombatOutcome {
  return { matchId } as unknown as ICombatOutcome;
}

/** Opening via createMatch, then one command per later event. */
async function playCommands(
  store: DurableMatchStore,
  matchId: string,
  options: { coop?: boolean; withOutcome?: boolean } = {},
): Promise<void> {
  const [opening, ...rest] = sessionEvents(matchId);
  await store.createMatch(meta(matchId, options.coop === true), [opening]);
  for (const [index, event] of rest.entries()) {
    const last = index === rest.length - 1;
    const result = await store.appendCommandBatch(matchId, {
      commandId: `${matchId}:cmd-${index + 1}`,
      actorId: 'p1',
      expectedRevision: event.sequence,
      events: [event],
      ...(last && options.withOutcome
        ? {
            combatOutcome: {
              outcomeId: matchId,
              outcomeVersion: 1,
              outcome: outcome(matchId),
            },
          }
        : {}),
    });
    if (result.kind !== 'committed')
      throw new Error(`append ${matchId}: ${result.kind}`);
  }
}

async function buildMatches(
  matchPath: string,
  capability: Database.Database,
): Promise<void> {
  const store = new DurableMatchStore({
    path: matchPath,
    capabilityDb: () => capability,
  });
  try {
    await playCommands(store, PARTIAL);
    await store.markPublicationsPublished(PARTIAL, [1]);
    await playCommands(store, DELIVERED, { coop: true, withOutcome: true });
    await playCommands(store, MARKED, { coop: true, withOutcome: true });
    await store.markPublicationsPublished(
      MARKED,
      (await store.listPendingPublications(MARKED)).map((p) => p.sequence),
    );
    await store.markCombatOutcomePublished(MARKED, MARKED);
    await store.createMatch(meta(LEGACY, false), sessionEvents(LEGACY));
    await playCommands(store, REWOUND, { coop: true, withOutcome: true });
    await store.markCombatOutcomePublished(REWOUND, REWOUND);
    supersedeMatchStoreFrom(store.getDatabase(), REWOUND, 2, AT);
  } finally {
    store.getDatabase().close();
  }
}

/** The campaign side: inbox receipts for both coop outcomes, delivery, privacy. */
async function buildCampaign(db: Database.Database): Promise<void> {
  const journal = new SQLiteEventJournal<ICampaignJournalEnvelope>(
    db,
    () => AT,
  );
  const host = new CampaignMatchHost({
    campaignId: CAMPAIGN,
    hostPlayerId: 'p1',
    eventStore: new JournalCampaignEventStore(journal),
    initialState: { ...createEmptyCampaignState(CAMPAIGN), balance: 100_000 },
  });
  await host.open();
  for (const matchId of [DELIVERED, MARKED]) {
    const result = await reconcileCoopBattle(host, {
      campaignId: CAMPAIGN,
      matchId,
      outcomeVersion: 1,
      fundsDelta: -1_000,
      fundsReason: 'Repairs',
      salvageValue: 2_000,
      rosterChanges: [],
    });
    if (!result.ok) throw new Error(`inbox ${matchId}`);
  }

  db.prepare(
    `INSERT INTO delivery_epoch (delivery_epoch_id, principal_id, campaign_session_id,
       participant_id, membership_revision, stream_type, stream_id, projector_version,
       effective_generation, created_at)
     VALUES (?, 'principal-1', ?, 'participant-1', 7, 'campaign', ?, 1, 1, ?)`,
  ).run(EPOCH, SESSION, CAMPAIGN, AT);
  new SQLiteDeliveryEpochStore(db, () => AT).assignSequences(EPOCH, [
    'event-1',
    'event-2',
    'event-3',
  ]);
  db.prepare(
    `INSERT INTO campaign_participant_cursor (campaign_id, grant_id, participant_id,
       delivery_epoch_id, acked_sequence, updated_at)
     VALUES (?, 'grant-1', 'participant-1', ?, 2, ?)`,
  ).run(CAMPAIGN, EPOCH, AT);

  const batch = db
    .prepare(
      `SELECT first_stream_revision AS first, last_stream_revision AS last,
              event_count AS count, command_digest AS digest
         FROM event_journal_batches WHERE command_id = ?`,
    )
    .get(OUTCOME_COMMAND) as {
    first: number;
    last: number;
    count: number;
    digest: string;
  };
  new SQLiteActionAuditRepository(db).recordLifecycle({
    campaignSessionId: SESSION,
    matchId: DELIVERED,
    streamType: 'campaign',
    streamId: CAMPAIGN,
    commandId: OUTCOME_COMMAND,
    commandDigest: batch.digest,
    actor: {
      principalId: 'principal-1',
      participantId: 'participant-1',
      role: 'gm',
    },
    correlationId: null,
    createdAt: AT,
    lifecycleState: 'accepted',
    safeReasonCode: null,
    committedFirstRevision: batch.first,
    committedLastRevision: batch.last,
    committedEventCount: batch.count,
  });
  const record = new SQLitePrivateRecordRepository(db).createPrivateRecord({
    campaignSessionId: SESSION,
    commandId: OUTCOME_COMMAND,
    recordKind: 'gm-reason',
    payload: PRIVATE_PAYLOAD,
    retentionClass: 'campaign',
    createdAt: AT,
  });
  db.prepare(
    `INSERT INTO private_access_audit (opaque_ref, actor_principal_id, actor_role,
       purpose, result, safe_reason_code, occurred_at)
     VALUES (?, 'principal-1', 'gm', 'lookup', 'granted', NULL, ?),
            (?, 'principal-2', 'player', 'lookup', 'denied', 'not-found', ?)`,
  ).run(record.opaqueRef, AT, 'b'.repeat(32), AT);
}

export interface IDeliveryStorePaths {
  readonly campaignPath: string;
  readonly matchPath: string;
}

export async function buildDeliveryStores(
  dir: string,
): Promise<IDeliveryStorePaths> {
  const campaignPath = path.join(dir, 'campaign.db');
  const matchPath = path.join(dir, 'matches.db');
  resetSQLiteService();
  const service = getSQLiteService({ path: campaignPath });
  service.initialize();
  try {
    const db = service.getDatabase();
    await buildCampaign(db);
    await buildMatches(matchPath, db);
  } finally {
    service.close();
    resetSQLiteService();
  }
  return { campaignPath, matchPath };
}

type Change = string | ((db: Database.Database) => void);

/** Fresh copies changed by `mutate`, reopened read-only. */
export function openDeliveryCopies(
  paths: IDeliveryStorePaths,
  dir: string,
  mutate: { campaign?: Change; matches?: Change } = {},
): {
  campaign: Database.Database;
  matches: Database.Database;
  files: { campaign: string; matches: string };
  close: () => void;
} {
  const files = {
    campaign: path.join(dir, 'campaign-copy.db'),
    matches: path.join(dir, 'matches-copy.db'),
  };
  copyFileSync(paths.campaignPath, files.campaign);
  copyFileSync(paths.matchPath, files.matches);
  for (const key of ['campaign', 'matches'] as const) {
    const change = mutate[key];
    if (!change) continue;
    const writable = new Database(files[key]);
    try {
      if (typeof change === 'string') writable.exec(change);
      else change(writable);
    } finally {
      writable.close();
    }
  }
  const campaign = new Database(files.campaign, {
    readonly: true,
    fileMustExist: true,
  });
  const matches = new Database(files.matches, {
    readonly: true,
    fileMustExist: true,
  });
  return {
    campaign,
    matches,
    files,
    close: () => {
      campaign.close();
      matches.close();
    },
  };
}
