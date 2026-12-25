/**
 * What became of the people in a vehicle that was lost. The battle only knows
 * that the hull or the crew is gone; each person aboard then rolls 2d6 to come
 * out wounded instead of dead, the driver like everybody else (MekHQ e7adc2c
 * `ResolveScenarioTracker.java:995-1062`, the enemy's crew at `:1660-1712`).
 * A roll is the match's and the person's own, so it repeats.
 *
 * In a small craft with several people aboard, the crew's hits say how many of
 * them are hit and dice say who; each of those rolls likewise
 * (`processLargeCraft`, :1326-1415).
 */

import type { BattleUnitManifestEntry } from '@/types/campaign/BattleUnitManifest';
import type { ICampaign } from '@/types/campaign/Campaign';
import type {
  ICombatOutcome,
  IUnitCombatDelta,
} from '@/types/combat/CombatOutcome';

import { MAX_WOUNDS } from '@/constants/PilotConstants';
import { MedicalSystem } from '@/lib/campaign/medical/medicalTypes';
import { isVessel } from '@/lib/campaign/personnel/knownSeats';
import { rollWreckHits } from '@/lib/campaign/personnel/vehicleCrew';
import { createKeyedRandom } from '@/lib/campaign/utils/campaignRng';
import { PilotFinalStatus } from '@/types/combat/CombatOutcome';

import { planOutcomeUnitWrites } from '../battleUnitManifest';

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

/** The people of a small craft its launch recorded, when there were several. */
function vesselPeople(
  campaign: ICampaign,
  delta: IUnitCombatDelta,
  launched: BattleUnitManifestEntry | undefined,
): readonly string[] | undefined {
  return launched &&
    'rosterUnitId' in launched &&
    launched.crewIds?.length &&
    isVessel(campaign.unitMaxStates?.[launched.rosterUnitId])
    ? [delta.pilotRef ?? delta.unitId, ...launched.crewIds]
    : undefined;
}

/**
 * How each person aboard a small craft came out, by id; undefined for every
 * other unit and for a pilot alone, who takes the battle's hits. Its loss counts
 * as six hits, and hits the pilot came in with do not count, also not then
 * (:1360-1373).
 *
 * MekHQ takes the casualties from the full crew and lets some fall on unnamed
 * people. Here an empty seat has nobody in it, so they come from those aboard.
 */
export function vesselCrewStates(
  campaign: ICampaign,
  matchId: string,
  delta: IUnitCombatDelta,
  launched: BattleUnitManifestEntry | undefined,
): ReadonlyMap<string, PersonState> | undefined {
  const people = vesselPeople(campaign, delta, launched);
  if (!people) return undefined;
  const { wounds } = delta.crewState ?? delta.pilotState;
  const before = delta.openingCondition?.pilotWounds ?? 0;
  const hits = Math.max(0, (isLost(delta) ? MAX_WOUNDS : wounds) - before);
  const casualties = Math.ceil((people.length * hits) / MAX_WOUNDS);
  const drawn = people
    .map((id) => ({
      id,
      draw: createKeyedRandom(campaign, `vessel-crew:${matchId}:${id}`)(),
    }))
    .sort((a, b) => a.draw - b.draw);
  return new Map(
    drawn.map(({ id }, index) => [
      id,
      stateAfter(index < casualties ? rollHits(campaign, matchId, id) : 0),
    ]),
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
 * The outcome with the roll of each vehicle's driver, and of a small craft's
 * pilot who had others aboard, in it. What the battle
 * said stays in `crewState`, which the rest of the crew read, so a driver who
 * has rolled, or whose hits a game master set, does not roll again. Results
 * from before battles recorded `isVehicle` are left as they were.
 */
export function withDriversRolled(
  campaign: ICampaign,
  outcome: ICombatOutcome,
): ICombatOutcome {
  const { appliedManifest } = planOutcomeUnitWrites(campaign, outcome);
  const { matchId } = outcome;
  const unitDeltas = outcome.unitDeltas.map((delta) => {
    if (delta.crewState) return delta;
    const pilotId = delta.pilotRef ?? delta.unitId;
    const hits =
      delta.isVehicle && isDriverHurt(delta)
        ? rollHits(campaign, matchId, pilotId)
        : vesselCrewStates(
            campaign,
            matchId,
            delta,
            appliedManifest[delta.unitId],
          )?.get(pilotId)?.wounds;
    if (hits === undefined) return delta;
    return {
      ...delta,
      crewState: delta.pilotState,
      pilotState: stateAfter(hits, delta.openingCondition?.pilotWounds),
    };
  });
  return unitDeltas.some((delta, i) => delta !== outcome.unitDeltas[i])
    ? { ...outcome, unitDeltas }
    : outcome;
}
