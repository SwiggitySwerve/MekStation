/**
 * Who sits where, changed between operations: a reserve, or the survivor of a
 * destroyed unit, takes a seat of a roster unit that asks for their trade. A
 * vehicle with a serving driver and a free seat takes them as crew; any other
 * unit changes its pilot. One of a unit's crew can also be taken out, and
 * the crew can swap seats.
 * Whoever leaves a seat stays on the roster and keeps every campaign and vault
 * record. Battles, injuries and XP are not touched. The roster, record and any
 * journal checkpoint commit together.
 */
import type { SerializedCampaignRosterState } from '@/types/campaign/SerializedCampaign';
import type {
  ISoloCampaignAccess,
  SoloHead,
} from '@/types/campaign/SoloCampaign';

import { SoloOperationConflict } from '@/lib/campaign/authority/soloOperationConflict';
import {
  betweenSoloMissions,
  hasForeignCareer,
  soloRoster,
} from '@/lib/campaign/authority/soloRoster';
import { crewTradeRefusal } from '@/lib/campaign/personnel/crewTrade';
import {
  canTakeSeat,
  crewOf,
  isCrewOf,
  joinCrew,
  reseatCrew,
  seatPilot,
  unseatPilot,
} from '@/lib/campaign/personnel/pilotSeats';
import { isRosterPilotDeployable } from '@/lib/campaign/personnel/statusRules';
import { seatFor, seatTrade } from '@/lib/campaign/personnel/vehicleCrew';
import {
  projectReadinessAuthority,
  selectUnitReadiness,
} from '@/lib/campaign/readiness/selectUnitReadiness';
import { readSoloOperation } from '@/services/campaignPersistence/SoloOperationStore';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import {
  soloAssignmentSchema,
  soloReseatingSchema,
  soloUnassignmentSchema,
} from '@/types/campaign/SoloAssignment';

import {
  readSoloSource,
  assertSoloOperationHead,
  soloDatabase,
} from './soloAuthority';
import { soloCrewRoster, soloSeats } from './soloCrewTrade';
import { saveSoloProgress } from './soloProgress';
import { assertSoloWorkspace } from './soloWorkspace';

/** Its message names the person, their trade and the unit's. */
export class SoloSeatRefused extends Error {}

type SoloSeats = Pick<SerializedCampaignRosterState, 'units' | 'pilots'>;

interface ISeatingFacts {
  readonly db: ReturnType<typeof soloDatabase>;
  readonly source: ReturnType<typeof readSoloSource>;
  readonly roster: SerializedCampaignRosterState;
  /** Throws unless the desk is current and no operation is open. */
  assertOpen(): void;
}

/** Saves the seats that `change` returns; nothing when it returns undefined. */
function changeSoloSeats(
  access: ISoloCampaignAccess,
  expected: SoloHead,
  change: (facts: ISeatingFacts) => SoloSeats | undefined,
): void {
  const db = soloDatabase();
  db.transaction(() => {
    assertSoloWorkspace(access);
    const source = readSoloSource(db, access);
    const { body, campaignId } = source.record;
    const roster = soloCrewRoster(db, body, soloRoster(body));
    const seats = change({
      db,
      source,
      roster,
      assertOpen() {
        assertSoloOperationHead(source.head, expected);
        if (!betweenSoloMissions(body, !!readSoloOperation(db, campaignId)))
          throw new SoloOperationConflict('pending');
      },
    });
    if (!seats) return;
    saveSoloProgress(db, access, source, {
      ...body,
      updatedAt: new Date().toISOString(),
      rosterProjection: { ...roster, ...seats },
    });
  }).immediate();
}

