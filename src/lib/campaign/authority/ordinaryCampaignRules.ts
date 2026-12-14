/**
 * Server authority for ordinary encounters and the headless runner.
 * A local campaign must have a verified, committed selection.
 * @spec openspec/specs/campaign-authority/spec.md
 */
import type Database from 'better-sqlite3';

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { resolveCampaignAuthorityMode } from '@/lib/campaign/authority/campaignAuthorityMode';
import {
  campaignLaunchHeadPorts,
  resolveCampaignLaunchHead,
} from '@/lib/campaign/authority/campaignLaunchHead';
import { readSharedRuleSource } from '@/lib/campaign/authority/sharedCampaignRules';
import { readCampaignMigrationMarker } from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { campaignRuleNotice } from '@/services/campaignPersistence/CampaignRuleMigrationStore';
import { hasSoloBinding } from '@/services/campaignPersistence/SoloCampaignStore';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { campaignHouseRulesSchema } from '@/types/gameplay/HouseRules';
import {
  reviewHouseRules,
  type IHouseRuleReview,
} from '@/utils/gameplay/houseRules';

import { isCampaignSourceHere, isSharedCampaign } from './localCampaignSource';

export class OrdinaryRulesRefused extends Error {
  override readonly name = 'OrdinaryRulesRefused';
}

function refuse(message: string, cause?: unknown): never {
  throw new OrdinaryRulesRefused(
    message,
    cause === undefined ? undefined : { cause },
  );
}

/** Recheck access on retries without consulting a later rules revision. */
export function readOrdinaryCampaignSource(
  db: Database.Database,
  campaignId: string,
): SerializedCampaign {
  if (db !== getSQLiteService().getDatabase() || !db.inTransaction)
    refuse('Expected the campaign source transaction.');
  const read = readCampaign(campaignId);
  if (read.kind === 'not_found')
    refuse('A saved campaign is required before the first battle.');
  if (read.kind !== 'ok') refuse('The saved campaign cannot be read.');
  const { record } = read;
  if (record.campaignId !== campaignId || !isCampaignSourceHere(db, record))
    refuse('This host is not the campaign source.');
  if (hasSoloBinding(db, campaignId))
    refuse('Solo campaigns launch through their owner.');
  if (isSharedCampaign(db, record))
    refuse('Shared campaigns launch through the campaign host.');
  return record;
}

export function readOrdinaryCampaignRules(
  db: Database.Database,
  campaignId: string,
): IHouseRuleReview {
  const record = readOrdinaryCampaignSource(db, campaignId);
  try {
    campaignRuleNotice(db, record);
  } catch (error) {
    refuse('The campaign rule migration is inconsistent.', error);
  }
  const marker = readCampaignMigrationMarker(campaignId, db);
  const head = resolveCampaignLaunchHead(campaignLaunchHeadPorts(), campaignId);
  const mode = resolveCampaignAuthorityMode({
    marker: marker.kind === 'ok' ? marker.marker : null,
    markerUnreadable: marker.kind === 'corrupt',
    journalHasStream: head.kind === 'head',
  });
  let selection: unknown;
  if (mode.kind === 'journal') {
    try {
      selection = readSharedRuleSource(db, { campaignId }).selection;
    } catch (error) {
      refuse('The campaign journal and record disagree.', error);
    }
  } else if (
    mode.kind === 'snapshot' &&
    marker.kind === 'not_found' &&
    head.kind === 'no-authoritative-stream'
  ) {
    selection = record.body.houseRules;
  } else {
    refuse('Campaign authority is blocked or ambiguous.');
  }
  if (selection === undefined)
    refuse('Battle rules are pending. Choose them before fighting.');
  const parsed = campaignHouseRulesSchema.safeParse(selection);
  if (!parsed.success) refuse('The saved battle rules are invalid.');
  return reviewHouseRules(parsed.data);
}
