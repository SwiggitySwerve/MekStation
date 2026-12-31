import { withSoloDatabase } from '@/lib/campaign/battle/__tests__/soloFixture';
import { EncounterService } from '@/services/encounter/EncounterService';
import { parseCustomCombatDefinition } from '@/services/units/customCombatDefinition';
import {
  EncounterStatus,
  ScenarioTemplateType,
  PilotSkillTemplate,
  SCENARIO_TEMPLATES,
} from '@/types/encounter';
import {
  type IForce,
  ForceType,
  ForcePosition,
  ForceStatus,
} from '@/types/force';
import { GameEventType, GamePhase, type IGameEvent } from '@/types/gameplay';
import { DEFAULT_HOUSE_RULES_DRAFT } from '@/types/gameplay/HouseRules';
import { createGameSession } from '@/utils/gameplay/gameSessionCore';
import { reviewHouseRules } from '@/utils/gameplay/houseRules';

import atlas from '../../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';

const mockForces = new Map<string, IForce>();
let mockSessionIdCounter = 0;

jest.mock('@/services/forces/ForceRepository', () => ({
  ...jest.requireActual<object>('@/services/forces/ForceRepository'),
  getForceRepository: () => ({
    exists: (id: string) => mockForces.has(id),
    getForceById: (id: string) => mockForces.get(id) ?? null,
    getForcesByIds: () => mockForces,
    getAllForces: () => Array.from(mockForces.values()),
  }),
}));

jest.mock('@/services/pilots/PilotService', () => ({
  getPilotService: () => ({
    getPilot: (id: string) => ({
      id,
      name: id,
      skills: { gunnery: 4, piloting: 5 },
    }),
  }),
}));

jest.mock('@/utils/gameplay/gameSessionCore', () => ({
  createGameSession: jest.fn((config, units) => {
    mockSessionIdCounter += 1;
    return {
      id: `game-session-${mockSessionIdCounter}`,
      createdAt: '2026-04-17T00:00:00.000Z',
      updatedAt: '2026-04-17T00:00:00.000Z',
      config,
      units,
      events: [],
      currentState: {},
    };
  }),
}));

// Mock catalog adaptation — launchEncounter combat-seeds its units through
// the canonical catalog (per `extend-combat-seed-to-all-session-producers`);
// the suite's synthetic unitRefs are not real catalog entries, so the
// adapter returns a fixed BattleMech shape for every ref.
jest.mock('@/engine/adapters/CompendiumAdapter', () => ({
  adaptUnit: jest.fn(
    jest.requireActual<typeof import('./stubAdaptUnit')>('./stubAdaptUnit')
      .stubAdaptUnit,
  ),
}));

