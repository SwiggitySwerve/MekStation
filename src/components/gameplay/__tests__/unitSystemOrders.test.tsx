/**
 * Clear Turret Jam and Stealth Armor, from the dock and from the live board:
 * offered only while allowed, asked about first, and given to the battle.
 */
import '@testing-library/jest-dom';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import type { InteractiveSession } from '@/engine/InteractiveSession';

import { useGameplayStore } from '@/stores/useGameplayStore';
import { GameEventType, GamePhase, GameSide } from '@/types/gameplay';
import { livingTroopers } from '@/utils/gameplay/infantry/smallUnitLocations';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import { TacticalActionDock } from '../TacticalActionDock';
import { GameplayLayout } from './addInteractiveCombatCoreUI.smoke.test-helpers';
import {
  ACTOR,
  actor,
  chargedBattle,
  implantBattle,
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

const giveOrder = (action: string, payload?: object) =>
  useGameplayStore.getState().handleAction(action, payload);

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
      'This unit fires no weapons this round.',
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

  it('gives the question the room of the orders only while it is asked', async () => {
    const battle = tankBattle();
    jamTurret(battle);
    open(battle);
    const root = document.querySelector('[data-battle-root]');
    const asking = () => root?.hasAttribute('data-asking') ?? false;
    expect(asking()).toBe(false);
    for (const answer of ['Cancel', 'Confirm Clear Turret Jam']) {
      await userEvent.click(screen.getByRole('button', JAM));
      expect(asking()).toBe(surface === 'board');
      await userEvent.click(
        within(question()).getByRole('button', { name: answer }),
      );
      expect(asking()).toBe(false);
    }
  });

  it('switches stealth armor off, and then offers to switch it on', async () => {
    const battle = stealthBattle();
    open(battle);
    const button = screen.getByRole('button', STEALTH);
    expect(button).toBeVisible();
    expect(button).toHaveTextContent('Stealth Armor Off');

    await userEvent.click(button);
    expect(question()).toBeVisible();
    expect(question()).toHaveTextContent('Takes effect next round.');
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

  it('switches an ECM suite to ECCM once the player confirms', async () => {
    const battle = stealthBattle();
    open(battle);
    await userEvent.click(
      screen.getByRole('button', { name: 'Switch to ECCM' }),
    );
    expect(question()).toHaveTextContent('Takes effect next round.');
    expect(actor(battle).pendingECMMode).toBeUndefined();
    await userEvent.click(
      within(question()).getByRole('button', {
        name: 'Confirm Switch to ECCM',
      }),
    );
    expect(actor(battle).pendingECMMode).toBe('eccm');
    expect(screen.getByRole('button', { name: 'Switch to ECM' })).toBeVisible();
    if (surface === 'board') {
      await userEvent.click(screen.getByTestId('compact-unit'));
      expect(screen.getByTestId('unit-systems')).toHaveTextContent(
        'ECM Suite: ECM, ECCM from next round',
      );
    }
  });

  it('sets off as many implants as the player says, and tells what that does', async () => {
    const battle = implantBattle('platoon');
    const men = livingTroopers(actor(battle).structure);
    open(battle);
    await userEvent.click(
      screen.getByRole('button', { name: 'Detonate Implants' }),
    );
    expect(question()).toHaveTextContent(
      `All ${men} troopers die and the unit is destroyed.`,
    );
    const number = within(question()).getByRole('spinbutton', {
      name: 'Troopers',
    });
    await userEvent.clear(number);
    await userEvent.type(number, '3');
    expect(question()).toHaveTextContent(
      `3 of ${men} troopers die. The other ${men - 3} make no attack this round. No other unit is harmed.`,
    );
    await userEvent.click(
      within(question()).getByRole('button', {
        name: 'Confirm Detonate Implants',
      }),
    );
    const [order] = battle
      .getSession()
      .events.filter(({ type }) => type === GameEventType.UnitOrderGiven);
    expect(order?.payload).toMatchObject({
      unitId: ACTOR,
      order: 'detonate',
      troopers: 3,
    });
  });

  it('tells a crew that it dies, and asks for no number', async () => {
    open(implantBattle('mek'));
    await userEvent.click(
      screen.getByRole('button', { name: 'Detonate Implants' }),
    );
    expect(question()).toHaveTextContent(
      "The pilot dies and the 'Mech is out of the battle.",
    );
    expect(within(question()).queryByRole('spinbutton')).toBeNull();
  });

  it('sets off one charge of several, and names each', async () => {
    const battle = chargedBattle([1, 2]);
    const [small, large] = battle.getState().demolitionCharges!;
    const { q, r } = small.hex;
    const label = (damage: number) =>
      `Explode Charge: Building ${q},${r}, ${damage} Damage`;
    open(battle);
    expect(
      screen.getByRole('button', { name: 'Explode All Charges' }),
    ).toBeVisible();
    expect(
      screen.getByRole('button', { name: label(small.damage) }),
    ).toBeVisible();
    await userEvent.click(
      screen.getByRole('button', { name: label(large.damage) }),
    );
    expect(question()).toHaveTextContent(
      `The building at ${q},${r} takes ${large.damage} damage at the end of this round. The other charges stay.`,
    );
    await userEvent.click(
      within(question()).getByRole('button', {
        name: 'Explode',
      }),
    );
    expect(battle.getState().demolitionCharges).toEqual([
      small,
      { ...large, setOffBy: ACTOR },
    ]);
    // The order for all does for the one that is left.
    expect(
      screen.queryByRole('button', { name: /^Explode Charge/ }),
    ).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Explode All Charges' }),
    ).toBeVisible();
  });

  it('scrolls the charges from the fourth on', () => {
    const list = () =>
      screen.queryByRole('group', { name: 'Demolition Charges' });
    open(chargedBattle([1, 2, 3]));
    expect(list()).toBeNull();
    cleanup();
    open(chargedBattle([1, 2, 3, 4]));
    if (surface === 'board')
      expect(
        within(list()!).getAllByRole('button', { name: /^Explode Charge:/ }),
      ).toHaveLength(4);
    else expect(list()).toBeNull();
  });

  it('offers neither to a tank whose turret turns freely', () => {
    open(tankBattle());
    expect(screen.queryByRole('button', JAM)).toBeNull();
    expect(screen.queryByRole('button', STEALTH)).toBeNull();
  });
});

