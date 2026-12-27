import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  PilotType,
  PilotStatus,
  type IPilot,
  type ICreatePilotOptions,
  DEFAULT_PILOT_SKILLS,
} from '@/types/pilot';

import {
  type PilotRepository,
  getPilotRepository,
  resetPilotRepository,
  PilotErrorCode,
} from '../PilotRepository';

describe('PilotRepository', () => {
  let repository: PilotRepository;

  // Helper to create valid pilot options
  const createPilotOptions = (
    overrides: Partial<ICreatePilotOptions> = {},
  ): ICreatePilotOptions => ({
    identity: {
      name: 'Test Pilot',
      callsign: 'Tester',
      affiliation: 'Davion',
      portrait: 'portrait-001',
      background: 'A test pilot background',
    },
    type: PilotType.Persistent,
    skills: DEFAULT_PILOT_SKILLS,
    ...overrides,
  });

  beforeEach(() => {
    resetSQLiteService();
    resetPilotRepository();
    getSQLiteService({ path: ':memory:' }).initialize();
    repository = getPilotRepository();
  });

  afterEach(() => {
    resetSQLiteService();
    resetPilotRepository();
  });

  describe('create', () => {
    it('should create a new pilot with default skills', () => {
      const options = createPilotOptions();
      const result = repository.create(options);

      expect(result.success).toBe(true);
      expect(result.id).toBeDefined();
      expect(result.id).toMatch(/^pilot-/);
    });

    it('should create a pilot with custom skills', () => {
      const options = createPilotOptions({
        skills: { gunnery: 3, piloting: 4 },
      });
      const result = repository.create(options);

      expect(result.success).toBe(true);

      const pilot = repository.getById(result.id!);
      expect(pilot?.id).toBe(result.id);
      expect(pilot?.skills.gunnery).toBe(3);
      expect(pilot?.skills.piloting).toBe(4);
    });

    it('should create a pilot with starting XP', () => {
      const options = createPilotOptions({
        startingXp: 100,
      });
      const result = repository.create(options);

      expect(result.success).toBe(true);

      const pilot = repository.getById(result.id!);
      expect(pilot?.career?.xp).toBe(100);
      expect(pilot?.career?.totalXpEarned).toBe(100);
    });

    it('should create a pilot with initial abilities', () => {
      const options = createPilotOptions({
        abilityIds: ['marksman', 'dodge'],
      });
      const result = repository.create(options);

      expect(result.success).toBe(true);

      const pilot = repository.getById(result.id!);
      expect(pilot?.abilities).toHaveLength(2);
      expect(pilot?.abilities.map((a) => a.abilityId)).toContain('marksman');
      expect(pilot?.abilities.map((a) => a.abilityId)).toContain('dodge');
    });

    it('should create a pilot with a rank', () => {
      const options = createPilotOptions({
        rank: 'Lieutenant',
      });
      const result = repository.create(options);

      expect(result.success).toBe(true);

      const pilot = repository.getById(result.id!);
      expect(pilot?.career?.rank).toBe('Lieutenant');
    });

    it('should create a pilot with all identity fields', () => {
      const options = createPilotOptions({
        identity: {
          name: 'John Smith',
          callsign: 'Ghost',
          affiliation: 'Steiner',
          portrait: 'portrait-123',
          background: 'Veteran of the Clan Invasion',
        },
      });
      const result = repository.create(options);

      expect(result.success).toBe(true);

      const pilot = repository.getById(result.id!);
      expect(pilot?.name).toBe('John Smith');
      expect(pilot?.callsign).toBe('Ghost');
      expect(pilot?.affiliation).toBe('Steiner');
      expect(pilot?.portrait).toBe('portrait-123');
      expect(pilot?.background).toBe('Veteran of the Clan Invasion');
    });

    it('should create a statblock pilot', () => {
      const options = createPilotOptions({
        type: PilotType.Statblock,
      });
      const result = repository.create(options);

      expect(result.success).toBe(true);

      const pilot = repository.getById(result.id!);
      expect(pilot?.type).toBe(PilotType.Statblock);
      // Statblock pilots should not have career data
      expect(pilot?.career).toBeUndefined();
    });

    it('should create a pilot with minimal identity (name only)', () => {
      const options: ICreatePilotOptions = {
        identity: { name: 'Minimal Pilot' },
        type: PilotType.Persistent,
        skills: DEFAULT_PILOT_SKILLS,
      };
      const result = repository.create(options);

      expect(result.success).toBe(true);

      const pilot = repository.getById(result.id!);
      expect(pilot?.name).toBe('Minimal Pilot');
      expect(pilot?.callsign).toBeUndefined();
      expect(pilot?.affiliation).toBeUndefined();
    });

    it('should set initial status to Active', () => {
      const result = repository.create(createPilotOptions());

      const pilot = repository.getById(result.id!);
      expect(pilot?.status).toBe(PilotStatus.Active);
    });

    it('should set initial wounds to 0', () => {
      const result = repository.create(createPilotOptions());

      const pilot = repository.getById(result.id!);
      expect(pilot?.wounds).toBe(0);
    });

    it('should set createdAt and updatedAt timestamps', () => {
      const beforeCreate = new Date().toISOString();
      const result = repository.create(createPilotOptions());
      const afterCreate = new Date().toISOString();

      const pilot = repository.getById(result.id!);
      expect(pilot).not.toBeNull();
      expect(pilot!.createdAt).toBeDefined();
      expect(pilot!.updatedAt).toBeDefined();
      expect(pilot!.createdAt >= beforeCreate).toBe(true);
      expect(pilot!.createdAt <= afterCreate).toBe(true);
    });

    it('should initialize career stats to zero for persistent pilots', () => {
      const result = repository.create(createPilotOptions());

      const pilot = repository.getById(result.id!);
      expect(pilot?.career?.missionsCompleted).toBe(0);
      expect(pilot?.career?.victories).toBe(0);
      expect(pilot?.career?.defeats).toBe(0);
      expect(pilot?.career?.draws).toBe(0);
      expect(pilot?.career?.totalKills).toBe(0);
      expect(pilot?.career?.killRecords).toHaveLength(0);
      expect(pilot?.career?.missionHistory).toHaveLength(0);
    });
  });

  describe('getById', () => {
    it('should return null for non-existent pilot', () => {
      const pilot = repository.getById('non-existent-id');
      expect(pilot).toBeNull();
    });

    it('should return pilot with career data for persistent pilots', () => {
      const createResult = repository.create(
        createPilotOptions({ startingXp: 50 }),
      );

      const pilot = repository.getById(createResult.id!);

      expect(pilot?.career).toBeDefined();
      expect(pilot?.career?.xp).toBe(50);
      expect(pilot?.career?.rank).toBe('MechWarrior'); // Default rank
    });
  });

  describe('update', () => {
    it.each<[string, Partial<IPilot>]>([
      ['name', { name: 'Updated Name' }],
      ['callsign', { callsign: 'NewCallsign' }],
      ['affiliation', { affiliation: 'Liao' }],
      ['portrait', { portrait: 'new-portrait' }],
      ['background', { background: 'New background story' }],
      ['status', { status: PilotStatus.Injured }],
      ['skills', { skills: { gunnery: 2, piloting: 3 } }],
      ['wounds', { wounds: 3 }],
    ])('should update pilot %s', (_field, changes) => {
      const createResult = repository.create(createPilotOptions());
      const updateResult = repository.update(createResult.id!, changes);

      expect(updateResult.success).toBe(true);
      expect(repository.getById(createResult.id!)).toMatchObject(changes);
    });

    it('should update updatedAt timestamp', async () => {
      const createResult = repository.create(createPilotOptions());
      const pilotBefore = repository.getById(createResult.id!);

      // updatedAt should be set and a valid ISO date
      expect(pilotBefore?.updatedAt).toBeDefined();

      await new Promise((resolve) => setTimeout(resolve, 10));
      repository.update(createResult.id!, { name: 'Updated' });

      const pilotAfter = repository.getById(createResult.id!);
      expect(pilotAfter?.updatedAt).toBeDefined();
      expect(pilotAfter!.updatedAt > pilotBefore!.updatedAt).toBe(true);
    });

    it('should return success with no changes when no fields provided', () => {
      const createResult = repository.create(createPilotOptions());
      const updateResult = repository.update(createResult.id!, {});

      expect(updateResult.success).toBe(true);
      expect(updateResult.id).toBe(createResult.id);
    });

    it('should return error for non-existent pilot', () => {
      const result = repository.update('non-existent-id', { name: 'Test' });

      expect(result.success).toBe(false);
      expect(result.errorCode).toBe(PilotErrorCode.NotFound);
    });

    it('should clear optional fields when set to empty string', () => {
      const createResult = repository.create(
        createPilotOptions({
          identity: {
            name: 'Test',
            callsign: 'Original',
          },
        }),
      );

      repository.update(createResult.id!, { callsign: '' });

      const pilot = repository.getById(createResult.id!);
      expect(pilot?.callsign).toBeUndefined();
    });

    it('should update multiple fields at once', () => {
      const createResult = repository.create(createPilotOptions());
      const updateResult = repository.update(createResult.id!, {
        name: 'New Name',
        callsign: 'New Callsign',
        status: PilotStatus.MIA,
        wounds: 2,
      });

      expect(updateResult.success).toBe(true);

      const pilot = repository.getById(createResult.id!);
      expect(pilot?.name).toBe('New Name');
      expect(pilot?.callsign).toBe('New Callsign');
      expect(pilot?.status).toBe(PilotStatus.MIA);
      expect(pilot?.wounds).toBe(2);
    });
  });

  describe('delete', () => {
    it('should delete existing pilot', () => {
      const createResult = repository.create(createPilotOptions());
      const deleteResult = repository.delete(createResult.id!);

      expect(deleteResult.success).toBe(true);
      expect(deleteResult.id).toBe(createResult.id);

      const pilot = repository.getById(createResult.id!);
      expect(pilot).toBeNull();
    });

    it('should return error for non-existent pilot', () => {
      const result = repository.delete('non-existent-id');

      expect(result.success).toBe(false);
      expect(result.errorCode).toBe(PilotErrorCode.NotFound);
    });
  });

  describe('list', () => {
    it('should return empty array when no pilots', () => {
      const pilots = repository.list();
      expect(pilots).toEqual([]);
    });

    it('should return pilots sorted by name', () => {
      repository.create(
        createPilotOptions({ identity: { name: 'Zeta Pilot' } }),
      );
      repository.create(
        createPilotOptions({ identity: { name: 'Alpha Pilot' } }),
      );
      repository.create(
        createPilotOptions({ identity: { name: 'Mike Pilot' } }),
      );

      const pilots = repository.list();

      expect(pilots).toHaveLength(3);
      expect(pilots[0].name).toBe('Alpha Pilot');
      expect(pilots[1].name).toBe('Mike Pilot');
      expect(pilots[2].name).toBe('Zeta Pilot');
    });
  });

  describe('listByStatus', () => {
    beforeEach(() => {
      // Create pilots with different statuses
      repository.create(
        createPilotOptions({ identity: { name: 'Active Pilot 1' } }),
      );
      repository.create(
        createPilotOptions({ identity: { name: 'Active Pilot 2' } }),
      );
      const pilot3 = repository.create(
        createPilotOptions({ identity: { name: 'Injured Pilot' } }),
      );
      const pilot4 = repository.create(
        createPilotOptions({ identity: { name: 'KIA Pilot' } }),
      );

      repository.update(pilot3.id!, { status: PilotStatus.Injured });
      repository.update(pilot4.id!, { status: PilotStatus.KIA });
    });

    it('should return only pilots with matching status', () => {
      const activePilots = repository.listByStatus(PilotStatus.Active);

      expect(activePilots).toHaveLength(2);
      activePilots.forEach((pilot) => {
        expect(pilot.status).toBe(PilotStatus.Active);
      });
    });

    it('should return empty array when no pilots match status', () => {
      const miaPilots = repository.listByStatus(PilotStatus.MIA);

      expect(miaPilots).toHaveLength(0);
    });

    it('should return pilots sorted by name', () => {
      const activePilots = repository.listByStatus(PilotStatus.Active);

      expect(activePilots[0].name).toBe('Active Pilot 1');
      expect(activePilots[1].name).toBe('Active Pilot 2');
    });
  });

  describe('exists', () => {
    it('should return true for existing pilot', () => {
      const createResult = repository.create(createPilotOptions());

      expect(repository.exists(createResult.id!)).toBe(true);
    });

    it('should return false for non-existent pilot', () => {
      expect(repository.exists('non-existent-id')).toBe(false);
    });
  });

  describe('addAbility', () => {
    it('should add ability to pilot', () => {
      const createResult = repository.create(createPilotOptions());
      const addResult = repository.addAbility(createResult.id!, 'marksman');

      expect(addResult.success).toBe(true);

      const pilot = repository.getById(createResult.id!);
      expect(pilot?.abilities).toHaveLength(1);
      expect(pilot?.abilities[0].abilityId).toBe('marksman');
    });

    it('should set acquiredDate on ability', () => {
      const beforeAdd = new Date().toISOString();
      const createResult = repository.create(createPilotOptions());
      repository.addAbility(createResult.id!, 'marksman');
      const afterAdd = new Date().toISOString();

      const pilot = repository.getById(createResult.id!);
      expect(pilot).not.toBeNull();
      expect(pilot!.abilities[0].acquiredDate).toBeDefined();
      expect(pilot!.abilities[0].acquiredDate >= beforeAdd).toBe(true);
      expect(pilot!.abilities[0].acquiredDate <= afterAdd).toBe(true);
    });

    it('should set acquiredGameId when provided', () => {
      const createResult = repository.create(createPilotOptions());
      repository.addAbility(createResult.id!, 'marksman', 'game-123');

      const pilot = repository.getById(createResult.id!);
      expect(pilot?.abilities[0].acquiredGameId).toBe('game-123');
    });

    it('should not set acquiredGameId when not provided', () => {
      const createResult = repository.create(createPilotOptions());
      repository.addAbility(createResult.id!, 'marksman');

      const pilot = repository.getById(createResult.id!);
      expect(pilot?.abilities[0].acquiredGameId).toBeUndefined();
    });

    it('should return error for non-existent pilot', () => {
      const result = repository.addAbility('non-existent-id', 'marksman');

      expect(result.success).toBe(false);
      expect(result.errorCode).toBe(PilotErrorCode.NotFound);
    });

    it('should allow adding multiple abilities', () => {
      const createResult = repository.create(createPilotOptions());
      repository.addAbility(createResult.id!, 'marksman');
      repository.addAbility(createResult.id!, 'dodge');
      repository.addAbility(createResult.id!, 'toughness');

      const pilot = repository.getById(createResult.id!);
      expect(pilot?.abilities).toHaveLength(3);
    });
  });

  describe('removeAbility', () => {
    it('should remove ability from pilot', () => {
      const createResult = repository.create(
        createPilotOptions({ abilityIds: ['marksman', 'dodge'] }),
      );
      const removeResult = repository.removeAbility(
        createResult.id!,
        'marksman',
      );

      expect(removeResult.success).toBe(true);
      expect(removeResult.id).toBe(createResult.id);

      const pilot = repository.getById(createResult.id!);
      expect(pilot?.abilities).toHaveLength(1);
      expect(pilot?.abilities[0].abilityId).toBe('dodge');
    });

    it('should succeed even if ability does not exist on pilot', () => {
      const createResult = repository.create(createPilotOptions());
      const removeResult = repository.removeAbility(
        createResult.id!,
        'non-existent-ability',
      );

      expect(removeResult.success).toBe(true);
    });
  });

  describe('addXp', () => {
    it('should add XP to pilot', () => {
      const createResult = repository.create(
        createPilotOptions({ startingXp: 50 }),
      );
      const addResult = repository.addXp(createResult.id!, 25);

      expect(addResult.success).toBe(true);

      const pilot = repository.getById(createResult.id!);
      expect(pilot?.career?.xp).toBe(75);
      expect(pilot?.career?.totalXpEarned).toBe(75);
    });

    it('should add XP to pilot with zero XP', () => {
      const createResult = repository.create(createPilotOptions());
      repository.addXp(createResult.id!, 100);

      const pilot = repository.getById(createResult.id!);
      expect(pilot?.career?.xp).toBe(100);
    });

    it('should return error for non-existent pilot', () => {
      const result = repository.addXp('non-existent-id', 50);

      expect(result.success).toBe(false);
      expect(result.errorCode).toBe(PilotErrorCode.NotFound);
    });

    it('should accumulate multiple XP additions', () => {
      const createResult = repository.create(createPilotOptions());
      repository.addXp(createResult.id!, 10);
      repository.addXp(createResult.id!, 20);
      repository.addXp(createResult.id!, 30);

      const pilot = repository.getById(createResult.id!);
      expect(pilot?.career?.xp).toBe(60);
      expect(pilot?.career?.totalXpEarned).toBe(60);
    });
  });

  describe('spendXp', () => {
    it('should spend XP from pilot pool', () => {
      const createResult = repository.create(
        createPilotOptions({ startingXp: 100 }),
      );
      const spendResult = repository.spendXp(createResult.id!, 30);

      expect(spendResult.success).toBe(true);

      const pilot = repository.getById(createResult.id!);
      expect(pilot?.career?.xp).toBe(70);
      expect(pilot?.career?.totalXpEarned).toBe(100); // Total earned unchanged
    });

    it('should spend all available XP', () => {
      const createResult = repository.create(
        createPilotOptions({ startingXp: 50 }),
      );
      const spendResult = repository.spendXp(createResult.id!, 50);

      expect(spendResult.success).toBe(true);

      const pilot = repository.getById(createResult.id!);
      expect(pilot?.career?.xp).toBe(0);
    });

    it('should return error when insufficient XP', () => {
      const createResult = repository.create(
        createPilotOptions({ startingXp: 50 }),
      );
      const spendResult = repository.spendXp(createResult.id!, 100);

      expect(spendResult.success).toBe(false);
      expect(spendResult.errorCode).toBe(PilotErrorCode.InsufficientXp);
      expect(spendResult.error).toContain('Insufficient XP');
      expect(spendResult.error).toContain('Have 50');
      expect(spendResult.error).toContain('need 100');
    });

    it('should return error for non-existent pilot', () => {
      const result = repository.spendXp('non-existent-id', 10);

      expect(result.success).toBe(false);
      expect(result.errorCode).toBe(PilotErrorCode.NotFound);
    });

    it('should allow spending after earning more XP', () => {
      const createResult = repository.create(
        createPilotOptions({ startingXp: 50 }),
      );

      // First spend
      repository.spendXp(createResult.id!, 30);

      // Earn more
      repository.addXp(createResult.id!, 40);

      // Spend again
      const spendResult = repository.spendXp(createResult.id!, 50);
      expect(spendResult.success).toBe(true);

      const pilot = repository.getById(createResult.id!);
      expect(pilot?.career?.xp).toBe(10); // 50 - 30 + 40 - 50 = 10
      expect(pilot?.career?.totalXpEarned).toBe(90); // 50 + 40
    });
  });
});
