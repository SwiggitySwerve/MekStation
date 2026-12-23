/**
 * Phase 2 F3 server-host fog visibility producer tests:
 * verifies `ServerMatchHostEvents.withVisibilityAssignments` and
 * `ServerMatchHostReplay.withVisibilityAssignments` thread the host session's
 * `grid` and `optionalRules` into fog visibility filtering without weakening
 * B14 fog containment (`b14FogContainment.test.ts` remains untouched and green).
 */

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import { InteractiveSession } from '@/engine/InteractiveSession';
import { filterEventForPlayer } from '@/lib/multiplayer/server/fogOfWar';
import { withVisibilityAssignments as withReplayVisibility } from '@/lib/multiplayer/server/ServerMatchHostReplay';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  Facing,
  GameSide,
  MovementType,
  TerrainType,
  type IGameEvent,
  type IGameUnit,
  type IHex,
  type IHexGrid,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  createMovementDeclaredEvent,
  createMovementLockedEvent,
} from '@/utils/gameplay/gameEvents';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';
import { coordToKey } from '@/utils/gameplay/hexMath';

import { withVisibilityAssignments as withBroadcastVisibility } from '../ServerMatchHostEvents';

const PLAYER_A = 'pid_player_a';
const PLAYER_B = 'pid_player_b';
const MATCH_ID = 'match-vis-rules-f3';

function makeHex(
  q: number,
  r: number,
  terrain: string = TerrainType.Clear,
  elevation = 0,
): IHex {
  return { coord: { q, r }, occupantId: null, terrain, elevation };
}

function makeGrid(hexes: readonly IHex[]): IHexGrid {
  const hexMap = new Map<string, IHex>();
  for (const hex of hexes) {
    hexMap.set(coordToKey(hex.coord), hex);
  }
  return { config: { radius: 12 }, hexes: hexMap };
}

function makeElevatedWoodsGrid(): IHexGrid {
  return makeGrid([
    makeHex(0, 0, TerrainType.Clear, 2),
    makeHex(1, 0, TerrainType.Clear, 0),
    makeHex(2, 0, TerrainType.HeavyWoods, 0),
    makeHex(3, 0, TerrainType.LightWoods, 0),
    makeHex(4, 0, TerrainType.Clear, 0),
  ]);
}

function setupHostSessionAndMeta(options: {
  readonly grid: IHexGrid;
  readonly optionalRules?: readonly string[];
  readonly metaOptionalRules?: readonly string[];
  readonly units: readonly IGameUnit[];
  readonly extraEvents: (
    gameId: string,
    startSeq: number,
  ) => readonly IGameEvent[];
}) {
  const initialSession = new InteractiveSession(
    12,
    10,
    new SeededRandom(42),
    options.grid,
    [],
    [],
    options.units,
    {},
    () => 4,
    options.optionalRules ?? [],
  );
  const baseEvents = initialSession.getSession().events;
  const extra = options.extraEvents(
    initialSession.getSession().id,
    baseEvents.length,
  );
  const hydratedGameSession = hydrateGameSessionFromEvents(
    initialSession.getSession().id,
    [...baseEvents, ...extra],
  );
  const session = InteractiveSession.fromHydratedSession(hydratedGameSession, {
    random: new SeededRandom(42),
    d6Roller: () => 4,
  });
  const meta: IMatchMeta = {
    matchId: MATCH_ID,
    hostPlayerId: PLAYER_A,
    playerIds: [PLAYER_A, PLAYER_B],
    sideAssignments: [
      { playerId: PLAYER_A, side: 'player' },
      { playerId: PLAYER_B, side: 'opponent' },
    ],
    status: 'active',
    createdAt: '2026-12-12T00:00:00.000Z',
    updatedAt: '2026-12-12T00:00:00.000Z',
    config: {
      mapRadius: 12,
      turnLimit: 10,
      fogOfWar: true,
      ...(options.metaOptionalRules !== undefined
        ? { optionalRules: options.metaOptionalRules }
        : {}),
    },
  };
  return { session, meta };
}

