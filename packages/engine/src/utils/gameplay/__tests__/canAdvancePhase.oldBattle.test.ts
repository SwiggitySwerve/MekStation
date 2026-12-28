/** A battle saved before units took turns ends its phase by the same queue. */
import { GamePhase, GameStatus, LockState } from '@/types/gameplay';

import { canAdvancePhase, createGameSession } from '../gameSession';
import { makeConfig, makeUnits } from './gameSessionMovementUnits.test-helpers';

function oldBattle(phase: GamePhase, waiting: object) {
  const session = createGameSession(makeConfig(), makeUnits());
  const units = Object.fromEntries(
    Object.entries(session.currentState.units).map(([id, unit]) => [
      id,
      { ...unit, lockState: LockState.Locked },
    ]),
  );
  units['player-1'] = {
    ...units['player-1']!,
    lockState: LockState.Pending,
    ...waiting,
  };
  return {
    ...session,
    currentState: {
      ...session.currentState,
      sequencedTurns: undefined,
      status: GameStatus.Active,
      phase,
      units,
    },
  };
}

it.each([GamePhase.WeaponAttack, GamePhase.PhysicalAttack])(
  'does not wait in %s for a unit that clears a jam',
  (phase) => {
    expect(canAdvancePhase(oldBattle(phase, { clearingJams: true }))).toBe(
      true,
    );
    expect(canAdvancePhase(oldBattle(phase, {}))).toBe(false);
  },
);

it('waits for that unit in the movement phase', () => {
  expect(
    canAdvancePhase(oldBattle(GamePhase.Movement, { clearingJams: true })),
  ).toBe(false);
});
