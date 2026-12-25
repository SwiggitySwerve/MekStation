/**
 * What became of the people in a vehicle that was lost. The battle only knows
 * that the hull or the crew is gone; each person aboard then rolls 2d6 to come
 * out wounded instead of dead, the driver like everybody else (MekHQ e7adc2c
 * `ResolveScenarioTracker.java:995-1062`, the enemy's crew at `:1660-1712`).
 * A roll is the match's and the person's own, so it repeats.
 */

import type { ICampaign } from '@/types/campaign/Campaign';
import type {
  ICombatOutcome,
  IUnitCombatDelta,
} from '@/types/combat/CombatOutcome';

import { MAX_WOUNDS } from '@/constants/PilotConstants';
import { MedicalSystem } from '@/lib/campaign/medical/medicalTypes';
import { rollWreckHits } from '@/lib/campaign/personnel/vehicleCrew';
import { createKeyedRandom } from '@/lib/campaign/utils/campaignRng';
import { PilotFinalStatus } from '@/types/combat/CombatOutcome';

type PersonState = IUnitCombatDelta['pilotState'];

/** A person after new hits; six with the old wounds kill (`:2615-2618`). */
function stateAfter(hits: number, before = 0): PersonState {
  const wounds = Math.min(MAX_WOUNDS, before + hits);
  const killed = wounds >= MAX_WOUNDS;
  return {
    conscious: !killed,
    wounds,
    killed,
    finalStatus: killed
      ? PilotFinalStatus.KIA
      : hits > 0
        ? PilotFinalStatus.Wounded
        : PilotFinalStatus.Active,
  };
}

function rollHits(
  campaign: ICampaign,
  matchId: string,
  personId: string,
): number {
  return rollWreckHits(
    createKeyedRandom(campaign, `wreck-crew:${matchId}:${personId}`),
    // Alternate counts as advanced here (`CampaignOptions.java:316`).
    campaign.options.medicalSystem === MedicalSystem.ADVANCED ||
      campaign.options.medicalSystem === MedicalSystem.ALTERNATE,
  );
}

const isLost = (delta: IUnitCombatDelta): boolean =>
  delta.destroyed || (delta.crewState ?? delta.pilotState).killed;

/** How a member of a vehicle's crew other than its driver came out. */
export function crewMemberState(
  campaign: ICampaign,
  matchId: string,
  pilotId: string,
  delta: IUnitCombatDelta,
): PersonState {
  return stateAfter(isLost(delta) ? rollHits(campaign, matchId, pilotId) : 0);
}

/** The driver also rolls when only the driver was hit (`:1010-1016`). */
const isDriverHurt = (delta: IUnitCombatDelta): boolean =>
  isLost(delta) ||
  (delta.criticalHits ?? []).some(
    ({ effect }) => effect === 'driver_hit' || effect === 'pilot_hit',
  );

/**
 * The outcome with the roll of each vehicle's driver in it. What the battle
 * said stays in `crewState`, which the rest of the crew read, so a driver who
 * has rolled, or whose hits a game master set, does not roll again. Results
 * from before battles recorded `isVehicle` are left as they were.
 */
export function withDriversRolled(
  campaign: ICampaign,
  outcome: ICombatOutcome,
): ICombatOutcome {
  const unitDeltas = outcome.unitDeltas.map((delta) =>
    delta.isVehicle && !delta.crewState && isDriverHurt(delta)
      ? {
          ...delta,
          crewState: delta.pilotState,
          pilotState: stateAfter(
            rollHits(campaign, outcome.matchId, delta.pilotRef ?? delta.unitId),
            delta.openingCondition?.pilotWounds,
          ),
        }
      : delta,
  );
  return unitDeltas.some((delta, i) => delta !== outcome.unitDeltas[i])
    ? { ...outcome, unitDeltas }
    : outcome;
}
