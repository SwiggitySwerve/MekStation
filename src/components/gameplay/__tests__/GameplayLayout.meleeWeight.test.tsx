/** The melee preview counts the attacker's own weight. */
import '@testing-library/jest-dom';
import { act, render, screen } from '@testing-library/react';

import { usePhysicalAttackPlanStore } from '@/stores/useGameplayStore.physicalAttackPlan';
import { GamePhase } from '@/types/gameplay';

import {
  GameplayLayout,
  createDemoSession,
  createInteractiveSessionStub,
} from './addInteractiveCombatCoreUI.smoke.test-helpers';

it.each([
  [100, 20],
  [35, 7],
])('previews the kick of a %i-ton unit at %i damage', (tons, damage) => {
  const base = createDemoSession();
  const { units } = base.currentState;
  const foe = Object.values(units).find(
    ({ side }) => side !== units['unit-player-1'].side,
  )!;
  const session = {
    ...base,
    currentState: {
      ...base.currentState,
      phase: GamePhase.PhysicalAttack,
      units: {
        'unit-player-1': {
          ...units['unit-player-1'],
          position: { q: 0, r: 0 },
        },
        [foe.id]: { ...foe, position: { q: 0, r: -1 } },
      },
    },
  };
  act(() => {
    const plan = usePhysicalAttackPlanStore.getState();
    plan.setPhysicalAttackTarget(foe.id);
    plan.setPhysicalAttackType('kick');
  });
  render(
    <GameplayLayout
      session={session}
      selectedUnitId="unit-player-1"
      onUnitSelect={jest.fn()}
      onAction={jest.fn()}
      isPlayerTurn={true}
      interactiveSession={{
        ...createInteractiveSessionStub(session),
        getUnitTonnage: () => tons,
      }}
    />,
  );
  expect(screen.getByText('Physical Preview').parentElement).toHaveTextContent(
    `Damage ${damage}`,
  );
});
