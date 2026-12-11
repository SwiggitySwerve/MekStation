import type { ICampaign, IContract, IMission } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IUnitCombatState } from '@/types/campaign/UnitCombatState';
import type { IUnitCombatDelta } from '@/types/combat/CombatOutcome';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { readDeltaExitReason } from '@/lib/combat/outcome/deltaExitReason';
import { CampaignPilotStatus } from '@/types/campaign/CampaignInterfaces.types';
import { isContractInert } from '@/types/campaign/ContractLifecycleRules';
import { isTerminalMissionStatus, MissionStatus } from '@/types/campaign/enums';
import { isContract } from '@/types/campaign/Mission';
import { createInitialCombatState } from '@/types/campaign/UnitCombatState';
import {
  CombatEndReason,
  PilotFinalStatus,
  UnitFinalStatus,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { logger } from '@/utils/logger';

import { transitionMissionStatus } from '../missionStatusMachine';
import { awardKillXP, awardScenarioXP } from '../progression/xpAwards';

// =============================================================================
// Pilot Application
// =============================================================================

/**
 * Map a pilot's tactical-side `PilotFinalStatus` onto the campaign-side
 * `CampaignPilotStatus`.
 *
 * Wounded with `wounds >= 5` escalates to `Critical` so the lossy
 * Critical→Wounded round-trip the legacy bridge introduced is fixed
 * (see PR4 of `wire-iperson-hard-cutover` regression test). Active
 * returns null because we want to *preserve* the existing roster entry
 * status (the pilot may have been on extended recovery before the
 * battle and a clean Active flip would lose that context).
 *
 * `Captured` (POW) has no `CampaignPilotStatus` representation today —
 * MIA is the closest analog; future-state wants a dedicated POW status.
 */
function pilotFinalToRosterStatus(
  finalStatus: PilotFinalStatus,
  newWounds: number,
): CampaignPilotStatus | null {
  switch (finalStatus) {
    case PilotFinalStatus.Active:
      return null;
    case PilotFinalStatus.Wounded:
    case PilotFinalStatus.Unconscious:
      return newWounds >= 5
        ? CampaignPilotStatus.Critical
        : CampaignPilotStatus.Wounded;
    case PilotFinalStatus.KIA:
      return CampaignPilotStatus.KIA;
    case PilotFinalStatus.MIA:
      return CampaignPilotStatus.MIA;
    case PilotFinalStatus.Captured:
      // No POW variant on CampaignPilotStatus — collapse to MIA so the
      // pilot is at least excluded from the active roster. Tracked for
      // future-state expansion.
      return CampaignPilotStatus.MIA;
    default:
      return null;
  }
}

/**
 * Apply a single unit delta's pilot effects.
 *
 * Per PR4 of `wire-iperson-hard-cutover`: returns a per-pilot patch the
 * caller commits via `applyPilotPatches`. The personnel Map is gone.
 *
 * XP: awardScenarioXP / awardKillXP ignore the vault pilot, so a roster
 * entry earns the same XP with or without one. The XP goes on the roster
 * patch (`xp`, `campaignXpEarned`); nothing is written to the vault pilot.
 *
 * Per audit finding D-8 (2026-06-09, W3.4): the patch also increments
 * `campaignMissions` (every applied outcome counts as one mission for
 * the pilot) and `campaignKills` by `killCount` — the unit's kill total
 * from the after-action report — so kill/mission auto-awards
 * (`awards/categoryCheckers.ts`) can ever fire.
 *
 * Returns `null` when the pilot id can't be resolved to a roster entry —
 * non-fatal; the rest of the outcome continues processing.
 */
export function applyPilotDelta(context: {
  readonly campaign: ICampaign;
  readonly pilotId: string;
  readonly delta: IUnitCombatDelta;
  readonly outcomeWonByPlayer: boolean;
  readonly entry: ICampaignRosterEntry | null;
  readonly pilot: IPilot | null;
  readonly killCount?: number;
}): { patch: Partial<ICampaignRosterEntry>; xpAwarded: number } | null {
  const {
    campaign,
    pilotId,
    delta,
    outcomeWonByPlayer,
    entry,
    pilot,
    killCount = 0,
  } = context;
  if (!entry) {
    logger.warn(
      `[postBattleProcessor] Unknown pilot id "${pilotId}" — skipping pilot updates.`,
    );
    return null;
  }

  // 1. XP — scenario participation always, kill bonus when present.
  // Neither award reads `pilot`: an entry without a vault pilot earns XP too.
  let xpDelta = 0;
  let campaignXpDelta = 0;

  const scenarioEvent = awardScenarioXP(entry, pilot, campaign.options);
  if (scenarioEvent) {
    xpDelta += scenarioEvent.amount;
    campaignXpDelta += scenarioEvent.amount;
  }

  // Kill XP only awarded to player-side survivors who fought (basic
  // heuristic; richer kill attribution will land in Wave 5 wiring).
  if (delta.side === GameSide.Player && outcomeWonByPlayer) {
    const killEvent = awardKillXP(
      entry,
      pilot,
      Math.max(0, killCount),
      campaign.options,
    );
    if (killEvent) {
      xpDelta += killEvent.amount;
      campaignXpDelta += killEvent.amount;
    }
  }

  // 2. Wound counter — accumulates on top of any pre-battle wounds.
  const newWounds = Math.min(6, entry.wounds + delta.pilotState.wounds);

  // 3. Status mapping (escalates to Critical when wounds >= 5).
  const mappedStatus = pilotFinalToRosterStatus(
    delta.pilotState.finalStatus,
    newWounds,
  );
  const newStatus = mappedStatus ?? entry.status;

  // 4. WOUNDED → seed recovery time = wounds * 7 (matches legacy formula).
  const isWounded =
    delta.pilotState.finalStatus === PilotFinalStatus.Wounded ||
    delta.pilotState.finalStatus === PilotFinalStatus.Unconscious;

  const patch: Partial<ICampaignRosterEntry> = {
    wounds: newWounds,
    status: newStatus,
    xp: entry.xp + xpDelta,
    campaignXpEarned: entry.campaignXpEarned + campaignXpDelta,
    // D-8: lifetime counters the auto-award checkers threshold against.
    // Participation in an applied outcome is one mission; kills come from
    // the after-action report's attribution for this unit.
    campaignKills: entry.campaignKills + Math.max(0, killCount),
    campaignMissions: entry.campaignMissions + 1,
    recoveryTime: isWounded
      ? Math.max(entry.recoveryTime, newWounds * 7)
      : entry.recoveryTime,
  };

  return { patch, xpAwarded: xpDelta };
}

// =============================================================================
// Unit Combat-State Application
// =============================================================================

/** A delta location whose value was not a finite number and was not written. */
export interface ISkippedNonFiniteLocation {
  readonly kind: 'armor' | 'structure';
  readonly location: string;
  /** The raw value as text (`NaN`, `undefined`, ...), so it survives JSON. */
  readonly value: string;
}

/** A skipped location, attributed to the roster unit and battle. */
export interface ISkippedNonFiniteUnitLocation extends ISkippedNonFiniteLocation {
  readonly unitId: string;
  readonly matchId: string;
}

/**
 * The `onSkippedLocation` callback for one roster unit's apply: collects
 * the skip into `into` and warns, so the engine-side gap is never silent.
 */
export function recordSkippedLocation(
  into: ISkippedNonFiniteUnitLocation[],
  unitId: string,
  matchId: string,
): (skip: ISkippedNonFiniteLocation) => void {
  return (skip) => {
    const skipped = { unitId, matchId, ...skip };
    into.push(skipped);
    logger.warn(
      '[postBattleProcessor] Skipped a non-finite combat-state value (not written):',
      skipped,
    );
  };
}

/**
 * Drop entries that are not finite numbers, reporting each one. A location
 * with no numeric value carries no reading: it is never written as NaN
 * (which persists as null) and never invented. 0 is finite and kept.
 */
function finiteLocations(
  values: Readonly<Record<string, number>>,
  kind: ISkippedNonFiniteLocation['kind'],
  onSkip: ((skip: ISkippedNonFiniteLocation) => void) | undefined,
): Record<string, number> {
  const finite: Record<string, number> = {};
  for (const [location, value] of Object.entries(values)) {
    if (Number.isFinite(value)) {
      finite[location] = value;
    } else {
      onSkip?.({ kind, location, value: String(value) });
    }
  }
  return finite;
}

/**
 * Merge a single delta into the persisted combat state for the unit.
 * Always returns a fresh state object — never mutates inputs.
 *
 * `lostOnField` marks a unit left behind as a wreck the player does not
 * recover (see `isLostOnField`); it is no longer combat ready.
 * `onSkippedLocation` hears about every armor/structure value that was not
 * a finite number and so was not written.
 */
export function applyUnitDelta(
  existing: IUnitCombatState | undefined,
  delta: IUnitCombatDelta,
  matchId: string,
  nowIso: string,
  lostOnField = false,
  onSkippedLocation?: (skip: ISkippedNonFiniteLocation) => void,
): IUnitCombatState {
  const armorRemaining = finiteLocations(
    delta.armorRemaining,
    'armor',
    onSkippedLocation,
  );
  const internalsRemaining = finiteLocations(
    delta.internalsRemaining,
    'structure',
    onSkippedLocation,
  );
  const base: IUnitCombatState =
    existing ??
    createInitialCombatState({
      unitId: delta.unitId,
      armorPerLocation: armorRemaining,
      structurePerLocation: internalsRemaining,
      ammoPerBin: delta.ammoRemaining,
    });

  // Armor: take the delta's snapshot directly (clamped ≥ 0). The delta
  // is the *remaining* armor at end of battle, so it already reflects
  // damage dealt during this match.
  const nextArmor: Record<string, number> = { ...base.currentArmorPerLocation };
  for (const [loc, value] of Object.entries(armorRemaining)) {
    nextArmor[loc] = Math.max(0, value);
  }

  const nextStructure: Record<string, number> = {
    ...base.currentStructurePerLocation,
  };
  for (const [loc, value] of Object.entries(internalsRemaining)) {
    nextStructure[loc] = Math.max(0, value);
  }

  const nextAmmo: Record<string, number> = { ...base.ammoRemaining };
  for (const [bin, value] of Object.entries(delta.ammoRemaining)) {
    nextAmmo[bin] = Math.max(0, value);
  }

  // Destroyed locations: union of existing + delta.
  const destroyedLocations = Array.from(
    new Set<string>([...base.destroyedLocations, ...delta.destroyedLocations]),
  );

  // Destroyed components: append new ones with this matchId stamped,
  // dedupe by name (we don't have slot info on the delta — Wave 5 will
  // enrich). The dedup key is `${name}` — replays of the same outcome
  // re-stamp the same name and the Set collapses them.
  const seenNames = new Set(base.destroyedComponents.map((c) => c.name));
  const newComponents = delta.destroyedComponents
    .filter((name) => !seenNames.has(name))
    .map((name) => ({
      location: 'unknown' as const,
      slot: -1,
      componentType: 'unknown' as const,
      name,
      destroyedAt: matchId,
    }));

  return {
    unitId: delta.unitId,
    currentArmorPerLocation: nextArmor,
    currentStructurePerLocation: nextStructure,
    destroyedLocations,
    destroyedComponents: [...base.destroyedComponents, ...newComponents],
    heatEnd: delta.heatEnd,
    ammoRemaining: nextAmmo,
    combatReady:
      base.combatReady &&
      delta.finalStatus !== UnitFinalStatus.Destroyed &&
      !delta.destroyed &&
      !lostOnField,
    lastCombatOutcomeId: matchId,
    lastUpdated: nowIso,
  };
}

/**
 * A player unit whose pilot ejected is a wreck left on the field. MekHQ
 * recovers it only when the player controls the field
 * (`assignFoundEntity(wreck, !control)`, ResolveScenarioTracker.java:637);
 * the post-battle winner stands in for control here. A unit that retreated
 * is never lost (ResolveScenarioTracker.java:595).
 */
export function isLostOnField(
  outcome: ICombatOutcome,
  delta: IUnitCombatDelta,
  wonByPlayer: boolean,
): boolean {
  return (
    delta.side === GameSide.Player &&
    !wonByPlayer &&
    readDeltaExitReason(outcome, delta) === 'ejected'
  );
}

// =============================================================================
// Contract Application
// =============================================================================

/**
 * Determine if the player won this outcome. Used by both contract
 * status flipping and kill-XP gating.
 *
 * Heuristic for Wave 2: derive winner from the `report` summary, which
 * carries a `winner: GameSide | 'draw'` field. Wave 5 will wire a
 * richer player-side check (multi-player teams, etc.).
 */
export function playerWon(outcome: ICombatOutcome): boolean {
  // The composed report contains the original session winner.
  // `IPostBattleReport.winner` is required + already typed as
  // `GameSide | 'draw'` — the previous double-cast was a no-op
  // defensive shim from before the report shape was tightened.
  return outcome.report.winner === GameSide.Player;
}

/**
 * Apply an outcome's contract effects. Returns the updated contract,
 * the previous status, and whether the status flip is terminal (so the
 * caller can publish a `ContractFulfilled` event). Returns null when
 * no contract was bound to the outcome / id was unresolvable.
 */
export function applyContractDelta(
  campaign: ICampaign,
  missions: Map<string, IMission>,
  outcome: ICombatOutcome,
): {
  contract: IContract;
  previousStatus: MissionStatus;
  flippedToTerminal: boolean;
} | null {
  if (!outcome.contractId) return null;

  const mission = missions.get(outcome.contractId);
  if (!mission) {
    logger.warn(
      `[postBattleProcessor] Unknown contract id "${outcome.contractId}" — skipping contract update.`,
    );
    return null;
  }
  if (!isContract(mission)) {
    return null;
  }
  // No battle effect and no closure for a contract this build cannot
  // process (S1b); the outcome is still recorded by the caller.
  if (isContractInert(mission)) return null;

  const previousStatus = mission.status;
  // Later battles must not reopen a settled contract or trigger another payment.
  if (isTerminalMissionStatus(previousStatus)) {
    return { contract: mission, previousStatus, flippedToTerminal: false };
  }

  // Only flip status on terminal end reasons. Withdrawal leaves the
  // contract Active for now — the player can re-engage. TurnLimit is a
  // soft terminal: flip to PARTIAL so downstream payout logic treats
  // it as a draw outcome rather than leaving the mission Active.
  let nextStatus = previousStatus;
  if (outcome.endReason === CombatEndReason.ObjectiveMet) {
    nextStatus = playerWon(outcome)
      ? MissionStatus.SUCCESS
      : MissionStatus.FAILED;
  } else if (
    outcome.endReason === CombatEndReason.Destruction ||
    outcome.endReason === CombatEndReason.Concede
  ) {
    nextStatus = playerWon(outcome)
      ? MissionStatus.SUCCESS
      : MissionStatus.FAILED;
  } else if (
    outcome.endReason === CombatEndReason.TurnLimit ||
    outcome.endReason === CombatEndReason.Aborted
  ) {
    // Turn-limit and reconnect-aborted matches are draws by construction — map
    // to "PARTIAL" rather than leaving the mission Active.
    nextStatus = MissionStatus.PARTIAL;
  }

  const moved = transitionMissionStatus(mission, nextStatus, 'post-battle');
  if (!moved.ok) {
    return { contract: mission, previousStatus, flippedToTerminal: false };
  }
  const updated = moved.mission;
  missions.set(updated.id, updated);

  // Per `wire-encounter-to-campaign-round-trip` Wave 5 §9: a flip
  // from a non-terminal status (Active / Pending) to any terminal one
  // (Success / Partial / Failed) signals contract fulfillment.
  // Status that didn't change at all does NOT publish — re-runs are
  // a no-op for the bus.
  const isTerminal = isTerminalMissionStatus(nextStatus);
  const flippedToTerminal = isTerminal && previousStatus !== nextStatus;

  return { contract: updated, previousStatus, flippedToTerminal };
}
