/** Infantry's leg and swarm orders in the weapon phase, on a live battle. */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import { physicalOptionsByTarget } from '@/lib/battle-session/planning/physicalAttackOptions';
import { createBattleDraft } from '@/stores/useGameplayStore';
import { GameEventType, GamePhase } from '@/types/gameplay';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';

import { AntiMekOrders } from '../AntiMekOrders';

const SQUAD = 'battlearmor/Elemental Battle Armor [Laser](Sqd5)';

/** The orders of `unitId`, wired to a store that owns the battle. */
function show(
  { session }: ReturnType<typeof catalogBattle>,
  unitId = 'attacker',
) {
  const store = createBattleDraft();
  store.setState((state) => ({
    interactiveSession: session,
    session: session.getSession(),
    ui: { ...state.ui, selectedUnitId: unitId },
  }));
  const now = session.getSession();
  render(
    <AntiMekOrders
      optionsByTargetId={physicalOptionsByTarget(
        now,
        new Map(),
        unitId,
        createRecoveredGridFromSession(now),
      )}
      targetName={() => 'Atlas'}
      disabled={false}
      onOrder={store.getState().commitAntiMekOrder}
    />,
  );
  return store;
}

it('gives the leg attack in place of the volley and ends the turn', () => {
  const battle = catalogBattle(SQUAD, 0);
  const store = show(battle);
  expect(
    screen.getByRole('button', { name: 'Swarm Attack: Atlas TN 7' }),
  ).toBeEnabled();
  fireEvent.click(
    screen.getByRole('button', { name: 'Leg Attack: Atlas TN 5' }),
  );
  const { events, currentState } = battle.session.getSession();
  expect(currentState.phase).toBe(GamePhase.WeaponAttack);
  expect(events.slice(-2).map(({ type }) => type)).toEqual([
    GameEventType.PhysicalAttackDeclared,
    GameEventType.AttackLocked,
  ]);
  expect(store.getState().ui.selectedUnitId).toBeNull();
});

it('offers an attached squad only to let go, with no roll', () => {
  const battle = catalogBattle(SQUAD, 0);
  battle.session.applyPhysicalAttack('attacker', 'target', 'swarm');
  battle.load([6, 3, 6, 3]);
  battle.session.advancePhase();
  battle.nextWeaponPhase();
  show(battle);
  expect(
    screen.getAllByRole('button').map((button) => button.textContent),
  ).toEqual(['Stop Swarming: Atlas ']);
});

it("offers a 'Mech none, and nobody any in the melee phase", () => {
  const battle = catalogBattle(SQUAD, 0);
  show(battle, 'target');
  battle.session.advancePhase();
  show(battle);
  expect(screen.queryAllByRole('button')).toEqual([]);
});
