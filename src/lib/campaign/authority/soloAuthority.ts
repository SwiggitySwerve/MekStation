/**
 * @spec openspec/specs/campaign-authority/spec.md
 * Shared trust boundary for solo settings, preview, launch and retry.
 */
import type Database from 'better-sqlite3';

import type { ICampaignAuthoritativeState } from '@/types/campaign/CampaignSync';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';
import type {
  ISoloCampaignAccess,
  SoloHead,
} from '@/types/campaign/SoloCampaign';
import type { CampaignHouseRules } from '@/types/gameplay/HouseRules';

import { readDurableStreamRebuild } from '@/lib/events/journal/EventHistoryDurableRebuild';
import { evaluateExpectedBranchHead } from '@/lib/events/journal/EventHistoryExpectedHead';
import { ROOT_EVENT_BRANCH_ID } from '@/lib/events/journal/EventJournalContract';
import { getCampaignHostRegistry } from '@/lib/multiplayer/server/CampaignHostRegistry';
import { readCampaignMigrationMarker } from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import {
  authenticateSoloOwner,
  hasCampaignSession,
} from '@/services/campaignPersistence/SoloCampaignStore';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { campaignHouseRulesSchema } from '@/types/gameplay/HouseRules';
import { assertDevelopmentBattleEnabled } from '@/types/gameplay/ReplayFidelityVersion';

import { resolveCampaignAuthorityMode } from './campaignAuthorityMode';
import { getOrCreateHostInstanceId } from './campaignHostInstance';
import {
  campaignLaunchHeadPorts,
  campaignStreamRef,
  resolveCampaignLaunchHead,
} from './campaignLaunchHead';
import { readSoloJournalState, soloJournalMarker } from './soloJournal';
import { SoloOperationConflict } from './soloOperationConflict';

export function soloDatabase(): Database.Database {
  assertDevelopmentBattleEnabled();
  return getSQLiteService().getDatabase();
}

export function assertSoloSource(
  db: Database.Database,
  record: SerializedCampaign,
): void {
  const { campaignId } = record;
  if (
    campaignId !== record.body.id ||
    record.authority.role !== 'source' ||
    record.instanceId !== getOrCreateHostInstanceId(db)
  )
    throw new Error('Unresolved solo campaign authority');
  if (
    record.body.coopSession !== undefined ||
    hasCampaignSession(db, campaignId) ||
    getCampaignHostRegistry().liveEntryFor(campaignId)
  )
    throw new Error('Shared campaigns do not support solo battle rules');
}

export interface ISoloAuthority {
  readonly record: SerializedCampaign;
  readonly ownerId: string;
  readonly head: SoloHead;
  readonly journalState?: ICampaignAuthoritativeState;
  readonly journalBase?: ICampaignAuthoritativeState;
}

export interface ISoloSource extends ISoloAuthority {
  readonly selection: CampaignHouseRules;
}

/** Existing matches and authorized retries need current access, but must
 * never depend on resolving the selection for a future battle. */
export function readSoloAuthority(
  db: Database.Database,
  access: ISoloCampaignAccess,
  expected?: SoloHead,
): ISoloAuthority {
  const binding = authenticateSoloOwner(db, access);
  const { campaignId } = access;
  const read = readCampaign(campaignId);
  if (
    read.kind !== 'ok' ||
    read.record.campaignId !== campaignId ||
    read.record.instanceId !== binding.instance_id
  )
    throw new Error('Solo campaign authority unavailable');
  const record = read.record;
  assertSoloSource(db, record);
  const marker = readCampaignMigrationMarker(campaignId, db);
  if (marker.kind === 'ok' && marker.marker?.campaignId !== campaignId)
    throw new Error('Invalid campaign authority marker');
  // The launch resolver also checks that this campaign exists. Within this
  // SQLite snapshot it can use the record we just authenticated. Branch and
  // stream reads still go through the live launch ports on every check.
  const ports = campaignLaunchHeadPorts();
  const head = resolveCampaignLaunchHead(
    db.inTransaction && db === getSQLiteService().getDatabase()
      ? {
          ...ports,
          readCampaign: (id) =>
            id === campaignId ? read : ports.readCampaign(id),
        }
      : ports,
    campaignId,
  );
  const authority = resolveCampaignAuthorityMode({
    marker: marker.kind === 'ok' ? marker.marker : null,
    markerUnreadable: marker.kind === 'corrupt',
    journalHasStream: head.kind === 'head',
  });
  if (authority.kind === 'blocked' || authority.kind !== binding.mode)
    throw new Error('Blocked or unresolved solo campaign authority');
  const ownerId = binding.owner_id;
  if (authority.kind === 'snapshot') {
    if (head.kind !== 'no-authoritative-stream' || marker.kind !== 'not_found')
      throw new Error('Ambiguous snapshot authority');
    return {
      ownerId,
      record,
      head: { kind: 'snapshot', version: record.version },
    };
  }
  if (
    head.kind !== 'head' ||
    head.branchId !== ROOT_EVENT_BRANCH_ID ||
    readDurableStreamRebuild(campaignStreamRef(campaignId))
  )
    throw new Error(
      'Campaign journal authority unavailable during rebuild or branch change',
    );
  const required = soloJournalMarker(campaignId);
  if (
    marker.kind !== 'ok' ||
    marker.marker.schemaPipelineFingerprint !==
      required.schemaPipelineFingerprint ||
    marker.marker.projectorVersion !== required.projectorVersion ||
    marker.marker.blocked !== null ||
    marker.marker.importedBaseline !== null ||
    !marker.marker.firstJournalAuthorityCommandId
  )
    throw new Error('Unsupported journal authority marker');
  const baseRevision =
    expected?.kind === 'head' &&
    expected.branchId === head.branchId &&
    expected.effectiveGeneration === head.effectiveGeneration &&
    expected.revision < head.revision
      ? expected.revision
      : undefined;
  return {
    ownerId,
    record,
    head,
    ...readSoloJournalState(db, campaignId, head.revision, baseRevision),
  };
}

export function soloSelectionResult({
  journalState,
  record,
}: ISoloAuthority): ReturnType<typeof campaignHouseRulesSchema.safeParse> {
  return campaignHouseRulesSchema.safeParse(
    journalState ? journalState.houseRules : record.body.houseRules,
  );
}

export function resolveSoloSource(authority: ISoloAuthority): ISoloSource {
  const selection = soloSelectionResult(authority);
  if (!selection.success) throw selection.error;
  return { ...authority, selection: selection.data };
}

export function readSoloSource(
  db: Database.Database,
  access: ISoloCampaignAccess,
): ISoloSource {
  return resolveSoloSource(readSoloAuthority(db, access));
}

export function sameSoloHead(actual: SoloHead, expected: SoloHead): boolean {
  return actual.kind === 'snapshot'
    ? expected.kind === 'snapshot' && actual.version === expected.version
    : expected.kind === 'head' &&
        evaluateExpectedBranchHead(actual, expected, null).kind === 'current';
}

export function assertSoloOperationHead(
  actual: SoloHead,
  expected: SoloHead,
): void {
  if (!sameSoloHead(actual, expected))
    throw new SoloOperationConflict('changed');
}
