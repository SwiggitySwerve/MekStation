import type {
  AutoAwardTrigger,
  IAwardGrantEvent,
} from '@/types/campaign/awards/autoAwardTypes';
import type { ICampaign } from '@/types/campaign/Campaign';

import type { ICampaignDayStores } from '../campaignDayStores';

import { processAutoAwards } from '../awards/autoAwardEngine';
import { stackAwardGrants } from '../awards/planAutoAwards';
import {
  type IDayProcessor,
  type IDayProcessorResult,
  type IDayEvent,
  DayPhase,
  isFirstOfMonth,
  personnelNews,
} from '../dayPipeline';

/**
 * Apply auto-award grants to the canonical vault `IPilot.awards`, in memory
 * only. Returns the ids of the vault pilots that gained awards; the caller
 * persists them with `persistPilotAwards` once the grants stand. Until that
 * save, or a rollback of the day, they are marked unsaved
 * (`markUnsavedPilotAwards`), so a list load keeps them.
 *
 * Council #2 ruling: vault is the single source of truth for awards. We
 * write directly to the vault via `setState` (mirrors the pattern
 * used by `useCampaignRosterStore.applyPilotPatches`) so the change is
 * observable synchronously by selectors and tests.
 *
 * Idempotency: `processAutoAwards` already filters out awards a pilot
 * already owns via `pilotHasAward(pilot, awardId)`, so a
 * second tick on the same date produces zero events for grants persisted
 * here.
 *
 * NPC behavior: vault-only persistence means roster-only NPCs (no vault
 * IPilot) silently skip — `processAutoAwards` already filters them out
 * (pilot===null path returns no qualifying awards), so `grantEvents` only
 * carries personIds that resolve to a vault entry. `stackAwardGrants`
 * drops ids not in the vault as defence-in-depth.
 *
 * Roster awards cache (per spec follow-up): NOT in scope. The vault is
 * canonical; ICampaignRosterEntry has no `awards` field today and adding
 * one would duplicate state.
 *
 * Stacking (one entry per awardId, repeat grants increment `timesEarned`)
 * is owned by the store-free `stackAwardGrants` (planAutoAwards.ts).
 */
function writeAwardGrants(
  campaign: ICampaign,
  grantEvents: IAwardGrantEvent[],
  stores: ICampaignDayStores,
  matchId?: string,
): readonly string[] {
  if (grantEvents.length === 0) return [];

  // Synchronous in-memory write — observable immediately by selectors and
  // by the test suite.
  const now = new Date().toISOString();
  const granted: string[] = [];
  stores.vault.setState((state) => {
    const updated = stackAwardGrants(
      state.pilots,
      campaign.id,
      grantEvents,
      matchId,
    );
    return {
      pilots: state.pilots.map((p) => {
        const awards = updated.get(p.id);
        if (!awards) return p;
        granted.push(p.id);
        return { ...p, awards, updatedAt: now };
      }),
    };
  });
  // A list load answered before the save is sent must not drop the grant.
  stores.markUnsavedPilotAwards(granted);

  return [...new Set(grantEvents.map((event) => event.personId))];
}

/**
 * Persist the vault awards and battle records of `pilotIds` through the REST
 * `savePilotAwards` action (SQLite). Fire-and-forget: the in-memory vault is already right,
 * so a transient network failure does not regress the UI. Each PUT carries
 * the pilot's whole awards array as the vault holds it now, when the day
 * stands, even if the PUT waits behind that pilot's earlier one; a pilot's
 * PUTs go out one after another, so a repeat converges and an older array
 * never lands last. No list reload follows: one answered before
 * another pilot's PUT landed would drop that pilot's award from the vault
 * (row 2.3.20).
 *
 * Never call this from inside the day pipeline: a day that fails after it
 * would be rolled back in memory while the server kept the award, and the
 * next pilot list load would bring it back. The store calls
 * `persistDayAwardGrants` once the day stands.
 */
export function persistPilotAwards(
  pilotIds: Iterable<string>,
  stores: ICampaignDayStores,
): void {
  const pilotStore = stores.vault.getState();
  for (const pilotId of new Set(pilotIds)) {
    void pilotStore.savePilotAwards(pilotId);
  }
}

/**
 * Persist the vault writes a day made: the awards it granted (its
 * `award_granted` events) and the battle records its applied outcomes wrote
 * (`post_battle_applied` events). Called by the store after the day's save,
 * never by the pipeline.
 */
export function persistDayAwardGrants(
  events: readonly IDayEvent[],
  stores: ICampaignDayStores,
): void {
  const pilotIds: string[] = [];
  for (const event of events) {
    if (event.type === 'award_granted') {
      const personId = event.data?.personId;
      if (typeof personId === 'string') pilotIds.push(personId);
    } else if (event.type === 'post_battle_applied') {
      const recorded = event.data?.battleRecordPilotIds;
      if (Array.isArray(recorded)) {
        pilotIds.push(
          ...recorded.filter((id): id is string => typeof id === 'string'),
        );
      }
    }
  }
  persistPilotAwards(pilotIds, stores);
}

/** What one grant run did: the day events and the vault pilots it wrote. */
export interface IAwardGrantResult {
  readonly events: readonly IDayEvent[];
  readonly pilotIds: readonly string[];
}

/**
 * The one way awards are granted: evaluate the categories `trigger` covers
 * (AUTO_AWARD_TRIGGER_CATEGORIES), write the grants to the vault in memory
 * and mark them unsaved. Nothing is saved here. The day pipeline's grants
 * are saved once the day stands (persistDayAwardGrants reads the
 * `award_granted` events); a grant outside the pipeline is saved by its
 * caller (applyPostBattle) with `persistPilotAwards(pilotIds)`.
 * `participantPilotIds` limits it to a battle's pilots (processAutoAwards)
 * and `matchId` names that battle on the award.
 */
export function grantAutoAwards(
  campaign: ICampaign,
  trigger: AutoAwardTrigger,
  stores: ICampaignDayStores,
  participantPilotIds?: readonly string[],
  matchId?: string,
): IAwardGrantResult {
  const grantEvents = processAutoAwards(campaign, trigger, stores, {
    participantPilotIds,
  });
  const pilotIds = writeAwardGrants(campaign, grantEvents, stores, matchId);
  const names = new Map(
    stores.roster
      .getState()
      .pilots.map((entry) => [entry.pilotId, entry.pilotName]),
  );
  const events = grantEvents.flatMap((event): IDayEvent[] => {
    const { personId, awardId, awardName, category, trigger } = event;
    const personName = names.get(personId) ?? personId;
    const text = `${personName} earned the ${awardName}.`;
    return [
      {
        type: 'award_granted',
        description: text,
        severity: 'info',
        data: {
          personId,
          personName,
          awardId,
          awardName,
          category,
          trigger,
        },
      },
      personnelNews(personId, text),
    ];
  });
  return { events, pilotIds };
}

export function createAutoAwardsProcessor(
  stores: ICampaignDayStores,
): IDayProcessor {
  return {
    id: 'auto-awards',
    phase: DayPhase.PERSONNEL,
    displayName: 'Auto Awards',
    process(campaign: ICampaign, date: Date): IDayProcessorResult {
      if (!isFirstOfMonth(date)) {
        return { events: [], campaign };
      }

      // In memory only: the store persists the grants (persistDayAwardGrants)
      // once the day is saved, so a failed day leaves nothing on the server.
      const { events } = grantAutoAwards(campaign, 'monthly', stores);
      return { events: [...events], campaign };
    },
  };
}
