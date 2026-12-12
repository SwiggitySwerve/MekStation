import { usePilotStore } from '@/stores/usePilotStore';
import { markUnsavedPilotAwards } from '@/stores/usePilotStore.api';
import { IPilotAward } from '@/types/award/AwardInterfaces';
import {
  AutoAwardTrigger,
  IAwardGrantEvent,
} from '@/types/campaign/awards/autoAwardTypes';
import { ICampaign } from '@/types/campaign/Campaign';

import { processAutoAwards } from '../awards/autoAwardEngine';
import {
  IDayProcessor,
  IDayProcessorResult,
  IDayEvent,
  DayPhase,
  isFirstOfMonth,
} from '../dayPipeline';

/**
 * Apply auto-award grants to the canonical vault `IPilot.awards`, in memory
 * only. Returns the ids of the vault pilots that gained awards; the caller
 * persists them with `persistPilotAwards` once the grants stand. Until that
 * save, or a rollback of the day, they are marked unsaved
 * (`markUnsavedPilotAwards`), so a list load keeps them.
 *
 * Council #2 ruling: vault is the single source of truth for awards. We
 * write directly to `usePilotStore` via `setState` (mirrors the pattern
 * used by `useCampaignRosterStore.applyPilotPatches`) so the change is
 * observable synchronously by selectors and tests.
 *
 * Idempotency: `processAutoAwards` already filters out non-stackable
 * awards a pilot already owns via `pilotHasAward(pilot, awardId)`, so a
 * second tick on the same date produces zero events for grants persisted
 * here.
 *
 * NPC behavior: vault-only persistence means roster-only NPCs (no vault
 * IPilot) silently skip — `processAutoAwards` already filters them out
 * (pilot===null path returns no qualifying awards), so `grantEvents` only
 * carries personIds that resolve to a vault entry. The `if (!pilot)
 * continue` guard below is defence-in-depth.
 *
 * Roster awards cache (per spec follow-up): NOT in scope. The vault is
 * canonical; ICampaignRosterEntry has no `awards` field today and adding
 * one would duplicate state.
 *
 * One entry per awardId: a repeat grant of a stackable award increments
 * `timesEarned` on the existing entry and keeps its first `earnedAt` and
 * context. The award UI keys awards by awardId.
 */
function writeAwardGrants(
  campaign: ICampaign,
  grantEvents: IAwardGrantEvent[],
): readonly string[] {
  if (grantEvents.length === 0) return [];

  // Group new awards by personId so a pilot earning multiple awards in
  // one tick gets a single concatenated update (rather than N PUTs).
  const grantsByPilotId = new Map<string, IPilotAward[]>();
  for (const event of grantEvents) {
    const award: IPilotAward = {
      awardId: event.awardId,
      earnedAt: event.timestamp,
      context: { campaignId: campaign.id },
      timesEarned: 1,
    };
    const existing = grantsByPilotId.get(event.personId);
    if (existing) {
      existing.push(award);
    } else {
      grantsByPilotId.set(event.personId, [award]);
    }
  }

  // Synchronous in-memory write — observable immediately by selectors and
  // by the test suite. Pilots not present in the vault (NPC roster-only
  // entries) are skipped silently; the engine should have filtered these
  // out already.
  const now = new Date().toISOString();
  const granted: string[] = [];
  usePilotStore.setState((state) => ({
    pilots: state.pilots.map((p) => {
      const newAwards = grantsByPilotId.get(p.id);
      if (!newAwards) return p;
      granted.push(p.id);
      const awards = [...(p.awards ?? [])];
      for (const grant of newAwards) {
        const index = awards.findIndex((a) => a.awardId === grant.awardId);
        if (index === -1) {
          awards.push(grant);
        } else {
          awards[index] = {
            ...awards[index],
            timesEarned: awards[index].timesEarned + 1,
          };
        }
      }
      return { ...p, awards, updatedAt: now };
    }),
  }));
  // A list load answered before the save is sent must not drop the grant.
  markUnsavedPilotAwards(granted);

  return [...grantsByPilotId.keys()];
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
export function persistPilotAwards(pilotIds: Iterable<string>): void {
  const pilotStore = usePilotStore.getState();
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
export function persistDayAwardGrants(events: readonly IDayEvent[]): void {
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
  persistPilotAwards(pilotIds);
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
 * `participantPilotIds` limits it to a battle's pilots (processAutoAwards).
 */
export function grantAutoAwards(
  campaign: ICampaign,
  trigger: AutoAwardTrigger,
  participantPilotIds?: readonly string[],
): IAwardGrantResult {
  const grantEvents = processAutoAwards(campaign, trigger, {
    participantPilotIds,
  });
  const pilotIds = writeAwardGrants(campaign, grantEvents);
  const events: IDayEvent[] = grantEvents.map((event) => ({
    type: 'award_granted',
    description: `${event.awardName} awarded to personnel ${event.personId}`,
    severity: 'info' as const,
    data: {
      personId: event.personId,
      awardId: event.awardId,
      awardName: event.awardName,
      category: event.category,
      trigger: event.trigger,
    },
  }));
  return { events, pilotIds };
}

export const autoAwardsProcessor: IDayProcessor = {
  id: 'auto-awards',
  phase: DayPhase.PERSONNEL,
  displayName: 'Auto Awards',
  process(campaign: ICampaign, date: Date): IDayProcessorResult {
    if (!isFirstOfMonth(date)) {
      return { events: [], campaign };
    }

    // In memory only: the store persists the grants (persistDayAwardGrants)
    // once the day is saved, so a failed day leaves nothing on the server.
    const { events } = grantAutoAwards(campaign, 'monthly');
    return { events: [...events], campaign };
  },
};
