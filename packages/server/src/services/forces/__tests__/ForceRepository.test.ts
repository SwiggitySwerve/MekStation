import {
  getEncounterRepository,
  resetEncounterRepository,
} from '@/services/encounter/EncounterRepository';
import { ForceRepository } from '@/services/forces/ForceRepository';
import { ForceErrorCode } from '@/services/forces/ForceRepository.types';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  ForceType,
  ForceStatus,
  ForcePosition,
  type ICreateForceRequest,
} from '@/types/force';

function createTestPilot(id: string): void {
  const db = getSQLiteService().getDatabase();
  db.prepare(
    `
        INSERT INTO pilots (id, name, gunnery, piloting, type, status, created_at, updated_at)
        VALUES (?, ?, 4, 5, 'persistent', 'active', datetime('now'), datetime('now'))
      `,
  ).run(id, `Test Pilot ${id}`);
}

describe('ForceRepository', () => {
  let repository: ForceRepository;

  beforeEach(() => {
    // Reset SQLite singleton and the repository that remembers its tables
    resetSQLiteService();
    resetEncounterRepository();

    getSQLiteService({ path: ':memory:' }).initialize();

    repository = new ForceRepository();
  });

  afterEach(() => {
    resetSQLiteService();
  });

  describe('initialize', () => {
    it('should be idempotent (can be called multiple times)', () => {
      repository.initialize();
      repository.initialize();
      repository.initialize();

      // Should not throw
      const forces = repository.getAllForces();
      expect(forces).toEqual([]);
    });
  });

  describe('createForce', () => {
    it('should create a new lance force with 4 empty assignments', () => {
      const request: ICreateForceRequest = {
        name: 'Alpha Lance',
        forceType: ForceType.Lance,
        affiliation: 'House Steiner',
        description: 'Recon lance',
      };

      const result = repository.createForce(request);

      expect(result.success).toBe(true);
      expect(result.id).toBeDefined();
      expect(result.id).toMatch(/^force-/);

      // Verify force was created
      const force = repository.getForceById(result.id!);
      expect(force).not.toBeNull();
      expect(force?.name).toBe('Alpha Lance');
      expect(force?.forceType).toBe(ForceType.Lance);
      expect(force?.affiliation).toBe('House Steiner');
      expect(force?.description).toBe('Recon lance');
      expect(force?.status).toBe(ForceStatus.Active);
      expect(force?.assignments.length).toBe(4);
    });

    it.each([
      [ForceType.Lance, 4],
      [ForceType.Star, 5],
      [ForceType.Level_II, 6],
      [ForceType.Binary, 10],
      [ForceType.Company, 12],
      [ForceType.Custom, 4],
    ])('should create a %s force with %i empty slots', (forceType, slots) => {
      const result = repository.createForce({ name: 'Sized', forceType });

      expect(result.success).toBe(true);
      const force = repository.getForceById(result.id!);
      expect(force?.assignments.length).toBe(slots);
    });

    it('should create empty slots, the first Lead and the others Member', () => {
      const result = repository.createForce({
        name: 'Empty Lance',
        forceType: ForceType.Lance,
      });
      const force = repository.getForceById(result.id!);

      expect(
        force!.assignments.map(({ position, pilotId, unitId }) => ({
          position,
          pilotId,
          unitId,
        })),
      ).toEqual(
        [
          ForcePosition.Lead,
          ForcePosition.Member,
          ForcePosition.Member,
          ForcePosition.Member,
        ].map((position) => ({ position, pilotId: null, unitId: null })),
      );
    });

    it('should create force with parent ID', () => {
      // Create parent company
      const parentResult = repository.createForce({
        name: 'Parent Company',
        forceType: ForceType.Company,
      });

      // Create child lance
      const childResult = repository.createForce({
        name: 'Child Lance',
        forceType: ForceType.Lance,
        parentId: parentResult.id,
      });

      expect(childResult.success).toBe(true);

      const childForce = repository.getForceById(childResult.id!);
      expect(childForce?.parentId).toBe(parentResult.id);

      const parentForce = repository.getForceById(parentResult.id!);
      expect(parentForce?.childIds).toContain(childResult.id);
    });

    it('should set timestamps on creation', () => {
      const beforeCreate = new Date().toISOString();

      const result = repository.createForce({
        name: 'Timestamped Force',
        forceType: ForceType.Lance,
      });

      const afterCreate = new Date().toISOString();

      const force = repository.getForceById(result.id!);
      expect(force?.createdAt).toBeDefined();
      expect(force?.updatedAt).toBeDefined();
      expect(force!.createdAt >= beforeCreate).toBe(true);
      expect(force!.createdAt <= afterCreate).toBe(true);
      expect(force?.createdAt).toBe(force?.updatedAt);
    });
  });

  describe('getForceById', () => {
    it('should return null for non-existent force', () => {
      const force = repository.getForceById('non-existent-id');
      expect(force).toBeNull();
    });

    it('should return the force after creation', () => {
      const result = repository.createForce({
        name: 'Test Force',
        forceType: ForceType.Lance,
        affiliation: 'Test Affiliation',
      });

      const force = repository.getForceById(result.id!);

      expect(force).not.toBeNull();
      expect(force?.id).toBe(result.id);
      expect(force?.name).toBe('Test Force');
      expect(force?.forceType).toBe(ForceType.Lance);
      expect(force?.affiliation).toBe('Test Affiliation');
    });

    it('should include calculated stats', () => {
      const result = repository.createForce({
        name: 'Stats Test',
        forceType: ForceType.Lance,
      });

      const force = repository.getForceById(result.id!);

      expect(force?.stats).toBeDefined();
      expect(force?.stats.totalBV).toBe(0);
      expect(force?.stats.totalTonnage).toBe(0);
      expect(force?.stats.assignedPilots).toBe(0);
      expect(force?.stats.assignedUnits).toBe(0);
      expect(force?.stats.emptySlots).toBe(4);
      expect(force?.stats.averageSkill).toBeNull();
    });
  });

  describe('getForceByAssignmentId', () => {
    it('should return the owning force via primary-key lookup without scanning all forces', () => {
      repository.createForce({
        name: 'Unrelated Force A',
        forceType: ForceType.Lance,
      });
      const targetResult = repository.createForce({
        name: 'Owning Force',
        forceType: ForceType.Lance,
      });
      repository.createForce({
        name: 'Unrelated Force B',
        forceType: ForceType.Star,
      });

      const db = getSQLiteService().getDatabase();
      const slotRows = db
        .prepare(
          'SELECT id FROM force_assignments WHERE force_id = ? ORDER BY slot',
        )
        .all(targetResult.id!) as Array<{ id: string }>;

      const getAllForcesSpy = jest.spyOn(repository, 'getAllForces');
      const getForceByIdSpy = jest.spyOn(repository, 'getForceById');

      const prepare = jest.spyOn(db, 'prepare');
      const force = repository.getForceByAssignmentId(slotRows[2].id);
      const lookup = prepare.mock.calls
        .map(([sql]) => sql)
        .find((sql) => /FROM\s+force_assignments\s+WHERE\s+id\s*=/i.test(sql));
      prepare.mockRestore();
      expect(lookup).toBeDefined();
      const plan = db
        .prepare(`EXPLAIN QUERY PLAN ${lookup}`)
        .all(slotRows[2].id) as Array<{ detail: string }>;
      expect(plan.some(({ detail }) => /^SCAN\b/i.test(detail))).toBe(false);
      expect(plan.some(({ detail }) => /\bSEARCH\b/i.test(detail))).toBe(true);

      expect(force).not.toBeNull();
      expect(force?.id).toBe(targetResult.id);
      expect(force?.name).toBe('Owning Force');
      expect(force?.assignments[2].id).toBe(slotRows[2].id);
      expect(getAllForcesSpy).not.toHaveBeenCalled();
      expect(getForceByIdSpy).toHaveBeenCalledTimes(1);
      expect(getForceByIdSpy).toHaveBeenCalledWith(targetResult.id);
    });

    it('should return null for an unknown assignment ID without querying forces', () => {
      repository.createForce({
        name: 'Existing Force',
        forceType: ForceType.Lance,
      });

      const getAllForcesSpy = jest.spyOn(repository, 'getAllForces');
      const getForceByIdSpy = jest.spyOn(repository, 'getForceById');

      const force = repository.getForceByAssignmentId('assign-missing-id');

      expect(force).toBeNull();
      expect(getAllForcesSpy).not.toHaveBeenCalled();
      expect(getForceByIdSpy).not.toHaveBeenCalled();
    });

    it('should reflect live canonical unit stats resolver updates on consecutive lookups', () => {
      const targetResult = repository.createForce({
        name: 'Fresh Resolver Force',
        forceType: ForceType.Lance,
      });
      const created = repository.getForceById(targetResult.id!)!;
      repository.updateAssignment(created.assignments[0].id, {
        unitId: 'atlas-as7-d',
      });

      repository.setCanonicalUnitStatsResolver(() => ({
        bv: 1897,
        tonnage: 100,
      }));
      const first = repository.getForceByAssignmentId(
        created.assignments[0].id,
      );
      expect(first?.stats.totalBV).toBe(1897);

      repository.setCanonicalUnitStatsResolver(() => ({
        bv: 2100,
        tonnage: 100,
      }));
      const second = repository.getForceByAssignmentId(
        created.assignments[0].id,
      );
      expect(second?.stats.totalBV).toBe(2100);
    });
  });

  describe('getAllForces', () => {
    it('should return all forces', () => {
      repository.createForce({ name: 'Force A', forceType: ForceType.Lance });
      repository.createForce({ name: 'Force B', forceType: ForceType.Star });
      repository.createForce({
        name: 'Force C',
        forceType: ForceType.Level_II,
      });

      const forces = repository.getAllForces();

      expect(forces.length).toBe(3);
      expect(forces.some((f) => f.name === 'Force A')).toBe(true);
      expect(forces.some((f) => f.name === 'Force B')).toBe(true);
      expect(forces.some((f) => f.name === 'Force C')).toBe(true);
    });
  });

  describe('getChildForces', () => {
    it('should return empty array for force with no children', () => {
      const result = repository.createForce({
        name: 'Lonely Force',
        forceType: ForceType.Lance,
      });

      const children = repository.getChildForces(result.id!);
      expect(children).toEqual([]);
    });

    it('should return empty array for non-existent parent', () => {
      const children = repository.getChildForces('non-existent-id');
      expect(children).toEqual([]);
    });

    it('should return child forces', () => {
      // Create parent
      const parentResult = repository.createForce({
        name: 'Parent Battalion',
        forceType: ForceType.Battalion,
      });

      // Create children
      repository.createForce({
        name: 'Alpha Company',
        forceType: ForceType.Company,
        parentId: parentResult.id,
      });

      repository.createForce({
        name: 'Beta Company',
        forceType: ForceType.Company,
        parentId: parentResult.id,
      });

      const children = repository.getChildForces(parentResult.id!);

      expect(children.length).toBe(2);
      expect(children.some((f) => f.name === 'Alpha Company')).toBe(true);
      expect(children.some((f) => f.name === 'Beta Company')).toBe(true);
    });

    it('should return children ordered by name', () => {
      const parentResult = repository.createForce({
        name: 'Parent',
        forceType: ForceType.Company,
      });

      repository.createForce({
        name: 'Charlie Lance',
        forceType: ForceType.Lance,
        parentId: parentResult.id,
      });

      repository.createForce({
        name: 'Alpha Lance',
        forceType: ForceType.Lance,
        parentId: parentResult.id,
      });

      repository.createForce({
        name: 'Bravo Lance',
        forceType: ForceType.Lance,
        parentId: parentResult.id,
      });

      const children = repository.getChildForces(parentResult.id!);

      expect(children[0].name).toBe('Alpha Lance');
      expect(children[1].name).toBe('Bravo Lance');
      expect(children[2].name).toBe('Charlie Lance');
    });
  });

  describe('updateForce', () => {
    it('should update force name', () => {
      const result = repository.createForce({
        name: 'Original Name',
        forceType: ForceType.Lance,
      });

      const updateResult = repository.updateForce(result.id!, {
        name: 'Updated Name',
      });

      expect(updateResult.success).toBe(true);
      expect(updateResult.id).toBe(result.id);

      const force = repository.getForceById(result.id!);
      expect(force?.name).toBe('Updated Name');
    });

    it('should clear affiliation when set to empty string', () => {
      const result = repository.createForce({
        name: 'Clear Affiliation Test',
        forceType: ForceType.Lance,
        affiliation: 'House Liao',
      });

      repository.updateForce(result.id!, {
        affiliation: '',
      });

      const force = repository.getForceById(result.id!);
      expect(force?.affiliation).toBe('');
    });

    it('should update parentId', () => {
      const parentResult = repository.createForce({
        name: 'New Parent',
        forceType: ForceType.Company,
      });

      const childResult = repository.createForce({
        name: 'Orphan Lance',
        forceType: ForceType.Lance,
      });

      repository.updateForce(childResult.id!, {
        parentId: parentResult.id,
      });

      const childForce = repository.getForceById(childResult.id!);
      expect(childForce?.parentId).toBe(parentResult.id);

      const parentForce = repository.getForceById(parentResult.id!);
      expect(parentForce?.childIds).toContain(childResult.id);
    });

    it('should remove parentId when set to null', () => {
      const parentResult = repository.createForce({
        name: 'Parent',
        forceType: ForceType.Company,
      });

      const childResult = repository.createForce({
        name: 'Child',
        forceType: ForceType.Lance,
        parentId: parentResult.id,
      });

      repository.updateForce(childResult.id!, {
        parentId: null,
      });

      const childForce = repository.getForceById(childResult.id!);
      expect(childForce?.parentId).toBeUndefined();
    });

    it('should update updatedAt timestamp', async () => {
      const result = repository.createForce({
        name: 'Timestamp Test',
        forceType: ForceType.Lance,
      });

      const forceBefore = repository.getForceById(result.id!);
      const updatedBefore = forceBefore?.updatedAt;

      // Wait briefly to ensure timestamp difference
      await new Promise((resolve) => setTimeout(resolve, 10));

      repository.updateForce(result.id!, {
        name: 'New Name',
      });

      const forceAfter = repository.getForceById(result.id!);
      expect(forceAfter!.updatedAt > updatedBefore!).toBe(true);
      // The force should have the new name
      expect(forceAfter?.name).toBe('New Name');
    });

    it('should update multiple fields at once', () => {
      const result = repository.createForce({
        name: 'Multi Update',
        forceType: ForceType.Lance,
      });

      repository.updateForce(result.id!, {
        name: 'New Name',
        forceType: ForceType.Star,
        status: ForceStatus.Transit,
        affiliation: 'Clan Wolf',
        description: 'Updated description',
      });

      const force = repository.getForceById(result.id!);
      expect(force?.name).toBe('New Name');
      expect(force?.forceType).toBe(ForceType.Star);
      expect(force?.status).toBe(ForceStatus.Transit);
      expect(force?.affiliation).toBe('Clan Wolf');
      expect(force?.description).toBe('Updated description');
    });

    it('should prevent circular hierarchy (self-reference)', () => {
      const result = repository.createForce({
        name: 'Self Loop',
        forceType: ForceType.Lance,
      });

      const updateResult = repository.updateForce(result.id!, {
        parentId: result.id,
      });

      expect(updateResult.success).toBe(false);
      expect(updateResult.errorCode).toBe(ForceErrorCode.CircularHierarchy);
    });

    it('should prevent circular hierarchy (indirect loop)', () => {
      // Create A -> B -> C hierarchy
      const aResult = repository.createForce({
        name: 'Force A',
        forceType: ForceType.Battalion,
      });

      const bResult = repository.createForce({
        name: 'Force B',
        forceType: ForceType.Company,
        parentId: aResult.id,
      });

      const cResult = repository.createForce({
        name: 'Force C',
        forceType: ForceType.Lance,
        parentId: bResult.id,
      });

      // Try to set A's parent to C (would create C -> A -> B -> C loop)
      const updateResult = repository.updateForce(aResult.id!, {
        parentId: cResult.id,
      });

      expect(updateResult.success).toBe(false);
      expect(updateResult.errorCode).toBe(ForceErrorCode.CircularHierarchy);
    });
  });

  describe('deleteForce', () => {
    it('should delete existing force', () => {
      const result = repository.createForce({
        name: 'To Delete',
        forceType: ForceType.Lance,
      });

      const deleteResult = repository.deleteForce(result.id!);

      expect(deleteResult.success).toBe(true);

      const force = repository.getForceById(result.id!);
      expect(force).toBeNull();
    });

    it('should delete force assignments', () => {
      const result = repository.createForce({
        name: 'Delete Assignments',
        forceType: ForceType.Lance,
      });

      const forceBefore = repository.getForceById(result.id!);
      expect(forceBefore?.assignments.length).toBe(4);

      repository.deleteForce(result.id!);

      // Verify assignments are deleted by checking database directly
      const db = getSQLiteService().getDatabase();
      const assignments = db
        .prepare('SELECT * FROM force_assignments WHERE force_id = ?')
        .all(result.id);
      expect(assignments.length).toBe(0);
    });

    it('should set children parent to null on delete', () => {
      const parentResult = repository.createForce({
        name: 'Parent To Delete',
        forceType: ForceType.Company,
      });

      const childResult = repository.createForce({
        name: 'Orphaned Child',
        forceType: ForceType.Lance,
        parentId: parentResult.id,
      });

      repository.deleteForce(parentResult.id!);

      const childForce = repository.getForceById(childResult.id!);
      expect(childForce).not.toBeNull();
      expect(childForce?.parentId).toBeUndefined();
    });

    it('should succeed for non-existent force (idempotent)', () => {
      const deleteResult = repository.deleteForce('non-existent-id');
      expect(deleteResult.success).toBe(true);
    });
  });

  describe('deleteForce — encounters that name the force', () => {
    /** An encounter that names the force on one side; returns its id. */
    function insertEncounterWithForce(
      forceId: string,
      slot: 'player' | 'opponent',
    ): string {
      const encounters = getEncounterRepository();
      const { id } = encounters.createEncounter({ name: 'Names a force' });
      encounters.updateEncounter(
        id!,
        slot === 'player'
          ? { playerForceId: forceId }
          : { opponentForceId: forceId },
      );
      return id!;
    }

    function readForceRef(id: string, slot: 'player' | 'opponent') {
      const db = getSQLiteService().getDatabase();
      const column = `${slot}_force_json`;
      const row = db
        .prepare(`SELECT ${column} FROM encounters WHERE id = ?`)
        .get(id) as Record<string, string | null> | undefined;
      return row?.[column] ?? null;
    }

    function forceRowExists(id: string): boolean {
      const db = getSQLiteService().getDatabase();
      const row = db.prepare('SELECT id FROM forces WHERE id = ?').get(id);
      return !!row;
    }

    beforeEach(() => {
      getEncounterRepository().initialize();
    });

    it('deletes a force not referenced by any encounter — encounters unchanged', () => {
      // Encounter referencing a DIFFERENT force should be untouched.
      const keepResult = repository.createForce({
        name: 'Keep',
        forceType: ForceType.Lance,
      });
      const dropResult = repository.createForce({
        name: 'Drop',
        forceType: ForceType.Lance,
      });
      const untouched = insertEncounterWithForce(keepResult.id!, 'player');

      const deleteResult = repository.deleteForce(dropResult.id!);

      expect(deleteResult.success).toBe(true);
      expect(forceRowExists(dropResult.id!)).toBe(false);
      // Untouched encounter still references the OTHER force
      const ref = readForceRef(untouched, 'player');
      expect(ref).not.toBeNull();
      expect(JSON.parse(ref!)).toMatchObject({ forceId: keepResult.id });
    });

    it('cascade-NULLs every encounter slot (player + opponent) when the force is deleted', () => {
      // Create a force, then plant 3 encounter references at it (mix of
      // player/opponent slots), then delete.
      const target = repository.createForce({
        name: 'Target',
        forceType: ForceType.Lance,
      });

      const firstPlayer = insertEncounterWithForce(target.id!, 'player');
      const secondPlayer = insertEncounterWithForce(target.id!, 'player');
      const opponent = insertEncounterWithForce(target.id!, 'opponent');

      const deleteResult = repository.deleteForce(target.id!);

      expect(deleteResult.success).toBe(true);
      expect(forceRowExists(target.id!)).toBe(false);
      // All 3 encounter slots NULL
      expect(readForceRef(firstPlayer, 'player')).toBeNull();
      expect(readForceRef(secondPlayer, 'player')).toBeNull();
      expect(readForceRef(opponent, 'opponent')).toBeNull();
    });

    it('keeps the force when clearing its encounters fails', () => {
      const target = repository.createForce({
        name: 'Rollback Target',
        forceType: ForceType.Lance,
      });

      const rollback = insertEncounterWithForce(target.id!, 'player');

      getEncounterRepository().clearForceReference = () => {
        throw new Error('Simulated cascade failure');
      };

      const deleteResult = repository.deleteForce(target.id!);

      // Outer transaction caught the throw; result reports the error.
      expect(deleteResult.success).toBe(false);
      expect(deleteResult.error).toContain('Simulated cascade failure');

      // Force row STILL present — atomic rollback held.
      expect(forceRowExists(target.id!)).toBe(true);

      // Encounter row also untouched — the failure came before any UPDATE landed.
      const ref = readForceRef(rollback, 'player');
      expect(ref).not.toBeNull();
      expect(JSON.parse(ref!)).toMatchObject({ forceId: target.id });
    });
  });

  describe('updateAssignment', () => {
    it.each([
      [
        'an update',
        () =>
          repository.updateAssignment('assign-does-not-exist', {
            unitId: 'atlas-as7-d',
          }),
      ],
      ['a clear', () => repository.clearAssignment('assign-does-not-exist')],
    ])('reports %s of an assignment that does not exist', (_label, write) => {
      expect(write()).toEqual({
        success: false,
        error: 'Assignment not found',
        errorCode: ForceErrorCode.NotFound,
      });
    });

    it('should update pilot ID', () => {
      // Create a test pilot first (FK constraint requires valid pilot)
      createTestPilot('pilot-123');

      const forceResult = repository.createForce({
        name: 'Assignment Test',
        forceType: ForceType.Lance,
      });

      const force = repository.getForceById(forceResult.id!);
      const assignmentId = force!.assignments[0].id;

      const updateResult = repository.updateAssignment(assignmentId, {
        pilotId: 'pilot-123',
      });

      expect(updateResult.success).toBe(true);
      expect(updateResult.id).toBe(assignmentId);

      const updatedForce = repository.getForceById(forceResult.id!);
      expect(updatedForce?.assignments[0].pilotId).toBe('pilot-123');
    });

    it('T1: carries the roster link with its unit through update, swap, reassign and clear', () => {
      const forceResult = repository.createForce({
        name: 'Roster Link Test',
        forceType: ForceType.Lance,
      });
      const [first, second] = repository.getForceById(
        forceResult.id!,
      )!.assignments;

      repository.updateAssignment(first.id, {
        unitId: 'atlas-as7-d',
        rosterUnitId: 'roster-a',
      });
      repository.updateAssignment(second.id, { unitId: 'locust-lct-1v' });
      let assignments = repository.getForceById(forceResult.id!)!.assignments;
      expect(assignments[0].rosterUnitId).toBe('roster-a');
      expect(assignments[1]).not.toHaveProperty('rosterUnitId');

      // The link travels with the unit, never stays with the slot.
      repository.swapAssignments(first.id, second.id);
      assignments = repository.getForceById(forceResult.id!)!.assignments;
      expect(assignments[0]).toMatchObject({ unitId: 'locust-lct-1v' });
      expect(assignments[0]).not.toHaveProperty('rosterUnitId');
      expect(assignments[1]).toMatchObject({
        unitId: 'atlas-as7-d',
        rosterUnitId: 'roster-a',
      });

      // Reassigning the unit without a link drops the stale one.
      repository.updateAssignment(second.id, { unitId: 'hunchback-hbk-4g' });
      expect(
        repository.getForceById(forceResult.id!)!.assignments[1],
      ).not.toHaveProperty('rosterUnitId');

      repository.updateAssignment(second.id, {
        unitId: 'atlas-as7-d',
        rosterUnitId: 'roster-a',
      });
      repository.clearAssignment(second.id);
      expect(
        repository.getForceById(forceResult.id!)!.assignments[1],
      ).not.toHaveProperty('rosterUnitId');
    });

    it('T1: adds the roster link column to a table created before it existed', () => {
      const db = getSQLiteService().getDatabase();
      db.exec('DROP TABLE IF EXISTS force_assignments');
      db.exec(`
        CREATE TABLE force_assignments (
          id TEXT PRIMARY KEY,
          force_id TEXT NOT NULL,
          pilot_id TEXT,
          unit_id TEXT,
          position TEXT NOT NULL DEFAULT 'member',
          slot INTEGER NOT NULL,
          notes TEXT
        )
      `);
      const legacy = new ForceRepository();
      legacy.initialize();
      const columns = db.pragma('table_info(force_assignments)') as {
        name: string;
      }[];
      expect(columns.map((column) => column.name)).toContain('roster_unit_id');
    });

    it('should update notes with empty string', () => {
      const forceResult = repository.createForce({
        name: 'Clear Notes Test',
        forceType: ForceType.Lance,
      });

      const force = repository.getForceById(forceResult.id!);
      const assignmentId = force!.assignments[0].id;

      // Add notes first
      repository.updateAssignment(assignmentId, {
        notes: 'Some notes',
      });

      // Update with empty string
      repository.updateAssignment(assignmentId, {
        notes: '',
      });

      const updatedForce = repository.getForceById(forceResult.id!);
      expect(updatedForce?.assignments[0].notes).toBe('');
    });

    it('should update multiple fields at once', () => {
      // Create a test pilot first (FK constraint requires valid pilot)
      createTestPilot('pilot-multi');

      const forceResult = repository.createForce({
        name: 'Multi Field Update',
        forceType: ForceType.Lance,
      });

      const force = repository.getForceById(forceResult.id!);
      const assignmentId = force!.assignments[0].id;

      repository.updateAssignment(assignmentId, {
        pilotId: 'pilot-multi',
        unitId: 'unit-multi',
        position: ForcePosition.Commander,
        notes: 'Commanding officer',
      });

      const updatedForce = repository.getForceById(forceResult.id!);
      const assignment = updatedForce?.assignments[0];
      expect(assignment?.pilotId).toBe('pilot-multi');
      expect(assignment?.unitId).toBe('unit-multi');
      expect(assignment?.position).toBe(ForcePosition.Commander);
      expect(assignment?.notes).toBe('Commanding officer');
    });

    it('should return error when no updates provided', () => {
      const forceResult = repository.createForce({
        name: 'No Update Test',
        forceType: ForceType.Lance,
      });

      const force = repository.getForceById(forceResult.id!);
      const assignmentId = force!.assignments[0].id;

      const updateResult = repository.updateAssignment(assignmentId, {});

      expect(updateResult.success).toBe(false);
      expect(updateResult.errorCode).toBe(ForceErrorCode.ValidationError);
      expect(updateResult.error).toBe('No updates provided');
    });

    it('should update calculated stats after assignment changes', () => {
      // Create a test pilot first (FK constraint requires valid pilot)
      createTestPilot('pilot-1');

      const forceResult = repository.createForce({
        name: 'Stats Update Test',
        forceType: ForceType.Lance,
      });

      let force = repository.getForceById(forceResult.id!);
      expect(force?.stats.assignedPilots).toBe(0);
      expect(force?.stats.assignedUnits).toBe(0);
      expect(force?.stats.emptySlots).toBe(4);

      // Assign pilot to first slot
      repository.updateAssignment(force!.assignments[0].id, {
        pilotId: 'pilot-1',
      });

      force = repository.getForceById(forceResult.id!);
      expect(force?.stats.assignedPilots).toBe(1);
      expect(force?.stats.emptySlots).toBe(3);

      // Assign unit to first slot
      repository.updateAssignment(force!.assignments[0].id, {
        unitId: 'unit-1',
      });

      force = repository.getForceById(forceResult.id!);
      expect(force?.stats.assignedUnits).toBe(1);
      expect(force?.stats.emptySlots).toBe(3);
    });
  });

  describe('swapAssignments', () => {
    it('should swap pilot and unit between two assignments', () => {
      // Create test pilots (FK constraint requires valid pilots)
      createTestPilot('pilot-A');
      createTestPilot('pilot-B');

      const forceResult = repository.createForce({
        name: 'Swap Test',
        forceType: ForceType.Lance,
      });

      let force = repository.getForceById(forceResult.id!);
      const assign1Id = force!.assignments[0].id;
      const assign2Id = force!.assignments[1].id;

      // Set up assignments
      repository.updateAssignment(assign1Id, {
        pilotId: 'pilot-A',
        unitId: 'unit-A',
      });
      repository.updateAssignment(assign2Id, {
        pilotId: 'pilot-B',
        unitId: 'unit-B',
      });

      // Swap
      const swapResult = repository.swapAssignments(assign1Id, assign2Id);

      expect(swapResult.success).toBe(true);

      force = repository.getForceById(forceResult.id!);
      expect(force?.assignments[0].pilotId).toBe('pilot-B');
      expect(force?.assignments[0].unitId).toBe('unit-B');
      expect(force?.assignments[1].pilotId).toBe('pilot-A');
      expect(force?.assignments[1].unitId).toBe('unit-A');
    });

    it('should swap with empty assignment', () => {
      // Create test pilot (FK constraint requires valid pilot)
      createTestPilot('pilot-only');

      const forceResult = repository.createForce({
        name: 'Swap Empty Test',
        forceType: ForceType.Lance,
      });

      let force = repository.getForceById(forceResult.id!);
      const assign1Id = force!.assignments[0].id;
      const assign2Id = force!.assignments[1].id;

      // Only set up first assignment
      repository.updateAssignment(assign1Id, {
        pilotId: 'pilot-only',
        unitId: 'unit-only',
      });

      // Swap
      repository.swapAssignments(assign1Id, assign2Id);

      force = repository.getForceById(forceResult.id!);
      expect(force?.assignments[0].pilotId).toBeNull();
      expect(force?.assignments[0].unitId).toBeNull();
      expect(force?.assignments[1].pilotId).toBe('pilot-only');
      expect(force?.assignments[1].unitId).toBe('unit-only');
    });

    it.each([
      ['first', 'non-existent-1', undefined],
      ['second', undefined, 'non-existent-2'],
      ['both', 'non-existent-1', 'non-existent-2'],
    ])('should return error if missing: %s', (_, first, second) => {
      const forceResult = repository.createForce({
        name: 'Invalid Swap',
        forceType: ForceType.Lance,
      });

      const force = repository.getForceById(forceResult.id!);
      const validId = force!.assignments[0].id;

      const swapResult = repository.swapAssignments(
        first ?? validId,
        second ?? validId,
      );

      expect(swapResult.success).toBe(false);
      expect(swapResult.errorCode).toBe(ForceErrorCode.NotFound);
    });
  });

  describe('clearAssignment', () => {
    it('should clear pilot and unit from assignment', () => {
      // Create test pilot (FK constraint requires valid pilot)
      createTestPilot('pilot-to-clear');

      const forceResult = repository.createForce({
        name: 'Clear Test',
        forceType: ForceType.Lance,
      });

      let force = repository.getForceById(forceResult.id!);
      const assignmentId = force!.assignments[0].id;

      // Set up assignment
      repository.updateAssignment(assignmentId, {
        pilotId: 'pilot-to-clear',
        unitId: 'unit-to-clear',
      });

      // Clear
      const clearResult = repository.clearAssignment(assignmentId);

      expect(clearResult.success).toBe(true);
      expect(clearResult.id).toBe(assignmentId);

      force = repository.getForceById(forceResult.id!);
      expect(force?.assignments[0].pilotId).toBeNull();
      expect(force?.assignments[0].unitId).toBeNull();
    });

    it('should preserve position and notes when clearing', () => {
      // Create test pilot (FK constraint requires valid pilot)
      createTestPilot('pilot-x');

      const forceResult = repository.createForce({
        name: 'Preserve Test',
        forceType: ForceType.Lance,
      });

      let force = repository.getForceById(forceResult.id!);
      const assignmentId = force!.assignments[0].id;

      // First update position and notes separately (they don't require pilot FK)
      repository.updateAssignment(assignmentId, {
        position: ForcePosition.Commander,
        notes: 'Important notes',
      });

      // Then assign pilot and unit
      repository.updateAssignment(assignmentId, {
        pilotId: 'pilot-x',
        unitId: 'unit-x',
      });

      // Clear
      repository.clearAssignment(assignmentId);

      force = repository.getForceById(forceResult.id!);
      const assignment = force?.assignments[0];
      expect(assignment?.pilotId).toBeNull();
      expect(assignment?.unitId).toBeNull();
      // Position and notes should be preserved
      expect(assignment?.position).toBe(ForcePosition.Commander);
      expect(assignment?.notes).toBe('Important notes');
    });

    it('should succeed for already empty assignment', () => {
      const forceResult = repository.createForce({
        name: 'Already Empty',
        forceType: ForceType.Lance,
      });

      const force = repository.getForceById(forceResult.id!);
      const assignmentId = force!.assignments[0].id;

      const clearResult = repository.clearAssignment(assignmentId);

      expect(clearResult.success).toBe(true);
    });

    it('should update stats after clearing', () => {
      // Create test pilot (FK constraint requires valid pilot)
      createTestPilot('pilot-stats');

      const forceResult = repository.createForce({
        name: 'Stats Clear Test',
        forceType: ForceType.Lance,
      });

      let force = repository.getForceById(forceResult.id!);
      const assignmentId = force!.assignments[0].id;

      // Assign pilot and unit
      repository.updateAssignment(assignmentId, {
        pilotId: 'pilot-stats',
        unitId: 'unit-stats',
      });

      force = repository.getForceById(forceResult.id!);
      expect(force?.stats.assignedPilots).toBe(1);
      expect(force?.stats.assignedUnits).toBe(1);

      // Clear
      repository.clearAssignment(assignmentId);

      force = repository.getForceById(forceResult.id!);
      expect(force?.stats.assignedPilots).toBe(0);
      expect(force?.stats.assignedUnits).toBe(0);
      expect(force?.stats.emptySlots).toBe(4);
    });
  });

  describe('edge cases', () => {
    it('should handle special characters in force name', () => {
      const result = repository.createForce({
        name: "Wolf's Dragoons - Alpha & Beta",
        forceType: ForceType.Lance,
        description: 'Unit with "quotes" and \'apostrophes\'',
      });

      expect(result.success).toBe(true);

      const force = repository.getForceById(result.id!);
      expect(force?.name).toBe("Wolf's Dragoons - Alpha & Beta");
      expect(force?.description).toBe('Unit with "quotes" and \'apostrophes\'');
    });
  });
});
