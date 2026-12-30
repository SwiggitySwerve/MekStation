/** The movement bar loads and unloads the infantry of a vehicle. */
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import React from 'react';

import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { IGameSession } from '@/types/gameplay';

import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { GamePhase } from '@/types/gameplay';

import { BattleSurface } from '../../compactBattle/BattleSurface';
import { MovementIntentComposer } from '../MovementIntentComposer';

const state = (session: InteractiveSession) =>
  session.getSession().currentState;

function toMovement(session: InteractiveSession): void {
  do session.advancePhase();
  while (state(session).phase !== GamePhase.Movement);
}

/** Shows the movement bar of the APC. */
function showBar(
  session: InteractiveSession,
  live: IGameSession = session.getSession(),
  board: React.ContextType<typeof BattleSurface> = null,
  commandedBy?: (unitId: string) => string | undefined,
): void {
  cleanup();
  const unit = live.currentState.units.attacker;
  useGameplayStore.getState().resetComposition();
  useGameplayStore.setState((store) => ({
    interactiveSession: session,
    session: live,
    ui: { ...store.ui, selectedUnitId: 'attacker' },
  }));
  const capability = session.getMovementCapability('attacker');
  render(
    <BattleSurface.Provider value={board}>
      <MovementIntentComposer
        context={{
          active: true,
          capability,
          capabilityOf: (id) => session.getMovementCapability(id),
          commandedBy,
          unit,
          commandContext: {
            activeUnitId: 'attacker',
            selectedUnitId: 'attacker',
            targetUnitId: null,
            hoveredHex: null,
            phase: GamePhase.Movement,
            canAct: true,
            movementCapability: capability,
          },
          movementHeatProfile: undefined,
          session: live,
        }}
      />
    </BattleSurface.Provider>,
  );
}

/** An APC that stands with a platoon in its hex. */
function besideItsPlatoon(): InteractiveSession {
  const { session } = catalogBattle(
    'vehicles/Heavy Tracked APC',
    10,
    undefined,
    [],
    { friend: 'infantry/clan-foot-point-rifle' },
  );
  toMovement(session);
  const { position, facing } = state(session).units.friend;
  session.applyMovement('attacker', position, facing, 'walk' as never);
  toMovement(session);
  expect(state(session).units.attacker.position).toEqual(position);
  return session;
}

it('loads the platoon in its hex, then lets it off', () => {
  const session = besideItsPlatoon();
  showBar(session);
  expect(screen.queryByRole('button', { name: /Unload/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Load friend (1 MP)' }));
  expect(state(session).passengers?.friend?.carrierId).toBe('attacker');

  toMovement(session);
  showBar(session);
  expect(screen.getByText('Aboard: friend.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^Load/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Unload friend' }));
  expect(state(session).passengers).toBeUndefined();
  expect(state(session).units.friend.position).toEqual(
    state(session).units.attacker.position,
  );
});

it.each([
  [{ hexesMovedThisTurn: 1 }, 'That unit has moved this round.'],
  [{ cameOffHost: true }, 'That unit got off this round.'],
] as const)(
  'explains why a platoon cannot board after %j',
  (change, reason) => {
    const session = besideItsPlatoon();
    const live = session.getSession();
    const { units } = live.currentState;
    const name = 'Hold this turn';
    showBar(session, {
      ...live,
      units: live.units.map((unit) =>
        unit.id === 'friend' ? { ...unit, name } : unit,
      ),
      currentState: {
        ...live.currentState,
        units: { ...units, friend: { ...units.friend, ...change } },
      },
    });
    expect(screen.getByText(`${name}: ${reason}`)).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Load/ })).toBeNull();
  },
);

it('keeps the order in view on the board while the order sheet is closed', () => {
  const session = besideItsPlatoon();
  const systems = document.body.appendChild(document.createElement('div'));
  showBar(session, undefined, { systems, posture: null } as never);
  const load = within(systems).getByRole('button', { name: /^Load friend/ });
  fireEvent.click(load);
  expect(state(session).passengers?.friend?.carrierId).toBe('attacker');
  systems.remove();
});

it("does not offer to load a teammate's platoon, but lets it off", () => {
  const session = besideItsPlatoon();
  const commandedBy = (id: string) => (id === 'friend' ? 'Kim' : undefined);
  showBar(session, undefined, null, commandedBy);
  expect(screen.queryByRole('button', { name: /^Load/ })).toBeNull();

  showBar(session);
  fireEvent.click(screen.getByRole('button', { name: /^Load friend/ }));
  toMovement(session);
  showBar(session, undefined, null, commandedBy);
  expect(screen.getByRole('button', { name: 'Unload friend' })).toBeEnabled();
});
