/**
 * The ordinary encounter's launch receipt lives in the same transaction as
 * its linked session. Completed and retried battles keep that opening even
 * after a force reassignment or a campaign edit.
 * @spec openspec/specs/encounter-system/spec.md
 * @spec openspec/specs/replay-library/spec.md
 */
import type Database from 'better-sqlite3';

import type { IGameCreatedPayload, IGameEvent } from '@/types/gameplay';

import {
  EncounterRulesRefused,
  readEncounterRules,
} from '@/lib/campaign/authority/encounterRules';
import { readOrdinaryCampaignSource } from '@/lib/campaign/authority/ordinaryCampaignRules';
import {
  hasSoloBattle,
  soloEncounterEvidenceError,
} from '@/services/campaignPersistence/SoloBattleStore';
import { encounterSessionEvidenceError } from '@/services/encounter/EncounterLifecycle';
import { EncounterStatus, type IEncounter } from '@/types/encounter';
import { hashState } from '@/utils/events/hashUtils';
import {
  isPublicHistoryFor,
  isPublishedBattleHistory,
} from '@/utils/gameplay/battleOpening';

import {
  checkStoredOpening,
  type IOpeningReceiptRow,
  readOpeningReceipt,
  saveOpeningReceipt,
} from './EncounterOpeningReceipt';
import { isHostedEncounterLink } from './HostedEncounterLink';

export { hasOrdinaryBattle } from './EncounterOpeningReceipt';

const mismatch = 'Battle does not match its accepted encounter opening.';
const refresh =
  'Campaign battle settings changed. Refresh the encounter and review the saved rules.';

function acceptsReceipt(
  db: Database.Database,
  stored: IOpeningReceiptRow,
  encounterId: string,
  matchId: string,
  events: readonly IGameEvent[],
) {
  const { accepted } = checkStoredOpening(stored);
  if (
    !accepted ||
    stored.encounter_id !== encounterId ||
    !events[0] ||
    stored.digest !== hashState(events[0])
  )
    return false;
  try {
    readOrdinaryCampaignSource(db, stored.campaign_id);
  } catch {
    return false;
  }
  return isPublicHistoryFor(matchId, events, {
    campaignId: stored.campaign_id,
    houseRules: accepted.config.houseRules,
  });
}

/** Called before any replay manifest read or write. No launch may be created here. */
export function canPublishEncounter(
  db: Database.Database,
  encounterId: string,
  matchId: string,
  events: readonly IGameEvent[],
): boolean {
  if (
    hasSoloBattle(db, encounterId, matchId) ||
    isHostedEncounterLink(db, encounterId, matchId)
  )
    return false;
  const accepted = readOpeningReceipt(db, matchId);
  return accepted
    ? acceptsReceipt(db, accepted, encounterId, matchId, events)
    : isPublishedBattleHistory(matchId, events);
}

/** Run only after the status transition is validated, in its write transaction. */
export function encounterOpeningError(
  db: Database.Database,
  encounter: IEncounter,
  next: EncounterStatus.Launched | EncounterStatus.Completed,
  matchId: string,
  events: readonly IGameEvent[] = [],
): string | undefined {
  if (isHostedEncounterLink(db, encounter.id, matchId))
    return 'Hosted missions are linked and completed by the campaign host.';
  if (hasSoloBattle(db, encounter.id, matchId))
    return soloEncounterEvidenceError(db, encounter, next, matchId, events);
  const accepted = readOpeningReceipt(db, matchId);
  if (accepted) {
    if (
      encounter.gameSessionId !== matchId ||
      !acceptsReceipt(db, accepted, encounter.id, matchId, events)
    )
      return mismatch;
    return;
  }
  if (next === EncounterStatus.Completed || encounter.gameSessionId === matchId)
    return isPublishedBattleHistory(matchId, events) ? undefined : mismatch;
  const config = (events[0]?.payload as IGameCreatedPayload | undefined)
    ?.config;
  let source;
  try {
    source = readEncounterRules(db, encounter, config?.campaignId);
  } catch (error) {
    if (error instanceof EncounterRulesRefused) return error.message;
    throw error;
  }
  if (!source)
    return isPublishedBattleHistory(matchId, events) ? undefined : mismatch;
  const { campaignId, rules } = source;
  if (
    encounterSessionEvidenceError(encounter.id, matchId, events, false) ||
    !isPublicHistoryFor(matchId, events, {
      campaignId,
      houseRules: rules.recorded,
    }) ||
    hashState(config?.optionalRules) !== hashState(encounter.optionalRules)
  )
    return refresh;
  saveOpeningReceipt(db, {
    matchId,
    encounterId: encounter.id,
    campaignId,
    first: events[0],
  });
  return undefined;
}
