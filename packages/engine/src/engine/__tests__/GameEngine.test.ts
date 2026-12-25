import type { IWeapon } from '@/simulation/ai/types';
import type { IGameCreatedPayload } from '@/types/gameplay/GameSessionInterfaces';
import type {
  IGameState,
  IGameUnit,
} from '@/types/gameplay/GameSessionInterfaces';

import { expectNoMekStacking } from '@/__tests__/helpers/mekMovementAssertions';
import { replaceInteractiveState } from '@/__tests__/helpers/sessionState';
import { loadFactionForces } from '@/constants/scenario/rats/factionForces';
import {
  calculateGameOutcome,
  calculateCombatStats,
  type IGameOutcome,
} from '@/lib/battle-session/GameOutcomeCalculator';
import { digestReplayCheckpointState } from '@/lib/events/replay/ReplayCheckpointCompatibility';
import { ScenarioGeneratorService } from '@/services/generators/ScenarioGeneratorService';
import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { MAX_TURNS } from '@/simulation/runner/SimulationRunnerConstants';
import { TerrainPreset } from '@/types/encounter';
import {
  GameSide,
  GameStatus,
  GamePhase,
  GameEventType,
  type IAttackResolvedPayload,
  type IPSRTriggeredPayload,
  type IGameEndedPayload,
  type IMovementDeclaredPayload,
  LockState,
} from '@/types/gameplay/GameSessionInterfaces';
import { Facing, MovementType } from '@/types/gameplay/HexGridInterfaces';
import {
  STANDALONE_HOUSE_RULES,
  DEFAULT_HOUSE_RULES_DRAFT,
} from '@/types/gameplay/HouseRules';
import { PSRTrigger } from '@/types/gameplay/PSRTriggerCodes';
import {
  LIVE_TURN_RELEASE,
  RECORDED_BATTLE_RELEASE,
} from '@/types/gameplay/ReplayFidelityVersion';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { BiomeType, ScenarioObjectiveType } from '@/types/scenario';
import { Era } from '@/types/temporal/Era';
import { historicalBattleOpening } from '@/utils/gameplay/__tests__/historicalBattle';
import { readBattleDeployment } from '@/utils/gameplay/deployPlacement';
import { createEnvironmentalConditions } from '@/utils/gameplay/environmentalModifiers';
import { createEventBase } from '@/utils/gameplay/gameEvents/base';
import { createGameCreatedEvent } from '@/utils/gameplay/gameEvents/lifecycle';
import { endGame } from '@/utils/gameplay/gameSession';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';
import { deriveState } from '@/utils/gameplay/gameState';
import { reviewHouseRules } from '@/utils/gameplay/houseRules';
import {
  createGridFromHexTerrain,
  createGridFromTerrainPreset,
} from '@/utils/gameplay/sessionTerrain';

import type { IAdaptedUnit } from '../types';

import { GameEngine, type InteractiveSession } from '../GameEngine';
import {
  runAttackPhase,
  runMovementPhase,
  runPhysicalAttackPhase,
} from '../GameEngine.phases';

jest.mock('@/utils/gameplay/gameEvents/lifecycle', () => {
  const actual = jest.requireActual<
    typeof import('@/utils/gameplay/gameEvents/lifecycle')
  >('@/utils/gameplay/gameEvents/lifecycle');
  return {
    ...actual,
    createGameCreatedEvent: jest.fn(actual.createGameCreatedEvent),
  };
});

jest.mock('../GameEngine.phases', () => {
  const actual = jest.requireActual<typeof import('../GameEngine.phases')>(
    '../GameEngine.phases',
  );
  return {
    ...actual,
    runMovementPhase: jest.fn(actual.runMovementPhase),
    runPhysicalAttackPhase: jest.fn(actual.runPhysicalAttackPhase),
  };
});

jest.mock('@/lib/battle-session/GameOutcomeCalculator', () => {
  const actual = jest.requireActual<
    typeof import('@/lib/battle-session/GameOutcomeCalculator')
  >('@/lib/battle-session/GameOutcomeCalculator');
  return {
    ...actual,
    calculateGameOutcome: jest.fn(actual.calculateGameOutcome),
  };
});

function createTestWeapon(id: string): IWeapon {
  return {
    id,
    name: 'Medium Laser',
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
    damage: 5,
    heat: 3,
    minRange: 0,
    ammoPerTon: -1,
    destroyed: false,
  };
}

function createTestUnit(
  id: string,
  side: GameSide,
  position: { q: number; r: number } = { q: 0, r: 0 },
): IAdaptedUnit {
  return {
    id,
    side,
    position,
    facing: side === GameSide.Player ? Facing.North : Facing.South,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {
      head: 9,
      center_torso: 31,
      left_torso: 22,
      right_torso: 22,
      left_arm: 17,
      right_arm: 17,
      left_leg: 21,
      right_leg: 21,
    },
    structure: {
      head: 3,
      center_torso: 21,
      left_torso: 14,
      right_torso: 14,
      left_arm: 11,
      right_arm: 11,
      left_leg: 14,
      right_leg: 14,
    },
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    weapons: [createTestWeapon(`${id}-ml-1`)],
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
  };
}

function createGameUnit(id: string, side: GameSide): IGameUnit {
  return {
    id,
    name: id,
    side,
    unitRef: id,
    pilotRef: 'default',
    gunnery: 4,
    piloting: 5,
  };
}

function runShortRangeGame(
  seed: number,
  mapRadius: number,
  location: 'center_torso' | undefined,
) {
  const weapons = [
    {
      ...createTestWeapon('baseline-laser'),
      location,
      shortRange: 1,
      mediumRange: 1,
      longRange: 1,
      damage: 1,
      heat: 0,
    },
  ];
  const player = {
    ...createTestUnit('player-1', GameSide.Player),
    weapons,
  };
  const opponent = {
    ...createTestUnit('opponent-1', GameSide.Opponent),
    weapons,
  };
  const session = new GameEngine({
    seed,
    turnLimit: 20,
    mapRadius,
  }).runToCompletion(
    [player],
    [opponent],
    [
      createGameUnit(player.id, player.side),
      createGameUnit(opponent.id, opponent.side),
    ],
  );
  return { session, player };
}

/** Play the original C4 case from its pre-release opening. Only the first
 * event factory changes. All commands, placement and rolls use the engine. */
function runOriginalShortRangeGame(seed: number, mapRadius: number) {
  jest.mocked(createGameCreatedEvent).mockImplementationOnce((...args) => {
    const [input] = args;
    if (typeof input === 'string')
      throw new Error('Expected a structured engine opening');
    expect(input.config).not.toHaveProperty('houseRules');
    expect(input.config.seed).toBe(seed);
    const opening = historicalBattleOpening(
      input.gameId,
      input.config,
      input.units,
    );
    // Both battles count melee damage alike, so both owe the same rolls.
    return {
      ...opening,
      payload: { ...opening.payload, meleeDamageOnce: true },
    } as typeof opening;
  });
  return runShortRangeGame(seed, mapRadius, 'center_torso');
}

