import type { ICampaign, IContract, IMission } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { RefitDesignPart } from '@/types/campaign/Refit';
import type {
  IDestroyedComponent,
  IUnitCombatState,
  IUnitMaxState,
} from '@/types/campaign/UnitCombatState';
import type { IUnitCombatDelta } from '@/types/combat/CombatOutcome';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';
import type { CarriedCriticalHit } from '@/types/gameplay/CampaignCondition';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { readDeltaExitReason } from '@/lib/battle-session/outcome/deltaExitReason';
import { CampaignPilotStatus } from '@/types/campaign/CampaignInterfaces.types';
import {
  hasContractLifecycleRule,
  isContractInert,
} from '@/types/campaign/ContractLifecycleRules';
import { isTerminalMissionStatus, MissionStatus } from '@/types/campaign/enums';
import { isContract } from '@/types/campaign/Mission';
import { createInitialCombatState } from '@/types/campaign/UnitCombatState';
import {
  CombatEndReason,
  PilotFinalStatus,
  UnitFinalStatus,
} from '@/types/combat/CombatOutcome';
import { battleResultForSide } from '@/types/gameplay/BattleResult';
import { MOTIVE_SYSTEM } from '@/types/gameplay/CampaignCondition';
import {
  getFrontCombatLocation,
  isRearCombatLocation,
  structureForConstruction,
} from '@/types/gameplay/CombatLocationHelpers';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { logger } from '@/utils/logger';

