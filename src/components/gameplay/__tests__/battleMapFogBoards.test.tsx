/**
 * Under fog every board GameplayMapPanel feeds (the 2.5D SVG board, the 3D
 * board and the minimap) gets the same fog-safe tokens (2.7.2 F6): a token
 * with no fog status is withheld, and a last-known contact shows (and is
 * selected) at its ghost hex, never its live one.
 */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import React from 'react';

import type { BattleView3DSceneProps } from '@/components/gameplay/BattleView3D/BattleView3D.types';
import type { GameplayLayoutControls } from '@/components/gameplay/GameplayLayout.controls';
import type {
  IGameEvent,
  IGameSession,
  IUnitGameState,
  IUnitToken,
} from '@/types/gameplay';

import { GameplayMapPanel } from '@/components/gameplay/GameplayLayout.mapPanel';
import { generateHexesInRadius } from '@/components/gameplay/HexMapDisplay/renderHelpers';
import { createTabletopProjection } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import {
  minimapFrameSize,
  worldToMinimapPixel,
} from '@/components/gameplay/minimap/minimapGeometry';
import { buildTabletopMinimapBoard } from '@/components/gameplay/minimap/minimapTabletop';
import { useAnimationQueue } from '@/stores/useAnimationQueue';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  TokenUnitType,
} from '@/types/gameplay';

import { BattleSurface } from '../compactBattle/BattleSurface';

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

function mechToken(
  unitId: string,
  side: GameSide,
  overrides: Partial<IUnitToken> = {},
): IUnitToken {
  return {
    unitId,
    name: unitId,
    side,
    position: { q: 0, r: 0 },
    facing: Facing.North,
    isSelected: false,
    isValidTarget: false,
    isDestroyed: false,
    designation: unitId.toUpperCase(),
    unitType: TokenUnitType.Mech,
    ...overrides,
  } as IUnitToken;
}

function panelControls(view3dActive: boolean): GameplayLayoutControls {
  return {
    camera: { zoom: 1, pan: { x: 0, y: 0 } },
    view3d: {
      enabled: view3dActive,
      status: view3dActive ? 'active' : 'off',
      active: view3dActive,
      notice: null,
      toggle: jest.fn(),
      markContextLost: jest.fn(),
    },
    locatedUnitIds: new Set(),
    minimapVisible: true,
    helpOpen: false,
    handleTokenClick: jest.fn(),
    handleTokenDoubleClick: jest.fn(),
    handleHexClick: jest.fn(),
    handleMinimapCenterAt: jest.fn(),
    handleMinimapDragPan: jest.fn(),
    handleCloseHelp: jest.fn(),
  } as unknown as GameplayLayoutControls;
}

const battleStart = {
  id: 'battle-start',
  gameId: 'game',
  sequence: 0,
  timestamp: '2026-12-09T00:00:00.000Z',
  type: GameEventType.GameStarted,
  turn: 1,
  phase: GamePhase.Movement,
  payload: { firstSide: GameSide.Player },
} as IGameEvent;

function renderPanel(
  fogOfWar: boolean,
  tokens: readonly IUnitToken[],
  {
    viewerId,
    compactMelee = false,
    view3dActive = true,
    visibleEvents = [],
    selectedUnit = null,
  }: {
    readonly viewerId?: string;
    readonly compactMelee?: boolean;
    readonly view3dActive?: boolean;
    readonly visibleEvents?: readonly IGameEvent[];
    readonly selectedUnit?: IUnitGameState | null;
  } = {},
) {
  const session = {
    id: 'fog-3d',
    config: { mapRadius: 3, fogOfWar },
    units: [],
    events: visibleEvents,
    currentState: {
      phase: compactMelee ? GamePhase.PhysicalAttack : GamePhase.Movement,
      turn: 1,
      ...(viewerId && { fogView: { contacts: {} } }),
      units: {},
    },
  } as unknown as IGameSession;
  const controls = panelControls(view3dActive);
  const panel = (events: readonly IGameEvent[]) => (
    <BattleSurface.Provider
      value={
        compactMelee
          ? {
              activeId: 'own',
              inspect: jest.fn(),
              canFocus: () => false,
              focusUnit: jest.fn(),
              focusedId: null,
              movementActor: null,
              map: null,
              menu: null,
              hud: null,
              panel: null,
              commit: null,
              facing: null,
            }
          : null
      }
    >
      <GameplayMapPanel
        isNarrow={false}
        mapPanelWidth={100}
        viewerId={viewerId}
        session={session}
        tokens={tokens}
        visibleEvents={events}
        movementEvents={events}
        selectedUnit={selectedUnit}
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
        interactivePhase={undefined}
        hitChance={undefined}
      />
    </BattleSurface.Provider>
  );
  // Events arrive after the battle opens: a log it opens with plays nothing.
  const { rerender } = render(panel([battleStart]));
  rerender(panel([battleStart, ...visibleEvents]));
  return controls;
}

const GHOST_HEX = { q: 1, r: 0 };
const LIVE_HEX = { q: -2, r: 2 };
const own = mechToken('own', GameSide.Player, { fogStatus: 'visible' });
const ghost = mechToken('ghost', GameSide.Opponent, {
  position: LIVE_HEX,
  fogStatus: 'lastKnown',
  lastKnownPosition: GHOST_HEX,
});
const unmarked = mechToken('unmarked', GameSide.Opponent, {
  position: { q: 2, r: -1 },
});

