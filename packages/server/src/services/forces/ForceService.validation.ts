import type {
  IForce,
  IForceValidation,
  IForceValidationError,
  IForceValidationWarning,
} from '@/types/force';

import {
  ForceType,
  getDefaultSlotCount,
  getForceTypeName,
} from '@/types/force';
import { PilotStatus } from '@/types/pilot';
import { plural } from '@/utils/formatting/plural';

import { getPilotRepository } from '../pilots/PilotRepository';
import { mixesTechBases } from './ForceService.techBase';

export function validatePilotAvailability(status: PilotStatus): {
  available: boolean;
  reason: string;
} {
  switch (status) {
    case PilotStatus.Active:
      return { available: true, reason: '' };
    case PilotStatus.Injured:
      return { available: true, reason: '' };
    case PilotStatus.MIA:
      return {
        available: false,
        reason: 'Pilot is MIA and cannot be assigned',
      };
    case PilotStatus.KIA:
      return {
        available: false,
        reason: 'Pilot is KIA and cannot be assigned',
      };
    case PilotStatus.Retired:
      return {
        available: false,
        reason: 'Pilot is retired and cannot be assigned',
      };
    default:
      return {
        available: false,
        reason: 'Pilot has an unknown status and cannot be assigned.',
      };
  }
}

/**
 * True when one unit outweighs all the others in Battle Value. Our own rule:
 * MegaMek and MekHQ have none. It needs three units, because of two that
 * differ one is always worth more, and every unit's value.
 */
function hasUnevenBattleValue({
  assignedUnits,
  complete,
  highestBV = 0,
  totalBV,
}: IForce['stats']): boolean {
  return (
    complete !== false && assignedUnits >= 3 && highestBV > totalBV - highestBV
  );
}

export function validateForce(force: IForce): IForceValidation {
  const errors: IForceValidationError[] = [];
  const warnings: IForceValidationWarning[] = [];
  const pilotRepo = getPilotRepository();

  const emptySlots = force.assignments.filter(
    (a) => a.pilotId === null && a.unitId === null,
  );
  if (emptySlots.length > 0) {
    warnings.push({
      code: 'EMPTY_SLOTS',
      message: `Force has ${plural(emptySlots.length, 'empty slot')}`,
    });
  }

  const filled = force.assignments.length - emptySlots.length;
  const normalSize = getDefaultSlotCount(force.forceType);
  if (force.forceType !== ForceType.Custom && filled > normalSize) {
    warnings.push({
      code: 'OVER_SIZE',
      message: `Force fills ${filled} slots. The usual size of a ${getForceTypeName(force.forceType)} is ${normalSize}.`,
    });
  }

  if (mixesTechBases(force.assignments)) {
    warnings.push({
      code: 'MIXED_TECH',
      message: 'Force mixes Inner Sphere and Clan technology.',
    });
  }

  if (hasUnevenBattleValue(force.stats)) {
    warnings.push({
      code: 'UNEVEN_BV',
      message:
        'One unit has more Battle Value than the rest of the force together.',
    });
  }

  const pilotsWithoutMechs = force.assignments.filter(
    (a) => a.pilotId !== null && a.unitId === null,
  );
  for (const assignment of pilotsWithoutMechs) {
    warnings.push({
      code: 'PILOT_NO_MECH',
      message: `Slot ${assignment.slot}: Pilot assigned but no mech`,
      slot: assignment.slot,
      assignmentId: assignment.id,
    });
  }

  const mechsWithoutPilots = force.assignments.filter(
    (a) => a.pilotId === null && a.unitId !== null,
  );
  for (const assignment of mechsWithoutPilots) {
    warnings.push({
      code: 'MECH_NO_PILOT',
      message: `Slot ${assignment.slot}: Mech assigned but no pilot`,
      slot: assignment.slot,
      assignmentId: assignment.id,
    });
  }

  const leadAssignment = force.assignments.find(
    (a) => a.position === 'lead' && (a.pilotId !== null || a.unitId !== null),
  );
  if (!leadAssignment) {
    warnings.push({
      code: 'NO_LEAD',
      message: 'Force has no assigned lead',
    });
  }

  const pilotIds = force.assignments
    .filter((a) => a.pilotId !== null)
    .map((a) => a.pilotId as string);
  const seenPilots = new Set<string>();
  const duplicatePilots = new Set<string>();
  for (const pilotId of pilotIds) {
    if (seenPilots.has(pilotId)) {
      duplicatePilots.add(pilotId);
    }
    seenPilots.add(pilotId);
  }
  duplicatePilots.forEach((duplicatePilotId) => {
    const name = pilotRepo.getById(duplicatePilotId)?.name ?? 'A pilot';
    errors.push({
      code: 'DUPLICATE_PILOT',
      message: `${name} is assigned to multiple slots`,
    });
  });

  for (const assignment of force.assignments) {
    if (assignment.pilotId) {
      const pilot = pilotRepo.getById(assignment.pilotId);
      if (pilot) {
        const availability = validatePilotAvailability(pilot.status);
        if (!availability.available) {
          errors.push({
            code: 'UNAVAILABLE_PILOT',
            message: `Slot ${assignment.slot}: ${availability.reason}`,
            slot: assignment.slot,
            assignmentId: assignment.id,
          });
        }
      } else {
        errors.push({
          code: 'MISSING_PILOT',
          message: `Slot ${assignment.slot}: Referenced pilot no longer exists`,
          slot: assignment.slot,
          assignmentId: assignment.id,
        });
      }
    }
  }

  return {
    isValid: errors.length === 0,
    errors,
    warnings,
  };
}