import { settleBattle } from '../contracts/contractBattles';
import { recordContractResult } from '../contracts/contractCompletion';
import { fatigueAfterBattle, fatigueOptions } from '../fatigue/fatigue';
import { medicalBattleDamage } from '../medical/battleDamage';
import {
  battleInjuries,
  DAYS_PER_WOUND,
  healInjuries,
} from '../medical/healing';
import { transitionMissionStatus } from '../missionStatusMachine';
import { awardKillXP, awardScenarioXP } from '../progression/xpAwards';
import { damagedPartsAfterRefit } from '../refit/refitDamagedParts';
import { recoverWreck } from '../repair/beyondRepair';
import { createDailyRandom } from '../utils/campaignRng';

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
  readonly matchId: string;
  readonly pilotId: string;
  readonly delta: IUnitCombatDelta;
  readonly outcomeWonByPlayer: boolean;
  readonly entry: ICampaignRosterEntry | null;
  readonly pilot: IPilot | null;
  readonly killCount?: number;
}): { patch: Partial<ICampaignRosterEntry>; xpAwarded: number } | null {
  const {
    campaign,
    matchId,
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

  // 4. Under Standard Medical each new wound is an injury and takes a week of
  // rest. Under the others the hits and the old injuries make the injuries,
  // and the rest is the longest one's.
  const isWounded =
    delta.pilotState.finalStatus === PilotFinalStatus.Wounded ||
    delta.pilotState.finalStatus === PilotFinalStatus.Unconscious;

  const { useFatigue, fatigueRate } = fatigueOptions(campaign);
  // Whoever comes back from the fight; the dead and the missing do not.
  const fought =
    isWounded || delta.pilotState.finalStatus === PilotFinalStatus.Active;
  const gained = isWounded ? Math.max(0, newWounds - entry.wounds) : 0;
  const medical =
    fought && (gained > 0 || entry.injuries?.length)
      ? medicalBattleDamage(
          campaign,
          entry,
          matchId,
          gained,
          pilot?.abilities?.map(({ abilityId }) => abilityId) ?? [],
        )
      : undefined;

  const patch: Partial<ICampaignRosterEntry> = {
    ...(useFatigue && {
      fatigue: fatigueAfterBattle(
        entry,
        fatigueRate,
        Math.max(0, newWounds - entry.wounds),
        newStatus === CampaignPilotStatus.KIA,
      ),
    }),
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
      ? Math.max(
          entry.recoveryTime + (newWounds - entry.wounds) * DAYS_PER_WOUND,
          // Wounds from before injuries were kept have only the count.
          entry.injuries?.length ? 0 : newWounds * DAYS_PER_WOUND,
        )
      : entry.recoveryTime,
    ...(!medical && isWounded && newWounds > entry.wounds
      ? {
          injuries: [
            ...(entry.injuries ?? []),
            ...battleInjuries({
              matchId,
              pilotId,
              wounds: newWounds - entry.wounds,
              date: campaign.currentDate,
              random: createDailyRandom(
                campaign,
                campaign.currentDate,
                `injury:${matchId}:${pilotId}`,
              ),
            }),
          ],
        }
      : {}),
  };

  if (!medical) return { patch, xpAwarded: xpDelta };
  const { injuries, killed } = medical;
  // Fewer injuries than hits can come of them, and no wound is left without
  // one unless it was already.
  const wounds =
    entry.wounds > (entry.injuries?.length ?? 0)
      ? newWounds
      : Math.min(newWounds, injuries.length);
  const { recoveryTime } = healInjuries(
    { injuries, recoveryTime: entry.recoveryTime, wounds },
    0,
    true,
  );
  // An old injury can open again, or bring a new one, without a new wound.
  const status =
    newStatus === CampaignPilotStatus.Active &&
    injuries.some(({ permanent }) => !permanent)
      ? CampaignPilotStatus.Wounded
      : newStatus;
  return {
    patch: {
      ...patch,
      injuries,
      wounds,
      recoveryTime,
      status: killed ? CampaignPilotStatus.KIA : status,
    },
    xpAwarded: xpDelta,
  };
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
 * Systems a unit has one of, wherever they are hit. A vehicle's crew
 * positions count as well.
 */
const WHOLE_UNIT_PARTS: ReadonlySet<string> = new Set([
  'avionics',
  'cockpit',
  'commander',
  'controlSurfaces',
  'copilot',
  'driver',
  'engine',
  'fcs',
  'gyro',
  'life_support',
  MOTIVE_SYSTEM,
  'sensor',
]);

/** Hits with the same key damage the same part, so one repair covers them. */
function damagedPart(hit: CarriedCriticalHit): string {
  if (hit.weaponId) return `weapon ${hit.weaponId}`;
  if (WHOLE_UNIT_PARTS.has(hit.componentType)) return hit.componentType;
  return `${hit.location} ${hit.slotIndex} ${hit.componentName}`;
}

/** The recorded parts plus this battle's hits, one entry for each part. */
function withNewHits(
  components: readonly IDestroyedComponent[],
  hits: readonly CarriedCriticalHit[],
  matchId: string,
): IDestroyedComponent[] {
  const next = [...components];
  for (const hit of hits) {
    const part = damagedPart(hit);
    const index = next.findIndex(
      ({ hits: taken }) => taken?.[0] && damagedPart(taken[0]) === part,
    );
    const held = next[index];
    if (!held)
      next.push({
        location: hit.location,
        slot: hit.slotIndex,
        componentType: hit.componentType,
        name: hit.componentName,
        destroyedAt: matchId,
        hits: [hit],
      });
    else next[index] = { ...held, hits: [...(held.hits ?? []), hit] };
  }
  return next;
}

/**
 * What is left once this battle's loss comes off the record. The loss is what
 * the unit started the battle with less what it ended with, so damage the
 * battle never knew about, or a repair made while it ran, is kept. A place
 * with no recorded start or no record takes the value the battle ended with.
 */
function lessBattleLoss(
  recorded: Readonly<Record<string, number>>,
  started: Readonly<Record<string, number>> | undefined,
  ended: Readonly<Record<string, number>>,
): Record<string, number> {
  const next = { ...recorded };
  for (const [place, end] of Object.entries(ended)) {
    const start = started?.[place];
    const now = recorded[place];
    next[place] = Math.max(
      0,
      start === undefined || now === undefined || !Number.isFinite(now)
        ? end
        : now - Math.max(0, start - end),
    );
  }
  return next;
}

/**
 * Merge a single delta into the persisted combat state for the unit: the one
 * owner of "battle result to campaign record", the counterpart of
 * `battleCondition`. Always returns a fresh state object and never mutates
 * its inputs.
 *
 * A battle recorded before openings carried a condition started every unit
 * whole, so its loss is measured from `maxState`.
 *
 * `lostOnField` marks a unit left behind as a wreck the player does not
 * recover (see `isLostOnField`); it is no longer combat ready. A player unit
 * destroyed but recovered may be repaired (`recoverWreck`).
 * `onSkippedLocation` hears about every armor/structure value that was not
 * a finite number and so was not written.
 * `refits` are the designs of the refits since the battle was launched
 * (`refitsToCarryHitsThrough`); the battle hit parts of the design before them.
 */
export function applyUnitDelta(
  existing: IUnitCombatState | undefined,
  delta: IUnitCombatDelta,
  matchId: string,
  nowIso: string,
  lostOnField = false,
  onSkippedLocation?: (skip: ISkippedNonFiniteLocation) => void,
  maxState?: IUnitMaxState,
  refits: readonly (readonly RefitDesignPart[] | undefined)[] = [],
): IUnitCombatState {
  const armorRemaining = finiteLocations(
    delta.armorRemaining,
    'armor',
    onSkippedLocation,
  );
  const structureOf = (values: Readonly<Record<string, number>>) =>
    structureForConstruction(values, maxState?.maxStructurePerLocation);
  const internalsRemaining = structureOf(
    finiteLocations(delta.internalsRemaining, 'structure', onSkippedLocation),
  );
  const base: IUnitCombatState =
    existing ??
    createInitialCombatState({
      unitId: delta.unitId,
      armorPerLocation: armorRemaining,
      structurePerLocation: internalsRemaining,
      ammoPerBin: delta.ammoRemaining,
    });
  const opening = delta.openingCondition;
  // A new record already is this battle's result; nothing comes off it.
  const started = existing && {
    armor: opening?.armor ?? maxState?.maxArmorPerLocation,
    structure: opening?.structure ?? maxState?.maxStructurePerLocation,
    ammo: opening?.ammo ?? maxState?.maxAmmoPerBin,
  };

  const lostBefore = new Set(opening?.destroyedLocations);
  const lostNow = delta.destroyedLocations
    .map((location) =>
      isRearCombatLocation(location)
        ? getFrontCombatLocation(location)
        : location,
    )
    .filter((location) => !lostBefore.has(location));

  // Parts the battle named without placing: older outcomes, and equipment
  // lost with a damage report. The name is their only identity.
  const hits = delta.criticalHits ?? [];
  const placed = new Set([
    ...base.destroyedComponents.map((component) => component.name),
    ...[...(opening?.criticalHits ?? []), ...hits].map(
      (hit) => hit.componentName,
    ),
  ]);
  const namedOnly = delta.destroyedComponents
    .filter((name) => !placed.has(name))
    .map((name) => ({
      location: 'unknown' as const,
      slot: -1,
      componentType: 'unknown' as const,
      name,
      destroyedAt: matchId,
    }));

  const damaged = refits.reduce<readonly IDestroyedComponent[]>(
    (parts, design, index) =>
      damagedPartsAfterRefit(
        parts,
        design,
        index === refits.length - 1 ? base.destroyedComponents : [],
      ),
    [...withNewHits([], hits, matchId), ...namedOnly],
  );
  const ammoMax = refits.length > 0 ? maxState?.maxAmmoPerBin : undefined;
  const ammoRemaining = ammoMax
    ? Object.fromEntries(
        Object.entries(delta.ammoRemaining).filter(([bin]) => bin in ammoMax),
      )
    : delta.ammoRemaining;

  const knockedOut =
    delta.finalStatus === UnitFinalStatus.Destroyed || delta.destroyed;
  const { wreckRecovered } = base;
  const next: IUnitCombatState = {
    unitId: delta.unitId,
    currentArmorPerLocation: lessBattleLoss(
      base.currentArmorPerLocation,
      started?.armor,
      armorRemaining,
    ),
    currentStructurePerLocation: lessBattleLoss(
      structureOf(base.currentStructurePerLocation),
      started?.structure,
      internalsRemaining,
    ),
    destroyedLocations: Array.from(
      new Set<string>([...base.destroyedLocations, ...lostNow]),
    ),
    destroyedComponents: [
      ...withNewHits(
        base.destroyedComponents,
        damaged.flatMap((component) => component.hits ?? []),
        matchId,
      ),
      ...damaged.filter((component) => !component.hits),
    ],
    heatEnd: delta.heatEnd,
    ammoRemaining: lessBattleLoss(
      base.ammoRemaining,
      started?.ammo,
      ammoRemaining,
    ),
    combatReady: base.combatReady && !knockedOut && !lostOnField,
    lastCombatOutcomeId: matchId,
    lastUpdated: nowIso,
    ...(wreckRecovered && !lostOnField && { wreckRecovered }),
    ...(lostOnField && { leftOnField: true }),
  };
  // A unit that already could not fight and is not a recovered wreck stays so.
  return knockedOut &&
    !lostOnField &&
    delta.side === GameSide.Player &&
    (base.combatReady || wreckRecovered)
    ? recoverWreck(next, maxState)
    : next;
}

/**
 * A destroyed player unit, or one whose pilot ejected, is a wreck on the
 * field. MekHQ recovers it only when the player controls the field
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
    (delta.destroyed ||
      delta.finalStatus === UnitFinalStatus.Destroyed ||
      readDeltaExitReason(outcome, delta) === 'ejected')
  );
}

// =============================================================================
// Contract Application
// =============================================================================

/** Contract progression and kill XP both use the recorded player's result. */
export function playerWon(outcome: ICombatOutcome): boolean {
  return battleResultForSide(outcome.report.winner) === 'victory';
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
  /** Stamps the settled contract's `updatedAt`; omitted, the wall clock does. */
  nowIso?: string,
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

  // A staged contract runs to its end date; a battle only counts towards it.
  if (hasContractLifecycleRule(mission, 'stagedCompletion')) {
    const recorded = recordContractResult(
      settleBattle(mission, outcome),
      {
        matchId: outcome.matchId,
        appliedOn: campaign.currentDate.toISOString(),
        result:
          outcome.endReason === CombatEndReason.Aborted
            ? 'unscored'
            : battleResultForSide(outcome.report.winner),
      },
      nowIso,
    );
    missions.set(recorded.id, recorded);
    return { contract: recorded, previousStatus, flippedToTerminal: false };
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

  const moved = transitionMissionStatus(
    mission,
    nextStatus,
    'post-battle',
    nowIso,
  );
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
