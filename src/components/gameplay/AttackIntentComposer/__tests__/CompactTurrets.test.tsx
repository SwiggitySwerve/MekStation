/** A tank with two turrets shows one dial at a time and turns the shown one. */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';

import type { IAttackComposerContext } from '@/lib/battle-session/planning/attackComposerContext';

import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import { createRecoveredGridFromSession } from '@/engine/InteractiveSession.recovery';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { deriveSupplementalDisplayData } from '@/stores/useGameplayStore.session';
import { Facing, type IUnitGameState } from '@/types/gameplay';

import { AttackIntentComposer } from '../AttackIntentComposer';

function show(file: string, change: Partial<IUnitGameState> = {}): void {
  const battle = catalogBattle(file, 3);
  const session = battle.session.getSession();
  const context = {
    active: true,
    unit: { ...session.currentState.units.attacker, ...change },
    attackerId: 'attacker',
    weapons: deriveSupplementalDisplayData(battle.session).unitWeapons.attacker,
    session,
    grid: createRecoveredGridFromSession(session),
    gunnery: 4,
    heatDissipation: 10,
    movementHeat: 0,
  } as IAttackComposerContext;
  render(<AttackIntentComposer context={context} compact />);
}

const dials = () =>
  screen
    .getAllByRole('radiogroup', { name: /turret/i })
    .map((dial) => dial.getAttribute('aria-label'));

describe('the turret control', () => {
  beforeEach(() => {
    useGameplayStore.getState().reset();
    useGameplayStore.getState().clearAttackIntent();
  });

  it('switches between the dials of two turrets and keeps both turns', () => {
    show('vehicles/Vedette Medium Tank V-G7X');
    expect(dials()).toEqual(['Rear Turret']);
    fireEvent.click(screen.getByTestId('turret-option-rear'));

    fireEvent.click(screen.getByRole('button', { name: 'Front Turret' }));
    expect(dials()).toEqual(['Front Turret']);
    fireEvent.click(screen.getByTestId('front-turret-option-right-front'));

    expect(useGameplayStore.getState().attackIntent).toMatchObject({
      composedTwist: Facing.South,
      composedFrontTurret: Facing.Northeast,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Rear Turret' }));
    expect(screen.getByTestId('turret-option-rear')).toBeInTheDocument();
  });

  it('offers no switch to a tank with one turret', () => {
    show('vehicles/Manticore Heavy Tank');
    expect(screen.getByTestId('turret-option-rear')).toBeInTheDocument();
    expect(screen.queryByTestId('show-turret')).not.toBeInTheDocument();
  });

  it.each([
    [
      'Turret',
      'battlemechs/6-dark-age/experimental/Harpagos Unknown',
      { conversionMode: 'vehicle' as const },
    ],
    ['Main Gun', 'protomechs/Boggart Ultraheavy ProtoMech', {}],
  ])('frames the all-round %s like a turret', (name, file, change) => {
    show(file, change);
    const dial = screen.getByRole('radiogroup', { name });
    expect(dial.parentElement).toHaveClass('turrets');
    fireEvent.click(screen.getByTestId('twist-option-rear'));
    expect(useGameplayStore.getState().attackIntent.composedTwist).toBe(
      Facing.South,
    );
  });
});
