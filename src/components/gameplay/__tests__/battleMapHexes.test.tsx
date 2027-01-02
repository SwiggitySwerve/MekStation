/**
 * Every board a battle is shown on has the hexes the battle is fought on: the
 * 2D map, the minimap and the 3D board's data, for a hexagon and a long map.
 */
import { act, render, screen } from '@testing-library/react';
import React from 'react';

import type { BattleView3DSceneProps } from '@/components/gameplay/BattleView3D/BattleView3D.types';
import type { GameplayLayoutControls } from '@/components/gameplay/GameplayLayout.controls';

import { buildBoard3D } from '@/components/gameplay/BattleView3D/boardGeometry';
import { useBoardTerrain } from '@/components/gameplay/GameplayLayout.boardTerrain';
import { GameplayMapPanel } from '@/components/gameplay/GameplayLayout.mapPanel';
import { useGameplayTacticalProjection } from '@/components/gameplay/GameplayLayout.tacticalProjection';
import { createSandboxBattle } from '@/engine/sandboxBattle';
import { FIRST_RECIPE } from '@/lib/sandbox/sandboxSetup';
import { mapPictureOf } from '@/pages-modules/gameplay/sandbox/mapPictureOf';
import { useGameplayStore } from '@/stores/useGameplayStore';
import {
  GameSide,
  type IHexCoordinate,
  type IHexGrid,
  type IGameSession,
} from '@/types/gameplay';
import { battlefieldOf } from '@/utils/gameplay/battlefield/generate';
import { changeSite } from '@/utils/gameplay/battlefield/siteChoice';
import { boardOfBattle } from '@/utils/gameplay/boardShape';
import { RECTANGLE_SIZES } from '@/utils/gameplay/mapRadii';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';

import {
  createDemoSession,
  createInteractiveSessionStub,
  GameplayLayout,
} from './addInteractiveCombatCoreUI.smoke.test-helpers';

// The layout needs a router for its way back.
jest.mock('next/router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
const scene: { current: BattleView3DSceneProps | null } = { current: null };
// The real scene needs WebGL; this stand-in records what it is given.
jest.mock('@/components/gameplay/BattleView3D/BattleView3D.scene', () => ({
  __esModule: true,
  default: function SceneStub(props: BattleView3DSceneProps) {
    scene.current = props;
    return <div data-testid="scene-stub" />;
  },
}));
jest.mock('@/services/units/CustomUnitApiService', () => ({
  customUnitApiService: { getById: async () => null },
}));
jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: () => ({
    getById: async () => {
      const atlas = require('../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json');
      return { ...atlas, variant: atlas.model };
    },
  }),
}));

const ATLAS = {
  unitId: 'atlas-as7-d',
  designation: 'Atlas AS7-D',
  tonnage: 100,
  bv: 1897,
  pilot: null,
};

/** The map as the battle page feeds it. */
function BattleMap({
  session,
  grid,
  in3d,
}: {
  readonly session: IGameSession;
  readonly grid: IHexGrid;
  readonly in3d: boolean;
}) {
  const hexTerrain = useBoardTerrain(grid, undefined);
  const { tacticalProjectionFrame } = useGameplayTacticalProjection({
    sessionId: session.id,
    boardSize: boardOfBattle(session.config),
    currentState: session.currentState,
    selectedUnitId: null,
    activeTargetId: null,
    playerSide: GameSide.Player,
    tokens: [],
    hexTerrain,
    movementRange: [],
    grid,
    unitWeapons: {},
  });
  const controls = {
    camera: { zoom: 1, pan: { x: 0, y: 0 } },
    view3d: { enabled: in3d, active: in3d, toggle: jest.fn() },
    minimapVisible: true,
  } as unknown as GameplayLayoutControls;
  return (
    <GameplayMapPanel
      session={session}
      tokens={[]}
      visibleEvents={[]}
      movementEvents={[]}
      selectedUnit={null}
      hexTerrain={hexTerrain}
      tacticalProjectionFrame={tacticalProjectionFrame}
      movementRange={[]}
      activeTargetId={null}
      unitWeapons={{}}
      miniatureRoster={null}
      playerSide={GameSide.Player}
      highlightPath={[]}
      hoverMpCost={undefined}
      hoverUnreachable={false}
      mpLegend={undefined}
      onMovementModeSelect={undefined}
      onHexHover={undefined}
      intentComposer={undefined}
      onInteractionReady={jest.fn()}
      controls={controls}
      physicalAttackIntent={undefined}
    />
  );
}

