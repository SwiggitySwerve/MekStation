/**
 * What the battles a co-op save newly counts bring to the shared campaign log:
 * their salvage and the units they hurt. The save carries this itself, so it
 * cannot be lost on the way or arrive twice: a battle is known by its match
 * id, and one with a receipt in `campaign_combat_outcome_inbox` adds nothing.
 */
import type Database from 'better-sqlite3';

import type { ICommandReceipt } from '@/lib/events/journal/EventJournalContract';
import type {
  ICampaignAuthoritativeState,
  ICampaignEvent,
} from '@/types/campaign/CampaignSync';
import type { ICoopBattleConsequences } from '@/types/campaign/CoopBattleConsequences';
import type {
  SerializedCampaign,
  SerializedCampaignBody,
} from '@/types/campaign/SerializedCampaign';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { campaignStreamRef } from '@/lib/campaign/authority/campaignLaunchHead';
import { newlyCountedBattles } from '@/lib/campaign/battle/battleCorrection';
import {
  deriveCoopBattleConsequences,
  reconcileCoopBattle,
} from '@/lib/campaign/coop/reconcileCoopBattle';
import { applyCampaignEvent } from '@/lib/campaign/sync/applyCampaignEvent';
import { freezeCampaignEvent } from '@/lib/campaign/sync/campaignEventScope';
import { readDurableCampaignArtifactUse } from '@/lib/interventions/GmCampaignArtifactUseDurable';
import { deriveCombatOutcomeConsequences } from '@/lib/multiplayer/server/CampaignMatchHostOutcomeInbox';
import { readCampaignMigrationMarker } from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import { getCoopMatchId } from '@/types/campaign/CoopSession';

import type { CampaignHostRegistry } from '../../multiplayer/server/CampaignHostRegistry';

import { CampaignNotOpenedError } from '../authority/campaignHealth';
import {
  readCombatOutcomeReceipt,
  writeCombatOutcomeReceipt,
} from '../sync/campaignCombatOutcomeInbox';

/** What `outcome` means for the campaign; no salvage once it was withdrawn. */
export function battleConsequences(
  campaignId: string,
  body: Pick<
    SerializedCampaignBody,
    'missions' | 'rosterProjection' | 'rngSeed'
  >,
  outcome: ICombatOutcome,
): ICoopBattleConsequences {
  const consequences = deriveCoopBattleConsequences({
    outcome,
    campaign: { id: campaignId, rngSeed: body.rngSeed },
    missions: new Map(body.missions),
    missionPayout: 0,
    designations: Object.fromEntries(
      (body.rosterProjection?.units ?? []).map(({ unitId, unitName }) => [
        unitId,
        unitName,
      ]),
    ),
  });
  const withdrawn = readDurableCampaignArtifactUse(
    campaignStreamRef(campaignId),
    { artifactKind: 'salvage', artifactId: outcome.matchId },
  );
  return withdrawn ? { ...consequences, salvageValue: 0 } : consequences;
}

/** The results of the battles `next` counts and `stored` did not. */
function newlyCountedOutcomes(
  stored: SerializedCampaignBody,
  next: SerializedCampaignBody,
): readonly ICombatOutcome[] {
  return newlyCountedBattles(stored, next).flatMap(
    (id) =>
      next.recentlyAppliedOutcomes?.find(({ matchId }) => matchId === id) ?? [],
  );
}

export interface ICountedBattles {
  readonly events: readonly ICampaignEvent[];
  /** The players' pool with this salvage in it. */
  readonly salvagePool: number;
  /** Writes the receipts, once the batch with `events` is appended. */
  readonly writeReceipts: (appended: ICommandReceipt) => void;
}

/** The consequences to append, from `sequence` on, with the save of `next`. */
export function countedBattles(
  db: Database.Database,
  stored: SerializedCampaignBody,
  next: SerializedCampaign,
  before: ICampaignAuthoritativeState,
  sequence: number,
): ICountedBattles {
  const { campaignId, body } = next;
  const outcomes = newlyCountedOutcomes(stored, body).filter(
    ({ matchId }) => readCombatOutcomeReceipt(db, matchId) === null,
  );
  const events: ICampaignEvent[] = [];
  let state = before;
  for (const outcome of outcomes) {
    const derived = deriveCombatOutcomeConsequences(
      { campaignId, hostPlayerId: 'system', readState: () => state },
      battleConsequences(campaignId, body, outcome),
    );
    if (derived.kind === 'rejected') throw new Error(derived.reason);
    for (const unsequenced of derived.events) {
      const event = freezeCampaignEvent({
        ...unsequenced,
        sequence: sequence + events.length,
      } as ICampaignEvent);
      state = applyCampaignEvent(state, event);
      events.push(event);
    }
  }
  return {
    events,
    salvagePool: state.salvagePool,
    writeReceipts: (appended) =>
      outcomes.forEach(({ matchId, version }) =>
        writeCombatOutcomeReceipt(
          db,
          campaignId,
          { outcomeId: matchId, outcomeVersion: version },
          appended,
        ),
      ),
  };
}

/**
 * For a campaign whose saved row is its authority, whose save does not write
 * to the log: brings the battles `next` newly counts to the players of the
 * session, ahead of the save. Throws when one cannot be shared, so that the
 * save is refused and the next one brings both. A session opened for this is
 * let go again: an open one makes the campaign count as being played.
 */
export async function shareCountedBattles(
  registry: Pick<
    CampaignHostRegistry,
    'get' | 'getOrCreate' | 'releaseUnattended'
  >,
  stored: SerializedCampaignBody,
  { campaignId, body }: SerializedCampaign,
): Promise<void> {
  const outcomes = newlyCountedOutcomes(stored, body);
  const sessionId = getCoopMatchId(body.coopSession);
  if (outcomes.length === 0 || !sessionId) return;
  const wasOpen = registry.get(sessionId) !== null;
  try {
    const session = await registry.getOrCreate(sessionId);
    // The host ended the session, so there is nobody to share with.
    if (!session) return;
    // Opening it gave an old campaign its log, with which the save itself
    // carries the battle.
    if (readCampaignMigrationMarker(campaignId).kind === 'ok') return;
    for (const outcome of outcomes) {
      const shared = await reconcileCoopBattle(
        session.host,
        battleConsequences(campaignId, body, outcome),
      );
      // A battle that hurt nobody and left no wreck has nothing to share.
      if (!shared.ok && shared.error !== 'empty-outcome-consequences')
        throw new Error(shared.error ?? 'The battle was not shared');
    }
  } catch (error) {
    // A session that stays closed has nobody to share with either, and its
    // game master can still save the campaign.
    if (!(error instanceof CampaignNotOpenedError)) throw error;
  } finally {
    if (!wasOpen) registry.releaseUnattended(sessionId);
  }
}
