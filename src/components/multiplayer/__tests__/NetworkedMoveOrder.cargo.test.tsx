/** Loading in a hosted battle, sent with the move that is drafted. */
import { render, screen } from '@testing-library/react';
import React from 'react';

import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import { toServerIntent } from '@/lib/multiplayer/gameIntentMap';
import { GamePhase, MovementType } from '@/types/gameplay';

import type { IActionControlContext } from '../NetworkedGameSurface.actionContext';

import { type IMoveDraftControl, MoveOrder } from '../NetworkedMoveOrder';

it('offers to load once the drive is priced, and drives backwards as drafted', () => {
  const { session: battle } = catalogBattle(
    'vehicles/Heavy Tracked APC',
    10,
    undefined,
    [],
    { friend: 'infantry/clan-foot-point-rifle' },
  );
  while (battle.getSession().currentState.phase !== GamePhase.Movement)
    battle.advancePhase();
  const session = battle.getSession();
  const { friend } = session.currentState.units;
  const onSendIntent = jest.fn();
  const context = {
    session,
    authorPeerId: 'peer',
    onSendIntent,
    selectedHex: friend.position,
    enabled: true,
  } as unknown as IActionControlContext;
  const draft = {
    movementType: MovementType.Walk,
    backward: true,
    facing: 0,
    capability: battle.getMovementCapability('attacker') ?? undefined,
    capabilities: new Map(
      ['attacker', 'friend'].map((id) => [
        id,
        battle.getMovementCapability(id)!,
      ]),
    ),
  } as unknown as IMoveDraftControl;
  const load = () => screen.getByRole('button', { name: /^Load friend/ });

  const { rerender } = render(
    <MoveOrder id="attacker" context={context} draft={draft} />,
  );
  expect(load()).toBeDisabled();

  rerender(
    <MoveOrder
      id="attacker"
      context={context}
      draft={{ ...draft, mpCost: 1 }}
    />,
  );
  expect(load()).toBeEnabled();
  load().click();
  expect(toServerIntent(onSendIntent.mock.calls[0][0])).toMatchObject({
    to: friend.position,
    backward: true,
    cargo: { kind: 'load', unitIds: ['friend'] },
  });

  // A teammate's platoon gets no order from this player.
  rerender(
    <MoveOrder
      id="attacker"
      context={{ ...context, commandedBy: () => 'Kim' }}
      draft={{ ...draft, mpCost: 1 }}
    />,
  );
  expect(screen.queryByRole('button', { name: /^Load/ })).toBeNull();
});
