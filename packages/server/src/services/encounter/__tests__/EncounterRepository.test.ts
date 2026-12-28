import { EncounterErrorCode } from '@/services/encounter/encounterOperationResult';
import { EncounterRepository } from '@/services/encounter/EncounterRepository';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  EncounterStatus,
  ScenarioTemplateType,
  TerrainPreset,
  validateEncounter,
  VictoryConditionType,
  PilotSkillTemplate,
  SCENARIO_TEMPLATES,
} from '@/types/encounter';
import { type FogDetail } from '@/types/gameplay/FogView';

let repository: EncounterRepository;

beforeEach(() => {
  resetSQLiteService();
  getSQLiteService({ path: ':memory:' }).initialize();
  repository = new EncounterRepository();
});

afterEach(() => resetSQLiteService());

describe('EncounterRepository', () => {
  describe('createEncounter', () => {
    it.each([undefined, 'A test encounter description'])(
      'creates a draft with the default settings, description %p',
      (description) => {
        const now = new Date('2026-01-01T00:00:00.000Z');
        jest.useFakeTimers({ now });
        const result = repository.createEncounter({
          name: 'New Encounter',
          description,
        });
        jest.useRealTimers();

        expect(result).toEqual({
          success: true,
          id: expect.stringMatching(/^encounter-/),
        });
        expect(repository.getEncounterById(result.id!)).toEqual({
          id: result.id,
          name: 'New Encounter',
          description,
          status: EncounterStatus.Draft,
          template: null,
          mapConfig: {
            radius: 6,
            terrain: TerrainPreset.Clear,
            playerDeploymentZone: 'south',
            opponentDeploymentZone: 'north',
          },
          victoryConditions: [{ type: VictoryConditionType.DestroyAll }],
          optionalRules: [],
          createdAt: now.toISOString(),
          updatedAt: now.toISOString(),
        });
      },
    );

    it('keeps a map number only once one is chosen, and refuses a wrong one', () => {
      const { id } = repository.createEncounter({ name: 'Numbered' });
      const stored = () => repository.getEncounterById(id!)?.mapConfig;
      repository.updateEncounter(id!, { mapConfig: { radius: 9 } });
      expect(stored()).not.toHaveProperty('mapNumber');
      repository.updateEncounter(id!, { mapConfig: { mapNumber: 7 } });
      expect(stored()).toMatchObject({ radius: 9, mapNumber: 7 });
      for (const mapNumber of [0, 1.5, 1_000_000])
        expect(
          repository.updateEncounter(id!, { mapConfig: { mapNumber } }),
        ).toMatchObject({ success: false });
      expect(stored()).toMatchObject({ mapNumber: 7 });
    });

    it('keeps when late units arrive, until they are taken away', () => {
      const { id } = repository.createEncounter({ name: 'Late' });
      const store = (arrivals: Record<string, number> | null) => {
        repository.updateEncounter(id!, { mapConfig: { arrivals } });
        return repository.getEncounterById(id!)?.mapConfig;
      };
      expect(store({ 'slot-1': 4 })).toMatchObject({
        radius: 6,
        arrivals: { 'slot-1': 4 },
      });
      repository.updateEncounter(id!, { mapConfig: { radius: 9 } });
      expect(repository.getEncounterById(id!)?.mapConfig).toMatchObject({
        radius: 9,
        arrivals: { 'slot-1': 4 },
      });
      expect(store({})).not.toHaveProperty('arrivals');
      expect(store({ 'slot-1': 4 })).toHaveProperty('arrivals');
      expect(store(null)).not.toHaveProperty('arrivals');
    });

    it('keeps which aircraft start on the ground, until none does', () => {
      const { id } = repository.createEncounter({ name: 'Parked' });
      const store = (onGround: readonly string[] | null) => {
        repository.updateEncounter(id!, { mapConfig: { onGround } });
        return repository.getEncounterById(id!)?.mapConfig;
      };
      expect(store(['slot-1'])).toMatchObject({ onGround: ['slot-1'] });
      repository.updateEncounter(id!, { mapConfig: { radius: 9 } });
      expect(repository.getEncounterById(id!)?.mapConfig.onGround).toEqual([
        'slot-1',
      ]);
      expect(store([])).not.toHaveProperty('onGround');
    });

    it('keeps who starts in which vehicle, until it is taken away', () => {
      const { id } = repository.createEncounter({ name: 'Aboard' });
      const store = (aboard: Record<string, string> | null) => {
        repository.updateEncounter(id!, { mapConfig: { aboard } });
        return repository.getEncounterById(id!)?.mapConfig;
      };
      const aboard = { 'slot-1': 'slot-2' };
      expect(store(aboard)).toMatchObject({ radius: 6, aboard });
      expect(store({})).not.toHaveProperty('aboard');
      expect(store(aboard)).toHaveProperty('aboard');
      expect(store(null)).not.toHaveProperty('aboard');
    });

    it.each([
      [ScenarioTemplateType.Duel, 5, 1, VictoryConditionType.DestroyAll],
      [ScenarioTemplateType.Skirmish, 8, 2, VictoryConditionType.Cripple],
      [ScenarioTemplateType.Battle, 12, 2, VictoryConditionType.Cripple],
    ])(
      'should use the %s template defaults',
      (template, radius, conditions, firstCondition) => {
        const result = repository.createEncounter({
          name: 'Template Encounter',
          template,
        });

        const encounter = repository.getEncounterById(result.id!);

        expect(encounter?.template).toBe(template);
        expect(encounter?.mapConfig.radius).toBe(radius);
        expect(encounter?.victoryConditions).toHaveLength(conditions);
        expect(encounter?.victoryConditions[0].type).toBe(firstCondition);
        expect(encounter?.victoryConditions).toEqual(
          SCENARIO_TEMPLATES.find((t) => t.type === template)
            ?.defaultVictoryConditions,
        );
      },
    );
  });

  describe('getEncounterById', () => {
    it('should return null for non-existent ID', () => {
      const encounter = repository.getEncounterById('non-existent-id');
      expect(encounter).toBeNull();
    });
  });

  describe('getAllEncounters', () => {
    it('should return empty array when no encounters exist', () => {
      const encounters = repository.getAllEncounters();
      expect(encounters).toEqual([]);
    });

    it('should return all created encounters', () => {
      repository.createEncounter({ name: 'Encounter 1' });
      repository.createEncounter({ name: 'Encounter 2' });
      repository.createEncounter({ name: 'Encounter 3' });

      const encounters = repository.getAllEncounters();

      expect(encounters).toHaveLength(3);
      expect(encounters.some((e) => e.name === 'Encounter 1')).toBe(true);
      expect(encounters.some((e) => e.name === 'Encounter 2')).toBe(true);
      expect(encounters.some((e) => e.name === 'Encounter 3')).toBe(true);
    });

    it('should return encounters ordered by updated_at DESC', () => {
      const result1 = repository.createEncounter({ name: 'First' });
      repository.createEncounter({ name: 'Second' });

      // Update the first one to make it more recent
      repository.updateEncounter(result1.id!, { name: 'First Updated' });

      const encounters = repository.getAllEncounters();

      // First Updated should be first (most recently updated)
      expect(encounters[0].name).toBe('First Updated');
      expect(encounters[1].name).toBe('Second');
    });
  });

  describe('updateEncounter', () => {
    it('should round-trip every field written by one update', () => {
      const { id } = repository.createEncounter({ name: 'Original Name' });
      const changes = {
        name: 'Updated Name',
        description: 'New Description',
        opForConfig: {
          targetBV: 8000,
          targetBVPercent: 110,
          era: 'Clan Invasion',
          faction: 'Jade Falcon',
          unitTypes: ['BattleMech', 'OmniMech'],
          pilotSkillTemplate: PilotSkillTemplate.Veteran,
        },
        victoryConditions: [
          { type: VictoryConditionType.Cripple, threshold: 75 },
          { type: VictoryConditionType.TurnLimit, turnLimit: 20 },
          {
            type: VictoryConditionType.Custom,
            description: 'Hold the hill for 5 turns',
          },
        ],
        optionalRules: ['floating_crits', 'edge'],
        mapConfig: {
          radius: 10,
          terrain: TerrainPreset.LightWoods,
          playerDeploymentZone: 'east' as const,
          opponentDeploymentZone: 'west' as const,
        },
      };

      const updateResult = repository.updateEncounter(id!, {
        ...changes,
        playerForceId: 'force-123',
        opponentForceId: 'force-456',
      });

      expect(updateResult.success).toBe(true);
      expect(repository.getEncounterById(id!)).toMatchObject({
        ...changes,
        playerForce: { forceId: 'force-123' },
        opponentForce: { forceId: 'force-456' },
      });
    });

    it('should clear description when set to null', () => {
      const createResult = repository.createEncounter({
        name: 'Clear Description',
        description: 'Initial Description',
      });

      // Note: undefined is not handled as "clear" in the repository - only explicit null works
      // The repository only processes description if it's !== undefined
      repository.updateEncounter(createResult.id!, { description: null });

      const encounter = repository.getEncounterById(createResult.id!);
      expect(encounter?.description).toBeUndefined();
    });

    it('should merge partial map config updates', () => {
      const createResult = repository.createEncounter({
        name: 'Map Update Test',
      });

      repository.updateEncounter(createResult.id!, {
        mapConfig: { radius: 10 },
      });

      const encounter = repository.getEncounterById(createResult.id!);
      expect(encounter?.mapConfig.radius).toBe(10);
      // Other fields should be preserved
      expect(encounter?.mapConfig.terrain).toBe(TerrainPreset.Clear);
      expect(encounter?.mapConfig.playerDeploymentZone).toBe('south');
    });

    it('stores the minefield setting, takes it away again, and refuses other values', () => {
      const id = repository.createEncounter({ name: 'Mine Test' }).id!;
      const stored = () => repository.getEncounterById(id)!.mapConfig;
      const update = (minefields: { count: number; density: number } | null) =>
        repository.updateEncounter(id, { mapConfig: { minefields } });
      expect(stored()).not.toHaveProperty('minefields');

      expect(update({ count: 8, density: 10 }).success).toBe(true);
      // Another setting leaves it in place.
      repository.updateEncounter(id, { mapConfig: { radius: 10 } });
      expect(stored().minefields).toEqual({ count: 8, density: 10 });

      expect(update({ count: 5000, density: 10 }).success).toBe(false);
      expect(stored().minefields).toEqual({ count: 8, density: 10 });

      expect(update(null).success).toBe(true);
      expect(stored()).not.toHaveProperty('minefields');
    });

    it('stores what the player may know of the enemy, and takes it away again', () => {
      const id = repository.createEncounter({ name: 'Hidden Test' }).id!;
      const stored = () => repository.getEncounterById(id)!.mapConfig;
      const update = (hiddenInformation: FogDetail | null) =>
        repository.updateEncounter(id, { mapConfig: { hiddenInformation } });
      expect(stored()).not.toHaveProperty('hiddenInformation');

      expect(update('identified').success).toBe(true);
      // Another setting leaves it in place.
      repository.updateEncounter(id, { mapConfig: { radius: 10 } });
      expect(stored().hiddenInformation).toBe('identified');

      expect(update('everything' as FogDetail).success).toBe(false);
      expect(stored().hiddenInformation).toBe('identified');

      expect(update(null).success).toBe(true);
      expect(stored()).not.toHaveProperty('hiddenInformation');
    });

    it('should update updatedAt timestamp', () => {
      const createResult = repository.createEncounter({
        name: 'Timestamp Update',
      });
      const later = new Date(Date.now() + 60_000);
      jest.useFakeTimers({ now: later });
      repository.updateEncounter(createResult.id!, { name: 'New Name' });
      jest.useRealTimers();

      expect(repository.getEncounterById(createResult.id!)?.updatedAt).toBe(
        later.toISOString(),
      );
    });

    it('should return NOT_FOUND error for non-existent encounter', () => {
      const result = repository.updateEncounter('non-existent-id', {
        name: 'New Name',
      });

      expect(result.success).toBe(false);
      expect(result.errorCode).toBe(EncounterErrorCode.NotFound);
      expect(result.error).toBe('Encounter not found');
    });

    it.each([EncounterStatus.Launched, EncounterStatus.Completed])(
      'should return INVALID_STATUS error when updating a %s encounter',
      (status) => {
        const { id } = repository.createEncounter({ name: 'Locked Test' });
        repository.linkGameSession(id!, 'fixture-game');
        if (status === EncounterStatus.Completed)
          repository.completeEncounter(id!, 'fixture-game');

        const result = repository.updateEncounter(id!, { name: 'New Name' });

        expect(result.success).toBe(false);
        expect(result.errorCode).toBe(EncounterErrorCode.InvalidStatus);
        expect(result.error).toContain(status);
        expect(repository.getEncounterById(id!)?.status).toBe(status);
      },
    );
  });

  describe('a loaded board', () => {
    const board = {
      name: 'Ridge',
      radius: 8,
      width: 16,
      height: 17,
      hexesOutside: 64,
      hexes: [],
      leftOut: [],
      simplified: [],
    };

    const newEncounter = (name: string) =>
      repository.createEncounter({ name }).id!;

    it('keeps its own radius, and is removed with null', () => {
      const id = newEncounter('Board');
      repository.updateEncounter(id, { mapConfig: { board, radius: 8 } });
      repository.updateEncounter(id, { mapConfig: { radius: 17 } });

      expect(repository.getEncounterById(id)?.mapConfig).toMatchObject({
        radius: 8,
        board,
      });

      repository.updateEncounter(id, { mapConfig: { board: null } });
      expect(repository.getEncounterById(id)?.mapConfig).not.toHaveProperty(
        'board',
      );
    });

    it('is not used when the stored one fails the check', () => {
      const id = newEncounter('Tampered');
      repository.updateEncounter(id, {
        mapConfig: { board: { ...board, radius: 99 } },
      });

      expect(repository.getEncounterById(id)?.mapConfig.board).toBeUndefined();
    });
  });

  describe('deleteEncounter', () => {
    it('should delete existing encounter', () => {
      const createResult = repository.createEncounter({ name: 'To Delete' });
      const deleteResult = repository.deleteEncounter(createResult.id!);

      expect(deleteResult.success).toBe(true);

      const encounter = repository.getEncounterById(createResult.id!);
      expect(encounter).toBeNull();
    });

    it('should return NOT_FOUND for non-existent encounter', () => {
      const result = repository.deleteEncounter('non-existent-id');

      expect(result.success).toBe(false);
      expect(result.errorCode).toBe(EncounterErrorCode.NotFound);
    });

    it('should return INVALID_STATUS when deleting Launched encounter', () => {
      const createResult = repository.createEncounter({
        name: 'Launched Delete Test',
      });
      repository.linkGameSession(createResult.id!, 'fixture-game');

      const result = repository.deleteEncounter(createResult.id!);

      expect(result.success).toBe(false);
      expect(result.errorCode).toBe(EncounterErrorCode.InvalidStatus);
      expect(result.error).toBe('Cannot delete a launched encounter');
    });

    it('should allow deleting Ready encounter', () => {
      const createResult = repository.createEncounter({ name: 'Ready Delete' });
      repository.updateEncounter(createResult.id!, {
        playerForceId: 'force-1',
        opponentForceId: 'force-2',
      });

      const result = repository.deleteEncounter(createResult.id!);

      expect(result.success).toBe(true);
    });

    it('should allow deleting Completed encounter', () => {
      const createResult = repository.createEncounter({
        name: 'Completed Delete',
      });
      repository.linkGameSession(createResult.id!, 'fixture-game');
      repository.completeEncounter(createResult.id!, 'fixture-game');

      const result = repository.deleteEncounter(createResult.id!);

      expect(result.success).toBe(true);
    });
  });

  describe('linkGameSession', () => {
    it('should link game session and set status to Launched', () => {
      const createResult = repository.createEncounter({
        name: 'Link Session Test',
      });
      const result = repository.linkGameSession(
        createResult.id!,
        'game-session-123',
      );

      expect(result.success).toBe(true);
      expect(result.id).toBe(createResult.id);

      const encounter = repository.getEncounterById(createResult.id!);
      expect(encounter?.gameSessionId).toBe('game-session-123');
      expect(encounter?.status).toBe(EncounterStatus.Launched);
    });

    it('should update updatedAt when linking session', () => {
      const createResult = repository.createEncounter({
        name: 'Link Timestamp Test',
      });
      const later = new Date(Date.now() + 60_000);
      jest.useFakeTimers({ now: later });
      repository.linkGameSession(createResult.id!, 'game-456');
      jest.useRealTimers();

      expect(repository.getEncounterById(createResult.id!)?.updatedAt).toBe(
        later.toISOString(),
      );
    });
  });

  describe('status recalculation', () => {
    it('should remain Draft when only player force is set', () => {
      const createResult = repository.createEncounter({
        name: 'Recalc Test 1',
      });
      repository.updateEncounter(createResult.id!, {
        playerForceId: 'force-1',
      });

      const encounter = repository.getEncounterById(createResult.id!);
      expect(encounter?.status).toBe(EncounterStatus.Draft);
    });

    it('gives a new encounter without a template Destroy All Enemies', () => {
      const { id } = repository.createEncounter({ name: 'No Template' });

      expect(repository.getEncounterById(id!)?.victoryConditions).toEqual([
        { type: VictoryConditionType.DestroyAll },
      ]);
    });

    it('opens an encounter saved without a victory condition as Destroy All Enemies, ready to launch', () => {
      const { id } = repository.createEncounter({ name: 'Older Encounter' });
      repository.updateEncounter(id!, {
        playerForceId: 'force-1',
        opponentForceId: 'force-2',
      });
      // How older versions stored it.
      getSQLiteService()
        .getDatabase()
        .prepare(
          `UPDATE encounters SET victory_conditions_json = '[]', status = 'draft' WHERE id = ?`,
        )
        .run(id);

      const encounter = repository.getEncounterById(id!);
      expect(encounter?.victoryConditions).toEqual([
        { type: VictoryConditionType.DestroyAll },
      ]);
      expect(encounter?.status).toBe(EncounterStatus.Ready);
      expect(validateEncounter(encounter!).valid).toBe(true);
    });

    it('should become Ready when player force, opponent force, and victory conditions are set', () => {
      const createResult = repository.createEncounter({
        name: 'Recalc Test 3',
      });
      repository.updateEncounter(createResult.id!, {
        playerForceId: 'force-1',
        opponentForceId: 'force-2',
        victoryConditions: [{ type: VictoryConditionType.DestroyAll }],
      });

      const encounter = repository.getEncounterById(createResult.id!);
      expect(encounter?.status).toBe(EncounterStatus.Ready);
    });

    it('should become Ready when player force, OpFor config, and victory conditions are set', () => {
      const createResult = repository.createEncounter({
        name: 'Recalc Test 4',
      });
      repository.updateEncounter(createResult.id!, {
        playerForceId: 'force-1',
        opForConfig: {
          targetBV: 5000,
          pilotSkillTemplate: PilotSkillTemplate.Regular,
        },
        victoryConditions: [{ type: VictoryConditionType.DestroyAll }],
      });

      const encounter = repository.getEncounterById(createResult.id!);
      expect(encounter?.status).toBe(EncounterStatus.Ready);
    });
  });
});

