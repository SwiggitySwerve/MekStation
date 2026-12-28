/**
 * The dock instruction reads the phase queue's pending count.
 *
 * Once the phase queue waits on no unit, the dock tells the player to end
 * the phase instead of asking them to select a unit that has nothing left to
 * do. The count comes from the queue projection's `unresolvedUnits`, the
 * same list behind the rail's Pending tokens and the End Phase gate.
 */
import '@testing-library/jest-dom';
import { screen } from '@testing-library/react';

import { createDemoSession } from '@/__fixtures__/gameplay';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { GamePhase, LockState, type IGameSession } from '@/types/gameplay';

import { renderLayout as renderSmokeLayout } from './addInteractiveCombatCoreUI.smoke.test-helpers';

function sessionIn(phase: GamePhase, lockState: LockState): IGameSession {
  const base = createDemoSession();
  const units = Object.fromEntries(
    Object.entries(base.currentState.units).map(([id, unit]) => [
      id,
      { ...unit, lockState },
    ]),
  );
  return { ...base, currentState: { ...base.currentState, phase, units } };
}

function renderLayout(session: IGameSession): void {
  // The queue projection reads the store's session, as on the game page.
  useGameplayStore.setState({ session });
  renderSmokeLayout({ session });
}

function instruction(): HTMLElement {
  return screen.getByTestId('tactical-action-dock-instruction');
}

afterEach(() => {
  useGameplayStore.getState().reset();
});

describe('dock instruction with the phase queue', () => {
  it('tells the player to end Movement once every unit has moved', () => {
    renderLayout(sessionIn(GamePhase.Movement, LockState.Locked));

    expect(instruction()).toHaveTextContent(
      'All units have moved. End the phase to continue.',
    );
  });

  it('tells the player to end Weapon Attack once every unit has acted', () => {
    renderLayout(sessionIn(GamePhase.WeaponAttack, LockState.Locked));

    expect(instruction()).toHaveTextContent(
      'All units have acted. End the phase to continue.',
    );
  });

  it('keeps asking for a unit while the queue still waits on one', () => {
    renderLayout(sessionIn(GamePhase.Movement, LockState.Pending));

    expect(instruction()).toHaveTextContent('Select a unit to move.');
  });
});

describe('locked orders toggle', () => {
  it('shows a lock and the count, and names the orders for tooltip and reader', () => {
    renderLayout(sessionIn(GamePhase.Movement, LockState.Pending));

    const toggle = screen.getByTestId('tactical-action-dock-locked-toggle');
    expect(toggle).toHaveTextContent(/^\d+$/);
    expect(toggle.querySelector('[data-icon-name="lock"]')).not.toBeNull();
    const name = new RegExp(`^Show ${toggle.textContent} Locked Orders?$`);
    expect(toggle).toHaveAccessibleName(name);
    expect(toggle.title).toMatch(name);
  });
});
