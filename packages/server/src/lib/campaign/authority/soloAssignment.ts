/**
 * Seat a deployable pilot in an existing roster unit between operations: a
 * reserve, or the survivor of a destroyed unit, whose trade is the unit's. The replaced pilot stays on the roster without a unit and
 * keeps every campaign and vault record. Battles, injuries and XP are not
 * touched. The roster, record and any journal checkpoint commit together.
 */
import type { ISoloCampaignAccess } from '@/types/campaign/SoloCampaign';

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
  seatPilot,
} from '@/lib/campaign/personnel/pilotSeats';
import { isRosterPilotDeployable } from '@/lib/campaign/personnel/statusRules';
import {
  projectReadinessAuthority,
  selectUnitReadiness,
} from '@/lib/campaign/readiness/selectUnitReadiness';
import { readSoloOperation } from '@/services/campaignPersistence/SoloOperationStore';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { soloAssignmentSchema } from '@/types/campaign/SoloAssignment';

import {
  readSoloSource,
  assertSoloOperationHead,
  soloDatabase,
} from './soloAuthority';
import { soloCrewRoster, soloCrewTrade } from './soloCrewTrade';
import { saveSoloProgress } from './soloProgress';
import { assertSoloWorkspace } from './soloWorkspace';

/** Its message names the person, their trade and the unit's. */
export class SoloSeatRefused extends Error {}

export function assignSoloPilot(
  access: ISoloCampaignAccess,
  input: unknown,
): void {
  const { expected, unitId, pilotId } = soloAssignmentSchema.parse(input);
  const db = soloDatabase();
  db.transaction(() => {
    assertSoloWorkspace(access);
    const source = readSoloSource(db, access);
    const { body, campaignId } = source.record;
    const roster = soloCrewRoster(db, body, soloRoster(body));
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
    if (unit.pilotId === pilotId) {
      if (pilot.assignedUnitId !== unitId)
        throw new Error('Ambiguous campaign roster');
      return;
    }
    assertSoloOperationHead(source.head, expected);
    if (!betweenSoloMissions(body, !!readSoloOperation(db, campaignId)))
      throw new SoloOperationConflict('pending');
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
      throw new Error('Unit is missing from the authoritative roster');
    if (isDestroyed(unitId)) throw new SoloOperationConflict('destroyed');
    const refusal = crewTradeRefusal(
      pilot,
      unit.unitName,
      soloCrewTrade(db, campaignId, body, unit),
    );
    if (refusal) throw new SoloSeatRefused(refusal);
    const career = getPilotRepository().getById(pilotId);
    if (!career) throw new Error('Pilot vault record is missing');
    if (hasForeignCareer(career, campaignId))
      throw new Error('Pilot belongs to another campaign');
    saveSoloProgress(db, access, source, {
      ...body,
      updatedAt: new Date().toISOString(),
      rosterProjection: {
        ...roster,
        ...seatPilot(roster, unitId, pilotId),
      },
    });
  }).immediate();
}