describe('shutting a unit down from the dock', () => {
  /** Both sides hold until the actor's next movement. */
  function untilMovement(battle: InteractiveSession): void {
    const { turn } = battle.getState();
    for (let step = 0; step < 16; step++) {
      const active = battle.getActiveUnitId();
      const { phase, turn: now } = battle.getState();
      if (now > turn && phase === GamePhase.Movement && active === ACTOR)
        return;
      if (active) battle.passActivation(active);
      else {
        const chooses = pendingInitiativeWinner(battle.getSession()) !== null;
        battle.advancePhase(chooses ? GameSide.Player : undefined);
      }
    }
    throw new Error('The unit never came to move');
  }

  function dock(battle: InteractiveSession) {
    useGameplayStore.setState({
      session: battle.getSession(),
      interactiveSession: battle,
    });
    return render(
      <TacticalActionDock
        ctx={{ ...ctx, phase: GamePhase.Movement }}
        shellMode="combat"
        onAction={giveOrder}
      />,
    );
  }

  const button = (name: string) => screen.queryByRole('button', { name });

  it('asks first, and then offers only to start it up', async () => {
    const battle = stealthBattle();
    untilMovement(battle);
    const first = dock(battle);
    expect(button('Rotate Left')).not.toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Shut Down' }));
    expect(actor(battle).shutdown).toBeFalsy();
    await userEvent.click(
      screen.getByRole('button', { name: 'Confirm Shut Down' }),
    );
    expect(actor(battle).shutdown).toBe(true);
    first.unmount();

    untilMovement(battle);
    dock(battle);
    expect(button('Start Up')).not.toBeNull();
    expect(button('Rotate Left')).toBeNull();
  });
});
