/**
 * Force Service
 *
 * Business logic layer for force management.
 * Provides high-level operations on forces and assignments.
 */

import {
  createSingleton,
  type SingletonFactory,
} from '@/services/core/createSingleton';
import {
  type IForce,
  type IForceWithHierarchy,
  type IForceSummary,
  type IForceValidation,
  type ICreateForceRequest,
  type IUpdateForceRequest,
  type ForceType,
  ForcePosition,
  canHaveSubForces,
} from '@/types/force';
import { itemAt } from '@/utils/indexed';

import { getPilotRepository } from '../pilots/PilotRepository';
import {
  getForceRepository,
  type ForceRepository,
  type IForceOperationResult,
} from './ForceRepository';
import {
  buildForceHierarchy,
  buildForceSummaries,
  findAssignmentForce,
  findDuplicatePilotSlot,
} from './ForceService.utils';
import {
  validatePilotAvailability,
  validateForce as validateForceImpl,
} from './ForceService.validation';

export interface IForceService {
  createForce(request: ICreateForceRequest): IForceOperationResult;
  getForce(id: string): IForce | null;
  getAllForces(): readonly IForce[];
  updateForce(id: string, request: IUpdateForceRequest): IForceOperationResult;
  deleteForce(id: string): IForceOperationResult;

  getRootForces(): readonly IForce[];
  getChildForces(parentId: string): readonly IForce[];
  getForceHierarchy(id: string): IForceWithHierarchy | null;
  getForceSummaries(): readonly IForceSummary[];

  assignPilot(assignmentId: string, pilotId: string): IForceOperationResult;
  assignUnit(
    assignmentId: string,
    unitId: string,
    rosterUnitId?: string,
    campaignId?: string,
  ): IForceOperationResult;
  assignPilotAndUnit(
    assignmentId: string,
    pilotId: string,
    unitId: string,
    rosterUnitId?: string,
    campaignId?: string,
  ): IForceOperationResult;
  clearAssignment(assignmentId: string): IForceOperationResult;
  swapAssignments(
    assignmentId1: string,
    assignmentId2: string,
  ): IForceOperationResult;
  setAssignmentPosition(
    assignmentId: string,
    position: ForcePosition,
  ): IForceOperationResult;
  promoteToLead(assignmentId: string): IForceOperationResult;

  validateForce(id: string): IForceValidation;
  cloneForce(id: string, newName: string): IForceOperationResult;
}

export class ForceService implements IForceService {
  private readonly repository: ForceRepository;

  constructor() {
    this.repository = getForceRepository();
  }

  /** Why a force may not be saved with this name, or null when it may. */
  private refuseName = (name: string): IForceOperationResult | null =>
    name.trim().length > 0
      ? null
      : { success: false, error: 'Force name is required' };

  /** Why this force may not take sub-forces, or null when it may. */
  private refuseParent = (parentId: string): IForceOperationResult | null => {
    const parent = this.repository.getForceById(parentId);
    if (!parent) {
      return { success: false, error: 'Parent force not found' };
    }
    return this.refuseSubForces(parent.forceType);
  };

  /** The refusal for sub-forces under a force of this type, or null. */
  private refuseSubForces = (type: ForceType): IForceOperationResult | null =>
    canHaveSubForces(type)
      ? null
      : { success: false, error: `${type} cannot have sub-forces` };

  createForce = (request: ICreateForceRequest): IForceOperationResult => {
    const refused =
      this.refuseName(request.name ?? '') ??
      (request.parentId ? this.refuseParent(request.parentId) : null);
    return refused ?? this.repository.createForce(request);
  };

  getForce = (id: string): IForce | null => {
    return this.repository.getForceById(id);
  };

  getAllForces = (): readonly IForce[] => {
    return this.repository.getAllForces();
  };

  updateForce = (
    id: string,
    request: IUpdateForceRequest,
  ): IForceOperationResult => {
    const force = this.repository.getForceById(id);
    if (!force) {
      return {
        success: false,
        error: 'Force not found',
      };
    }

    // An update is checked for the fields it carries.
    const refused =
      (request.name !== undefined ? this.refuseName(request.name) : null) ??
      (request.parentId ? this.refuseParent(request.parentId) : null) ??
      (request.forceType && this.repository.getChildForces(id).length > 0
        ? this.refuseSubForces(request.forceType)
        : null);
    return refused ?? this.repository.updateForce(id, request);
  };

  deleteForce = (id: string): IForceOperationResult => {
    const force = this.repository.getForceById(id);
    if (!force) {
      return {
        success: false,
        error: 'Force not found',
      };
    }

    return this.repository.deleteForce(id);
  };

  getRootForces = (): readonly IForce[] => {
    return this.repository.getRootForces();
  };

  getChildForces = (parentId: string): readonly IForce[] => {
    return this.repository.getChildForces(parentId);
  };

  getForceHierarchy = (id: string): IForceWithHierarchy | null => {
    const force = this.repository.getForceById(id);
    if (!force) {
      return null;
    }
    return buildForceHierarchy(force);
  };

  getForceSummaries = (): readonly IForceSummary[] => {
    return buildForceSummaries();
  };

