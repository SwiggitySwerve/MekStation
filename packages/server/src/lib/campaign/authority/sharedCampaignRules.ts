/**
 * Shared rule changes use the same command as local changes, with the live
 * campaign host's lock and durable session seat in place of the solo owner.
 */
import type Database from 'better-sqlite3';

import type { ICampaignLaunchHead } from '@/lib/campaign/encounter/readCampaignLaunchHead';
import type { ICampaignHostRegistryEntry } from '@/lib/multiplayer/server/CampaignHostRegistry';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';
import type {
  BattleRulesRequest,
  SharedRulesView,
} from '@/types/campaign/SharedBattleRules';
import type { SetHouseRules } from '@/types/campaign/SoloCampaign';

import { resolveCampaignAuthorityMode } from '@/lib/campaign/authority/campaignAuthorityMode';
import { readDurableStreamRebuild } from '@/lib/events/journal/EventHistoryDurableRebuild';
import { ROOT_EVENT_BRANCH_ID } from '@/lib/events/journal/EventJournalContract';
import { getCampaignHostRegistry } from '@/lib/multiplayer/server/CampaignHostRegistry';
import { announceRulesReview } from '@/lib/multiplayer/server/campaignRulesNotice';
import { readCampaignMigrationMarker } from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { campaignRuleNotice } from '@/services/campaignPersistence/CampaignRuleMigrationStore';
import { ensureRuleReceipts } from '@/services/campaignPersistence/CampaignRuleReceipts';
import {
  campaignRuleReviews,
  ensureRuleReviews,
  RulesReviewRequired,
} from '@/services/campaignPersistence/CampaignRuleReviews';
import { listActiveCampaignSessionParticipants } from '@/services/campaignPersistence/CampaignSessionParticipantStore';
import { hasSoloBinding } from '@/services/campaignPersistence/SoloCampaignStore';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { battleRulesRequestSchema } from '@/types/campaign/SharedBattleRules';
import {
  campaignHouseRulesSchema,
  type CampaignHouseRules,
  type RecordedHouseRules,
  DEFAULT_HOUSE_RULES_DRAFT,
} from '@/types/gameplay/HouseRules';
import { hashState } from '@/utils/events/hashUtils';
import { reviewHouseRules } from '@/utils/gameplay/houseRules';

import { getOrCreateHostInstanceId } from './campaignHostInstance';
import {
  campaignLaunchHeadPorts,
  campaignStreamRef,
  resolveCampaignLaunchHead,
} from './campaignLaunchHead';
import { commitHouseRules } from './campaignRulesCommand';
import { readSoloJournalState } from './soloJournal';

export class SharedRulesForbidden extends Error {
  constructor() {
    super(
      'An active campaign seat is required. Only the current GM can save rules.',
    );
  }
}

export class SharedRulesConflict extends Error {
  constructor() {
    super('Campaign changed. Refresh the battle rules and review them again.');
  }
}

interface ISharedRuleSource extends ReturnType<typeof readSoloJournalState> {
  readonly record: SerializedCampaign;
  readonly head: ICampaignLaunchHead;
  readonly selection: CampaignHouseRules | undefined;
  readonly removed: ReadonlySet<string>;
}

/** Journal and cache verification only. Online callers also require the
 * current host and authenticated seat. The copy converter has neither. */
export function readSharedRuleSource(
  db: Database.Database,
  { campaignId, matchId }: { campaignId: string; matchId?: string },
  command?: SetHouseRules,
): ISharedRuleSource {
  const current = readCampaign(campaignId);
  if (
    current.kind !== 'ok' ||
    current.record.body.id !== campaignId ||
    current.record.campaignId !== campaignId ||
    current.record.authority.role !== 'source' ||
    current.record.instanceId !== getOrCreateHostInstanceId(db) ||
    (matchId !== undefined &&
      current.record.body.coopSession?.matchId &&
      current.record.body.coopSession.matchId !== matchId) ||
    hasSoloBinding(db, campaignId)
  )
    throw new SharedRulesForbidden();
  const marker = readCampaignMigrationMarker(campaignId, db);
  const head = resolveCampaignLaunchHead(campaignLaunchHeadPorts(), campaignId);
  if (
    marker.kind !== 'ok' ||
    marker.marker.campaignId !== campaignId ||
    resolveCampaignAuthorityMode({
      marker: marker.marker,
      journalHasStream: head.kind === 'head',
    }).kind !== 'journal' ||
    head.kind !== 'head' ||
    head.branchId !== ROOT_EVENT_BRANCH_ID ||
    readDurableStreamRebuild(campaignStreamRef(campaignId))
  )
    throw new SharedRulesConflict();
  const removed = new Set<string>();
  const expected = command?.expected;
  const base =
    expected?.kind === 'head' &&
    expected.branchId === head.branchId &&
    expected.effectiveGeneration === head.effectiveGeneration &&
    expected.revision < head.revision
      ? expected.revision
      : undefined;
  const journal = readSoloJournalState(db, campaignId, head.revision, base, {
    scope: 'shared',
    onRemoval: (id) => removed.add(id),
  });
  const selection = campaignHouseRulesSchema
    .optional()
    .parse(journal.journalState.houseRules);
  if (
    hashState(selection ?? null) !==
    hashState(current.record.body.houseRules ?? null)
  )
    throw new SharedRulesConflict();
  return { record: current.record, head, selection, removed, ...journal };
}

