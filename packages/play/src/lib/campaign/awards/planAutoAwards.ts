import type { IAward, IPilotAward } from '@/types/award/AwardInterfaces';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

/**
 * Pure auto-award planning: no store reads, no writes, server-safe.
 *
 * The one owner of auto-award evaluation (which awards each eligible roster
 * pilot earns for a trigger) and of grant stacking (how earned awards fold
 * into a vault pilot's `awards`). `processAutoAwards` and `grantAutoAwards`
 * read the stores and call these; a server settlement passes its own roster
 * and vault to `planAutoAwards` and writes the result itself.
 */
import { buildPilotLookup } from '@/lib/campaign/utils/pilotLookup';
import { getAutoGrantableAwards } from '@/types/award/AwardCatalog';
import {
  activeAutoAwardConfig,
  AUTO_AWARD_TRIGGER_CATEGORIES,
  type AutoAwardTrigger,
  type IAutoAwardConfig,
  type IAwardGrantEvent,
} from '@/types/campaign/awards/autoAwardTypes';
import { lostBattleIds } from '@/types/campaign/BattleCorrection';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { isCivilianRole } from '@/types/campaign/enums/CampaignPersonnelRole';

import {
  checkAwardsForCategory,
  type ICheckerContext,
} from './categoryCheckers';

/** What one auto-award evaluation reads. */
export interface IAutoAwardInput {
  readonly campaign: ICampaign;
  readonly trigger: AutoAwardTrigger;
  /** Campaign roster entries (the store's `pilots`). */
  readonly roster: readonly ICampaignRosterEntry[];
  /** Vault pilots; their `awards` are what a grant stacks onto. */
  readonly pilots: readonly IPilot[];
  /**
   * Limits the run to these roster pilots: a battle's awards go to the
   * pilots who fought it (MekHQ's PostScenarioController takes the
   * scenario's personnel); a pilot who sat it out is picked up by the next
   * monthly run. Absent = the whole roster.
   */
  readonly participantPilotIds?: readonly string[];
  /** The battle the awards are for, if one. */
  readonly matchId?: string;
}

/**
 * Check whether a pilot already has the given award.
 *
 * NPC behavior: SKIP — pilot===null means NPC with no vault identity;
 * treated as never having earned any award (vault-only).
 *
 * @param pilot - vault pilot (PC) or null (NPC)
 * @param awardId - award definition ID to check
 */
function pilotHasAward(pilot: IPilot | null, awardId: string): boolean {
  if (pilot === null) return false; // NPCs never have vault awards
  // IPilot.awards is IPilotAward[] with awardId property (not a string[])
  return pilot.awards?.some((a) => a.awardId === awardId) ?? false;
}

function getBestAward(awards: IAward[]): IAward {
  return awards.reduce((best, current) => {
    const bestThreshold = best.autoGrantCriteria?.threshold ?? 0;
    const currentThreshold = current.autoGrantCriteria?.threshold ?? 0;
    return currentThreshold > bestThreshold ? current : best;
  });
}

/**
 * Return roster entries eligible for auto-award evaluation.
 *
 * pilotsByPilotId is pre-joined once by the caller; NPCs whose pilotId has
 * no vault counterpart resolve to null (SKIP).
 *
 * Eligibility: active non-civilians + posthumous (KIA) if config enables it.
 *
 * @param entries - Campaign roster entries
 * @param pilotsByPilotId - Pre-joined vault lookup from buildPilotLookup
 * @param config - Auto-award configuration from campaign options
 */
export function getEligiblePersonnel(
  entries: ReadonlyArray<ICampaignRosterEntry>,
  pilotsByPilotId: ReadonlyMap<string, IPilot>,
  config: IAutoAwardConfig,
): ReadonlyArray<{ entry: ICampaignRosterEntry; pilot: IPilot | null }> {
  const pairs: Array<{ entry: ICampaignRosterEntry; pilot: IPilot | null }> =
    [];

  for (const entry of entries) {
    // Eligibility: active non-civilians + posthumous if enabled
    if (entry.status === CampaignPilotStatus.KIA) {
      if (!config.enablePosthumous) continue;
    } else {
      if (
        entry.status !== CampaignPilotStatus.Active ||
        isCivilianRole(entry.primaryRole)
      )
        continue;
    }

    const pilot = pilotsByPilotId.get(entry.pilotId) ?? null;
    pairs.push({ entry, pilot });
  }

  return pairs;
}

/**
 * The grant events `trigger` earns: for each eligible roster pilot, the
 * qualifying awards of every enabled category the trigger covers
 * (AUTO_AWARD_TRIGGER_CATEGORIES), less awards the vault pilot already
 * holds, cut to the best per category when `bestAwardOnly`.
 *
 * NPC behavior: SKIP — each category checker short-circuits when pilot===null.
 */
