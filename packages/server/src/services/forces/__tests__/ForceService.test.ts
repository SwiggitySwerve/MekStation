import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { resetPilotRepository } from '@/services/pilots/PilotRepository';
import { ForceType, ForcePosition } from '@/types/force';
import { PilotStatus } from '@/types/pilot';

import { getForceRepository, resetForceRepository } from '../ForceRepository';
import { ForceService, resetForceService } from '../ForceService';

/** A stored pilot under an id the test chooses. */
function createPilot(
  id: string,
  name: string,
  status: PilotStatus = PilotStatus.Active,
): { id: string } {
  getSQLiteService()
    .getDatabase()
    .prepare(
      `INSERT INTO pilots (id, name, gunnery, piloting, type, status, created_at, updated_at)
       VALUES (?, ?, 4, 5, 'persistent', ?, datetime('now'), datetime('now'))`,
    )
    .run(id, name, status);
  return { id };
}

describe('ForceService', () => {
  let service: ForceService;

  beforeEach(() => {
    getSQLiteService({ path: ':memory:' }).initialize();
    getForceRepository().initialize();
    service = new ForceService();
  });

  afterEach(() => {
    resetForceService();
    resetForceRepository();
    resetPilotRepository();
    resetSQLiteService();
  });

  describe('Force CRUD', () => {
    it('should reject empty force name', () => {
      const result = service.createForce({
        name: '',
        forceType: ForceType.Lance,
      });

      expect(result.success).toBe(false);
      expect(result.error).toBe('Force name is required');
    });

    it('should get all forces', () => {
      service.createForce({ name: 'Lance 1', forceType: ForceType.Lance });
      service.createForce({ name: 'Lance 2', forceType: ForceType.Lance });

      const forces = service.getAllForces();
      expect(forces).toHaveLength(2);
    });

    it('should delete a force', () => {
      const result = service.createForce({
        name: 'To Delete',
        forceType: ForceType.Lance,
      });
      const deleteResult = service.deleteForce(result.id!);

      expect(deleteResult.success).toBe(true);
      expect(service.getForce(result.id!)).toBeNull();
    });
  });

  describe('updateForce applies the checks createForce applies', () => {
    function newForce(forceType: ForceType): string {
      return service.createForce({ name: forceType, forceType }).id!;
    }

    it.each(['', '   '])('refuses the name %j', (name) => {
      const id = newForce(ForceType.Company);

      expect(service.updateForce(id, { name })).toEqual({
        success: false,
        error: 'Force name is required',
      });
      expect(service.getForce(id)?.name).toBe(ForceType.Company);
    });

    it('refuses a parent that cannot have sub-forces or does not exist', () => {
      const company = newForce(ForceType.Company);
      const lance = newForce(ForceType.Lance);

      expect(service.updateForce(company, { parentId: lance })).toEqual({
        success: false,
        error: 'lance cannot have sub-forces',
      });
      expect(service.updateForce(lance, { parentId: 'gone' })).toEqual({
        success: false,
        error: 'Parent force not found',
      });
      expect(service.updateForce(lance, { parentId: company }).success).toBe(
        true,
      );
    });

    it('refuses a type without sub-forces while the force has some', () => {
      const company = newForce(ForceType.Company);
      const lance = newForce(ForceType.Lance);
      service.updateForce(lance, { parentId: company });

      expect(
        service.updateForce(company, { forceType: ForceType.Lance }),
      ).toEqual({ success: false, error: 'lance cannot have sub-forces' });
      expect(service.getForce(company)?.forceType).toBe(ForceType.Company);
      expect(
        service.updateForce(company, { forceType: ForceType.Battalion })
          .success,
      ).toBe(true);

      service.updateForce(lance, { parentId: null });
      expect(
        service.updateForce(company, { forceType: ForceType.Lance }).success,
      ).toBe(true);
    });
  });

  describe('Pilot Assignment', () => {
    it('should assign a pilot to a slot', () => {
      const pilot = createPilot('pilot-1', 'John Doe');
      const forceResult = service.createForce({
        name: 'Alpha',
        forceType: ForceType.Lance,
      });
      const force = service.getForce(forceResult.id!);
      const assignmentId = force!.assignments[0].id;

      const result = service.assignPilot(assignmentId, pilot.id);

      expect(result.success).toBe(true);
      const updated = service.getForce(forceResult.id!);
      expect(updated?.assignments[0].pilotId).toBe(pilot.id);
    });

    it.each([
      ['a pilot that does not exist', undefined, 'Pilot not found'],
      ['a KIA pilot', PilotStatus.KIA, 'Pilot is KIA and cannot be assigned'],
      ['an MIA pilot', PilotStatus.MIA, 'Pilot is MIA and cannot be assigned'],
      [
        'a retired pilot',
        PilotStatus.Retired,
        'Pilot is retired and cannot be assigned',
      ],
      ['an injured pilot', PilotStatus.Injured, undefined],
    ])('answers the assignment of %s', (_, status, error) => {
      if (status) createPilot('pilot-asked', 'Asked Pilot', status);
      const forceResult = service.createForce({
        name: 'Alpha',
        forceType: ForceType.Lance,
      });
      const force = service.getForce(forceResult.id!);
      const assignmentId = force!.assignments[0].id;

      const result = service.assignPilot(assignmentId, 'pilot-asked');

      expect(result.success).toBe(error === undefined);
      expect(result.error).toBe(error);
    });
  });

  describe('Unit Assignment', () => {
    it('should assign a unit to a slot', () => {
      const forceResult = service.createForce({
        name: 'Alpha',
        forceType: ForceType.Lance,
      });
      const force = service.getForce(forceResult.id!);
      const assignmentId = force!.assignments[0].id;

      const result = service.assignUnit(assignmentId, 'unit-atlas');

      expect(result.success).toBe(true);
      const updated = service.getForce(forceResult.id!);
      expect(updated?.assignments[0].unitId).toBe('unit-atlas');
    });

    it('should assign pilot and unit together', () => {
      const pilot = createPilot('pilot-combo', 'Combo Pilot');
      const forceResult = service.createForce({
        name: 'Alpha',
        forceType: ForceType.Lance,
      });
      const force = service.getForce(forceResult.id!);
      const assignmentId = force!.assignments[0].id;

      const result = service.assignPilotAndUnit(
        assignmentId,
        pilot.id,
        'unit-atlas',
      );

      expect(result.success).toBe(true);
      const updated = service.getForce(forceResult.id!);
      expect(updated?.assignments[0].pilotId).toBe(pilot.id);
      expect(updated?.assignments[0].unitId).toBe('unit-atlas');
    });
  });

  describe('Clear and Swap Assignments', () => {
    it('should clear an assignment', () => {
      const pilot = createPilot('pilot-clear', 'Clear Pilot');
      const forceResult = service.createForce({
        name: 'Alpha',
        forceType: ForceType.Lance,
      });
      const force = service.getForce(forceResult.id!);
      const assignmentId = force!.assignments[0].id;

      service.assignPilotAndUnit(assignmentId, pilot.id, 'unit-atlas');
      const clearResult = service.clearAssignment(assignmentId);

      expect(clearResult.success).toBe(true);
      const updated = service.getForce(forceResult.id!);
      expect(updated?.assignments[0].pilotId).toBeNull();
      expect(updated?.assignments[0].unitId).toBeNull();
    });

    it('should swap two assignments', () => {
      const pilot1 = createPilot('pilot-swap-1', 'Swap Pilot 1');
      const pilot2 = createPilot('pilot-swap-2', 'Swap Pilot 2');
      const forceResult = service.createForce({
        name: 'Alpha',
        forceType: ForceType.Lance,
      });
      const force = service.getForce(forceResult.id!);
      const assignmentId1 = force!.assignments[0].id;
      const assignmentId2 = force!.assignments[1].id;

      service.assignPilotAndUnit(assignmentId1, pilot1.id, 'unit-atlas');
      service.assignPilotAndUnit(assignmentId2, pilot2.id, 'unit-marauder');

      const swapResult = service.swapAssignments(assignmentId1, assignmentId2);

      expect(swapResult.success).toBe(true);
      const updated = service.getForce(forceResult.id!);
      expect(updated?.assignments[0].pilotId).toBe(pilot2.id);
      expect(updated?.assignments[0].unitId).toBe('unit-marauder');
      expect(updated?.assignments[1].pilotId).toBe(pilot1.id);
      expect(updated?.assignments[1].unitId).toBe('unit-atlas');
    });
  });

  describe('Position Assignment', () => {
    it('should set assignment position', () => {
      const forceResult = service.createForce({
        name: 'Alpha',
        forceType: ForceType.Lance,
      });
      const force = service.getForce(forceResult.id!);
      const assignmentId = force!.assignments[1].id; // Second slot (member)

      const result = service.setAssignmentPosition(
        assignmentId,
        ForcePosition.Scout,
      );

      expect(result.success).toBe(true);
      const updated = service.getForce(forceResult.id!);
      expect(updated?.assignments[1].position).toBe(ForcePosition.Scout);
    });

    it('should promote to lead and demote current lead', () => {
      const forceResult = service.createForce({
        name: 'Alpha',
        forceType: ForceType.Lance,
      });
      const force = service.getForce(forceResult.id!);
      // First slot is lead by default
      const newLeadId = force!.assignments[1].id; // Second slot

      const result = service.promoteToLead(newLeadId);

      expect(result.success).toBe(true);
      const updated = service.getForce(forceResult.id!);
      // New lead should be lead
      expect(updated?.assignments[1].position).toBe(ForcePosition.Lead);
      // Old lead should be demoted to member
      expect(updated?.assignments[0].position).toBe(ForcePosition.Member);
    });
  });

  describe('Force Validation', () => {
    it('should warn about empty slots', () => {
      const forceResult = service.createForce({
        name: 'Alpha',
        forceType: ForceType.Lance,
      });

      const validation = service.validateForce(forceResult.id!);

      expect(validation.isValid).toBe(true); // Empty slots are warnings, not errors
      expect(validation.warnings).toContainEqual(
        expect.objectContaining({
          code: 'EMPTY_SLOTS',
          message: expect.stringMatching(/^Force has \d+ empty slots$/),
        }),
      );
    });

    it('should warn about pilot without mech', () => {
      const pilot = createPilot('pilot-no-mech', 'No Mech Pilot');
      const forceResult = service.createForce({
        name: 'Alpha',
        forceType: ForceType.Lance,
      });
      const force = service.getForce(forceResult.id!);
      service.assignPilot(force!.assignments[0].id, pilot.id);

      const validation = service.validateForce(forceResult.id!);

      expect(validation.warnings.some((w) => w.code === 'PILOT_NO_MECH')).toBe(
        true,
      );
    });

    it('should warn about mech without pilot', () => {
      const forceResult = service.createForce({
        name: 'Alpha',
        forceType: ForceType.Lance,
      });
      const force = service.getForce(forceResult.id!);
      service.assignUnit(force!.assignments[0].id, 'unit-atlas');

      const validation = service.validateForce(forceResult.id!);

      expect(validation.warnings.some((w) => w.code === 'MECH_NO_PILOT')).toBe(
        true,
      );
    });

    it('should warn about no lead', () => {
      const forceResult = service.createForce({
        name: 'Alpha',
        forceType: ForceType.Lance,
      });
      // Force has empty slots, so no lead is "assigned"

      const validation = service.validateForce(forceResult.id!);

      expect(validation.warnings.some((w) => w.code === 'NO_LEAD')).toBe(true);
    });

    it('should return error for non-existent force', () => {
      const validation = service.validateForce('non-existent');

      expect(validation.isValid).toBe(false);
      expect(validation.errors.some((e) => e.code === 'FORCE_NOT_FOUND')).toBe(
        true,
      );
    });
  });

  describe('Force Cloning', () => {
    it('should clone a force with assignments', () => {
      const pilot = createPilot('pilot-clone', 'Clone Pilot');
      const forceResult = service.createForce({
        name: 'Original',
        forceType: ForceType.Lance,
      });
      const force = service.getForce(forceResult.id!);
      service.assignPilotAndUnit(
        force!.assignments[0].id,
        pilot.id,
        'unit-atlas',
      );

      const cloneResult = service.cloneForce(forceResult.id!, 'Clone');

      expect(cloneResult.success).toBe(true);
      const cloned = service.getForce(cloneResult.id!);
      expect(cloned?.name).toBe('Clone');
      expect(cloned?.assignments[0].pilotId).toBe(pilot.id);
      expect(cloned?.assignments[0].unitId).toBe('unit-atlas');
    });

    it('R4: keeps each slot unit roster link in the clone, since the clone keeps the same units', () => {
      const forceResult = service.createForce({
        name: 'Linked',
        forceType: ForceType.Lance,
      });
      const source = service.getForce(forceResult.id!)!;
      service.assignUnit(source.assignments[0].id, 'atlas-as7-d', 'roster-a');

      const cloneResult = service.cloneForce(forceResult.id!, 'Linked Clone');
      const clone = service.getForce(cloneResult.id!)!;

      expect(clone.assignments[0]).toMatchObject({
        unitId: 'atlas-as7-d',
        rosterUnitId: 'roster-a',
      });
    });

    it('should return error when cloning non-existent force', () => {
      const result = service.cloneForce('non-existent', 'Clone');

      expect(result.success).toBe(false);
      expect(result.error).toBe('Force not found');
    });
  });
});
