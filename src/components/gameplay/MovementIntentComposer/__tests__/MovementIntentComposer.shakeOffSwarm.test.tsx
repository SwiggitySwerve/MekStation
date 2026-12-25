/** The movement bar offers a swarmed vehicle's driver the shake-off order. */
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { GameEventType, GamePhase } from '@/types/gameplay';

import { MovementIntentComposer } from '../MovementIntentComposer';

it('gives the order from the movement bar', () => {
  const battle = catalogBattle(
    'battlearmor/Elemental Battle Armor [Laser](Sqd5)',
    0,
    'vehicles/Manticore Heavy Tank',
  );
  const { session } = battle;
  // The tank, first to act, holds its fire.
  session.applyVolley('target', []);
  session.applyPhysicalAttack('attacker', 'target', 'swarm');
  battle.load([6, 3, 6, 3]);
  for (let step = 0; step < 10; step += 1) {
    session.advancePhase();
    if (session.getSession().currentState.phase === GamePhase.Movement) break;
  }
  const live = session.getSession();
  const unit = live.currentState.units.target;
  useGameplayStore.setState((state) => ({
    interactiveSession: session,
    session: live,
    ui: { ...state.ui, selectedUnitId: 'target' },
  }));
  const capability = session.getMovementCapability('target');

  render(
    <MovementIntentComposer
      context={{
        active: true,
        capability,
        unit,
        commandContext: {
          activeUnitId: 'target',
          selectedUnitId: 'target',
          targetUnitId: null,
          hoveredHex: null,
          phase: GamePhase.Movement,
          canAct: true,
          movementCapability: capability,
        },
        startHex: unit.position,
        startFacing: unit.facing,
        movementHeatProfile: undefined,
        session: live,
      }}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Shake Off Swarm' }));

  expect(
    session
      .getSession()
      .events.findLast(({ type }) => type === GameEventType.MovementDeclared)
      ?.payload,
  ).toMatchObject({ unitId: 'target', shakeOffSwarm: true });
});