export function evaluateAutoAwards(input: IAutoAwardInput): IAwardGrantEvent[] {
  const { campaign, trigger, roster, participantPilotIds } = input;
  const config = activeAutoAwardConfig(campaign.options);
  if (!config) return [];

  // Pre-join vault once per run (O(N) map build, O(1) lookups).
  const participants = participantPilotIds
    ? new Set(participantPilotIds)
    : null;
  const rosterEntries = participants
    ? roster.filter((entry) => participants.has(entry.pilotId))
    : roster;
  const pilotsByPilotId = buildPilotLookup(input.pilots);

  // Repair keeps the one career entry under the campaign that earned it.
  // A lost match also appears in processedBattleIds to prevent a late result.
  const origins = new Set(
    campaign.battleCorrections?.flatMap((change) =>
      'repairOf' in change && change.repairOf
        ? [change.repairOf.campaignId]
        : [],
    ),
  );
  const inherited = new Set(origins.size ? campaign.processedBattleIds : []);
  for (const lost of lostBattleIds(campaign)) inherited.delete(lost);
  const allAwards = getAutoGrantableAwards();
  const events: IAwardGrantEvent[] = [];
  const currentDate =
    campaign.currentDate instanceof Date
      ? campaign.currentDate.toISOString()
      : String(campaign.currentDate);

  for (const { entry, pilot } of getEligiblePersonnel(
    rosterEntries,
    pilotsByPilotId,
    config,
  )) {
    // Only what they did here and since they were hired counts.
    const hired = new Date(entry.hireDate).getTime();
    const checkerContext: ICheckerContext = {
      currentDate,
      battles: (pilot?.battleRecords ?? []).filter(
        (record) =>
          (record.campaignId === campaign.id ||
            (origins.has(record.campaignId) &&
              inherited.has(record.matchId))) &&
          Date.parse(record.appliedOn) >= hired,
      ),
    };

    for (const category of AUTO_AWARD_TRIGGER_CATEGORIES[trigger]) {
      if (!config.enabledCategories[category]) continue;

      const categoryAwards = allAwards.filter(
        (a) => a.autoGrantCriteria?.category === category,
      );

      const qualifying = checkAwardsForCategory(
        category,
        entry,
        pilot,
        categoryAwards,
        checkerContext,
      );

      // A held award is not granted again, stackable or not: the checkers
      // read lasting facts and cannot tell a new one from one already paid.
      const newAwards = qualifying.filter(
        (award) => !pilotHasAward(pilot, award.id),
      );

      if (newAwards.length === 0) continue;

      // Best award only: keep highest threshold per category
      const toGrant = config.bestAwardOnly
        ? [getBestAward(newAwards)]
        : newAwards;

      for (const award of toGrant) {
        events.push({
          personId: entry.pilotId,
          awardId: award.id,
          awardName: award.name,
          category,
          trigger,
          timestamp: currentDate,
        });
      }
    }
  }

  return events;
}

/**
 * Fold grant events into the vault pilots' awards. Returns each changed
 * vault pilot's complete new `awards`, keyed by pilot id in `pilots` order;
 * pilots without a grant, and events for ids not in `pilots` (roster-only
 * NPCs), are absent. Inputs are not mutated.
 *
 * One entry per awardId: a repeat grant of a stackable award increments
 * `timesEarned` on the existing entry and keeps its first `earnedAt` and
 * context. The award UI keys awards by awardId. `matchId` is the battle that
 * earned the grants, kept so that a corrected battle can take them back.
 */
export function stackAwardGrants(
  pilots: readonly IPilot[],
  campaignId: string,
  grantEvents: readonly IAwardGrantEvent[],
  matchId?: string,
): ReadonlyMap<string, readonly IPilotAward[]> {
  const updated = new Map<string, readonly IPilotAward[]>();
  if (grantEvents.length === 0) return updated;

  // Group new awards by personId so a pilot earning several awards in one
  // run gets a single update.
  const grantsByPilotId = new Map<string, IPilotAward[]>();
  for (const event of grantEvents) {
    const award: IPilotAward = {
      awardId: event.awardId,
      earnedAt: event.timestamp,
      context: { campaignId, ...(matchId && { matchIds: [matchId] }) },
      timesEarned: 1,
    };
    const existing = grantsByPilotId.get(event.personId);
    if (existing) {
      existing.push(award);
    } else {
      grantsByPilotId.set(event.personId, [award]);
    }
  }

  for (const pilot of pilots) {
    const newAwards = grantsByPilotId.get(pilot.id);
    if (!newAwards) continue;
    const awards = [...(pilot.awards ?? [])];
    for (const grant of newAwards) {
      const index = awards.findIndex((a) => a.awardId === grant.awardId);
      const held = awards[index];
      if (held === undefined) {
        awards.push(grant);
      } else {
        const matchIds = [
          ...(held.context.matchIds ?? []),
          ...(grant.context.matchIds ?? []),
        ];
        awards[index] = {
          ...held,
          timesEarned: held.timesEarned + 1,
          ...(matchIds.length && { context: { ...held.context, matchIds } }),
        };
      }
    }
    updated.set(pilot.id, awards);
  }

  return updated;
}

/**
 * Plan the awards `trigger` grants, store-free: the complete updated
 * `awards` of each vault pilot that gains one (see stackAwardGrants). The
 * caller owns the write, including the pilot's `updatedAt`.
 */
export function planAutoAwards(
  input: IAutoAwardInput,
): ReadonlyMap<string, readonly IPilotAward[]> {
  return stackAwardGrants(
    input.pilots,
    input.campaign.id,
    evaluateAutoAwards(input),
    input.matchId,
  );
}