function stationaryTestCombatants() {
  const attacker = {
    ...createTestUnit('player-1', GameSide.Player),
    walkMP: 0,
    runMP: 0,
    jumpMP: 0,
    weapons: [
      {
        ...createTestWeapon('heavy-laser'),
        name: 'Large Laser',
        damage: 20,
        heat: 0,
        shortRange: 20,
        mediumRange: 30,
        longRange: 40,
      },
    ],
  };
  const target = {
    ...createTestUnit('opponent-1', GameSide.Opponent),
    walkMP: 0,
    runMP: 0,
    jumpMP: 0,
    weapons: [],
  };
  return { attacker, target };
}

function getGameEndedPayload(session: {
  events: readonly { type: GameEventType; payload: unknown }[];
}): IGameEndedPayload {
  const ended = session.events.find(
    (event) => event.type === GameEventType.GameEnded,
  );
  if (!ended) throw new Error('Expected GameEnded event');
  return ended.payload as IGameEndedPayload;
}

beforeAll(loadFactionForces);

describe('GameEngine', () => {
  describe('constructor', () => {
    it('should create with default config', () => {
      const engine = new GameEngine();
      expect(engine).toBeDefined();
    });

    it('should accept custom config', () => {
      const engine = new GameEngine({
        mapRadius: 5,
        turnLimit: 10,
        seed: 42,
      });
      expect(engine).toBeDefined();
    });
  });

  describe('runToCompletion', () => {
    it.each(['interactive', 'automated'])(
      'carries a bound campaign selection into %s play',
      (mode) => {
        const rules = reviewHouseRules({
          ...DEFAULT_HOUSE_RULES_DRAFT,
          revision: 7,
          overrides: { hullDownCover: 'stack', rangedPenaltyPerWound: 0 },
        }).recorded;
        const engine = new GameEngine({
          seed: 13,
          turnLimit: 1,
          houseRules: rules,
          optionalRules: ['terrain:clear'],
        });
        const args = [
          [createTestUnit('a', GameSide.Player)],
          [createTestUnit('b', GameSide.Opponent)],
          [
            createGameUnit('a', GameSide.Player),
            createGameUnit('b', GameSide.Opponent),
          ],
          { campaignId: 'campaign-a', encounterId: 'encounter-a' },
        ] as const;
        const session =
          mode === 'interactive'
            ? engine.createInteractiveSession(...args).getSession()
            : engine.runToCompletion(...args);
        expect(session.events[0].payload).toMatchObject({
          replayFidelityVersion: 3,
          config: {
            seed: 13,
            houseRules: rules,
            optionalRules: ['terrain:clear'],
            campaignId: 'campaign-a',
            encounterId: 'encounter-a',
          },
        });
        expect(session.currentState.rangedRules).toEqual(rules.values);
        expect(Object.isFrozen(session.config.houseRules?.values)).toBe(true);
      },
    );

    it('opens recorded battles at v4 for both interactive and automatic play and preserves standalone simulation', () => {
      const engine = new GameEngine({
        seed: 21,
        turnLimit: 1,
        sequencedTurns: true,
      });
      const args = () =>
        [
          [createTestUnit('a', GameSide.Player)],
          [createTestUnit('b', GameSide.Opponent, { q: 0, r: 3 })],
          [
            createGameUnit('a', GameSide.Player),
            createGameUnit('b', GameSide.Opponent),
          ],
        ] as const;

      const interactive = engine.createInteractiveSession(...args());
      const opening = interactive.getSession();
      expect(opening.events[0].payload).toMatchObject({
        replayFidelityVersion: LIVE_TURN_RELEASE.writer,
        turnSequence: 'alternating',
      });
      expect(LIVE_TURN_RELEASE.writer).toBe(4);
      expect(opening.currentState.sequencedTurns).toBe(true);
      interactive.advancePhase();
      const rolled = interactive.getState();
      expect(rolled.phase).toBe(GamePhase.Initiative);
      expect(rolled.initiativeWinner).toBeDefined();
      expect(rolled.firstMover).toBeUndefined();

      const auto = engine.runToCompletion(
        ...args(),
        { encounterId: 'auto-42' },
      );
      expect(auto.events[0].payload).toMatchObject({
        replayFidelityVersion: LIVE_TURN_RELEASE.writer,
        turnSequence: 'alternating',
        config: { seed: 21, turnLimit: 1, encounterId: 'auto-42' },
      });
      expect(auto.currentState.sequencedTurns).toBe(true);
      expect(auto.currentState.status).toBe(GameStatus.Completed);
      expect(auto.events.at(-1)?.type).toBe(GameEventType.GameEnded);
      expect(auto.id).not.toBe(opening.id);
      expect(
        auto.events.filter((e) => e.type === GameEventType.InitiativeOrderSet),
      ).toHaveLength(1);
      const replay = hydrateGameSessionFromEvents(
        auto.id,
        JSON.parse(JSON.stringify(auto.events)),
      );
      expect(replay.currentState).toEqual(auto.currentState);

      const simulation = new GameEngine({
        seed: 21,
        turnLimit: 1,
      }).runToCompletion(...args());
      const created = simulation.events[0].payload as IGameCreatedPayload;
      expect(created.replayFidelityVersion).toBe(
        RECORDED_BATTLE_RELEASE.writer,
      );
      expect(created.turnSequence).toBeUndefined();
      expect(simulation.currentState.sequencedTurns).toBeFalsy();
      // Legacy initiative immediately commits the automatic order.
      const roll = simulation.events.findIndex(
        (event) => event.type === GameEventType.InitiativeRolled,
      );
      expect(roll).toBeGreaterThanOrEqual(0);
      expect(simulation.events[roll + 1].type).toBe(
        GameEventType.InitiativeOrderSet,
      );
    });

    it('passes the same seeded dice to movement checks and physical resolution', () => {
      const movement = jest.mocked(runMovementPhase);
      const physical = jest.mocked(runPhysicalAttackPhase);
      movement.mockClear();
      physical.mockClear();
      new GameEngine({ seed: 42, turnLimit: 1 }).runToCompletion(
        [createTestUnit('player-1', GameSide.Player)],
        [createTestUnit('opponent-1', GameSide.Opponent)],
        [
          createGameUnit('player-1', GameSide.Player),
          createGameUnit('opponent-1', GameSide.Opponent),
        ],
      );
      expect(movement).toHaveBeenCalledTimes(1);
      expect(physical).toHaveBeenCalledTimes(1);
      const die = physical.mock.calls[0][0].d6Roller;
      expect(die).toEqual(expect.any(Function));
      expect(movement.mock.calls[0][6]).toBe(die);
    });

    it('captures the same detached environmental conditions for live and completed battles', () => {
      const conditions = {
        ...createEnvironmentalConditions({ light: 'night', gravity: 2 }),
      };
      const engine = new GameEngine({
        seed: 42,
        turnLimit: 1,
        environmentalConditions: conditions,
      });
      const units = [
        createGameUnit('player-1', GameSide.Player),
        createGameUnit('opponent-1', GameSide.Opponent),
      ];
      const players = [createTestUnit('player-1', GameSide.Player)];
      const opponents = [createTestUnit('opponent-1', GameSide.Opponent)];
      conditions.gravity = 1;
      const completed = engine.runToCompletion(players, opponents, units);
      const live = engine
        .createInteractiveSession(players, opponents, units)
        .getSession();
      for (const session of [completed, live]) {
        expect(session.config.environmentalConditions).toEqual(
          createEnvironmentalConditions({ light: 'night', gravity: 2 }),
        );
        expect(session.events[0]).toMatchObject({
          type: GameEventType.GameCreated,
          payload: {
            config: {
              environmentalConditions: session.config.environmentalConditions,
            },
          },
        });
      }
      expect(completed.config.environmentalConditions).not.toBe(
        live.config.environmentalConditions,
      );
    });

    it.each<[IGameOutcome['reason'], IGameEndedPayload['reason']]>([
      ['concede', 'concede'],
      ['turn_limit', 'turn_limit'],
      ['objective', 'objective'],
      ['elimination', 'destruction'],
      ['mutual_destruction', 'destruction'],
      ['aborted', 'destruction'],
      ['timeout', 'destruction'],
    ])('preserves the existing %s -> %s reason mapping', (reason, mapped) => {
      const actual = jest.requireActual<
        typeof import('@/lib/battle-session/GameOutcomeCalculator')
      >('@/lib/battle-session/GameOutcomeCalculator');
      jest.mocked(calculateGameOutcome).mockImplementationOnce((input) => ({
        ...actual.calculateGameOutcome(input),
        reason,
      }));
      const session = new GameEngine({
        seed: 42,
        turnLimit: 1,
      }).runToCompletion(
        [createTestUnit('player-1', GameSide.Player)],
        [createTestUnit('opponent-1', GameSide.Opponent)],
        [
          createGameUnit('player-1', GameSide.Player),
          createGameUnit('opponent-1', GameSide.Opponent),
        ],
      );
      expect(getGameEndedPayload(session).reason).toBe(mapped);
    });

    it('retains ranged and physical attacks with resolved kick checks at close range', () => {
      const { session } = runOriginalShortRangeGame(12345, 6);
      expect(
        readBattleDeployment(session.events[0].payload as IGameCreatedPayload)
          .placements[1].position,
      ).toEqual({ q: -2, r: -5 });
      expectNoMekStacking(session.events);
      for (const type of [
        GameEventType.AttackDeclared,
        GameEventType.PhysicalAttackDeclared,
        GameEventType.PSRTriggered,
        GameEventType.PSRResolved,
      ]) {
        const events = session.events.filter((event) => event.type === type);
        expect(events.length).toBeGreaterThan(0);
        if (
          type === GameEventType.PSRTriggered ||
          type === GameEventType.PSRResolved
        ) {
          expect(
            events.map(
              (event) => (event.payload as IPSRTriggeredPayload).reasonCode,
            ),
          ).toContain(PSRTrigger.Kicked);
        }
      }
    });

    it('fits an off-board starting hex before resolving a producer-3 close-range game', () => {
      const { session } = runShortRangeGame(42, 6, 'center_torso');
      expectNoMekStacking(session.events);
      const { placements } = readBattleDeployment(
        session.events[0].payload as IGameCreatedPayload,
      );
      expect(placements.map((p) => p.position)).toEqual([
        { q: -2, r: 5 },
        { q: -2, r: -4 },
      ]);
      const trace = [
        GameEventType.AttackDeclared,
        GameEventType.PhysicalAttackDeclared,
        GameEventType.PSRTriggered,
        GameEventType.PSRResolved,
      ].map((type) =>
        session.events.filter((e) => e.type === type).map((e) => e.turn),
      );
      for (const turns of trace) expect(turns.length).toBeGreaterThan(0);
    });

    it('reserves both legs after an unlocated mount fires in a legacy game', () => {
      const { session } = runShortRangeGame(126, 7, undefined);
      const declarations = session.events.filter(
        (event) => event.type === GameEventType.AttackDeclared,
      );
      expect(declarations.length).toBeGreaterThan(0);
      expect(
        session.events.filter(
          (event) => event.type === GameEventType.PhysicalAttackDeclared,
        ),
      ).toHaveLength(0);
    });

    it.each([42, 111])(
      'preserves the C4 auto-resolve baseline for seed %i',
      (seed) => {
        const { session } = runOriginalShortRangeGame(seed, 7);
        const current = runShortRangeGame(seed, 7, 'center_torso').session;
        const historical = session.events[0].payload as IGameCreatedPayload;
        expect(current.events[0].payload).toEqual({
          ...historical,
          replayFidelityVersion: 3,
          wholeTorsoLoss: true,
          config: { ...historical.config, houseRules: STANDALONE_HOUSE_RULES },
        });
        const facts = (log: typeof session.events) =>
          log
            .slice(1)
            .map(({ sequence, type, turn, phase, actorId, payload }) => ({
              sequence,
              type,
              turn,
              phase,
              actorId,
              payload,
            }));
        expect(facts(current.events)).toEqual(facts(session.events));
        expect(current.currentState.units).toEqual(session.currentState.units);
        expect(getGameEndedPayload(current)).toEqual(
          getGameEndedPayload(session),
        );
        const events = session.events.map(
          ({ type, turn, phase, actorId, payload }) => ({
            type,
            turn,
            phase,
            actorId: actorId ?? null,
            payload,
          }),
        );
        // The recordings are older than this field.
        const { meleeDamageOnce: _, ...recordedOpening } = events[0]
          .payload as IGameCreatedPayload;
        events[0].payload = recordedOpening;
        expectNoMekStacking(session.events);
        const declarations = events.filter(
          ({ type }) =>
            type === GameEventType.AttackDeclared ||
            type === GameEventType.PhysicalAttackDeclared,
        );
        // Both battles shoot, kick, and knock a 'Mech down that tries to stand
        // as the first part of its move. Seed 42's never makes the roll.
        expect(new Set(declarations.map(({ type }) => type)).size).toBe(2);
        const attempts = events.flatMap(({ type, turn, payload }, index) => {
          const move = payload as IMovementDeclaredPayload;
          return type === GameEventType.MovementDeclared && move.standUpAttempt
            ? [{ index, turn, move }]
            : [];
        });
        expect(attempts.length).toBeGreaterThan(0);
        for (const { index, turn, move } of attempts) {
          const { unitId } = move;
          expect(events.slice(0, index)).toContainEqual(
            expect.objectContaining({
              type: GameEventType.UnitFell,
              actorId: unitId,
            }),
          );
          if (move.standUpSucceeded) {
            expect(events[index - 1]).toMatchObject({
              type: GameEventType.UnitStood,
              turn,
              payload: { unitId },
            });
            // Standing up alone costs two.
            expect(move.mpUsed).toBeGreaterThanOrEqual(2);
          } else {
            // A failed roll is a fall before any hex is entered.
            expect(move.hexesMoved).toBe(0);
            expect(
              events
                .slice(index + 1)
                .find(({ type }) => type === GameEventType.UnitFell),
            ).toMatchObject({
              actorId: unitId,
              payload: { reasonCode: 'standing_up' },
            });
          }
        }
        const strippedEvents = JSON.parse(
          JSON.stringify(events),
        ) as typeof events;
        expect(events[0].type).toBe(GameEventType.GameCreated);
        expect(events[0].payload).toHaveProperty('replayFidelityVersion', 2);
        Reflect.deleteProperty(
          strippedEvents[0].payload,
          'replayFidelityVersion',
        );
        // The crippled-unit rule reads each weapon's firepower from the opening.
        for (const unit of (strippedEvents[0].payload as IGameCreatedPayload)
          .units) {
          expect(unit).toHaveProperty('weaponFirepowerById');
          Reflect.deleteProperty(unit, 'weaponFirepowerById');
        }
        expect(digestReplayCheckpointState(strippedEvents)).toBe(
          seed === 42
            ? 'b02f2c5dfc8e30111683d756fd742bfb70fb554c8f1a6653307bda840a511c3a'
            : '27fc5acfda825ab36407bf1a7553175225ce64c3412313166f7cbb67de017db6',
        );
        const actual = {
          seed,
          declarations: declarations.length,
          events: digestReplayCheckpointState(
            JSON.parse(JSON.stringify(events)) as unknown,
          ),
          outcome: getGameEndedPayload(session),
          units: digestReplayCheckpointState(
            JSON.parse(JSON.stringify(session.currentState.units)) as unknown,
          ),
        };
        // Recorded again on 2026-12-23: the computer player moves toward the
        // enemy, and a kick counts how far both 'Mechs moved.
        // Seed 42 once more: a location a fall destroys says whether damage
        // moved into it (`viaTransfer`). Nothing else in the battle changed.
        // Both again: the opening lists each weapon's firepower for the
        // crippled-unit rule. Nothing else in either battle changed.
        // Both again for combat round 7: a hit that passes inward counts once
        // towards the 20-point roll, the computer player may walk backwards,
        // and it aims at an unconscious pilot's 'Mech (TWRulesTarget.java:78-86).
        // Seed 42 on 2026-12-24: a kick reaches the front leg's arc only, a prone
        // 'Mech does not punch and fires only with both arms, and the computer aims
        // at the weakest location of an immobile 'Mech.
        // Both again: each try to stand up adds one heat (TWRulesHeat.java:52).
        // Seed 42 again: no punch at a prone 'Mech on the same level
        // (PunchAttackAction.java:171-183).
        // Seed 42 again: a kick at a prone 'Mech lands anywhere on it
        // (KickAttackAction.java:338-350).
        expect(actual).toEqual(
          {
            '42': {
              seed: 42,
              declarations: 48,
              events:
                '1ac50443215d25c83cf8a09045d95a19893b32756b5722544d2d4e0551577e44',
              outcome: {
                winner: 'opponent',
                reason: 'destruction',
                turns: 18,
              },
              units:
                'b5d7620e13eaab6d6a9b641f9e847bcb1bbea56f4e9140a342048251080b8fb7',
            },
            '111': {
              seed: 111,
              declarations: 8,
              events:
                '7b4659f06f43d589fce73a72277784f6a888b72993c5ea7bf7d07d5d304444f2',
              outcome: {
                winner: 'player',
                reason: 'destruction',
                turns: 4,
              },
              units:
                'dd863cfeb24411040abaedfdf55fea494e426200d35f61f7b5c4a9ad14b8836c',
            },
          }[seed],
        );
      },
    );

    it('retains exactly one inline damage-threshold trigger when auto-resolve crosses 20 damage', () => {
      const { attacker, target } = stationaryTestCombatants();
      const session = new GameEngine({
        seed: 42,
        turnLimit: 1,
        mapRadius: 7,
      }).runToCompletion(
        [attacker],
        [target],
        [
          { ...createGameUnit('player-1', GameSide.Player), gunnery: 0 },
          createGameUnit('opponent-1', GameSide.Opponent),
        ],
      );
      const hits = session.events.filter(
        (event) =>
          event.type === GameEventType.AttackResolved &&
          (event.payload as IAttackResolvedPayload).hit &&
          (event.payload as IAttackResolvedPayload).damage === 20,
      );
      expect(hits).toHaveLength(1);
      const triggers = session.events.filter(
        (event) =>
          event.type === GameEventType.PSRTriggered &&
          (event.payload as IPSRTriggeredPayload).reasonCode ===
            PSRTrigger.PhaseDamage20Plus,
      );
      expect(triggers).toHaveLength(1);
      expect(triggers[0]).toMatchObject({
        turn: hits[0].turn,
        phase: GamePhase.WeaponAttack,
        payload: {
          unitId: 'opponent-1',
          triggerSource: 'phase_damage_20_plus',
        },
      });
    });

    it('should return a completed game session', () => {
      const engine = new GameEngine({
        seed: 12345,
        turnLimit: 10,
        mapRadius: 5,
      });
      const p1 = createTestUnit('player-1', GameSide.Player, { q: 0, r: -3 });
      const o1 = createTestUnit('opponent-1', GameSide.Opponent, {
        q: 0,
        r: 3,
      });

      const gameUnits = [
        createGameUnit('player-1', GameSide.Player),
        createGameUnit('opponent-1', GameSide.Opponent),
      ];

      const session = engine.runToCompletion([p1], [o1], gameUnits);

      expect(session).toBeDefined();
      expect(session.id).toBeDefined();
      expect(
        session.currentState.status === GameStatus.Completed ||
          session.currentState.status === GameStatus.Active,
      ).toBe(true);
    });

    it('should produce events', () => {
      const engine = new GameEngine({
        seed: 99999,
        turnLimit: 5,
        mapRadius: 5,
      });
      const p1 = createTestUnit('player-1', GameSide.Player, { q: -1, r: -2 });
      const o1 = createTestUnit('opponent-1', GameSide.Opponent, {
        q: 1,
        r: 2,
      });

      const gameUnits = [
        createGameUnit('player-1', GameSide.Player),
        createGameUnit('opponent-1', GameSide.Opponent),
      ];

      const session = engine.runToCompletion([p1], [o1], gameUnits);
      expect(session.events.length).toBeGreaterThan(2);
    });

    it('threads configured victory conditions into auto-resolved sessions', () => {
      const engine = new GameEngine({
        seed: 1234,
        turnLimit: 4,
        mapRadius: 5,
        victoryConditions: ['custom:extract'],
      });
      const p1 = createTestUnit('player-1', GameSide.Player, { q: 0, r: -2 });
      const o1 = createTestUnit('opponent-1', GameSide.Opponent, {
        q: 0,
        r: 2,
      });
      const gameUnits = [
        createGameUnit('player-1', GameSide.Player),
        createGameUnit('opponent-1', GameSide.Opponent),
      ];

      const session = engine.runToCompletion([p1], [o1], gameUnits);

      expect(session.config.turnLimit).toBe(4);
      expect(session.config.victoryConditions).toEqual(['custom:extract']);
    });

    it('executes combat for a generated unlimited Standup Fight', () => {
      const scenario = new ScenarioGeneratorService().generate({
        playerBV: 432,
        playerUnitCount: 1,
        scenarioType: ScenarioObjectiveType.Destroy,
        biome: BiomeType.Desert,
        faction: 'PIR',
        era: Era.LATE_SUCCESSION_WARS,
        difficulty: 1,
        maxModifiers: 0,
        allowNegativeModifiers: false,
        seed: 42,
      });
      expect(scenario.template.id).toBe('standup_fight');
      expect(scenario.turnLimit).toBe(0);

      const engine = new GameEngine({
        seed: 42,
        turnLimit: scenario.turnLimit,
        mapRadius: 5,
      });
      const session = engine.runToCompletion(
        [createTestUnit('player-1', GameSide.Player, { q: 0, r: -2 })],
        [createTestUnit('opponent-1', GameSide.Opponent, { q: 0, r: 2 })],
        [
          createGameUnit('player-1', GameSide.Player),
          createGameUnit('opponent-1', GameSide.Opponent),
        ],
      );
      expect(
        session.events.some(
          (event) => event.type === GameEventType.InitiativeRolled,
        ),
      ).toBe(true);
      expect(
        session.events.some(
          (event) => event.type === GameEventType.DamageApplied,
        ),
      ).toBe(true);
      const ended = getGameEndedPayload(session);
      const outcome = calculateGameOutcome({
        state: session.currentState,
        events: session.events,
        config: session.config,
        startedAt: session.createdAt,
        endedAt: session.updatedAt,
      });
      expect(outcome.winner).toBe(ended.winner);
      expect(outcome.reason).not.toBe('objective');
    });

    it('bounds unlimited auto-resolution and records a coherent stalemate draw', () => {
      const engine = new GameEngine({ seed: 42, turnLimit: 0, mapRadius: 5 });
      const stationary = (
        id: string,
        side: GameSide,
        r: number,
      ): IAdaptedUnit => ({
        ...createTestUnit(id, side, { q: 0, r }),
        weapons: [],
        walkMP: 0,
        runMP: 0,
        jumpMP: 0,
      });
      const session = engine.runToCompletion(
        [stationary('player-1', GameSide.Player, -3)],
        [stationary('opponent-1', GameSide.Opponent, 3)],
        [
          createGameUnit('player-1', GameSide.Player),
          createGameUnit('opponent-1', GameSide.Opponent),
        ],
      );
      const ended = getGameEndedPayload(session);
      const outcome = calculateGameOutcome({
        state: session.currentState,
        events: session.events,
        config: session.config,
        startedAt: session.createdAt,
        endedAt: session.updatedAt,
      });
      expect(session.config.turnLimit).toBe(MAX_TURNS);
      expect(ended.turns).toBe(MAX_TURNS);
      expect(ended).toMatchObject({ winner: 'draw', reason: 'turn_limit' });
      expect(outcome).toMatchObject({
        winner: 'draw',
        reason: 'turn_limit',
        turnsPlayed: MAX_TURNS,
        playerDamageDealt: 0,
        opponentDamageDealt: 0,
      });
      expect(outcome.description).not.toContain('Defeat');
    });

    it('should complete with same seed without errors', () => {
      const makeSession = () => {
        const engine = new GameEngine({
          seed: 77777,
          turnLimit: 5,
          mapRadius: 5,
        });
        const p1 = createTestUnit('player-1', GameSide.Player, { q: 0, r: -2 });
        const o1 = createTestUnit('opponent-1', GameSide.Opponent, {
          q: 0,
          r: 2,
        });
        const gameUnits = [
          createGameUnit('player-1', GameSide.Player),
          createGameUnit('opponent-1', GameSide.Opponent),
        ];
        return engine.runToCompletion([p1], [o1], gameUnits);
      };

      const s1 = makeSession();
      const s2 = makeSession();
      expect(s1.events.length).toBeGreaterThan(0);
      expect(s2.events.length).toBeGreaterThan(0);
    });

    it('reports turn_limit only after the configured turn count is reached', () => {
      const engine = new GameEngine({
        seed: 2468,
        turnLimit: 1,
        mapRadius: 5,
      });
      const p1: IAdaptedUnit = {
        ...createTestUnit('player-1', GameSide.Player, { q: 0, r: -3 }),
        weapons: [],
      };
      const o1: IAdaptedUnit = {
        ...createTestUnit('opponent-1', GameSide.Opponent, { q: 0, r: 3 }),
        weapons: [],
      };
      const gameUnits = [
        createGameUnit('player-1', GameSide.Player),
        createGameUnit('opponent-1', GameSide.Opponent),
      ];

      const session = engine.runToCompletion([p1], [o1], gameUnits);
      const ended = getGameEndedPayload(session);
      const outcome = calculateGameOutcome({
        state: session.currentState,
        events: session.events,
        config: session.config,
        startedAt: session.createdAt,
        endedAt: session.updatedAt,
      });

      expect(ended.reason).toBe('turn_limit');
      expect(ended.turns).toBeGreaterThanOrEqual(session.config.turnLimit);
      expect(outcome.reason).toBe('turn_limit');
      expect(outcome.turnsPlayed).toBe(ended.turns);
    });

    it('ends a turn-limit battle with both sides standing in a draw, whatever the damage', () => {
      const engine = new GameEngine({ seed: 2468, turnLimit: 2, mapRadius: 5 });
      const p1 = createTestUnit('player-1', GameSide.Player, { q: 0, r: -1 });
      const o1: IAdaptedUnit = {
        ...createTestUnit('opponent-1', GameSide.Opponent, { q: 0, r: 1 }),
        weapons: [],
      };
      const gameUnits = [
        createGameUnit('player-1', GameSide.Player),
        createGameUnit('opponent-1', GameSide.Opponent),
      ];

      const session = engine.runToCompletion([p1], [o1], gameUnits);
      const outcome = calculateGameOutcome({
        state: session.currentState,
        events: session.events,
        config: session.config,
        startedAt: session.createdAt,
        endedAt: session.updatedAt,
      });

      expect(outcome.playerDamageDealt).not.toBe(outcome.opponentDamageDealt);
      expect(outcome.playerUnitsSurviving).toBe(1);
      expect(outcome.opponentUnitsSurviving).toBe(1);
      expect(getGameEndedPayload(session)).toMatchObject({
        winner: 'draw',
        reason: 'turn_limit',
      });
      expect(outcome.winner).toBe('draw');
    });

    it('reports early elimination from the session record instead of turn_limit', () => {
      const engine = new GameEngine({
        seed: 13579,
        turnLimit: 9,
        mapRadius: 5,
      });
      // A transient destroyed flag on an adapted design is not a GameCreated
      // combat seed. Start with two live units and cause a recorded elimination.
      const { attacker, target } = stationaryTestCombatants();
      // Even a limb hit transfers through this depleted target. Its last
      // point of internal structure is real, so it must start the turn alive.
      const remaining = Object.fromEntries(
        Object.keys(target.armor).map((location) => [location, 1]),
      );
      const damaged = { ...target, armor: remaining, structure: remaining };
      const session = engine.runToCompletion(
        [attacker],
        [damaged],
        [
          { ...createGameUnit(attacker.id, attacker.side), gunnery: 0 },
          createGameUnit(target.id, target.side),
        ],
      );
      expect(
        session.events.some(
          (event) => event.type === GameEventType.AttackResolved,
        ),
      ).toBe(true);
      expect(session.currentState.units[target.id].destroyed).toBe(true);
      const ended = getGameEndedPayload(session);
      const playerSurviving = Object.values(session.currentState.units).filter(
        (unit) =>
          unit.side === GameSide.Player &&
          !unit.destroyed &&
          !unit.hasRetreated &&
          !unit.hasEjected,
      ).length;
      const opponentSurviving = Object.values(
        session.currentState.units,
      ).filter(
        (unit) =>
          unit.side === GameSide.Opponent &&
          !unit.destroyed &&
          !unit.hasRetreated &&
          !unit.hasEjected,
      ).length;
      const outcome = calculateGameOutcome({
        state: session.currentState,
        events: session.events,
        config: session.config,
        startedAt: session.createdAt,
        endedAt: session.updatedAt,
      });
      const combatStats = calculateCombatStats(
        session.events,
        session.currentState.units,
      );

      expect(session.currentState.turn).toBeLessThan(session.config.turnLimit);
      expect(ended.reason).toBe('destruction');
      expect(outcome.reason).toBe('elimination');
      expect(outcome.turnsPlayed).toBe(session.currentState.turn);
      expect(outcome.opponentUnitsDestroyed).toBe(
        Object.values(session.currentState.units).filter(
          (unit) => unit.side === GameSide.Opponent && unit.destroyed,
        ).length,
      );
      expect(Math.min(playerSurviving, opponentSurviving)).toBe(0);
      expect(outcome.playerDamageDealt).toBe(combatStats.playerDamageDealt);
      expect(outcome.opponentDamageDealt).toBe(combatStats.opponentDamageDealt);
    });
  });

  describe('createInteractiveSession', () => {
    let interactive: InteractiveSession;

    beforeEach(() => {
      const engine = new GameEngine({ seed: 42, turnLimit: 20, mapRadius: 5 });
      const p1 = createTestUnit('player-1', GameSide.Player, { q: 0, r: -3 });
      const o1 = createTestUnit('opponent-1', GameSide.Opponent, {
        q: 0,
        r: 3,
      });
      const gameUnits = [
        createGameUnit('player-1', GameSide.Player),
        createGameUnit('opponent-1', GameSide.Opponent),
      ];
      interactive = engine.createInteractiveSession([p1], [o1], gameUnits);
    });

    it('should return an object with expected methods', () => {
      expect(typeof interactive.getState).toBe('function');
      expect(typeof interactive.getSession).toBe('function');
      expect(typeof interactive.getAvailableActions).toBe('function');
      expect(typeof interactive.applyMovement).toBe('function');
      expect(typeof interactive.applyAttack).toBe('function');
      expect(typeof interactive.advancePhase).toBe('function');
      expect(typeof interactive.runAITurn).toBe('function');
      expect(typeof interactive.isGameOver).toBe('function');
      expect(typeof interactive.getResult).toBe('function');
    });

    it('should start in Initiative phase', () => {
      const state = interactive.getState();
      expect(state.phase).toBe(GamePhase.Initiative);
    });

    it('should start as active', () => {
      const state = interactive.getState();
      expect(state.status).toBe(GameStatus.Active);
    });

    it('should not be game over at start', () => {
      expect(interactive.isGameOver()).toBe(false);
    });

    it('should return null for getResult when game not over', () => {
      expect(interactive.getResult()).toBeNull();
    });

    it.each([
      [GameSide.Player, GameSide.Opponent],
      [GameSide.Opponent, GameSide.Player],
    ])(
      'reports the recorded concession through public and replay results for %s',
      (side, winner) => {
        const before = interactive.getSession();
        interactive.concede(side);
        const completed = interactive.getSession();
        expect(completed.currentState.result).toEqual({
          winner,
          reason: 'concede',
        });
        expect(completed.events.slice(0, before.events.length)).toEqual(
          before.events,
        );
        expect(interactive.getResult()).toMatchObject({
          winner,
          reason: 'concede',
        });
        expect(
          calculateGameOutcome({
            state: deriveState(completed.id, completed.events),
            events: completed.events,
            config: completed.config,
            startedAt: completed.createdAt,
            endedAt: completed.updatedAt,
          }),
        ).toMatchObject({ winner, reason: 'concede' });
      },
    );

    it('reports an actual abort without reclassifying it as an objective', () => {
      interactive.abortMatch();
      expect(interactive.getSession().currentState.result).toEqual({
        winner: 'draw',
        reason: 'aborted',
      });
      expect(interactive.getResult()).toMatchObject({
        winner: 'draw',
        reason: 'aborted',
      });
    });

    it('preserves a public explicit draw by concession after event rehydration', () => {
      const completed = endGame(interactive.getSession(), 'draw', 'concede');
      const result = calculateGameOutcome({
        state: deriveState(completed.id, completed.events),
        events: completed.events,
        config: completed.config,
        startedAt: completed.createdAt,
        endedAt: completed.updatedAt,
      });
      expect(result).toMatchObject({
        winner: 'draw',
        reason: 'concede',
        description: 'Match ended by concession with no winner.',
      });
      expect(completed.currentState.result).toEqual({
        winner: 'draw',
        reason: 'concede',
      });
    });

    it('records configured terrain at game creation in both game modes', () => {
      const grid = createGridFromHexTerrain(5, [
        {
          coordinate: { q: 0, r: 0 },
          elevation: 2,
          features: [{ type: TerrainType.HeavyWoods, level: 1 }],
        },
      ]);
      const engine = new GameEngine({ seed: 42, turnLimit: 1, grid });
      const { attacker, target } = stationaryTestCombatants();
      const units = [
        createGameUnit(attacker.id, attacker.side),
        createGameUnit(target.id, target.side),
      ];
      const interactive = engine
        .createInteractiveSession([attacker], [target], units)
        .getSession();
      const completed = engine.runToCompletion([attacker], [target], units);
      for (const session of [interactive, completed]) {
        expect(session.events[0]).toMatchObject({
          type: GameEventType.GameCreated,
          payload: {
            hexTerrain: [
              expect.objectContaining({
                coordinate: { q: 0, r: 0 },
                elevation: 2,
                features: [
                  expect.objectContaining({ type: TerrainType.HeavyWoods }),
                ],
              }),
            ],
          },
        });
      }
    });

    it('threads a configured terrain grid into interactive sessions', () => {
      const grid = createGridFromHexTerrain(5, [
        {
          coordinate: { q: 0, r: 0 },
          elevation: 2,
          features: [{ type: TerrainType.HeavyWoods, level: 1 }],
        },
      ]);
      const engine = new GameEngine({
        seed: 42,
        turnLimit: 20,
        grid,
      });
      const p1 = createTestUnit('player-1', GameSide.Player, { q: 0, r: -3 });
      const o1 = createTestUnit('opponent-1', GameSide.Opponent, {
        q: 0,
        r: 3,
      });
      const gameUnits = [
        createGameUnit('player-1', GameSide.Player),
        createGameUnit('opponent-1', GameSide.Opponent),
      ];

      const configured = engine.createInteractiveSession([p1], [o1], gameUnits);

      const center = configured.getGrid().hexes.get('0,0');
      expect(configured.getSession().config.mapRadius).toBe(5);
      expect(center?.terrain).toBe(TerrainType.HeavyWoods);
      expect(center?.elevation).toBe(2);
    });

    it('threads configured victory conditions into interactive sessions', () => {
      const engine = new GameEngine({
        seed: 42,
        turnLimit: 0,
        mapRadius: 5,
        victoryConditions: ['destroy_all'],
      });
      const p1 = createTestUnit('player-1', GameSide.Player, { q: 0, r: -3 });
      const o1 = createTestUnit('opponent-1', GameSide.Opponent, {
        q: 0,
        r: 3,
      });
      const gameUnits = [
        createGameUnit('player-1', GameSide.Player),
        createGameUnit('opponent-1', GameSide.Opponent),
      ];

      const configured = engine.createInteractiveSession([p1], [o1], gameUnits);

      expect(configured.getSession().config.turnLimit).toBe(0);
      expect(configured.getSession().config.victoryConditions).toEqual([
        'destroy_all',
      ]);
    });

    it('creates deterministic preset terrain grids for encounter launches', () => {
      const grid = createGridFromTerrainPreset(3, TerrainPreset.Urban);

      expect(grid.config.radius).toBe(3);
      expect(grid.hexes.get('0,0')?.terrain).toBe(TerrainType.Road);
      expect(
        Array.from(grid.hexes.values()).some(
          (hex) => hex.terrain === TerrainType.Building && hex.elevation === 1,
        ),
      ).toBe(true);
    });
  });

  describe('phase cycling', () => {
    it('should advance through phases: initiative → movement → attack → heat → end', () => {
      const engine = new GameEngine({ seed: 42, turnLimit: 20, mapRadius: 5 });
      const p1 = createTestUnit('player-1', GameSide.Player, { q: 0, r: -3 });
      const o1 = createTestUnit('opponent-1', GameSide.Opponent, {
        q: 0,
        r: 3,
      });
      const gameUnits = [
        createGameUnit('player-1', GameSide.Player),
        createGameUnit('opponent-1', GameSide.Opponent),
      ];
      const interactive = engine.createInteractiveSession(
        [p1],
        [o1],
        gameUnits,
      );

      expect(interactive.getState().phase).toBe(GamePhase.Initiative);

      // Initiative → Movement
      interactive.advancePhase();
      expect(interactive.getState().phase).toBe(GamePhase.Movement);

      // Movement → WeaponAttack
      interactive.advancePhase();
      expect(interactive.getState().phase).toBe(GamePhase.WeaponAttack);

      // WeaponAttack → PhysicalAttack
      interactive.advancePhase();
      expect(interactive.getState().phase).toBe(GamePhase.PhysicalAttack);

      // PhysicalAttack → Heat
      interactive.advancePhase();
      expect(interactive.getState().phase).toBe(GamePhase.Heat);

      // Heat → End
      interactive.advancePhase();
      expect(interactive.getState().phase).toBe(GamePhase.End);
    });
  });

  describe('isGameOver', () => {
    it('should detect game over when all units of one side are destroyed', () => {
      const engine = new GameEngine({ seed: 42, turnLimit: 20, mapRadius: 5 });

      const p1 = createTestUnit('player-1', GameSide.Player, { q: 0, r: -3 });
      const o1: IAdaptedUnit = {
        ...createTestUnit('opponent-1', GameSide.Opponent, { q: 0, r: 3 }),
        destroyed: true,
      };
      const gameUnits = [
        createGameUnit('player-1', GameSide.Player),
        createGameUnit('opponent-1', GameSide.Opponent),
      ];

      const session = engine.runToCompletion([p1], [o1], gameUnits);
      expect(session).toBeDefined();
    });

    it('quick-sim winner checks treat ejected units as out of force', () => {
      const engine = new GameEngine({ seed: 42, turnLimit: 20, mapRadius: 5 });
      const p1 = createTestUnit('player-1', GameSide.Player, { q: 0, r: -3 });
      const o1 = createTestUnit('opponent-1', GameSide.Opponent, {
        q: 0,
        r: 3,
      });
      const gameUnits = [
        createGameUnit('player-1', GameSide.Player),
        createGameUnit('opponent-1', GameSide.Opponent),
      ];
      const interactive = engine.createInteractiveSession(
        [p1],
        [o1],
        gameUnits,
      );
      interactive.ejectUnit('player-1');

      const winner = (
        engine as unknown as {
          determineWinnerFromState(state: IGameState): GameSide | 'draw';
        }
      ).determineWinnerFromState(interactive.getState());

      expect(winner).toBe(GameSide.Opponent);
    });
  });

  describe('getAvailableActions', () => {
    it('should return valid targets for an active unit', () => {
      const engine = new GameEngine({ seed: 42, turnLimit: 20, mapRadius: 5 });
      const p1 = createTestUnit('player-1', GameSide.Player, { q: 0, r: -3 });
      const o1 = createTestUnit('opponent-1', GameSide.Opponent, {
        q: 0,
        r: 3,
      });
      const gameUnits = [
        createGameUnit('player-1', GameSide.Player),
        createGameUnit('opponent-1', GameSide.Opponent),
      ];
      const interactive = engine.createInteractiveSession(
        [p1],
        [o1],
        gameUnits,
      );

      const actions = interactive.getAvailableActions('player-1');
      expect(actions.validTargets.length).toBeGreaterThan(0);
      expect(actions.validTargets[0].unitId).toBe('opponent-1');
    });

    it('should return empty for nonexistent unit', () => {
      const engine = new GameEngine({ seed: 42, turnLimit: 20, mapRadius: 5 });
      const p1 = createTestUnit('player-1', GameSide.Player, { q: 0, r: -3 });
      const o1 = createTestUnit('opponent-1', GameSide.Opponent, {
        q: 0,
        r: 3,
      });
      const gameUnits = [
        createGameUnit('player-1', GameSide.Player),
        createGameUnit('opponent-1', GameSide.Opponent),
      ];
      const interactive = engine.createInteractiveSession(
        [p1],
        [o1],
        gameUnits,
      );

      const actions = interactive.getAvailableActions('no-such-unit');
      expect(actions.validMoves).toHaveLength(0);
      expect(actions.validTargets).toHaveLength(0);
    });
  });
});