  private validatePilotAssignment = (
    assignmentId: string,
    pilotId: string,
  ): IForceOperationResult | null => {
    const pilotRepo = getPilotRepository();
    const pilot = pilotRepo.getById(pilotId);
    if (!pilot) {
      return {
        success: false,
        error: 'Pilot not found',
      };
    }

    const availabilityCheck = validatePilotAvailability(pilot.status);
    if (!availabilityCheck.available) {
      return {
        success: false,
        error: availabilityCheck.reason,
      };
    }

    const duplicateSlot = findDuplicatePilotSlot(
      assignmentId,
      pilotId,
      this.repository,
    );
    if (duplicateSlot !== null) {
      return {
        success: false,
        error: `${pilot.name} is already assigned to slot ${duplicateSlot} in this force`,
      };
    }

    return null;
  };

  assignPilot = (
    assignmentId: string,
    pilotId: string,
  ): IForceOperationResult => {
    const validationFailure = this.validatePilotAssignment(
      assignmentId,
      pilotId,
    );
    if (validationFailure) {
      return validationFailure;
    }

    return this.repository.updateAssignment(assignmentId, { pilotId });
  };

  assignUnit = (
    assignmentId: string,
    unitId: string,
    rosterUnitId?: string,
    campaignId?: string,
  ): IForceOperationResult => {
    return this.repository.updateAssignment(assignmentId, {
      unitId,
      rosterUnitId,
      campaignId,
    });
  };

  assignPilotAndUnit = (
    assignmentId: string,
    pilotId: string,
    unitId: string,
    rosterUnitId?: string,
    campaignId?: string,
  ): IForceOperationResult => {
    const validationFailure = this.validatePilotAssignment(
      assignmentId,
      pilotId,
    );
    if (validationFailure) {
      return validationFailure;
    }

    return this.repository.updateAssignment(assignmentId, {
      pilotId,
      unitId,
      rosterUnitId,
      campaignId,
    });
  };

  clearAssignment = (assignmentId: string): IForceOperationResult => {
    return this.repository.clearAssignment(assignmentId);
  };

  swapAssignments = (
    assignmentId1: string,
    assignmentId2: string,
  ): IForceOperationResult => {
    return this.repository.swapAssignments(assignmentId1, assignmentId2);
  };

  setAssignmentPosition = (
    assignmentId: string,
    position: ForcePosition,
  ): IForceOperationResult => {
    const force = findAssignmentForce(assignmentId, this.repository);
    if (!force) {
      return {
        success: false,
        error: 'Assignment not found',
      };
    }

    const validPositions = Object.values(ForcePosition);
    if (!validPositions.includes(position)) {
      return {
        success: false,
        error: `Invalid position: ${position}`,
      };
    }

    // A force has one lead, so taking the position also gives it up elsewhere.
    if (position === ForcePosition.Lead) {
      return this.promoteToLead(assignmentId);
    }

    return this.repository.updateAssignment(assignmentId, { position });
  };

  promoteToLead = (assignmentId: string): IForceOperationResult => {
    const force = findAssignmentForce(assignmentId, this.repository);
    if (!force) {
      return {
        success: false,
        error: 'Assignment not found',
      };
    }

    const otherLeads = force.assignments.filter(
      (a) => a.position === ForcePosition.Lead && a.id !== assignmentId,
    );
    for (const currentLead of otherLeads) {
      const demoteResult = this.repository.updateAssignment(currentLead.id, {
        position: ForcePosition.Member,
      });
      if (!demoteResult.success) {
        return {
          success: false,
          error: `Failed to demote current lead: ${demoteResult.error}`,
        };
      }
    }

    return this.repository.updateAssignment(assignmentId, {
      position: ForcePosition.Lead,
    });
  };

  validateForce = (id: string): IForceValidation => {
    const force = this.repository.getForceById(id);
    if (!force) {
      return {
        isValid: false,
        errors: [{ code: 'FORCE_NOT_FOUND', message: 'Force not found' }],
        warnings: [],
      };
    }
    return validateForceImpl(force);
  };

  cloneForce = (id: string, newName: string): IForceOperationResult => {
    const force = this.repository.getForceById(id);
    if (!force) {
      return {
        success: false,
        error: 'Force not found',
      };
    }

    // As many slots as the source, which may differ from its type's usual size.
    const result = this.repository.createForce(
      {
        name: newName,
        forceType: force.forceType,
        affiliation: force.affiliation,
        description: force.description
          ? `Cloned from ${force.name}`
          : undefined,
      },
      force.assignments.length,
    );

    if (!result.success || !result.id) {
      return result;
    }

    const newForce = this.repository.getForceById(result.id);
    if (newForce) {
      for (const [i, sourceAssignment] of force.assignments.entries()) {
        const targetAssignment = itemAt(newForce.assignments, i);

        // Empty slots too: their positions say which slot leads.
        this.repository.updateAssignment(targetAssignment.id, {
          pilotId: sourceAssignment.pilotId,
          unitId: sourceAssignment.unitId,
          // The clone keeps the same unit in the slot, so its roster link
          // (T1) still names the same campaign roster unit.
          rosterUnitId: sourceAssignment.rosterUnitId,
          campaignId: sourceAssignment.campaignId,
          position: sourceAssignment.position,
          notes: sourceAssignment.notes,
        });
      }
    }

    return result;
  };
}

const forceServiceFactory: SingletonFactory<ForceService> = createSingleton(
  (): ForceService => new ForceService(),
);

export function getForceService(): ForceService {
  return forceServiceFactory.get();
}

export function resetForceService(): void {
  forceServiceFactory.reset();
}