function createMockForce(
  id: string,
  name: string,
  totalBV: number = 5000,
  assignedUnits: number = 4,
  // A unit id starting `custom-` makes launch read the saved design.
  unitRef?: string,
): IForce {
  const assignments = Array.from({ length: assignedUnits }, (_, i) => ({
    id: `${id}-assign-${i + 1}`,
    pilotId: `${id}-pilot-${i + 1}`,
    unitId: unitRef ?? `${id}-unit-${i + 1}`,
    position: ForcePosition.Member,
    slot: i + 1,
  }));
  const force: IForce = {
    id,
    name,
    forceType: ForceType.Lance,
    status: ForceStatus.Active,
    childIds: [],
    assignments,
    stats: {
      totalBV,
      totalTonnage: 200,
      assignedPilots: assignedUnits,
      assignedUnits,
      emptySlots: 4 - assignedUnits,
      averageSkill: { gunnery: 4, piloting: 5 },
    },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  mockForces.set(id, force);
  return force;
}

function customForce(): IForce {
  return createMockForce(
    'force-coop-host',
    'Co-op Host Lance',
    5000,
    1,
    'custom-coop-atlas',
  );
}

/** A schema-valid saved-construction snapshot keyed to `unitRef`. */
function customCombatSnapshotFor(unitRef: string): unknown {
  const snapshot = parseCustomCombatDefinition(
    { ...atlas, id: unitRef },
    unitRef,
  );
  if (!snapshot) {
    throw new Error(`expected Atlas construction to project for ${unitRef}`);
  }
  return snapshot;
}

function clearMocks(): void {
  mockForces.clear();
  mockSessionIdCounter = 0;
  jest.mocked(createGameSession).mockClear();
}

withSoloDatabase();

describe('EncounterService', () => {
  let service: EncounterService;

  beforeEach(() => {
    clearMocks();
    service = new EncounterService();
  });

  /** An encounter with both forces set, ready to launch. */
  function readyEncounter(
    name: string,
    playerForce = createMockForce('force-p', 'Player'),
  ): string {
    const opponentForce = createMockForce('force-o', 'Opponent');
    const id = service.createEncounter({
      name,
      template: ScenarioTemplateType.Skirmish,
    }).id!;
    service.setPlayerForce(id, playerForce.id);
    service.setOpponentForce(id, opponentForce.id);
    return id;
  }

  function playedEncounter(): string {
    const id = readyEncounter('Night Raid');
    service['repository'].linkGameSession(id, 'session-played');
    expect(
      service['repository'].completeEncounter(id, 'session-played').success,
    ).toBe(true);
    return id;
  }

  describe('Encounter CRUD', () => {
    it.each(['', '   '])('should reject the blank name %j', (name) => {
      const result = service.createEncounter({ name });

      expect(result.success).toBe(false);
      expect(result.error).toBe('Encounter name is required');
    });

    it('should get all encounters', () => {
      service.createEncounter({ name: 'Encounter 1' });
      service.createEncounter({ name: 'Encounter 2' });

      const encounters = service.getAllEncounters();
      expect(encounters).toHaveLength(2);
    });
  });

  it('refuses a board that fails the check and stores nothing', () => {
    const { id } = service.createEncounter({ name: 'Bad Board' });
    const before = service.getEncounter(id!);

    const result = service.updateEncounter(id!, {
      mapConfig: {
        board: {
          name: 'Ridge',
          radius: 6,
          width: 16,
          height: 17,
          hexesOutside: 0,
          hexes: [],
          leftOut: [],
          simplified: [],
        },
      },
    });

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/^The board cannot be used \(radius/);
    expect(service.getEncounter(id!)).toEqual(before);
  });

  describe('cloneEncounter', () => {
    it('copies a played encounter without its session, status or campaign', () => {
      const sourceId = playedEncounter();

      const result = service.cloneEncounter(sourceId, 'Night Raid Copy');

      const copy = service.getEncounter(result.id!)!;
      expect(result.id).not.toBe(sourceId);
      expect(copy.name).toBe('Night Raid Copy');
      expect(copy.playerForce?.forceId).toBe('force-p');
      expect(copy.opponentForce?.forceId).toBe('force-o');
      expect(copy.status).toBe(EncounterStatus.Ready);
      expect(copy.gameSessionId).toBeUndefined();
      expect(copy.campaignMeta).toBeUndefined();
    });

    it('reports a failed settings copy and leaves no half-made encounter', () => {
      const sourceId = playedEncounter();
      jest
        .spyOn(service['repository'], 'updateEncounter')
        .mockReturnValueOnce({ success: false, error: 'disk full' });

      const result = service.cloneEncounter(sourceId, 'Night Raid Copy');

      expect(result).toEqual({ success: false, error: 'disk full' });
      expect(service.getAllEncounters().map(({ id }) => id)).toEqual([
        sourceId,
      ]);
    });
  });

  describe('Configuration', () => {
    describe.each([
      ['setPlayerForce', 'playerForce'],
      ['setOpponentForce', 'opponentForce'],
    ] as const)('%s', (setForce, side) => {
      it('should set the force with its current data', () => {
        createMockForce('force-hydrate', 'Hydrate Lance', 6000, 4);
        const id = service.createEncounter({ name: 'Test' }).id!;

        const result = service[setForce](id, 'force-hydrate');

        expect(result.success).toBe(true);
        expect(service.getEncounter(id)?.[side]).toEqual({
          forceId: 'force-hydrate',
          forceName: 'Hydrate Lance',
          totalBV: 6000,
          unitCount: 4,
        });
      });

      it('should reject non-existent force', () => {
        const id = service.createEncounter({ name: 'Test' }).id!;

        const result = service[setForce](id, 'non-existent');

        expect(result.success).toBe(false);
        expect(result.error).toBe('Force not found');
      });
    });

    describe('applyTemplate', () => {
      it.each(SCENARIO_TEMPLATES)(
        'should apply the $type template',
        (template) => {
          const id = service.createEncounter({ name: 'Test' }).id!;

          const result = service.applyTemplate(id, template.type);

          expect(result.success).toBe(true);
          const encounter = service.getEncounter(id);
          expect(encounter?.mapConfig).toEqual(template.defaultMapConfig);
          expect(encounter?.victoryConditions).toEqual(
            template.defaultVictoryConditions,
          );
        },
      );

      it('should reject unknown template', () => {
        const createResult = service.createEncounter({ name: 'Test' });

        const result = service.applyTemplate(
          createResult.id!,
          'unknown' as ScenarioTemplateType,
        );

        expect(result.success).toBe(false);
        expect(result.error).toContain('Unknown template');
      });
    });
  });

  describe('Validation', () => {
    it('should return error for non-existent encounter', () => {
      const validation = service.validateEncounter('non-existent');

      expect(validation.valid).toBe(false);
      expect(validation.errors).toContain('Encounter not found');
    });

    it('should warn about BV imbalance', () => {
      const id = readyEncounter(
        'Imbalanced',
        createMockForce('force-p', 'Player', 10000),
      );

      const validation = service.validateEncounter(id);

      expect(validation.warnings.length).toBeGreaterThan(0);
      expect(validation.warnings.some((w) => w.includes('unbalanced'))).toBe(
        true,
      );
    });
  });

  describe('Launch', () => {
    it('should launch a valid encounter', async () => {
      const id = readyEncounter('To Launch');

      const launchResult = await service.launchEncounter(id);

      expect(launchResult.success).toBe(true);
      const encounter = service.getEncounter(id);
      expect(encounter?.status).toBe(EncounterStatus.Launched);
      expect(encounter?.gameSessionId).toBeDefined();
    });

    it('combat-seeds launched units with per-location armor and structure', async () => {
      // Per `extend-combat-seed-to-all-session-producers`
      // (game-session-management "Combat State Seeding at Session
      // Creation"): the units the launch passes to createGameSession
      // SHALL carry catalog armor/structure/heat-sink construction
      // inputs — the raw path previously created 0-armor sessions.
      const id = readyEncounter('Seeded Launch');

      const launchResult = await service.launchEncounter(id);

      expect(launchResult.success).toBe(true);
      const sessionUnits = (createGameSession as jest.Mock).mock.calls.at(
        -1,
      )?.[1] as readonly {
        armorByLocation?: Record<string, number>;
        structureByLocation?: Record<string, number>;
        heatSinks?: number;
      }[];
      expect(sessionUnits.length).toBeGreaterThan(0);
      for (const unit of sessionUnits) {
        expect(unit.armorByLocation).toMatchObject({
          head: 9,
          center_torso: 20,
        });
        expect(unit.structureByLocation).toMatchObject({
          head: 3,
          center_torso: 10,
        });
        expect(unit.heatSinks).toBe(10);
      }
    });

    it('should thread campaign linkage into the launched session config', async () => {
      const id = readyEncounter('Campaign Launch');
      // No stored force belongs to the campaign, so stand in for its rules.
      jest.spyOn(service['repository'], 'battleRules').mockReturnValueOnce({
        campaignId: 'campaign-1',
        rules: reviewHouseRules({ ...DEFAULT_HOUSE_RULES_DRAFT, revision: 1 }),
      });

      const launchResult = await service.launchEncounter(id, {
        campaignId: 'campaign-1',
        contractId: 'contract-1',
        scenarioId: 'scenario-1',
      });

      expect(launchResult.success).toBe(true);
      expect(createGameSession).toHaveBeenCalledTimes(1);
      const [config] = jest.mocked(createGameSession).mock.calls[0];
      expect(config.encounterId).toBe(id);
      expect(config.campaignId).toBe('campaign-1');
      expect(config.contractId).toBe('contract-1');
      expect(config.scenarioId).toBe('scenario-1');
    });

    it('should fail before session creation when contract linkage is incomplete', async () => {
      const id = readyEncounter('Broken Campaign Launch');

      const result = await service.launchEncounter(id, {
        contractId: 'contract-1',
      });

      expect(result.success).toBe(false);
      expect(result.error).toContain('campaignId');
      expect(result.error).toContain('scenarioId');
      expect(createGameSession).not.toHaveBeenCalled();
    });

    it('should reject launching non-existent encounter', async () => {
      const result = await service.launchEncounter('non-existent');

      expect(result.success).toBe(false);
      expect(result.error).toBe('Encounter not found');
    });

    it('should reject launching invalid encounter', async () => {
      const { id } = service.createEncounter({ name: 'Invalid' });

      const result = await service.launchEncounter(id!);

      expect(result.success).toBe(false);
      expect(result.error).toContain('Cannot launch');
    });

    it('should reject launching already launched encounter', async () => {
      const id = readyEncounter('Already Launched');
      await service.launchEncounter(id);

      const result = await service.launchEncounter(id);

      expect(result.success).toBe(false);
      expect(result.error).toBe('Encounter is already launched');
    });

    it('should reject launching completed encounter', async () => {
      const result = await service.launchEncounter(playedEncounter());

      expect(result.success).toBe(false);
      expect(result.error).toBe('Encounter is already completed');
    });

    it('rejects a co-op launch whose custom-source reference no longer resolves at materialization time', async () => {
      const id = readyEncounter('Co-op Stale Custom Launch', customForce());

      // The design was deleted from the library after readiness admitted
      // it, so the authoritative reader no longer resolves the reference.
      const result = await service.launchEncounter(id, {
        readCustom: async () => null,
      });

      expect(result.success).toBe(false);
      expect(result.error).toContain('custom-coop-atlas');
      expect(result.error).toContain('no authoritative definition');
      expect(createGameSession).not.toHaveBeenCalled();
    });

    it('rejects a co-op launch whose custom-source reference resolves to a foreign identity', async () => {
      const id = readyEncounter('Co-op Foreign Custom Launch', customForce());

      // Another owner's saved design answered the lookup. Identity is the
      // source unitRef, so the mismatch must refuse rather than record it.
      const result = await service.launchEncounter(id, {
        readCustom: async () => customCombatSnapshotFor('custom-other-owner'),
      });

      expect(result.success).toBe(false);
      expect(result.error).toContain('identity mismatch');
      expect(createGameSession).not.toHaveBeenCalled();
    });

    it('materializes a co-op launch whose custom-source reference still resolves exactly', async () => {
      const id = readyEncounter('Co-op Valid Custom Launch', customForce());

      const result = await service.launchEncounter(id, {
        readCustom: async (unitId: string) =>
          unitId === 'custom-coop-atlas'
            ? customCombatSnapshotFor('custom-coop-atlas')
            : null,
      });

      expect(result.success).toBe(true);
      expect(createGameSession).toHaveBeenCalledTimes(1);
      const sessionUnits = (createGameSession as jest.Mock).mock.calls.at(
        -1,
      )?.[1] as readonly {
        unitRef: string;
        customUnitDefinition?: { id?: string };
      }[];
      const custom = sessionUnits.find(
        (unit) => unit.unitRef === 'custom-coop-atlas',
      );
      // The recorded snapshot is the selected construction, never a stock
      // stand-in with the same chassis.
      expect(custom?.customUnitDefinition?.id).toBe('custom-coop-atlas');
    });
  });

  describe('Cloning', () => {
    it('should clone an encounter', () => {
      const playerForce = createMockForce('force-p', 'Player');
      const opponentForce = createMockForce('force-o', 'Opponent');
      const createResult = service.createEncounter({
        name: 'Original',
        description: 'Original description',
        template: ScenarioTemplateType.Skirmish,
      });
      service.setPlayerForce(createResult.id!, playerForce.id);
      service.setOpponentForce(createResult.id!, opponentForce.id);

      const cloneResult = service.cloneEncounter(createResult.id!, 'Cloned');

      expect(cloneResult.success).toBe(true);
      expect(cloneResult.id).toBeDefined();
      expect(cloneResult.id).not.toBe(createResult.id);

      const cloned = service.getEncounter(cloneResult.id!);
      expect(cloned?.name).toBe('Cloned');
      expect(cloned?.template).toBe(ScenarioTemplateType.Skirmish);
    });

    it('should set description indicating clone source', () => {
      const createResult = service.createEncounter({
        name: 'Source',
        description: 'Has description',
      });

      const cloneResult = service.cloneEncounter(createResult.id!, 'Clone');

      const cloned = service.getEncounter(cloneResult.id!);
      expect(cloned?.description).toContain('Cloned from Source');
    });

    it('should return error when cloning non-existent encounter', () => {
      const result = service.cloneEncounter('non-existent', 'Clone');

      expect(result.success).toBe(false);
      expect(result.error).toBe('Encounter not found');
    });

    it('should clone encounter with opForConfig', () => {
      const createResult = service.createEncounter({
        name: 'With OpFor Config',
        template: ScenarioTemplateType.Skirmish,
      });
      const playerForce = createMockForce('force-p', 'Player');
      service.setPlayerForce(createResult.id!, playerForce.id);
      service.updateEncounter(createResult.id!, {
        opForConfig: {
          targetBVPercent: 100,
          pilotSkillTemplate: PilotSkillTemplate.Regular,
        },
      });

      const cloneResult = service.cloneEncounter(
        createResult.id!,
        'Cloned OpFor',
      );

      const cloned = service.getEncounter(cloneResult.id!);
      expect(cloned?.opForConfig?.pilotSkillTemplate).toBe(
        PilotSkillTemplate.Regular,
      );
      expect(cloned?.opForConfig?.targetBVPercent).toBe(100);
    });
  });

  describe('S1a service lifecycle', () => {
    function history(id: string, terminal: boolean): IGameEvent[] {
      const created: IGameEvent = {
        id: 'evt-0',
        gameId: 'game-a',
        sequence: 0,
        timestamp: '2026-11-08T00:00:00Z',
        type: GameEventType.GameCreated,
        turn: 0,
        phase: GamePhase.Initiative,
        payload: {
          units: [],
          config: {
            encounterId: id,
            mapRadius: 6,
            turnLimit: 10,
            victoryConditions: [],
            optionalRules: [],
          },
        },
      };
      return [
        created,
        ...(terminal
          ? [
              {
                ...created,
                id: 'evt-1',
                sequence: 1,
                type: GameEventType.GameEnded,
                payload: {},
              },
            ]
          : []),
      ];
    }
    it('validates history before passing completion to the repository', () => {
      const id = service.createEncounter({ name: 'Terminal' }).id!;
      const completeEncounter = jest
        .spyOn(service['repository'], 'completeEncounter')
        .mockReturnValue({ success: true, id });
      expect(
        service.completeEncounter(id, 'game-a', history(id, false)).success,
      ).toBe(false);
      expect(
        service.completeEncounter(id, 'game-b', history(id, true)).success,
      ).toBe(false);
      expect(
        service.completeEncounter(
          'wrong-encounter',
          'game-a',
          history(id, true),
        ).success,
      ).toBe(false);
      expect(completeEncounter).not.toHaveBeenCalled();
      expect(
        service.completeEncounter(id, 'game-a', history(id, true)).success,
      ).toBe(true);
      expect(completeEncounter).toHaveBeenCalledWith(
        id,
        'game-a',
        history(id, true),
      );
    });
  });
});