describe('S1a guarded encounter persistence', () => {
  it('rejects missing rows instead of reporting a successful link', () => {
    expect(repository.linkGameSession('missing', 'game-a').success).toBe(false);
  });
  it('does not reassign a launched session or reopen terminal history', () => {
    const id = repository.createEncounter({ name: 'Guarded' }).id!;
    expect(repository.linkGameSession(id, 'game-a').success).toBe(true);
    const launched = repository.getEncounterById(id);
    expect(repository.linkGameSession(id, 'game-b').success).toBe(false);
    expect(repository.getEncounterById(id)).toEqual(launched);
    expect(repository.completeEncounter(id, 'game-b').success).toBe(false);
    expect(repository.completeEncounter(id, 'game-a').success).toBe(true);
    const completed = repository.getEncounterById(id);
    expect(repository.linkGameSession(id, 'game-b').success).toBe(false);
    expect(repository.getEncounterById(id)).toEqual(completed);
    expect(repository.deleteEncounter(id).success).toBe(true);
  });
  it('allows only an explicit restart and completes only its current session', () => {
    const id = repository.createEncounter({ name: 'Explicit restart' }).id!;
    expect(repository.linkGameSession(id, 'game-a').success).toBe(true);
    expect(repository.linkGameSession(id, 'accidental').success).toBe(false);
    expect(
      repository.linkGameSession(id, 'game-b', { restart: true }).success,
    ).toBe(true);
    expect(repository.getEncounterById(id)?.gameSessionId).toBe('game-b');
    expect(repository.completeEncounter(id, 'game-a').success).toBe(false);
    expect(repository.getEncounterById(id)?.status).toBe(
      EncounterStatus.Launched,
    );
    expect(repository.completeEncounter(id, 'game-b').success).toBe(true);
    expect(
      repository.linkGameSession(id, 'game-c', { restart: true }).success,
    ).toBe(false);
    expect(repository.getEncounterById(id)?.gameSessionId).toBe('game-b');
  });
  it('rolls back a failed explicit restart without abandoning its existing game', () => {
    const id = repository.createEncounter({ name: 'Restart rollback' }).id!;
    repository.linkGameSession(id, 'game-a');
    getSQLiteService()
      .getDatabase()
      .exec(
        `CREATE TRIGGER reject_restart BEFORE UPDATE ON encounters BEGIN SELECT RAISE(ABORT, 'test rejection'); END`,
      );
    expect(
      repository.linkGameSession(id, 'game-b', { restart: true }).success,
    ).toBe(false);
    expect(repository.getEncounterById(id)?.gameSessionId).toBe('game-a');
  });
  it('acknowledges same-game retries without rewriting timestamps', () => {
    const id = repository.createEncounter({ name: 'Retry' }).id!;
    repository.linkGameSession(id, 'game-a');
    const launched = repository.getEncounterById(id);
    expect(repository.linkGameSession(id, 'game-a').success).toBe(true);
    expect(repository.getEncounterById(id)).toEqual(launched);
    repository.completeEncounter(id, 'game-a');
    const completed = repository.getEncounterById(id);
    expect(repository.completeEncounter(id, 'game-a').success).toBe(true);
    expect(repository.getEncounterById(id)).toEqual(completed);
  });
  it('rejects blank session IDs and legacy stale linkage without adopting it', () => {
    const id = repository.createEncounter({ name: 'Legacy' }).id!;
    expect(repository.linkGameSession(id, ' ').success).toBe(false);
    const db = getSQLiteService().getDatabase();
    db.prepare('UPDATE encounters SET game_session_id = ? WHERE id = ?').run(
      'stale',
      id,
    );
    const legacy = repository.getEncounterById(id);
    expect(repository.getAllEncounters()[0]).toEqual(legacy);
    expect(repository.linkGameSession(id, 'new-game').success).toBe(false);
    expect(repository.getEncounterById(id)).toEqual(legacy);
  });
  it('clears linkage only on the guarded last-force cascade', () => {
    const id = repository.createEncounter({ name: 'Cascade' }).id!;
    repository.updateEncounter(id, { playerForceId: 'force-a' });
    repository.linkGameSession(id, 'game-a');
    repository.clearForceReference('force-a');
    expect(repository.getEncounterById(id)).toMatchObject({
      status: EncounterStatus.Draft,
    });
    expect(repository.getEncounterById(id)?.gameSessionId).toBeUndefined();
  });
  it('rolls back a failed status/link write', () => {
    const id = repository.createEncounter({ name: 'Rollback' }).id!;
    const before = repository.getEncounterById(id);
    getSQLiteService()
      .getDatabase()
      .exec(
        `CREATE TRIGGER reject_encounter_update BEFORE UPDATE ON encounters BEGIN SELECT RAISE(ABORT, 'test rejection'); END`,
      );
    expect(repository.linkGameSession(id, 'game-a').success).toBe(false);
    expect(repository.getEncounterById(id)).toEqual(before);
  });
});
