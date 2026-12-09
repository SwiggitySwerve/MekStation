/**
 * Under fog the 3D board and the minimap get the same fog-safe tokens as
 * the SVG board (2.7.2 F6): GameplayMapPanel withholds a token with no fog
 * status, and a last-known contact shows at its ghost hex, never its live
 * one.
 */
import { render, screen } from '@testing-library/react';
import React from 'react';

import type { BattleView3DSceneProps } from '@/components/gameplay/BattleView3D/BattleView3D.types';
import type { GameplayLayoutControls } from '@/components/gameplay/GameplayLayout.controls';
import type { IGameSession, IUnitToken } from '@/types/gameplay';

import { GameplayMapPanel } from '@/components/gameplay/GameplayLayout.mapPanel';
import { buildMinimapDots } from '@/components/gameplay/minimap/MinimapDots';
import { worldBoundsForRadius } from '@/components/gameplay/minimap/minimapGeometry';
import { TacticalCommandShell } from '@/components/gameplay/TacticalCommandShell';
import { Facing, GamePhase, GameSide, TokenUnitType } from '@/types/gameplay';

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

function renderPanel(
  fogOfWar: boolean,
  tokens: readonly IUnitToken[],
  view3dActive = true,
) {
  const session = {
    id: 'fog-3d',
    config: { mapRadius: 3, fogOfWar },
    events: [],
    currentState: { phase: GamePhase.Movement, turn: 1, units: {} },
  } as unknown as IGameSession;
  render(
    <TacticalCommandShell viewerPlayerId="p1" shellMode="combat">
      <GameplayMapPanel
        isNarrow={false}
        mapPanelWidth={100}
        session={session}
        tokens={tokens}
        visibleEvents={[]}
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
        playerSide={GameSide.Player}
        highlightPath={[]}
        hoverMpCost={undefined}
        hoverUnreachable={false}
        mpLegend={undefined}
        onMovementModeSelect={undefined}
        onHexHover={undefined}
        intentComposer={undefined}
        onInteractionReady={jest.fn()}
        controls={panelControls(view3dActive)}
        physicalAttackIntent={undefined}
        interactivePhase={undefined}
        hitChance={undefined}
      />
    </TacticalCommandShell>,
  );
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
    const [dot] = buildMinimapDots(
      [mechToken('probe', GameSide.Opponent, { position: hex })],
      worldBoundsForRadius(3),
    );
    return { cx: String(dot.cx), cy: String(dot.cy) };
  }

  it('shows a last-known contact at its ghost hex and withholds an unmarked one', () => {
    renderPanel(true, [own, ghost, unmarked], false);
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
