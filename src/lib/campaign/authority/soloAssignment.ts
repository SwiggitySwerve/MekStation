/**
 * Seat a deployable reserve pilot in an existing roster unit between
 * operations. The replaced pilot stays on the roster without a unit and
 * keeps every campaign and vault record. Battles, injuries and XP are not
 * touched. The roster, record and any journal checkpoint commit together.
 * @spec openspec/specs/campaign-combat-loop/spec.md
 * @spec openspec/specs/campaign-authority/spec.md
 */
import type { SerializedCampaignRosterEntry } from '@/types/campaign/SerializedCampaign';
import type { ISoloCampaignAccess } from '@/types/campaign/SoloCampaign';

import { readSoloOperation } from '@/services/campaignPersistence/SoloOperationStore';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { soloAssignmentSchema } from '@/types/campaign/SoloAssignment';

import { isRosterPilotDeployable } from '../personnel/statusRules';
import {
  readSoloSource,
  assertSoloOperationHead,
  soloDatabase,
} from './soloAuthority';
import { SoloOperationConflict } from './soloOperationConflict';
import { saveSoloProgress } from './soloProgress';
import { assertSoloWorkspace } from './soloWorkspace';

/** Assignment is the unit's pilotId mirrored by the entry's assignedUnitId;
 * unitRef caches the assigned design and leaves with the unit. */
function unseated(
  pilot: SerializedCampaignRosterEntry,
): SerializedCampaignRosterEntry {
  const { assignedUnitId: _unit, unitRef: _design, ...rest } = pilot;
  return rest;
}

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
    const roster = body.rosterProjection;
    if (!roster || roster.campaignId !== campaignId)
      throw new Error('Missing campaign roster');
    const { units, pilots } = roster;
    if (
      new Set(units.map((u) => u.unitId)).size !== units.length ||
      new Set(pilots.map((p) => p.pilotId)).size !== pilots.length
    )
      throw new Error('Ambiguous campaign roster');
    const unit = units.find((u) => u.unitId === unitId);
    const pilot = pilots.find((p) => p.pilotId === pilotId);
    if (!unit || !pilot)
      throw new Error('Unit or pilot is not on this campaign roster');
    const prior =
      unit.pilotId === undefined
        ? undefined
        : pilots.find((p) => p.pilotId === unit.pilotId);
    const seats = units.filter((u) => u.pilotId === pilotId);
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
    if (
      readSoloOperation(db, campaignId) ||
      roster.activeMissionId !== null ||
      roster.missions.some((m) => m.result === 'pending')
    )
      throw new SoloOperationConflict('pending');
    if (seats.length > 0 || pilot.assignedUnitId !== undefined)
      throw new SoloOperationConflict('reserve');
    if (!isRosterPilotDeployable(pilot))
      throw new Error(`${pilot.pilotName} cannot deploy`);
    if (source.journalState && !source.journalState.rosterUnits[unitId])
      throw new Error('Unit is missing from the authoritative roster');
    const career = getPilotRepository().getById(pilotId);
    if (!career) throw new Error('Pilot vault record is missing');
    if (career.battleRecords?.some((row) => row.campaignId !== campaignId))
      throw new Error('Pilot belongs to another campaign');
    saveSoloProgress(db, access, source, {
      ...body,
      updatedAt: new Date().toISOString(),
      rosterProjection: {
        ...roster,
        units: units.map((u) => (u.unitId === unitId ? { ...u, pilotId } : u)),
        pilots: pilots.map((p) =>
          p.pilotId === pilotId
            ? { ...unseated(p), assignedUnitId: unitId }
            : p === prior
              ? unseated(p)
              : p,
        ),
      },
    });
  }).immediate();
}
