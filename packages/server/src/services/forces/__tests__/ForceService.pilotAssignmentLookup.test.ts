/**
 * Force Service — Pilot Assignment Lookup Regression Tests
 *
 * Verifies that ForceService.assignPilot and ForceService.assignPilotAndUnit
 * check duplicate pilots via a narrow indexed repository lookup without
 * hydrating unrelated forces or recalculating their unit BV/stats, while
 * preserving exact duplicate, slot-order, same-slot and cross-force semantics.
 * A missing assignment is refused as not found.
 */

import {
  ForceErrorCode,
  getForceRepository,
  resetForceRepository,
  setForceRepositoryCanonicalStatsResolver,
} from '@/services/forces/ForceRepository';
import {
  getForceService,
  resetForceService,
} from '@/services/forces/ForceService';
import {
  findAssignmentForce,
  findDuplicatePilotSlot,
  type IDuplicatePilotLookupRepository,
} from '@/services/forces/ForceService.utils';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  getPilotRepository,
  resetPilotRepository,
} from '@/services/pilots/PilotRepository';
import { ForcePosition, ForceType } from '@/types/force';
import { DEFAULT_PILOT_SKILLS, PilotStatus, PilotType } from '@/types/pilot';

describe('ForceService pilot assignment indexed lookup', () => {
  beforeEach(() => {
    resetForceService();
    resetForceRepository();
    resetPilotRepository();
    resetSQLiteService();

    const sqlite = getSQLiteService({ path: ':memory:' });
    sqlite.initialize();
    getForceRepository().initialize();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    resetForceService();
    resetForceRepository();
    resetPilotRepository();
    resetSQLiteService();
  });

  function createPilot(
    name: string,
    status: PilotStatus = PilotStatus.Active,
  ): string {
    const pilotRepo = getPilotRepository();
    const created = pilotRepo.create({
      identity: { name },
      type: PilotType.Persistent,
      skills: DEFAULT_PILOT_SKILLS,
      startingXp: 0,
      rank: 'MechWarrior',
    });
    expect(created.success).toBe(true);
    expect(created.id).toBeDefined();
    if (status !== PilotStatus.Active) {
      pilotRepo.update(created.id!, { status });
    }
    return created.id!;
  }

  function createForceWithSlots(name: string): {
    forceId: string;
    slotIds: string[];
  } {
    const forceRepo = getForceRepository();
    const created = forceRepo.createForce({
      name,
      forceType: ForceType.Lance,
    });
    expect(created.success).toBe(true);
    expect(created.id).toBeDefined();

    const db = getSQLiteService().getDatabase();
    const rows = db
      .prepare(
        'SELECT id FROM force_assignments WHERE force_id = ? ORDER BY slot',
      )
      .all(created.id!) as Array<{ id: string }>;

    return {
      forceId: created.id!,
      slotIds: rows.map((row) => row.id),
    };
  }

  function seedUnrelatedForces(count: number): void {
    const forceRepo = getForceRepository();
    for (let i = 0; i < count; i++) {
      const { slotIds } = createForceWithSlots(
        `Unrelated Historical Lance ${i}`,
      );
      for (let s = 0; s < slotIds.length; s++) {
        forceRepo.updateAssignment(slotIds[s], {
          unitId: `unrelated-unit-${i}-${s}`,
        });
      }
    }
  }

  it('assignPilot never hydrates unrelated forces or invokes unit stats resolution while persisting slots', () => {
    seedUnrelatedForces(5);
    const { forceId, slotIds } = createForceWithSlots('Target Lance');
    const pilots = [
      createPilot('Pilot 1'),
      createPilot('Pilot 2'),
      createPilot('Pilot 3'),
      createPilot('Pilot 4'),
    ];

    const resolverSpy = jest.fn(() => ({ bv: 1200, tonnage: 55 }));
    setForceRepositoryCanonicalStatsResolver(resolverSpy);

    const forceRepo = getForceRepository();
    const getAllForcesSpy = jest.spyOn(forceRepo, 'getAllForces');
    const getForceByIdSpy = jest.spyOn(forceRepo, 'getForceById');

    const db = getSQLiteService().getDatabase();
    const preparedSql: string[] = [];
    const originalPrepare = db.prepare.bind(db);
    jest.spyOn(db, 'prepare').mockImplementation(((sql: string) => {
      preparedSql.push(sql);
      return originalPrepare(sql);
    }) as typeof db.prepare);

    const forceService = getForceService();
    for (let s = 0; s < 4; s++) {
      const res = forceService.assignPilot(slotIds[s], pilots[s]);
      expect(res).toEqual({ success: true, id: slotIds[s] });
    }

    expect(getAllForcesSpy).not.toHaveBeenCalled();
    expect(getForceByIdSpy).not.toHaveBeenCalled();
    expect(resolverSpy).not.toHaveBeenCalled();
    expect(preparedSql.some((sql) => /FROM\s+forces\b/i.test(sql))).toBe(false);

    const lookupSql = preparedSql.find(
      (sql) => /SELECT\b/i.test(sql) && /FROM\s+force_assignments\b/i.test(sql),
    );
    expect(lookupSql).toBeDefined();
    const planRows = originalPrepare(`EXPLAIN QUERY PLAN ${lookupSql!}`).all(
      slotIds[0],
      pilots[0],
    ) as Array<{ detail: string }>;
    expect(planRows.some((row) => /^SCAN\b/i.test(row.detail))).toBe(false);
    expect(planRows.some((row) => /\bSEARCH\b/i.test(row.detail))).toBe(true);

    jest.restoreAllMocks();
    const persisted = forceRepo.getForceById(forceId);
    expect(persisted?.assignments.map((a) => a.pilotId)).toEqual(pilots);
  });

  it('assignPilotAndUnit never hydrates unrelated forces or invokes unit stats resolution while persisting pilot, unit, rosterUnitId, and campaignId', () => {
    seedUnrelatedForces(5);
    const { forceId, slotIds } = createForceWithSlots('Target Launch Lance');
    const pilots = [
      createPilot('Launch Pilot 1'),
      createPilot('Launch Pilot 2'),
      createPilot('Launch Pilot 3'),
      createPilot('Launch Pilot 4'),
    ];
    const units = ['unit-1', 'unit-2', 'unit-3', 'unit-4'];

    const resolverSpy = jest.fn(() => ({ bv: 1500, tonnage: 75 }));
    setForceRepositoryCanonicalStatsResolver(resolverSpy);

    const forceRepo = getForceRepository();
    const getAllForcesSpy = jest.spyOn(forceRepo, 'getAllForces');
    const getForceByIdSpy = jest.spyOn(forceRepo, 'getForceById');

    const forceService = getForceService();
    for (let s = 0; s < 4; s++) {
      const res = forceService.assignPilotAndUnit(
        slotIds[s],
        pilots[s],
        units[s],
        `roster-${s}`,
        'campaign-42',
      );
      expect(res).toEqual({ success: true, id: slotIds[s] });
    }

    expect(getAllForcesSpy).not.toHaveBeenCalled();
    expect(getForceByIdSpy).not.toHaveBeenCalled();
    expect(resolverSpy).not.toHaveBeenCalled();

    const persisted = forceRepo.getForceById(forceId);
    expect(persisted).not.toBeNull();
    for (let s = 0; s < 4; s++) {
      expect(persisted!.assignments[s]).toMatchObject({
        slot: s + 1,
        pilotId: pilots[s],
        unitId: units[s],
        rosterUnitId: `roster-${s}`,
        campaignId: 'campaign-42',
      });
    }
  });

  it('rejects duplicate pilot in the same force with exact slot error for both methods without hydrating', () => {
    seedUnrelatedForces(3);
    const { forceId, slotIds } = createForceWithSlots('Duplicate Check Lance');
    const pilotId = createPilot('Dup Pilot');

    const resolverSpy = jest.fn(() => ({ bv: 1000, tonnage: 50 }));
    setForceRepositoryCanonicalStatsResolver(resolverSpy);

    const forceService = getForceService();
    expect(forceService.assignPilot(slotIds[1], pilotId)).toEqual({
      success: true,
      id: slotIds[1],
    });

    const forceRepo = getForceRepository();
    const getAllForcesSpy = jest.spyOn(forceRepo, 'getAllForces');

    const dupPilotRes = forceService.assignPilot(slotIds[2], pilotId);
    expect(dupPilotRes).toEqual({
      success: false,
      error: 'Dup Pilot is already assigned to slot 2 in this force',
    });

    const dupComboRes = forceService.assignPilotAndUnit(
      slotIds[3],
      pilotId,
      'atlas-as7-d',
      'roster-4',
      'camp-1',
    );
    expect(dupComboRes).toEqual({
      success: false,
      error: 'Dup Pilot is already assigned to slot 2 in this force',
    });

    expect(getAllForcesSpy).not.toHaveBeenCalled();
    expect(resolverSpy).not.toHaveBeenCalled();

    const persisted = forceRepo.getForceById(forceId)!;
    expect(persisted.assignments[1].pilotId).toBe(pilotId);
    expect(persisted.assignments[2].pilotId).toBeNull();
    expect(persisted.assignments[3].pilotId).toBeNull();
    expect(persisted.assignments[3].unitId).toBeNull();
    expect(persisted.assignments[3].rosterUnitId).toBeUndefined();
    expect(persisted.assignments[3].campaignId).toBeUndefined();
  });

  it('reports the lowest slot number in deterministic slot order when multiple duplicate rows exist', () => {
    const pilotId = createPilot('Ordered Dup Pilot');
    const forceRepo = getForceRepository();
    const created = forceRepo.createForce({
      name: 'Out-Of-Order Rows Lance',
      forceType: ForceType.Lance,
    });
    const forceId = created.id!;

    // Re-insert assignments in reverse slot order (4, 3, 2, 1) with pilot in slots 4 and 2
    // so SQLite rowid/table scan order sees slot 4 before slot 2.
    const db = getSQLiteService().getDatabase();
    db.prepare('DELETE FROM force_assignments WHERE force_id = ?').run(forceId);
    const insert = db.prepare(
      `INSERT INTO force_assignments (id, force_id, pilot_id, unit_id, position, slot, notes)
       VALUES (?, ?, ?, NULL, 'member', ?, NULL)`,
    );
    insert.run('assign-s4', forceId, pilotId, 4);
    insert.run('assign-s3', forceId, null, 3);
    insert.run('assign-s2', forceId, pilotId, 2);
    insert.run('assign-s1', forceId, null, 1);

    const forceService = getForceService();
    expect(forceService.assignPilot('assign-s3', pilotId)).toEqual({
      success: false,
      error: 'Ordered Dup Pilot is already assigned to slot 2 in this force',
    });
    expect(
      forceService.assignPilotAndUnit('assign-s1', pilotId, 'atlas-as7-d'),
    ).toEqual({
      success: false,
      error: 'Ordered Dup Pilot is already assigned to slot 2 in this force',
    });

    expect(forceService.validateForce(forceId).errors).toContainEqual({
      code: 'DUPLICATE_PILOT',
      message: 'Ordered Dup Pilot is assigned to multiple slots',
    });
  });

  it('allows re-assigning the same pilot to the same slot for both methods', () => {
    seedUnrelatedForces(2);
    const { forceId, slotIds } = createForceWithSlots('Same Slot Lance');
    const pilotId = createPilot('Same Slot Pilot');

    const forceService = getForceService();
    expect(
      forceService.assignPilotAndUnit(slotIds[0], pilotId, 'unit-old'),
    ).toEqual({ success: true, id: slotIds[0] });

    expect(forceService.assignPilot(slotIds[0], pilotId)).toEqual({
      success: true,
      id: slotIds[0],
    });
    expect(
      forceService.assignPilotAndUnit(
        slotIds[0],
        pilotId,
        'unit-new',
        'roster-new',
        'camp-9',
      ),
    ).toEqual({ success: true, id: slotIds[0] });

    const persisted = getForceRepository().getForceById(forceId)!;
    expect(persisted.assignments[0]).toMatchObject({
      pilotId,
      unitId: 'unit-new',
      rosterUnitId: 'roster-new',
      campaignId: 'camp-9',
    });
  });

  it('allows assigning the same pilot to a different force (cross-force semantics) for both methods', () => {
    const { slotIds: forceASlots } = createForceWithSlots('Force A');
    const { forceId: forceBId, slotIds: forceBSlots } =
      createForceWithSlots('Force B');
    const { forceId: forceCId, slotIds: forceCSlots } =
      createForceWithSlots('Force C');
    const pilotId = createPilot('Cross Force Pilot');

    const resolverSpy = jest.fn(() => ({ bv: 1000, tonnage: 50 }));
    setForceRepositoryCanonicalStatsResolver(resolverSpy);

    const forceService = getForceService();
    expect(forceService.assignPilot(forceASlots[0], pilotId).success).toBe(
      true,
    );

    const getAllForcesSpy = jest.spyOn(getForceRepository(), 'getAllForces');

    expect(forceService.assignPilot(forceBSlots[1], pilotId)).toEqual({
      success: true,
      id: forceBSlots[1],
    });
    expect(
      forceService.assignPilotAndUnit(forceCSlots[2], pilotId, 'unit-c'),
    ).toEqual({
      success: true,
      id: forceCSlots[2],
    });

    expect(getAllForcesSpy).not.toHaveBeenCalled();
    expect(resolverSpy).not.toHaveBeenCalled();

    expect(
      getForceRepository().getForceById(forceBId)!.assignments[1].pilotId,
    ).toBe(pilotId);
    expect(
      getForceRepository().getForceById(forceCId)!.assignments[2],
    ).toMatchObject({
      pilotId,
      unitId: 'unit-c',
    });
  });

  it('preserves missing assignment and pilot validation behavior for both methods', () => {
    seedUnrelatedForces(2);
    const activePilot = createPilot('Active Pilot', PilotStatus.Active);
    const kiaPilot = createPilot('KIA Pilot', PilotStatus.KIA);
    const { slotIds } = createForceWithSlots('Validation Lance');

    const resolverSpy = jest.fn(() => ({ bv: 1000, tonnage: 50 }));
    setForceRepositoryCanonicalStatsResolver(resolverSpy);

    const getAllForcesSpy = jest.spyOn(getForceRepository(), 'getAllForces');
    const forceService = getForceService();

    // A missing assignment is reported as such, not as a duplicate pilot
    const missing = {
      success: false,
      error: 'Assignment not found',
      errorCode: ForceErrorCode.NotFound,
    };
    expect(
      forceService.assignPilot('assign-does-not-exist', activePilot),
    ).toEqual(missing);
    expect(
      forceService.assignPilotAndUnit(
        'assign-does-not-exist',
        activePilot,
        'unit-x',
      ),
    ).toEqual(missing);

    // Missing pilot
    expect(forceService.assignPilot(slotIds[0], 'pilot-missing')).toEqual({
      success: false,
      error: 'Pilot not found',
    });
    expect(
      forceService.assignPilotAndUnit(slotIds[0], 'pilot-missing', 'unit-x'),
    ).toEqual({
      success: false,
      error: 'Pilot not found',
    });

    // Unavailable pilot
    expect(forceService.assignPilot(slotIds[0], kiaPilot)).toEqual({
      success: false,
      error: 'Pilot is KIA and cannot be assigned',
    });
    expect(
      forceService.assignPilotAndUnit(slotIds[0], kiaPilot, 'unit-x'),
    ).toEqual({
      success: false,
      error: 'Pilot is KIA and cannot be assigned',
    });

    expect(getAllForcesSpy).not.toHaveBeenCalled();
    expect(resolverSpy).not.toHaveBeenCalled();
  });

  describe('findDuplicatePilotSlot required repository contract', () => {
    it('does not fall back to loading all forces when a partial mock omits findDuplicatePilotSlot', () => {
      seedUnrelatedForces(2);
      const { slotIds } = createForceWithSlots('Partial Mock Lance');
      const pilotId = createPilot('Partial Mock Pilot');

      const forceRepo = getForceRepository();
      const getAllForcesSpy = jest.spyOn(forceRepo, 'getAllForces');
      const partialRepo = {} as unknown as IDuplicatePilotLookupRepository;

      expect(() =>
        findDuplicatePilotSlot(slotIds[0], pilotId, partialRepo),
      ).toThrow(TypeError);
      expect(getAllForcesSpy).not.toHaveBeenCalled();
    });
  });

  describe('findAssignmentForce, setAssignmentPosition, and promoteToLead indexed lookup', () => {
    it('findAssignmentForce fetches only the owning force via PK lookup and preserves resolver freshness', () => {
      seedUnrelatedForces(5);
      const { forceId, slotIds } = createForceWithSlots('Owning Force');
      const forceRepo = getForceRepository();
      for (let s = 0; s < slotIds.length; s++) {
        forceRepo.updateAssignment(slotIds[s], {
          unitId: `target-unit-${s}`,
        });
      }

      const resolvedUnits: string[] = [];
      setForceRepositoryCanonicalStatsResolver((unitId) => {
        resolvedUnits.push(unitId);
        return { bv: 1000, tonnage: 50 };
      });

      const getAllForcesSpy = jest.spyOn(forceRepo, 'getAllForces');
      const getForceByIdSpy = jest.spyOn(forceRepo, 'getForceById');

      const db = getSQLiteService().getDatabase();
      const preparedSql: string[] = [];
      const originalPrepare = db.prepare.bind(db);
      jest.spyOn(db, 'prepare').mockImplementation(((sql: string) => {
        preparedSql.push(sql);
        return originalPrepare(sql);
      }) as typeof db.prepare);

      const found = findAssignmentForce(slotIds[2]);

      expect(found).not.toBeNull();
      expect(found!.id).toBe(forceId);
      expect(found!.name).toBe('Owning Force');
      expect(found!.stats.totalBV).toBe(4000);
      expect(getAllForcesSpy).not.toHaveBeenCalled();
      expect(getForceByIdSpy).toHaveBeenCalledTimes(1);
      expect(getForceByIdSpy).toHaveBeenCalledWith(forceId);
      expect(resolvedUnits).toEqual([
        'target-unit-0',
        'target-unit-1',
        'target-unit-2',
        'target-unit-3',
      ]);

      const pkLookupSql = preparedSql.find(
        (sql) =>
          /SELECT\b/i.test(sql) &&
          /FROM\s+force_assignments\b/i.test(sql) &&
          /WHERE\s+id\s*=/i.test(sql),
      );
      expect(pkLookupSql).toBeDefined();
      const planRows = originalPrepare(
        `EXPLAIN QUERY PLAN ${pkLookupSql!}`,
      ).all(slotIds[2]) as Array<{ detail: string }>;
      expect(planRows.some((row) => /^SCAN\b/i.test(row.detail))).toBe(false);
      expect(planRows.some((row) => /\bSEARCH\b/i.test(row.detail))).toBe(true);

      // Resolver freshness guarantee: updating the canonical stats resolver
      // immediately reflects in subsequent lookups without stale caching.
      setForceRepositoryCanonicalStatsResolver(() => ({
        bv: 1750,
        tonnage: 65,
      }));
      const fresh = findAssignmentForce(slotIds[2]);
      expect(fresh).not.toBeNull();
      expect(fresh!.stats.totalBV).toBe(7000);
      expect(fresh!.stats.totalTonnage).toBe(260);
    });

    it('findAssignmentForce returns null for an unknown assignment id without hydrating any force', () => {
      seedUnrelatedForces(5);
      const resolverSpy = jest.fn(() => ({ bv: 1200, tonnage: 55 }));
      setForceRepositoryCanonicalStatsResolver(resolverSpy);

      const forceRepo = getForceRepository();
      const getAllForcesSpy = jest.spyOn(forceRepo, 'getAllForces');
      const getForceByIdSpy = jest.spyOn(forceRepo, 'getForceById');

      const db = getSQLiteService().getDatabase();
      const preparedSql: string[] = [];
      const originalPrepare = db.prepare.bind(db);
      jest.spyOn(db, 'prepare').mockImplementation(((sql: string) => {
        preparedSql.push(sql);
        return originalPrepare(sql);
      }) as typeof db.prepare);

      expect(findAssignmentForce('assign-does-not-exist')).toBeNull();
      expect(getAllForcesSpy).not.toHaveBeenCalled();
      expect(getForceByIdSpy).not.toHaveBeenCalled();
      expect(resolverSpy).not.toHaveBeenCalled();
      expect(preparedSql.some((sql) => /FROM\s+forces\b/i.test(sql))).toBe(
        false,
      );
    });

    it('setAssignmentPosition hydrates only the owning force and handles invalid positions and unknown ids without scanning all forces', () => {
      seedUnrelatedForces(5);
      const { forceId, slotIds } = createForceWithSlots('Position Lance');
      const forceRepo = getForceRepository();
      for (let s = 0; s < slotIds.length; s++) {
        forceRepo.updateAssignment(slotIds[s], {
          unitId: `pos-unit-${s}`,
        });
      }

      const resolvedUnits: string[] = [];
      setForceRepositoryCanonicalStatsResolver((unitId) => {
        resolvedUnits.push(unitId);
        return { bv: 1100, tonnage: 55 };
      });

      const getAllForcesSpy = jest.spyOn(forceRepo, 'getAllForces');
      const getForceByIdSpy = jest.spyOn(forceRepo, 'getForceById');
      const forceService = getForceService();

      // Valid position update
      const ok = forceService.setAssignmentPosition(
        slotIds[1],
        ForcePosition.Scout,
      );
      expect(ok).toEqual({ success: true, id: slotIds[1] });
      expect(getAllForcesSpy).not.toHaveBeenCalled();
      expect(getForceByIdSpy).toHaveBeenCalledTimes(1);
      expect(getForceByIdSpy).toHaveBeenCalledWith(forceId);
      expect(resolvedUnits).toEqual([
        'pos-unit-0',
        'pos-unit-1',
        'pos-unit-2',
        'pos-unit-3',
      ]);

      // Invalid position on known assignment
      resolvedUnits.length = 0;
      getForceByIdSpy.mockClear();
      const invalidPos = forceService.setAssignmentPosition(
        slotIds[1],
        'invalid-position' as ForcePosition,
      );
      expect(invalidPos).toEqual({
        success: false,
        error: 'Invalid position: invalid-position',
      });
      expect(getAllForcesSpy).not.toHaveBeenCalled();
      expect(getForceByIdSpy).toHaveBeenCalledTimes(1);
      expect(getForceByIdSpy).toHaveBeenCalledWith(forceId);
      expect(resolvedUnits.every((u) => u.startsWith('pos-unit-'))).toBe(true);

      // Unknown assignment id (both valid and invalid position) hydrates zero forces
      resolvedUnits.length = 0;
      getForceByIdSpy.mockClear();
      const db = getSQLiteService().getDatabase();
      const preparedSql: string[] = [];
      const originalPrepare = db.prepare.bind(db);
      jest.spyOn(db, 'prepare').mockImplementation(((sql: string) => {
        preparedSql.push(sql);
        return originalPrepare(sql);
      }) as typeof db.prepare);

      expect(
        forceService.setAssignmentPosition(
          'assign-does-not-exist',
          ForcePosition.Scout,
        ),
      ).toEqual({
        success: false,
        error: 'Assignment not found',
      });
      expect(
        forceService.setAssignmentPosition(
          'assign-does-not-exist',
          'invalid-position' as ForcePosition,
        ),
      ).toEqual({
        success: false,
        error: 'Assignment not found',
      });
      expect(getAllForcesSpy).not.toHaveBeenCalled();
      expect(getForceByIdSpy).not.toHaveBeenCalled();
      expect(resolvedUnits).toEqual([]);
      expect(preparedSql.some((sql) => /FROM\s+forces\b/i.test(sql))).toBe(
        false,
      );

      jest.restoreAllMocks();
      const persisted = forceRepo.getForceById(forceId)!;
      expect(persisted.assignments.map((a) => a.position)).toEqual([
        ForcePosition.Lead,
        ForcePosition.Scout,
        ForcePosition.Member,
        ForcePosition.Member,
      ]);
    });

    it('promoteToLead hydrates only the owning force, demotes only its lead, and handles edge & unknown id cases', () => {
      seedUnrelatedForces(5);
      const { forceId: siblingForceId } = createForceWithSlots('Sibling Lance');
      const { forceId, slotIds } = createForceWithSlots('Lead Lance');
      const forceRepo = getForceRepository();
      for (let s = 0; s < slotIds.length; s++) {
        forceRepo.updateAssignment(slotIds[s], {
          unitId: `lead-unit-${s}`,
        });
      }

      const resolvedUnits: string[] = [];
      setForceRepositoryCanonicalStatsResolver((unitId) => {
        resolvedUnits.push(unitId);
        return { bv: 1300, tonnage: 60 };
      });

      const getAllForcesSpy = jest.spyOn(forceRepo, 'getAllForces');
      const getForceByIdSpy = jest.spyOn(forceRepo, 'getForceById');
      const forceService = getForceService();

      // Promote slot 3 -> demotes slot 1 in this force only
      const promoted = forceService.promoteToLead(slotIds[2]);
      expect(promoted).toEqual({ success: true, id: slotIds[2] });
      expect(getAllForcesSpy).not.toHaveBeenCalled();
      expect(getForceByIdSpy).toHaveBeenCalledTimes(1);
      expect(getForceByIdSpy).toHaveBeenCalledWith(forceId);
      expect(resolvedUnits).toEqual([
        'lead-unit-0',
        'lead-unit-1',
        'lead-unit-2',
        'lead-unit-3',
      ]);

      // Promoting already-lead slot succeeds without demoting itself
      resolvedUnits.length = 0;
      getForceByIdSpy.mockClear();
      expect(forceService.promoteToLead(slotIds[2])).toEqual({
        success: true,
        id: slotIds[2],
      });
      expect(getAllForcesSpy).not.toHaveBeenCalled();
      expect(getForceByIdSpy).toHaveBeenCalledTimes(1);
      expect(getForceByIdSpy).toHaveBeenCalledWith(forceId);

      // Unknown assignment id hydrates zero forces
      resolvedUnits.length = 0;
      getForceByIdSpy.mockClear();
      const db = getSQLiteService().getDatabase();
      const preparedSql: string[] = [];
      const originalPrepare = db.prepare.bind(db);
      jest.spyOn(db, 'prepare').mockImplementation(((sql: string) => {
        preparedSql.push(sql);
        return originalPrepare(sql);
      }) as typeof db.prepare);

      expect(forceService.promoteToLead('assign-does-not-exist')).toEqual({
        success: false,
        error: 'Assignment not found',
      });
      expect(getAllForcesSpy).not.toHaveBeenCalled();
      expect(getForceByIdSpy).not.toHaveBeenCalled();
      expect(resolvedUnits).toEqual([]);
      expect(preparedSql.some((sql) => /FROM\s+forces\b/i.test(sql))).toBe(
        false,
      );

      // Demote failure surfaces exact error and stops before promoting target
      jest.restoreAllMocks();
      const updateSpy = jest
        .spyOn(forceRepo, 'updateAssignment')
        .mockReturnValueOnce({
          success: false,
          error: 'Simulated demote failure',
        });
      expect(forceService.promoteToLead(slotIds[3])).toEqual({
        success: false,
        error: 'Failed to demote current lead: Simulated demote failure',
      });
      expect(updateSpy).toHaveBeenCalledTimes(1);
      expect(updateSpy).toHaveBeenCalledWith(slotIds[2], {
        position: ForcePosition.Member,
      });

      jest.restoreAllMocks();
      const persisted = forceRepo.getForceById(forceId)!;
      expect(persisted.assignments.map((a) => a.position)).toEqual([
        ForcePosition.Member,
        ForcePosition.Member,
        ForcePosition.Lead,
        ForcePosition.Member,
      ]);
      // Sibling force's lead is completely untouched
      const sibling = forceRepo.getForceById(siblingForceId)!;
      expect(sibling.assignments[0].position).toBe(ForcePosition.Lead);
    });
  });
});
