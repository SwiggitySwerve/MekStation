/** Fills the slots of a force for the public force routes. */
import type { ForceService } from '@/services/forces/ForceService';
import type { ICreateForceRequest, IForce } from '@/types/force';

import { getEncounterRepository } from '@/services/encounter/EncounterRepository';
import { prepareGeneratedOpponent } from '@/services/encounter/generatedOpponentRequest';
import { noteProvisional } from '@/services/encounter/provisionalRecords';
import { getForceRepository } from '@/services/forces/ForceRepository';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { ForcePosition, getForceTypeName } from '@/types/force';
import { itemAt } from '@/utils/indexed';

import {
  assignmentsHoldSoloLink,
  forceHoldsSoloLink,
  linksSoloWorkspace,
  SOLO_WORKSPACE_REFUSAL,
} from './legacySoloWorkspaceGuard';
import { provisionalAttempt } from './provisionalAttempt';
import { refuseFailure, RequestRefusal } from './routeHelpers';

export interface AssignmentRequest {
  pilotId?: string;
  unitId?: string;
  /** Campaign roster link for `unitId` (T1); ignored without `unitId`. */
  rosterUnitId?: string;
  campaignId?: string;
  position?: ForcePosition;
}

/**
 * Older force requests may carry a roster link without its campaign.
 */
function rosterUnitIdArg(
  body: AssignmentRequest,
): [] | [string] | [string, string] {
  if (typeof body.rosterUnitId !== 'string' || !body.rosterUnitId) return [];
  return body.campaignId
    ? [body.rosterUnitId, body.campaignId]
    : [body.rosterUnitId];
}

/** Changes one slot as a request asks; throws a `RequestRefusal`. */
export function saveAssignment(
  forceService: ForceService,
  assignmentId: string,
  body: AssignmentRequest,
): void {
  if (
    body.campaignId !== undefined &&
    (typeof body.campaignId !== 'string' ||
      !body.campaignId.trim() ||
      typeof body.rosterUnitId !== 'string' ||
      !body.rosterUnitId.trim())
  ) {
    throw new RequestRefusal(400, {
      error:
        'A campaign assignment requires both campaign and roster unit IDs.',
    });
  }
  // An enrolled workspace's roster links belong to its solo route.
  const db = getSQLiteService().getDatabase();
  if (
    linksSoloWorkspace(db, body.campaignId) ||
    assignmentsHoldSoloLink(db, [assignmentId])
  ) {
    throw new RequestRefusal(403, { error: SOLO_WORKSPACE_REFUSAL });
  }
  // A new lead also changes the old one, which may be any slot of the force.
  if (body.position === ForcePosition.Lead) {
    const force = getForceRepository().getForceByAssignmentId(assignmentId);
    if (force && forceHoldsSoloLink(db, force.id)) {
      throw new RequestRefusal(403, { error: SOLO_WORKSPACE_REFUSAL });
    }
  }

  const { pilotId, unitId, position } = body;
  if (pilotId !== undefined && unitId !== undefined)
    return refuseFailure(
      forceService.assignPilotAndUnit(
        assignmentId,
        pilotId,
        unitId,
        ...rosterUnitIdArg(body),
      ),
      'Failed to assign pilot and unit',
    );
  if (pilotId !== undefined)
    return refuseFailure(
      forceService.assignPilot(assignmentId, pilotId),
      'Failed to assign pilot',
    );
  if (unitId !== undefined)
    return refuseFailure(
      forceService.assignUnit(assignmentId, unitId, ...rosterUnitIdArg(body)),
      'Failed to assign unit',
    );
  if (position !== undefined)
    return refuseFailure(
      forceService.setAssignmentPosition(assignmentId, position),
      'Failed to set position',
    );
  throw new RequestRefusal(400, {
    error: 'No update provided. Expected pilotId, unitId, or position',
  });
}

/**
 * Creates a force with these units in its slots, in order, and gives it back
 * as stored. Throws and stores nothing when any of it is refused or fails.
 *
 * A browser sends a request again by itself when its connection breaks. A page
 * makes a new random id for each request, so a stored one means such a repeat:
 * it gets the stored force and writes nothing.
 */
export function createForceWithUnits(
  forceService: ForceService,
  request: ICreateForceRequest & {
    readonly attemptId?: unknown;
    readonly generatedFor?: unknown;
  },
  units: readonly AssignmentRequest[],
): IForce {
  // Outside the transaction: a rollback must not take back the tables the
  // repository notes as made.
  getForceRepository().initialize();
  // The provisional force's mark follows it into any encounter that fights.
  if (request.provisional === true && request.attemptId !== undefined)
    getEncounterRepository().initialize();
  const stored = (id: string | undefined): IForce => {
    const force = id && forceService.getForce(id);
    if (!force) throw new Error('Failed to create force');
    return force;
  };
  return getSQLiteService()
    .getDatabase()
    .transaction(() => {
      const repeated = request.id && forceService.getForce(request.id);
      if (repeated) return repeated;
      const created = forceService.createForce(request);
      refuseFailure(created, 'Failed to create force');
      const { assignments } = stored(created.id);
      if (units.length > assignments.length)
        throw new RequestRefusal(400, {
          error: `Created ${getForceTypeName(request.forceType)} force provided ${assignments.length} assignment slots, but ${units.length} units were selected; refusing to drop units.`,
        });
      units.forEach((unit, index) =>
        saveAssignment(forceService, itemAt(assignments, index).id, unit),
      );
      const force = stored(created.id);
      if (request.provisional === true) {
        const attemptId = provisionalAttempt(request.attemptId);
        noteProvisional('force', [force.id], attemptId);
        const { generatedFor } = request;
        if (generatedFor !== undefined) {
          if (
            !attemptId ||
            typeof generatedFor !== 'string' ||
            !generatedFor.trim()
          )
            throw new RequestRefusal(400, {
              error: 'Invalid generated opponent target',
            });
          if (
            !prepareGeneratedOpponent(
              getSQLiteService().getDatabase(),
              attemptId,
              generatedFor,
              force.id,
            )
          )
            throw new RequestRefusal(400, { error: 'Encounter not found' });
        }
      }
      return force;
    })
    .immediate();
}