describe('ServerMatchHostEvents and ServerMatchHostReplay visibility producers', () => {
  it('threads session grid and optionalRules ([] vs TAC_OPS_LOS1) into both live broadcast and replay fog filtering', () => {
    const units: readonly IGameUnit[] = [
      {
        id: 'p1',
        name: 'Wolverine',
        side: GameSide.Player,
        unitRef: 'wvr-6r',
        pilotRef: 'pilot-p1',
        gunnery: 4,
        piloting: 5,
      },
      {
        id: 'e1',
        name: 'Shadow Hawk',
        side: GameSide.Opponent,
        unitRef: 'shd-2h',
        pilotRef: 'pilot-e1',
        gunnery: 4,
        piloting: 5,
      },
    ];
    const placeAndLock = (
      gameId: string,
      seq: number,
    ): readonly IGameEvent[] => [
      createMovementDeclaredEvent({
        gameId,
        sequence: seq,
        turn: 1,
        unitId: 'p1',
        from: { q: 0, r: 0 },
        to: { q: 0, r: 0 },
        facing: Facing.Southeast,
        movementType: MovementType.Stationary,
        mpUsed: 0,
        heatGenerated: 0,
      }),
      createMovementDeclaredEvent({
        gameId,
        sequence: seq + 1,
        turn: 1,
        unitId: 'e1',
        from: { q: 4, r: 0 },
        to: { q: 4, r: 0 },
        facing: Facing.Northwest,
        movementType: MovementType.Stationary,
        mpUsed: 0,
        heatGenerated: 0,
      }),
      createMovementLockedEvent(gameId, seq + 2, 1, 'e1'),
    ];

    for (const [optionalRules, expectVisible] of [
      [['ADVANCED_COMBAT_TAC_OPS_LOS1'], false],
      [[], true],
    ] as const) {
      const { session, meta } = setupHostSessionAndMeta({
        grid: makeElevatedWoodsGrid(),
        optionalRules,
        metaOptionalRules: optionalRules,
        units,
        extraEvents: placeAndLock,
      });
      const state = session.getSession().currentState;
      const enemyLock = session.getSession().events.at(-1)!;

      for (const produce of [withBroadcastVisibility, withReplayVisibility]) {
        const visibilityState = produce(state, meta, session);
        const filtered = filterEventForPlayer(
          enemyLock,
          PLAYER_A,
          visibilityState,
          { config: meta.config },
        );
        expect(filtered !== null).toBe(expectVisible);
      }
    }
  });

  it('withholds events behind a grounded DropShip on the host session grid while keeping the DropShip visible', () => {
    const grid = makeGrid([makeHex(0, 0), makeHex(1, 0), makeHex(2, 0)]);
    const units: readonly IGameUnit[] = [
      {
        id: 'p1',
        name: 'Wolverine',
        side: GameSide.Player,
        unitRef: 'wvr-6r',
        pilotRef: 'pilot-p1',
        gunnery: 4,
        piloting: 5,
      },
      {
        id: 'ds-1',
        name: 'Union',
        side: GameSide.Opponent,
        unitRef: 'union-dropship',
        pilotRef: 'pilot-ds',
        unitType: UnitType.DROPSHIP,
        gunnery: 4,
        piloting: 5,
      },
      {
        id: 'e-behind',
        name: 'Locust',
        side: GameSide.Opponent,
        unitRef: 'lct-1v',
        pilotRef: 'pilot-e',
        unitType: UnitType.BATTLEMECH,
        gunnery: 4,
        piloting: 5,
      },
    ];
    const { session, meta } = setupHostSessionAndMeta({
      grid,
      optionalRules: [],
      metaOptionalRules: [],
      units,
      extraEvents: (gameId, seq) => [
        createMovementDeclaredEvent({
          gameId,
          sequence: seq,
          turn: 1,
          unitId: 'p1',
          from: { q: 0, r: 0 },
          to: { q: 0, r: 0 },
          facing: Facing.Southeast,
          movementType: MovementType.Stationary,
          mpUsed: 0,
          heatGenerated: 0,
        }),
        createMovementDeclaredEvent({
          gameId,
          sequence: seq + 1,
          turn: 1,
          unitId: 'ds-1',
          from: { q: 1, r: 0 },
          to: { q: 1, r: 0 },
          facing: Facing.North,
          movementType: MovementType.Stationary,
          mpUsed: 0,
          heatGenerated: 0,
        }),
        createMovementDeclaredEvent({
          gameId,
          sequence: seq + 2,
          turn: 1,
          unitId: 'e-behind',
          from: { q: 2, r: 0 },
          to: { q: 2, r: 0 },
          facing: Facing.Northwest,
          movementType: MovementType.Stationary,
          mpUsed: 0,
          heatGenerated: 0,
        }),
        createMovementLockedEvent(gameId, seq + 3, 1, 'ds-1'),
        createMovementLockedEvent(gameId, seq + 4, 1, 'e-behind'),
      ],
    });
    const state = session.getSession().currentState;
    const events = session.getSession().events;
    const dsLock = events.at(-2)!;
    const behindLock = events.at(-1)!;

    for (const produce of [withBroadcastVisibility, withReplayVisibility]) {
      const visibilityState = produce(state, meta, session);
      expect(
        filterEventForPlayer(dsLock, PLAYER_A, visibilityState, {
          config: meta.config,
        }),
      ).toBe(dsLock);
      expect(
        filterEventForPlayer(behindLock, PLAYER_A, visibilityState, {
          config: meta.config,
        }),
      ).toBeNull();
    }
  });
});
