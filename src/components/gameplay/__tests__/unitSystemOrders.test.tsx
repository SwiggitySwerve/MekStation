/**
 * Clear Turret Jam and Stealth Armor, from the dock and from the live board:
 * offered only while allowed, asked about first, and given to the battle.
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import '@testing-library/jest-dom';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import type { InteractiveSession } from '@/engine/InteractiveSession';

import { useGameplayStore } from '@/stores/useGameplayStore';
import { GamePhase } from '@/types/gameplay';

import { TacticalActionDock } from '../TacticalActionDock';
import { GameplayLayout } from './addInteractiveCombatCoreUI.smoke.test-helpers';
import {
  ACTOR,
  actor,
  jamTurret,
  stealthBattle,
  tankBattle,
  turretJammed,
} from './unitSystemOrders.test-helpers';

jest.mock('next/router', () => ({ useRouter: () => ({ push: jest.fn() }) }));

const JAM = { name: 'Clear Turret Jam' };
const STEALTH = { name: /^Stealth Armor/ };
const ctx = {
  activeUnitId: ACTOR,
  selectedUnitId: ACTOR,
  targetUnitId: null,
  hoveredHex: null,
  phase: GamePhase.WeaponAttack,
  canAct: true,
};

const giveOrder = (action: string) =>
  useGameplayStore.getState().handleAction(action);

function Board({ battle }: { readonly battle: InteractiveSession }) {
  const session = useGameplayStore((state) => state.session)!;
  return (
    <GameplayLayout
      session={session}
      selectedUnitId={ACTOR}
      onUnitSelect={jest.fn()}
      onAction={giveOrder}
      isPlayerTurn
      interactiveSession={battle}
    />
  );
}

const SURFACES = {
  dock: {
    show: () => (
      <TacticalActionDock ctx={ctx} shellMode="combat" onAction={giveOrder} />
    ),
    question: () => screen.getByRole('dialog'),
  },
  board: {
    show: (battle: InteractiveSession) => <Board battle={battle} />,
    // The dock is hidden here while a unit shoots; these stay beside the unit.
    question: () =>
      within(screen.getByTestId('compact-unit-controls')).getByRole('group', {
        name: /\?$/,
      }),
  },
};

afterEach(() => {
  act(() =>
    useGameplayStore.setState({ session: null, interactiveSession: null }),
  );
});

describe.each(['dock', 'board'] as const)('on the %s', (surface) => {
  const { show, question } = SURFACES[surface];
  function open(battle: InteractiveSession) {
    useGameplayStore.setState({
      session: battle.getSession(),
      interactiveSession: battle,
    });
    render(show(battle));
  }

  it('clears a jammed turret once the player confirms', async () => {
    const battle = tankBattle();
    jamTurret(battle);
    open(battle);
    const button = screen.getByRole('button', JAM);
    expect(button).toBeVisible();

    await userEvent.click(button);
    expect(question()).toBeVisible();
    expect(question()).toHaveTextContent(
      'This unit fires no weapons this turn.',
    );
    await userEvent.click(
      within(question()).getByRole('button', { name: 'Cancel' }),
    );
    expect(turretJammed(battle)).toBe(true);

    await userEvent.click(button);
    await userEvent.click(
      within(question()).getByRole('button', {
        name: 'Confirm Clear Turret Jam',
      }),
    );
    expect(turretJammed(battle)).toBe(false);
    expect(screen.queryByRole('button', JAM)).toBeNull();
  });

  it('switches stealth armor off, and then offers to switch it on', async () => {
    const battle = stealthBattle();
    open(battle);
    const button = screen.getByRole('button', STEALTH);
    expect(button).toBeVisible();
    expect(button).toHaveTextContent('Stealth Armor Off');

    await userEvent.click(button);
    expect(question()).toBeVisible();
    expect(question()).toHaveTextContent('Takes effect next turn.');
    expect(actor(battle).pendingStealthArmorOn).toBeUndefined();
    await userEvent.click(
      within(question()).getByRole('button', {
        name: 'Confirm Stealth Armor Off',
      }),
    );
    expect(actor(battle).pendingStealthArmorOn).toBe(false);
    expect(screen.getByRole('button', STEALTH)).toHaveTextContent(
      'Stealth Armor On',
    );
  });

  it('offers neither to a tank whose turret turns freely', () => {
    open(tankBattle());
    expect(screen.queryByRole('button', JAM)).toBeNull();
    expect(screen.queryByRole('button', STEALTH)).toBeNull();
  });
});