/** Call only while holding the host lock. The browser supplies no actor id. */
function access(
  db: Database.Database,
  entry: ICampaignHostRegistryEntry,
  actor: string,
  command: BattleRulesRequest,
) {
  const { campaignId, matchId, host, hostPlayerId } = entry;
  const registry = getCampaignHostRegistry();
  if (
    registry.get(matchId) !== entry ||
    registry.liveEntryFor(campaignId) !== entry ||
    host.isClosed() ||
    entry.eventStoreDurability !== 'journal'
  )
    throw new SharedRulesForbidden();
  const members = listActiveCampaignSessionParticipants(campaignId, matchId);
  const seat = members.find((member) => member.participantId === actor);
  const gm = seat?.seat === 'gm' && actor === hostPlayerId;
  if (
    !seat ||
    (command.kind === 'SetHouseRules' && (!gm || entry.syncSession.isPaused()))
  )
    throw new SharedRulesForbidden();
  const source = readSharedRuleSource(
    db,
    entry,
    command.kind === 'SetHouseRules' ? command : undefined,
  );
  if (source.removed.has(actor)) throw new SharedRulesForbidden();
  if (hashState(source.journalState) !== hashState(host.getState()))
    throw new SharedRulesConflict();
  return {
    source,
    gm,
    members: members.filter(
      (member) => !source.removed.has(member.participantId),
    ),
  };
}

/** Check every current seat again under the final campaign write guard. */
export function reviewedSharedRules(
  entry: ICampaignHostRegistryEntry,
  actor: string,
): RecordedHouseRules {
  const db = getSQLiteService().getDatabase();
  const { source, gm, members } = access(db, entry, actor, {
    kind: 'ReviewHouseRules',
  });
  if (!gm || entry.syncSession.isPaused()) throw new SharedRulesForbidden();
  if (!source.selection) throw new RulesReviewRequired();
  const rules = reviewHouseRules(source.selection);
  if (campaignRuleReviews(db, members, source.head, rules).awaitingCount !== 0)
    throw new RulesReviewRequired();
  return rules.recorded;
}

export async function sharedCampaignRules(
  entry: ICampaignHostRegistryEntry,
  actor: string,
  input: unknown,
): Promise<SharedRulesView> {
  const command = battleRulesRequestSchema.parse(input);
  const db = getSQLiteService().getDatabase();
  const { campaignId, matchId: sessionId } = entry;
  const process = () =>
    db
      .transaction((): SharedRulesView => {
        const { source, gm, members } = access(db, entry, actor, command);
        ensureRuleReceipts(db);
        ensureRuleReviews(db);
        let current = source;
        if (command.kind === 'SetHouseRules') {
          commitHouseRules(
            db,
            {
              ...source,
              sessionId,
              ownerId: actor,
              readSelection: () => source.selection,
              readCommitted: () => {
                current = readSharedRuleSource(db, entry);
                if (!current.selection) throw new SharedRulesConflict();
                return { ...current, selection: current.selection };
              },
            },
            command,
          );
        }
        const base = {
          campaignId,
          sessionId,
          editHead: gm ? current.head : null,
        };
        const notice = campaignRuleNotice(db, current.record);
        if (!current.selection) {
          if (command.kind === 'AcknowledgeHouseRules')
            throw new RulesReviewRequired();
          return {
            ...base,
            selection: { ...DEFAULT_HOUSE_RULES_DRAFT, revision: 1 },
            status: notice ?? 'unknown',
            offerId: null,
            reviewed: false,
            awaitingCount: members.length,
          };
        }
        const review = reviewHouseRules(current.selection);
        return {
          ...base,
          selection: review.selection,
          status: notice ?? 'active',
          ...campaignRuleReviews(db, members, current.head, review, {
            actor,
            command,
          }),
        };
      })
      .immediate();
  if (command.kind === 'SetHouseRules')
    return entry.host.adoptSavedCheckpoint(async () => process());
  const view = await entry.host.runBatchExclusive(async () => process());
  if (command.kind === 'AcknowledgeHouseRules') announceRulesReview(entry);
  return view;
}