it.each([GamePhase.WeaponAttack, GamePhase.PhysicalAttack])(
  'does not plan or append declarations for committed actors in %s',
  (phase) => {
    const engine = new GameEngine({ seed: 42, mapRadius: 7 });
    const player = createTestUnit('player-1', GameSide.Player);
    const opponent = createTestUnit('opponent-1', GameSide.Opponent);
    const interactive = engine.createInteractiveSession(
      [player],
      [opponent],
      [
        createGameUnit(player.id, player.side),
        createGameUnit(opponent.id, opponent.side),
      ],
    );
    interactive.advancePhase();
    interactive.advancePhase();
    if (phase === GamePhase.PhysicalAttack) interactive.advancePhase();
    const session = replaceInteractiveState(interactive, (state) => ({
      ...state,
      units: Object.fromEntries(
        Object.entries(state.units).map(([unitId, unit]) => [
          unitId,
          { ...unit, lockState: LockState.Locked },
        ]),
      ),
    }));
    const before = JSON.stringify(session);
    const bot = new BotPlayer(new SeededRandom(42));
    const ranged = jest.spyOn(bot, 'playAttackPhase');
    const physical = jest.spyOn(bot, 'playPhysicalAttackPhase');
    const weaponsByUnit = new Map([
      [player.id, player.weapons],
      [opponent.id, opponent.weapons],
    ]);
    const result =
      phase === GamePhase.WeaponAttack
        ? runAttackPhase(session, bot, weaponsByUnit, new Map())
        : runPhysicalAttackPhase({
            session,
            botPlayer: bot,
            weaponsByUnit,
            gunneryByUnit: new Map(),
            pilotingByUnit: new Map(),
            d6Roller: () => 1,
          });
    expect(ranged).not.toHaveBeenCalled();
    expect(physical).not.toHaveBeenCalled();
    expect(result).toBe(session);
    expect(JSON.stringify(session)).toBe(before);
  },
);