const keys = (hexes: Iterable<IHexCoordinate>) =>
  Array.from(hexes, ({ q, r }) => `${q},${r}`).sort();

it.each([
  ['a long map', { radius: 19, halfWidth: 11 }, 877, '1'],
  ['a wide map', { radius: 10, halfWidth: 20 }, 851, '5.5'],
  ['a hexagon of radius 12', { radius: 12 }, 469, '0'],
] as const)(
  'draws every hex of %s and no other',
  async (_name, size, count, heading) => {
    const { recipe } = changeSite({ recipe: FIRST_RECIPE }, undefined, {
      size,
    });
    const made = battlefieldOf(recipe, undefined);
    if (!made.ok) throw new Error('no map');
    const battle = await createSandboxBattle({
      version: 1,
      player: [ATLAS],
      opponent: [ATLAS],
      map: { kind: 'generated', recipe },
      seed: 5,
    });
    const session = battle.getSession();
    const grid = battle.getGrid();
    const fought = keys(grid.hexes.values().map((hex) => hex.coord));
    expect(fought).toHaveLength(count);

    const recorded = createRecoveredGridFromSession(session);
    expect(keys(recorded.hexes.values().map((hex) => hex.coord))).toEqual(
      fought,
    );
    expect(keys(mapPictureOf(made.battlefield).hexes)).toEqual(fought);

    const flat = render(
      <BattleMap session={session} grid={grid} in3d={false} />,
    );
    const drawn = screen
      .getAllByTestId(/^hex--?\d+--?\d+$/)
      .map(({ dataset }) => dataset.testid!.match(/^hex-(-?\d+)-(-?\d+)$/)!)
      .map(([, q, r]) => `${q},${r}`)
      .sort();
    expect(drawn).toEqual(fought);
    expect(screen.getByTestId('hex-map-container')).toHaveAttribute(
      'data-tactical-projection-frame-hex-count',
      String(count),
    );
    expect(screen.getByTestId('minimap-board')).toHaveAttribute(
      'data-hex-count',
      String(count),
    );
    // A long map opens level, the forces at left and right; a wide one too,
    // the own force below.
    expect(screen.getByTestId('map-projection-layer')).toHaveAttribute(
      'data-isometric-rotation-step',
      heading,
    );
    flat.unmount();

    render(<BattleMap session={session} grid={grid} in3d />);
    await screen.findByTestId('scene-stub');
    const { radius, hexTerrain } = scene.current!;
    const board = buildBoard3D(radius, hexTerrain);
    expect(keys(board.hexes.map((hex) => hex.coordinate))).toEqual(fought);
  },
  60_000,
);

it('gives the battle page the long board for its orders too', () => {
  const base = createDemoSession();
  const { long } = RECTANGLE_SIZES;
  const session = {
    ...base,
    config: {
      ...base.config,
      mapRadius: long.radius,
      mapHalfWidth: long.halfWidth,
    },
  };
  act(() => useGameplayStore.setState({ session }));
  render(
    <GameplayLayout
      session={session}
      selectedUnitId={null}
      onUnitSelect={jest.fn()}
      onAction={jest.fn()}
      isPlayerTurn
      interactiveSession={createInteractiveSessionStub(session)}
    />,
  );
  expect(screen.getByTestId('hex-map-container')).toHaveAttribute(
    'data-tactical-projection-frame-hex-count',
    '877',
  );
  act(() => useGameplayStore.setState({ session: null }));
});
