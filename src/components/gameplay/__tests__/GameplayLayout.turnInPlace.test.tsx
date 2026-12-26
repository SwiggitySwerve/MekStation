import { fireEvent, render, screen, within } from '@testing-library/react';

import { Facing, GamePhase } from '@/types/gameplay';

import {
  GameplayLayout,
  createDemoSession,
  createInteractiveSessionStub,
} from './addInteractiveCombatCoreUI.smoke.test-helpers';

it('offers a turn at the current hex without committing a move, then follows the last waypoint', () => {
  const base = createDemoSession();
  const session = {
    ...base,
    currentState: { ...base.currentState, phase: GamePhase.Movement },
  };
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
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByTestId('facing-picker')).toBeNull();
  fireEvent.click(toggle);
  expect(screen.getByTestId('facing-picker-overlay')).toHaveAttribute(
    'data-anchor-hex',
    origin.q + ',' + origin.r,
  );
  expect(screen.getByTestId('facing-' + Facing.North)).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  fireEvent.click(screen.getByTestId('facing-' + Facing.Northeast));
  expect(onFacingSelect).toHaveBeenCalledWith(Facing.Northeast);
  expect(onAction).not.toHaveBeenCalled();
  fireEvent.click(toggle);
  expect(screen.queryByTestId('facing-picker')).toBeNull();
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
  expect(screen.getByTestId('facing-' + Facing.Southwest)).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});