it('refuses a second attack through the public interactive session without changing its journal', () => {
  const weapons = [
    {
      ...createTestWeapon('public-laser'),
      shortRange: 20,
      mediumRange: 30,
      longRange: 40,
    },
  ];
  const player = { ...createTestUnit('player-1', GameSide.Player), weapons };
  const opponent = createTestUnit('opponent-1', GameSide.Opponent);
  const session = new GameEngine({
    seed: 42,
    mapRadius: 7,
  }).createInteractiveSession(
    [player],
    [opponent],
    [
      createGameUnit(player.id, player.side),
      createGameUnit(opponent.id, opponent.side),
    ],
  );
  session.advancePhase();
  session.advancePhase();
  session.applyAttack(player.id, opponent.id, ['public-laser']);
  const before = session.getSession();
  expect(
    before.events.filter(
      (event) => event.type === GameEventType.AttackDeclared,
    ),
  ).toHaveLength(1);
  const snapshot = JSON.stringify(before);
  session.applyAttack(player.id, opponent.id, ['public-laser']);
  session.applyAttack(player.id, 'missing-target', ['public-laser']);
  expect(session.getSession()).toBe(before);
  expect(JSON.stringify(session.getSession())).toBe(snapshot);
});

it('C10 blocks EMP startup through the interactive session', () => {
  const player = createTestUnit('c10-player', GameSide.Player);
  const opponent = createTestUnit('c10-opponent', GameSide.Opponent);
  const active = new GameEngine({
    seed: 42,
    turnLimit: 5,
    mapRadius: 7,
  }).createInteractiveSession(
    [player],
    [opponent],
    [
      createGameUnit(player.id, player.side),
      createGameUnit(opponent.id, opponent.side),
    ],
  );
  for (const entry of [
    {
      type: GameEventType.PhaseChanged,
      payload: {
        fromPhase: active.getSession().currentState.phase,
        toPhase: GamePhase.Heat,
      },
    },
    {
      type: GameEventType.EmpMinefieldEffectApplied,
      payload: {
        unitId: player.id,
        hex: { q: 0, r: 0 },
        roll: 9,
        modifier: 0,
        modifiedRoll: 9,
        effect: 'shutdown',
        durationTurns: 2,
        source: 'minefield',
      },
    },
  ]) {
    const before = active.getSession();
    active.appendEvent({
      ...createEventBase(
        before.id,
        before.events.length,
        entry.type,
        before.currentState.turn,
        GamePhase.Heat,
        player.id,
      ),
      payload: entry.payload,
    });
  }
  const before = active.getSession();
  active.advancePhase();
  const result = active.getSession();
  expect(result.currentState.phase).toBe(GamePhase.End);
  expect(result.currentState.units[player.id]).toMatchObject({
    shutdown: true,
    empShutdownTurns: 2,
  });
  expect(
    result.events
      .slice(before.events.length)
      .filter(
        (e) =>
          e.type === GameEventType.StartupAttempt ||
          e.type === GameEventType.ShutdownCheck,
      ),
  ).toEqual([]);
});