beforeEach(() => {
  sceneProps.current = null;
});

it('keeps the acting unit and melee draft when tapping an empty board cell', async () => {
  const controls = renderPanel(true, [own], { compactMelee: true });
  await screen.findByTestId('scene-stub');
  sceneProps.current?.onHexClick?.({ q: 1, r: 0 });
  expect(controls.handleHexClick).not.toHaveBeenCalled();
});

describe('3D board under fog of war', () => {
  it('never gets a token with no fog status', async () => {
    renderPanel(true, [own, ghost, unmarked]);
    await screen.findByTestId('scene-stub');
    expect(sceneProps.current?.tokens.map((token) => token.unitId)).toEqual([
      'own',
      'ghost',
    ]);
  });

  it('gets every token when fog is off', async () => {
    renderPanel(false, [own, unmarked]);
    await screen.findByTestId('scene-stub');
    expect(sceneProps.current?.tokens.map((token) => token.unitId)).toEqual([
      'own',
      'unmarked',
    ]);
  });
});

describe('minimap under fog of war', () => {
  function dotAt(hex: { readonly q: number; readonly r: number }) {
    const hexes = generateHexesInRadius(3);
    const projection = createTabletopProjection(hexes, new Map(), 0);
    const { bounds } = buildTabletopMinimapBoard(projection, hexes);
    const point = worldToMinimapPixel(
      projection.screen(hex),
      bounds,
      minimapFrameSize(bounds),
    );
    return { cx: String(point.x), cy: String(point.y) };
  }

  it('shows a last-known contact at its ghost hex and withholds an unmarked one', () => {
    renderPanel(true, [own, ghost, unmarked], { view3dActive: false });
    const dot = screen.getByTestId('minimap-dot-ghost');
    expect({
      cx: dot.getAttribute('cx'),
      cy: dot.getAttribute('cy'),
    }).toEqual(dotAt(GHOST_HEX));
    expect(dotAt(GHOST_HEX)).not.toEqual(dotAt(LIVE_HEX));
    expect(screen.queryByTestId('minimap-dot-unmarked')).toBeNull();
    expect(screen.getByTestId('minimap-dot-own')).toBeInTheDocument();
  });
});

describe('2.5D board under fog of war', () => {
  const damage = {
    id: 'hit-unmarked',
    gameId: 'game',
    sequence: 1,
    timestamp: '2026-12-09T00:00:00.000Z',
    type: GameEventType.DamageApplied,
    turn: 1,
    phase: GamePhase.WeaponAttack,
    payload: {
      unitId: 'unmarked',
      location: 'center_torso',
      damage: 7,
      armorRemaining: 4,
      structureRemaining: 10,
      locationDestroyed: false,
    },
  } as unknown as IGameEvent;

  beforeEach(() => {
    jest.useFakeTimers();
    act(() => {
      useAnimationQueue.getState().reset();
    });
  });

  afterEach(() => {
    act(() => {
      useAnimationQueue.getState().reset();
    });
    jest.useRealTimers();
  });

  function settle() {
    act(() => {
      jest.advanceTimersByTime(0);
    });
  }

  it('withholds a token with no fog status, with no floater', () => {
    renderPanel(true, [own, unmarked], {
      view3dActive: false,
      visibleEvents: [damage],
    });
    settle();
    expect(screen.getByTestId('unit-token-own')).toBeInTheDocument();
    expect(screen.queryByTestId('unit-token-unmarked')).toBeNull();
    expect(screen.queryByTestId('damage-floater-entry')).toBeNull();
  });

  it('still shows everything when fog is off (replay, spectator)', () => {
    renderPanel(false, [own, unmarked], {
      view3dActive: false,
      visibleEvents: [damage],
    });
    settle();
    expect(screen.getByTestId('unit-token-unmarked')).toBeInTheDocument();
    expect(screen.getByTestId('damage-floater-entry')).toBeInTheDocument();
  });

  it('highlights a selected last-known contact at its ghost hex, not its live one', () => {
    const live = { position: LIVE_HEX } as IUnitGameState;
    renderPanel(true, [own, { ...ghost, isSelected: true }], {
      view3dActive: false,
      selectedUnit: live,
    });
    settle();
    const intent = (hex: { readonly q: number; readonly r: number }) =>
      screen
        .getByTestId(`hex-${hex.q}-${hex.r}`)
        .getAttribute('data-tactical-projection-intent');
    expect(intent(GHOST_HEX)).toBe('selected');
    expect(intent(LIVE_HEX)).not.toBe('selected');
  });
});

it('keeps each teammate’s answers separate on a shared browser', () => {
  localStorage.clear();
  const visibleEvents = [
    {
      ...battleStart,
      type: GameEventType.UnitRevealed,
      payload: { unitId: 'ghost', detail: 'contact' },
    } as IGameEvent,
  ];
  const open = (viewerId: string) =>
    renderPanel(true, [own], { viewerId, visibleEvents, view3dActive: false });
  open('alice');
  fireEvent.click(screen.getByTestId('reveal-notice').querySelector('button')!);
  cleanup();
  open('bob');
  expect(screen.queryByTestId('reveal-notice')).not.toBeNull();
  cleanup();
  open('alice');
  expect(screen.queryByTestId('reveal-notice')).toBeNull();
});
