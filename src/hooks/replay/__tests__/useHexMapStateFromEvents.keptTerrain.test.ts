/**
 * The replay hook keeps its terrain between terrain events. Over a battle that
 * burns, smokes and brings a building down, what it keeps must be the terrain
 * of a full projection, and that must be the terrain the engine folds.
 */
import { renderHook } from '@testing-library/react';

import {
  GameEventType,
  GameSide,
  type IGameEvent,
  type ITerrainChangedPayload,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { makeGrid } from '@/utils/gameplay/__tests__/terrainState.recovery.test-helpers';
import {
  advancePhase,
  createGameSession,
  startGame,
} from '@/utils/gameplay/gameSession';
import { deriveState } from '@/utils/gameplay/gameState';
import { endTurnFires } from '@/utils/gameplay/hexFire';
import { START_FIRES } from '@/utils/gameplay/hexFireId';
import { coordToKey } from '@/utils/gameplay/hexMath';
import {
  terrainFeaturesFromString,
  terrainStringFromFeatures,
} from '@/utils/gameplay/terrainEncoding';

import {
  deriveHexMapStateFromEvents,
  useHexMapStateFromEvents,
} from '../useHexMapStateFromEvents';

const fire = { type: TerrainType.Fire, level: 1 };
const HEXES = [
  { q: 0, r: 0, on: [{ type: TerrainType.LightWoods, level: 1 }, fire] },
  { q: 0, r: 1, on: [{ type: TerrainType.LightWoods, level: 1 }] },
  { q: 1, r: 0, on: [{ type: TerrainType.HeavyWoods, level: 2 }] },
  {
    q: -2,
    r: 1,
    on: [
      {
        type: TerrainType.Building,
        level: 2,
        constructionFactor: 4,
        buildingId: 'shed',
      },
      fire,
    ],
  },
];

/** Six turns of the engine's own fires, with the phase changes in between. */
function burningBattle(): readonly IGameEvent[] {
  const grid = makeGrid(
    4,
    HEXES.map(({ q, r, on }) => ({
      coord: { q, r },
      terrain: terrainStringFromFeatures(on),
    })),
  );
  let session = startGame(
    createGameSession(
      {
        mapRadius: 4,
        turnLimit: 0,
        victoryConditions: [],
        optionalRules: [START_FIRES],
      },
      [GameSide.Player, GameSide.Opponent].map((side) => ({
        id: `${side}-1`,
        name: side,
        side,
        unitRef: 'atlas-as7-d',
        pilotRef: 'pilot',
        gunnery: 4,
        piloting: 5,
      })),
      {
        id: 'burning',
        createdAt: '2026-12-24T00:00:00.000Z',
        hexTerrain: HEXES.map(({ q, r, on }) => ({
          coordinate: { q, r },
          elevation: 0,
          features: on,
        })),
      },
    ),
    GameSide.Player,
  );
  let roll = 0;
  for (let turn = 0; turn < 6; turn++) {
    session = advancePhase(session);
    session = endTurnFires(session, () => (roll++ % 6) + 1, grid);
  }
  return session.events;
}

const events = burningBattle();
const cursors = events.map(({ sequence }) => sequence);

/** The opening terrain with every change the engine has folded by the cursor. */
function engineTerrain(cursor: number) {
  const { terrainOverrides = {} } = deriveState(
    'burning',
    events.filter(({ sequence }) => sequence <= cursor),
  );
  return Object.fromEntries([
    ...HEXES.map((hex) => [coordToKey(hex), hex.on] as const),
    ...Object.entries(terrainOverrides).map(
      ([key, { terrain }]) =>
        [key, terrainFeaturesFromString(terrain)] as const,
    ),
  ]);
}

it('burns, smokes and brings a building down', () => {
  const changes = events
    .filter(({ type }) => type === GameEventType.TerrainChanged)
    .map(({ payload }) => payload as ITerrainChangedPayload);
  expect(new Set(changes.map(({ reason }) => reason))).toEqual(
    new Set(['fire', 'smoke']),
  );
  const shed = changes.filter(({ hex }) => coordToKey(hex) === '-2,1');
  const types = (terrain?: string) =>
    terrainFeaturesFromString(terrain ?? '').map(({ type }) => type);
  expect(types(shed[0].previousTerrain)).toContain(TerrainType.Building);
  expect(types(shed.at(-1)?.terrain)).toContain(TerrainType.Rubble);
});

it.each([
  ['forward', cursors],
  ['back', [...cursors].reverse()],
  // From both ends inwards: each step is a jump and every index is reached.
  [
    'by jumps',
    cursors.map((_, i) => cursors.at(i % 2 ? -(i + 1) / 2 : i / 2)!),
  ],
])('keeps the terrain of a full projection going %s', (_, path) => {
  expect(new Set(path).size).toBe(events.length);
  const { result, rerender } = renderHook(
    ({ cursor }) => useHexMapStateFromEvents(events, cursor),
    { initialProps: { cursor: path[0] } },
  );
  for (const cursor of path) {
    rerender({ cursor });
    const { hexTerrain } = result.current;
    expect(result.current).toEqual(deriveHexMapStateFromEvents(events, cursor));
    expect(
      Object.fromEntries(
        hexTerrain.map((hex) => [coordToKey(hex.coordinate), hex.features]),
      ),
    ).toEqual(engineTerrain(cursor));
  }
});