export function assignSoloPilot(
  access: ISoloCampaignAccess,
  input: unknown,
): void {
  const { expected, unitId, pilotId } = soloAssignmentSchema.parse(input);
  changeSoloSeats(access, expected, ({ db, source, roster, assertOpen }) => {
    const { body, campaignId } = source.record;
    const { units, pilots } = roster;
    const unit = units.find((u) => u.unitId === unitId);
    const pilot = pilots.find((p) => p.pilotId === pilotId);
    if (!unit || !pilot)
      throw new Error('Unit or pilot is not on this campaign roster');
    const prior =
      unit.pilotId === undefined
        ? undefined
        : pilots.find((p) => p.pilotId === unit.pilotId);
    const seats = units.filter((u) => crewOf(u).includes(pilotId));
    if (
      (unit.pilotId !== undefined && prior?.assignedUnitId !== unitId) ||
      seats.length > 1
    )
      throw new Error('Ambiguous campaign roster');
    // Already seated: a retry after a lost reply. Nothing to write.
    if (crewOf(unit).includes(pilotId)) {
      if (pilot.assignedUnitId !== unitId)
        throw new Error('Ambiguous campaign roster');
      return undefined;
    }
    assertOpen();
    const authority = projectReadinessAuthority(
      source.journalState ? { kind: 'journal' } : { kind: 'snapshot' },
      source.journalState?.rosterUnits,
    );
    const isDestroyed = (id: string) =>
      units.some(
        (entry) =>
          entry.unitId === id &&
          selectUnitReadiness({ unit: entry, campaign: body, authority })
            .readiness === 'Destroyed',
      );
    if (!canTakeSeat(roster, pilotId, isDestroyed))
      throw new SoloOperationConflict('reserve');
    if (!isRosterPilotDeployable(pilot))
      throw new Error(`${pilot.pilotName} cannot deploy`);
    if (source.journalState && !source.journalState.rosterUnits[unitId])
      throw new Error("This unit is no longer in the campaign's roster");
    if (isDestroyed(unitId)) throw new SoloOperationConflict('destroyed');
    const limits = soloSeats(db, campaignId, body, unit);
    const refusal = crewTradeRefusal(
      pilot,
      unit.unitName,
      seatTrade(unit, limits, pilots),
    );
    if (refusal) throw new SoloSeatRefused(refusal);
    const seat = seatFor(unit, prior, limits);
    if (seat === 'full')
      throw new SoloSeatRefused(`${unit.unitName} has no free seat.`);
    const career = getPilotRepository().getById(pilotId);
    if (!career) throw new Error('Pilot vault record is missing');
    if (hasForeignCareer(career, campaignId))
      throw new Error('Pilot belongs to another campaign');
    return (seat === 'join' ? joinCrew : seatPilot)(roster, unitId, pilotId);
  });
}

/** Takes someone out of a vehicle that others stay aboard of. */
export function unassignSoloPilot(
  access: ISoloCampaignAccess,
  input: unknown,
): void {
  const { expected, pilotId } = soloUnassignmentSchema.parse(input);
  changeSoloSeats(access, expected, ({ roster, assertOpen }) => {
    const pilot = roster.pilots.find((p) => p.pilotId === pilotId);
    if (!pilot) throw new Error('Pilot is not on this campaign roster');
    const [unit, ...others] = roster.units.filter((u) =>
      crewOf(u).includes(pilotId),
    );
    if (others.length > 0 || pilot.assignedUnitId !== unit?.unitId)
      throw new Error('Ambiguous campaign roster');
    // Out already: a retry after a lost reply. Nothing to write.
    if (!unit) return undefined;
    assertOpen();
    if (crewOf(unit).length === 1)
      throw new SoloSeatRefused(
        `${unit.unitName} needs someone aboard. Assign another person instead.`,
      );
    return unseatPilot(roster, pilotId);
  });
}

/** Gives the people aboard a unit other seats, the first of them driving. */
export function reseatSoloCrew(
  access: ISoloCampaignAccess,
  input: unknown,
): void {
  const { expected, unitId, crew } = soloReseatingSchema.parse(input);
  changeSoloSeats(access, expected, ({ roster, assertOpen }) => {
    const unit = roster.units.find((u) => u.unitId === unitId);
    if (!unit) throw new Error('Unit is not on this campaign roster');
    // Seated so already: a retry after a lost reply. Nothing to write.
    if (crewOf(unit).join() === crew.join()) return undefined;
    assertOpen();
    if (!isCrewOf(unit, crew))
      throw new SoloSeatRefused(
        `Only the crew of ${unit.unitName} can swap its seats.`,
      );
    return {
      units: reseatCrew(roster.units, unitId, crew),
      pilots: roster.pilots,
    };
  });
}
