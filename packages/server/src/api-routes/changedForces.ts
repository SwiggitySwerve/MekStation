import type { IForceOperationResult } from '@/services/forces/ForceRepository.types';
import type { IForce } from '@/types/force';

import { getForceRepository } from '@/services/forces/ForceRepository';
import { logger } from '@/utils/logger';

export type ForceChangeResponse = IForceOperationResult & {
  /** The changed forces as they are now; missing when they cannot be read. */
  forces?: readonly IForce[];
};

/** A saved change, with each force that owns one of the changed slots. */
export function withChangedForces(
  result: IForceOperationResult,
  assignmentIds: readonly string[],
): ForceChangeResponse {
  try {
    const forces = new Map<string, IForce>();
    for (const assignmentId of assignmentIds) {
      const force = getForceRepository().getForceByAssignmentId(assignmentId);
      if (force) forces.set(force.id, force);
    }
    return { ...result, forces: [...forces.values()] };
  } catch (error) {
    // The change is saved, so failing to read it back must not refuse it.
    logger.warn('Could not read the changed forces', error);
    return result;
  }
}
