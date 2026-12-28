import { fireEvent, render, screen, within } from '@testing-library/react';

import { Facing, GamePhase } from '@/types/gameplay';

import {
  BATTLE_KINDS,
  GameplayLayout,
  createDemoSession,
  createInteractiveSessionStub,
} from './addInteractiveCombatCoreUI.smoke.test-helpers';

it.each(BATTLE_KINDS)(
  'offers a turn at the current hex of %s without committing a move, then follows the last waypoint',
  (_name, kind) => {
    const base = createDemoSession();
    const session = kind({
      ...base,
      currentState: { ...base.currentState, phase: GamePhase.Movement },
    });
    const onAction = jest.fn();
    const onFacingSelect = jest.fn();
    const props = {
      session,
      selectedUnitId: 'unit-player-1',
      onUnitSelect: jest.fn(),
      onAction,
      isPlayerTurn: true,
      interactiveSession: createInteractiveSessionStub(session),
    };
    const intent = {
      composerActive: true,
      composedLegs: [],
      lastWaypointHex: null,
      finalFacing: Facing.North,
      onPopLastWaypoint: jest.fn(),
      onFacingSelect,
    };
    const { rerender } = render(
      <GameplayLayout {...props} intentComposer={intent} />,
    );
    const { position: origin, facing: ownFacing } =
      session.currentState.units['unit-player-1'];
    const toggle = screen.getByRole('button', { name: /Turn in place/ });
    // The pad is open until the player folds it.
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('facing-picker-overlay')).toHaveAttribute(
      'data-anchor-hex',
      origin.q + ',' + origin.r,
    );
    expect(toggle).toHaveAccessibleName('Turn in place N');
    fireEvent.click(screen.getByRole('button', { name: 'Turn right' }));
    expect(onFacingSelect).toHaveBeenCalledWith(Facing.Northeast);
    expect(onAction).not.toHaveBeenCalled();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('direction-pad')).toBeNull();
    fireEvent.click(toggle);
    expect(screen.getByTestId('direction-pad')).toBeInTheDocument();
    // The unit itself shows a drafted turn. A route's facing belongs to its end.
    const model = () =>
      within(screen.getByTestId('unit-token-unit-player-1')).getByTestId(
        'tabletop-mech',
      );
    rerender(
      <GameplayLayout
        {...props}
        intentComposer={{ ...intent, finalFacing: Facing.South }}
      />,
    );
    expect(model()).toHaveAttribute('data-heading-steps', String(Facing.South));
    rerender(
      <GameplayLayout
        {...props}
        intentComposer={{
          ...intent,
          lastWaypointHex: { q: 2, r: 0 },
          finalFacing: Facing.Southwest,
        }}
      />,
    );
    expect(model()).toHaveAttribute('data-heading-steps', String(ownFacing));
    expect(screen.queryByRole('button', { name: /Turn in place/ })).toBeNull();
    expect(screen.getByTestId('facing-picker-overlay')).toHaveAttribute(
      'data-anchor-hex',
      '2,0',
    );
    expect(
      screen.getByRole('button', { name: 'Final facing SW' }),
    ).toBeInTheDocument();
  },
);
