/**
 * How each person aboard a unit came out of a battle. The settlement writes
 * these results and the review page shows them, so both read them here.
 */
import type { BattleUnitManifestEntry } from '@/types/campaign/BattleUnitManifest';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type {
  ICombatOutcome,
  IUnitCombatDelta,
} from '@/types/combat/CombatOutcome';

import { mechCrewOf, vesselCrewOf } from '@/lib/campaign/personnel/knownSeats';
import {
  fightingCrew,
  seatName,
  seatState,
} from '@/lib/campaign/personnel/vehicleCrew';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { PilotFinalStatus } from '@/types/combat/CombatOutcome';

import { planOutcomeUnitWrites } from '../battleUnitManifest';
import { crewMemberState, vesselCrewStates } from './vehicleCrewFate';

type PersonState = IUnitCombatDelta['pilotState'];

/**
 * The state with only the hits this battle added: those the pilot brought in
 * are already on the roster, and the rest of the crew came in unhurt.
 */
function withNewHits(delta: IUnitCombatDelta, state: PersonState): PersonState {
  const initial = delta.openingCondition?.pilotWounds;
  if (initial === undefined) return state;
  return {
    ...state,
    wounds: state.wounds - initial,
    finalStatus:
      state.wounds === initial && state.finalStatus === PilotFinalStatus.Wounded
        ? PilotFinalStatus.Active
        : state.finalStatus,
  };
}

/** The pilot or driver, with the hits this battle added. */
export const pilotResult = (delta: IUnitCombatDelta): PersonState =>
  seatState(withNewHits(delta, delta.pilotState), 0);

/** Whoever the battle tracked is credited through their own delta only. */
export const trackedPeople = (outcome: ICombatOutcome): ReadonlySet<string> =>
  new Set(outcome.unitDeltas.map((delta) => delta.pilotRef ?? delta.unitId));

export interface ICrewResult {
  readonly person: ICampaignRosterEntry;
  /** Their place in the crew; the pilot's or driver's is 0. */
  readonly place: number;
  /** With the hits this battle added. */
  readonly state: PersonState;
}

/**
 * Everybody else aboard: who was there at launch, wherever they sit now. A
 * battle without that record counts who is aboard today.
 */
export function crewResults({
  campaign,
  matchId,
  delta,
  rosterUnitId,
  launched,
  tracked,
  roster,
  units,
}: {
  readonly campaign: ICampaign;
  readonly matchId: string;
  readonly delta: IUnitCombatDelta;
  readonly rosterUnitId: string;
  readonly launched: BattleUnitManifestEntry | undefined;
  readonly tracked: ReadonlySet<string>;
  readonly roster: readonly ICampaignRosterEntry[];
  readonly units: readonly IRosterUnitProjection[];
}): ICrewResult[] {
  const aboard =
    launched && 'rosterUnitId' in launched && launched.crewIds
      ? launched.crewIds
      : fightingCrew(
          units.find((unit) => unit.unitId === rosterUnitId),
          roster,
        ).map(({ pilotId }) => pilotId);
  const limits = campaign.unitMaxStates?.[rosterUnitId];
  const isMech =
    limits?.crewRole === CampaignPersonnelRole.PILOT ||
    mechCrewOf(limits) !== undefined;
  const vesselStates = vesselCrewStates(campaign, matchId, delta, launched);
  return aboard.flatMap((id, index) => {
    const person = roster.find(({ pilotId }) => pilotId === id);
    if (!person || tracked.has(id)) return [];
    const place = index + 1;
    const state = isMech
      ? seatState(
          withNewHits(delta, delta.crewState ?? delta.pilotState),
          place,
        )
      : (vesselStates?.get(id) ??
        crewMemberState(campaign, matchId, id, delta));
    return [{ person, place, state }];
  });
}

/** One of a crew besides the pilot, as the review page shows them. */
export interface IReviewedPerson {
  readonly name: string;
  readonly seat: string;
  /** With the hits of this battle; they went into it unhurt. */
  readonly state: PersonState;
  /** Their kills before this battle. */
  readonly careerKills: number;
}

export interface IReviewedCrew {
  readonly rosterUnitId: string;
  /** The roster's name of the unit; absent once it is gone. */
  readonly unitName?: string;
  readonly pilotSeat: string;
  readonly others: readonly IReviewedPerson[];
}

/** The roster's names of the units in this battle, by the unit's id in it. */
export function reviewedUnitNames(
  campaign: ICampaign,
  outcome: ICombatOutcome,
  units: readonly IRosterUnitProjection[],
): Readonly<Record<string, string>> {
  return Object.fromEntries(
    planOutcomeUnitWrites(campaign, outcome).writes.flatMap(
      ({ delta, rosterUnitId }) => {
        const unit = units.find(({ unitId }) => unitId === rosterUnitId);
        return unit?.unitName ? [[delta.unitId, unit.unitName]] : [];
      },
    ),
  );
}

/** The roster's name for each unit's pilot; units without one are left out. */
export function reviewedPilotNames(
  outcome: ICombatOutcome,
  roster: readonly ICampaignRosterEntry[],
): Readonly<Record<string, string>> {
  return Object.fromEntries(
    outcome.unitDeltas.flatMap(({ unitId, pilotRef }) => {
      const pilot = roster.find(
        ({ pilotId }) => pilotId === (pilotRef ?? unitId),
      );
      return pilot ? [[unitId, pilot.pilotName]] : [];
    }),
  );
}

/**
 * The crews of several people in this battle, by the unit's id in it. Once
 * `applied`, the roster already has the battle's kills. A battle from before
 * launches recorded their crews then shows its pilot only, because the wounded
 * no longer count as aboard.
 */
export function reviewedCrews({
  campaign,
  outcome,
  roster,
  units,
  applied,
}: {
  readonly campaign: ICampaign;
  readonly outcome: ICombatOutcome;
  readonly roster: readonly ICampaignRosterEntry[];
  readonly units: readonly IRosterUnitProjection[];
  readonly applied: boolean;
}): Readonly<Record<string, IReviewedCrew>> {
  const { writes, appliedManifest } = planOutcomeUnitWrites(campaign, outcome);
  const tracked = trackedPeople(outcome);
  const unitNames = reviewedUnitNames(campaign, outcome, units);
  const crews: Record<string, IReviewedCrew> = {};
  for (const { delta, rosterUnitId } of writes) {
    const limits = campaign.unitMaxStates?.[rosterUnitId];
    const kills =
      outcome.report.units.find(({ unitId }) => unitId === delta.unitId)
        ?.kills ?? 0;
    const crew = crewResults({
      campaign,
      matchId: outcome.matchId,
      delta,
      rosterUnitId,
      launched: appliedManifest[delta.unitId],
      tracked,
      roster,
      units: applied ? [] : units,
    });
    if (crew.length === 0) continue;
    const pilot = roster.find(({ pilotId }) => pilotId === delta.pilotRef);
    const people = [pilot ?? {}, ...crew.map(({ person }) => person)];
    const others = crew.map(({ person, place, state }, index) => ({
      name: person.pilotName,
      // A 'Mech's seats go by place, a small craft's by who sits there.
      seat: seatName(limits, vesselCrewOf(limits) ? index + 1 : place, people),
      state,
      careerKills: person.campaignKills - (applied ? kills : 0),
    }));
    const unitName = unitNames[delta.unitId];
    crews[delta.unitId] = {
      rosterUnitId,
      ...(unitName && { unitName }),
      pilotSeat: seatName(limits, 0, people),
      others,
    };
  }
  return crews;
}
