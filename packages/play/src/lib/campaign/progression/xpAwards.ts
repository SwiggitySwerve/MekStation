/**
 * Experience for a battle, for kills and for vocational training. Experience
 * for work and for contracts is in `serviceExperience.ts`.
 *
 * Scenario and kill experience go to any roster entry, with or without a
 * vault pilot (`battleXP` says who gets which); vocational training needs a
 * vault pilot.
 *
 * @module campaign/progression/xpAwards
 */

import type { ICampaignOptions } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IXPAwardEvent } from '@/types/campaign/progression/progressionTypes';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

// =============================================================================
// Scenario XP
// =============================================================================

/**
 * Awards XP for scenario participation.
 *
 * @param entry - The roster entry receiving XP
 * @param pilot - The vault pilot (unused: XP goes to every roster entry)
 * @param options - Campaign options (uses scenarioXP)
 * @returns XP award event (never null)
 *
 * @example
 * const event = awardScenarioXP(entry, pilot, options);
 * // { personId: 'p1', source: 'scenario', amount: 1, description: 'Scenario participation' }
 */
export function awardScenarioXP(
  entry: Pick<ICampaignRosterEntry, 'pilotId'>,
  _pilot: IPilot | null,
  options: ICampaignOptions,
): IXPAwardEvent | null {
  // Scenario XP applies to all roster entries (PCs and NPCs) — campaign XP
  // tracking lives on the roster entry itself; nothing writes vault-side XP.
  const amount = options.scenarioXP ?? 1;
  return {
    personId: entry.pilotId,
    source: 'scenario',
    amount,
    description: 'Scenario participation',
  };
}

// =============================================================================
// Kill XP
// =============================================================================

/**
 * Awards XP for kills with threshold logic, to every roster entry.
 *
 * Returns null if killCount < threshold.
 * Otherwise: amount = Math.floor(killCount / threshold) * award
 *
 * @param entry - The roster entry receiving XP
 * @param pilot - The vault pilot (unused: XP goes to every roster entry)
 * @param killCount - Number of kills in this action
 * @param options - Campaign options (uses killsForXP, killXPAward)
 * @returns XP award event or null if below threshold
 *
 * @example
 * // With threshold=2, award=1, killCount=5:
 * // amount = Math.floor(5/2) * 1 = 2
 * const event = awardKillXP(entry, pilot, 5, options);
 * // { personId: 'p1', source: 'kill', amount: 2, description: '5 kills' }
 *
 * // With threshold=2, killCount=1:
 * const event = awardKillXP(entry, pilot, 1, options);
 * // null (below threshold)
 */
export function awardKillXP(
  entry: Pick<ICampaignRosterEntry, 'pilotId'>,
  _pilot: IPilot | null,
  killCount: number,
  options: ICampaignOptions,
): IXPAwardEvent | null {
  // Kill XP applies to all roster entries (PCs and NPCs).
  const threshold = options.killsForXP ?? 1;
  const award = options.killXPAward ?? 1;

  if (killCount < threshold) {
    return null;
  }

  const amount = Math.floor(killCount / threshold) * award;
  return {
    personId: entry.pilotId,
    source: 'kill',
    amount,
    description: `${killCount} kills`,
  };
}

// =============================================================================
// Battle XP
// =============================================================================

/**
 * What one applied battle adds to a player's crew member; the post-battle
 * apply step and its review panel both read this. As MekHQ: the dead get no
 * scenario XP (`PersonStatus.getXP`, ResolveScenarioTracker.java:2667-2672)
 * and still get XP for their kills (`Campaign.addKill`, Campaign.java:5252-5264).
 * Kill XP is given only for a won battle.
 */
export function battleXP(
  entry: Pick<ICampaignRosterEntry, 'pilotId'>,
  options: ICampaignOptions,
  battle: {
    readonly killed: boolean;
    readonly won: boolean;
    readonly kills: number;
  },
): number {
  const scenario = battle.killed ? null : awardScenarioXP(entry, null, options);
  const kill = battle.won
    ? awardKillXP(entry, null, Math.max(0, battle.kills), options)
    : null;
  return (scenario?.amount ?? 0) + (kill?.amount ?? 0);
}

// =============================================================================
// Vocational XP
// =============================================================================

/**
 * Awards XP for vocational training.
 *
 * NPC rule: if pilot === null, returns null.
 *
 * @param entry - The roster entry receiving XP
 * @param pilot - The vault pilot (null for NPCs — returns null)
 * @param options - Campaign options (uses vocationalXP)
 * @returns XP award event or null for NPCs
 *
 * @example
 * const event = awardVocationalXP(entry, pilot, options);
 * // { personId: 'p1', source: 'vocational', amount: 1, description: 'Vocational training' }
 */
export function awardVocationalXP(
  entry: ICampaignRosterEntry,
  pilot: IPilot | null,
  options: ICampaignOptions,
): IXPAwardEvent | null {
  if (pilot === null) return null;
  const amount = options.vocationalXP ?? 1;
  return {
    personId: entry.pilotId,
    source: 'vocational',
    amount,
    description: 'Vocational training',
  };
}
