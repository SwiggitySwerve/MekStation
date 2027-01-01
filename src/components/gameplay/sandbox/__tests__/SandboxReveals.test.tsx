/**
 * A game master's reveal that is answered in the sandbox battle, which is never
 * saved, is not written to the device; in any other battle it is.
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { GameplayLayoutControls } from '@/components/gameplay/GameplayLayout.controls';
import type { IGameSession, IUnitToken } from '@/types/gameplay';

import { GameplayMapPanel } from '@/components/gameplay/GameplayLayout.mapPanel';
import { GamePhase, GameSide } from '@/types/gameplay';
import { createUnitRevealedEvent } from '@/utils/gameplay/gameEvents/unitRevealed';

const clicks = { handleTokenClick: jest.fn(), handleHexClick: jest.fn() };

afterEach(() => localStorage.clear());

function panel(id: string): React.ReactElement {
  const events = [
    {
      ...createUnitRevealedEvent(id, 1, 1, GamePhase.Movement, {
        unitId: 'enemy',
        detail: 'identified',
      }),
      id: 'shown',
    },
  ];
  const tokens: readonly IUnitToken[] = [];
  const overrides = {};
  const session = {
    id,
    config: { mapRadius: 3, fogOfWar: true },
    events,
    currentState: {
      phase: GamePhase.Movement,
      turn: 1,
      units: {},
      fogView: { contacts: {} },
    },
  } as unknown as IGameSession;
  const controls = {
    ...clicks,
    // Neither clicked unit is one of the player's waiting to act.
    picksActor: () => false,
    locatedUnitIds: new Set<string>(),
    camera: { zoom: 1, pan: { x: 0, y: 0 } },
    view3d: {
      enabled: false,
      status: false ? 'active' : 'off',
      active: false,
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

it.each([
  ['sandbox', 0],
  ['other', 1],
])('writes the answer to a reveal in %s %s time(s)', (id, written) => {
  render(panel(id));
  fireEvent.click(screen.getByRole('button', { name: 'Close reveal' }));
  expect(screen.queryByTestId('reveal-notice')).toBeNull();
  expect(
    Object.keys(localStorage).filter((key) => key.includes('reveals-answered')),
  ).toHaveLength(written);
});
