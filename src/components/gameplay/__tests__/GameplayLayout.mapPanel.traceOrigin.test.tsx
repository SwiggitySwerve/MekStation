/**
 * Under fog, an enemy that ends its move in view but began it out of view
 * draws no route on the 2D board or in Orbit: a delivered move only proves
 * the unit is visible after it. A move the viewer saw start keeps its route.
 */
import { act, render, screen } from '@testing-library/react';
import React from 'react';

import type { BattleView3DSceneProps } from '@/components/gameplay/BattleView3D/BattleView3D.types';
import type { GameplayLayoutControls } from '@/components/gameplay/GameplayLayout.controls';
import type { IGameEvent, IGameSession, IUnitToken } from '@/types/gameplay';

import { GameplayMapPanel } from '@/components/gameplay/GameplayLayout.mapPanel';
import { skyOf } from '@/components/gameplay/terrain/climateSky';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
  TokenUnitType,
} from '@/types/gameplay';
import { createMovementDeclaredEvent } from '@/utils/gameplay/gameEvents';

const sceneProps: { current: BattleView3DSceneProps | null } = {
  current: null,
};

// The real scene needs WebGL; this stand-in records what it is given.
jest.mock('@/components/gameplay/BattleView3D/BattleView3D.scene', () => ({
  __esModule: true,
  default: function SceneStub(props: BattleView3DSceneProps) {
    sceneProps.current = props;
    return <div data-testid="scene-stub" />;
  },
}));

const clicks = { handleTokenClick: jest.fn(), handleHexClick: jest.fn() };

const from = { q: -2, r: 2 },
  to = { q: 1, r: 0 };

function enemy(fogStatus: IUnitToken['fogStatus'], at = to): IUnitToken {
  return {
    unitId: 'enemy',
    name: 'enemy',
    side: GameSide.Opponent,
    position: at,
    facing: Facing.North,
    isSelected: false,
    isValidTarget: false,
    isDestroyed: false,
    designation: 'ENEMY',
    unitType: TokenUnitType.Mech,
    fogStatus,
  } as IUnitToken;
}

const declared = createMovementDeclaredEvent(
  'game',
  1,
  1,
  'enemy',
  from,
  to,
  Facing.North,
  MovementType.Walk,
  3,
  3,
  [from, { q: -1, r: 1 }, { q: 0, r: 0 }, to],
);

function panel(
  view3dActive: boolean,
  tokens: readonly IUnitToken[],
  events: readonly IGameEvent[],
  overrides: Partial<React.ComponentProps<typeof GameplayMapPanel>> = {},
) {
  const session = {
    id: 'trace-origin',
    config: { mapRadius: 3, fogOfWar: true },
    events,
    currentState: {
      phase: GamePhase.Movement,
      turn: 1,
      sequencedTurns: true,
      units: {},
    },
  } as unknown as IGameSession;
  const controls = {
    ...clicks,
    // Neither clicked unit is one of the player's waiting to act.
    picksActor: () => false,
    camera: { zoom: 1, pan: { x: 0, y: 0 } },
    view3d: {
      enabled: view3dActive,
      status: view3dActive ? 'active' : 'off',
      active: view3dActive,
      notice: null,
      toggle: jest.fn(),
      markContextLost: jest.fn(),
    },
    minimapVisible: false,
    helpOpen: false,
    handleTokenDoubleClick: jest.fn(),
    handleMinimapCenterAt: jest.fn(),
    handleMinimapDragPan: jest.fn(),
    handleCloseHelp: jest.fn(),
  } as unknown as GameplayLayoutControls;
  return (
    <GameplayMapPanel
      session={session}
      tokens={tokens}
      visibleEvents={events}
      movementEvents={events}
      selectedUnit={null}
      hexTerrain={[]}
      tacticalProjectionFrame={
        { lookup: new Map() } as unknown as React.ComponentProps<
          typeof GameplayMapPanel
        >['tacticalProjectionFrame']
      }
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
      {...overrides}
    />
  );
}

beforeEach(() => {
  sceneProps.current = null;
});

it('hands the 3D scene the sky of the recorded light', async () => {
  const opening = {
    type: GameEventType.GameCreated,
    payload: { config: { environmentalConditions: { light: 'dusk' } } },
  } as unknown as IGameEvent;
  render(panel(true, [], [opening]));
  await screen.findByTestId('scene-stub');
  expect(sceneProps.current?.sky).toBe(skyOf('temperate', { light: 'dusk' }));
});

describe.each([
  ['hidden', 'hidden' as const, 0],
  ['last-known', 'lastKnown' as const, 0],
  ['visible', 'visible' as const, 1],
])('an enemy %s before its move', (_label, before, routes) => {
  it(`draws ${routes} route(s) on the 2D board`, () => {
    const { rerender } = render(panel(false, [enemy(before, from)], []));
    rerender(panel(false, [enemy('visible')], [declared]));
    expect(screen.queryAllByTestId('movement-arrow')).toHaveLength(routes);
  });

  it(`hands Orbit ${routes} route(s)`, async () => {
    const { rerender } = render(panel(true, [enemy(before, from)], []));
    await screen.findByTestId('scene-stub');
    const backwards = {
      ...declared,
      payload: { ...declared.payload, backward: true },
    } as IGameEvent;
    rerender(panel(true, [enemy('visible')], [backwards]));
    expect(sceneProps.current?.traces ?? []).toHaveLength(routes);
    // Each of its three steps says that it was walked backwards.
    const { container } = render(<svg>{sceneProps.current?.marks}</svg>);
    expect(container.querySelectorAll('[data-backward-mark]')).toHaveLength(
      3 * routes,
    );
  });
});

it.each([
  ['an enemy', 'orders the move there', true, 1, GameSide.Opponent],
  ['an enemy', 'inspects it', false, 0, GameSide.Opponent],
  ['a friend', 'orders the move there', true, 1, GameSide.Player],
  ['a friend', 'inspects it', false, 0, GameSide.Player],
])(
  'a click on %s whose hex is reachable (%s: %s)',
  async (_whose, _label, reachable, orders, side) => {
    render(
      panel(true, [{ ...enemy('visible'), side }], [], {
        movementRange: [
          { hex: to, mpCost: 2, reachable, movementType: MovementType.Jump },
        ],
        intentComposer: {
          composerActive: true,
          composedLegs: [],
          lastWaypointHex: null,
          onPopLastWaypoint: jest.fn(),
          onFacingSelect: jest.fn(),
        },
      }),
    );
    await screen.findByTestId('scene-stub');
    act(() => sceneProps.current?.onTokenClick?.('enemy'));
    expect(clicks.handleHexClick).toHaveBeenCalledTimes(orders);
    expect(clicks.handleTokenClick).toHaveBeenCalledTimes(1 - orders);
  },
);
