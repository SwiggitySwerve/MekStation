/**
 * The gate reaches the dock (umbrella 19.2, finding #61) - layout half.
 *
 * 3a gave `TacticalActionDock` a `commandGate` prop and nothing ever
 * passed one, so the dock's gate sat dormant on the only surface that
 * renders it. These rows walk the prop through the real layout chain
 * (`GameplayLayout` -> `GameplayLayoutView` -> `GameplayActionDockSlot`
 * -> `TacticalActionDock`); the page half - that the page computes the
 * gate from the P2P status at all - is pinned by the sibling page rows.
 */

import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import type { CommandAvailability } from '@/types/gameplay/TacticalCommandInterfaces';

import { GamePhase, GameSide } from '@/types/gameplay';

import {
  BATTLE_KINDS,
  createDemoHeatSinks,
  createDemoMaxArmor,
  createDemoMaxStructure,
  createDemoPilotNames,
  createDemoSession,
  createDemoUnitSpas,
  createDemoWeapons,
  createInteractiveSessionStub,
  GameplayLayout,
} from './addInteractiveCombatCoreUI.smoke.test-helpers';

type BattleKind = (typeof BATTLE_KINDS)[number][1];

const REFUSAL = 'The host left the match. Commands wait for their return.';

function renderLayout(
  kind: BattleKind,
  commandGate?: CommandAvailability,
  onAction: (actionId: string, payload?: unknown) => void = jest.fn(),
) {
  const base = createDemoSession();
  const session = kind({
    ...base,
    currentState: { ...base.currentState, phase: GamePhase.Movement },
  });
  render(
    <GameplayLayout
      session={session}
      interactiveSession={createInteractiveSessionStub(session)}
      selectedUnitId="unit-player-1"
      onUnitSelect={jest.fn()}
      onAction={onAction}
      isPlayerTurn={true}
      unitWeapons={createDemoWeapons()}
      maxArmor={createDemoMaxArmor()}
      maxStructure={createDemoMaxStructure()}
      pilotNames={createDemoPilotNames()}
      heatSinks={createDemoHeatSinks()}
      unitSpas={createDemoUnitSpas()}
      playerSide={GameSide.Player}
      commandGate={commandGate}
    />,
  );
}

/** Every order the battle holds, also those in a panel that is not open. */
function commandButtons(): readonly HTMLButtonElement[] {
  return Array.from(
    document.querySelectorAll<HTMLButtonElement>(
      'button[data-testid^="command-btn-"]',
    ),
  );
}

describe.each(BATTLE_KINDS)('command gate plumbing in %s', (_name, kind) => {
  it('disables every dock command when the gate refuses', () => {
    renderLayout(kind, { available: false, reason: REFUSAL });
    const buttons = commandButtons();
    expect(buttons.length).toBeGreaterThan(0);
    for (const button of buttons) {
      expect(button).toBeDisabled();
    }
  });

  it('names the refusal on each disabled command through a resolvable description', () => {
    // Finding #42's lesson: a description naming no element in the
    // document reaches nobody. The dock already writes the id; this row
    // proves the gate's words are what lands in it.
    renderLayout(kind, { available: false, reason: REFUSAL });
    for (const button of commandButtons()) {
      const describedBy = button.getAttribute('aria-describedby');
      expect(describedBy).not.toBeNull();
      const description = document.getElementById(describedBy as string);
      expect(description).not.toBeNull();
      expect(description?.textContent).toBe(REFUSAL);
    }
  });

  it('leaves the dock alone when no gate is supplied', () => {
    // The single-player carve-out at the dock: an absent gate must keep
    // the pre-19.2 behaviour rather than silently refusing commands
    // that were always safe.
    renderLayout(kind, undefined);
    const enabled = commandButtons().filter(
      (button) => !button.hasAttribute('disabled'),
    );
    expect(enabled.length).toBeGreaterThan(0);
    for (const button of enabled) {
      expect(button).not.toHaveAttribute('aria-describedby');
    }
  });
  it('leaves no reachable way to apply a command while the gate refuses', () => {
    // A P2P refusal that only greys the button would be worthless: the
    // danger is not the mouse, it is the command reaching `commit` and
    // moving a board the absent peer will never see. So this row does
    // not merely check the attribute - it forces every control back to
    // enabled (the `disabled` PROPERTY, not just the attribute) and
    // clicks it, and requires that nothing still reaches `onAction`.
    //
    // MEASURED LIMIT, stated rather than implied: this row cannot fail
    // when only the dock's internal dispatch guard is removed, because
    // a gated dock renders every dispatch surface - command buttons and
    // context-menu items alike - as a disabled button, and React does
    // not deliver a click to one whichever way the test re-enables it.
    // What the row does prove is that no reachable surface applies a
    // command while the gate refuses. The dock's dispatch guard is a
    // second line behind that, and proving IT needs a handle the dock
    // does not export today (reported, not patched here).
    const confirmSpy = jest.spyOn(window, 'confirm').mockImplementation(() => {
      throw new Error('Native confirmation must not block tactical commands');
    });
    const onAction = jest.fn();
    renderLayout(kind, { available: false, reason: REFUSAL }, onAction);

    for (const button of commandButtons()) {
      button.disabled = false;
      button.click();
    }

    expect(onAction).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(confirmSpy).not.toHaveBeenCalled();
    confirmSpy.mockRestore();
  });

  it('lets those same forced clicks through when no gate refuses', () => {
    // The control that keeps the row above from being vacuous. A dock
    // whose buttons never dispatch at all would pass any "nothing was
    // applied" assertion; the identical clicks MUST reach `onAction`
    // when no gate refuses. Without this row the pair proves nothing
    // about the gate - which is the failure mode the pair exists to
    // avoid, and the one the sibling dock suite fell into.
    const confirmSpy = jest.spyOn(window, 'confirm').mockImplementation(() => {
      throw new Error('Native confirmation must not block tactical commands');
    });
    const onAction = jest.fn();
    renderLayout(kind, undefined, onAction);
    let confirmedCommands = 0;

    // Orders stand in their own panel, and those that leave the battle in the
    // menu. Either asks for a second press in place or in a dialog.
    const question = () =>
      document.querySelector<HTMLElement>('[data-order-confirmation]') ??
      screen.queryByRole('dialog');
    for (const { dataset } of commandButtons()) {
      const press = () => {
        const button = screen.getByTestId(dataset.testid!) as HTMLButtonElement;
        const owner = dataset.commandId === 'utility.eject' ? 'menu' : 'orders';
        if (screen.getByTestId('compact-panel').dataset.battlePanel !== owner)
          fireEvent.click(screen.getByTestId(`compact-${owner}`));
        button.disabled = false;
        act(() => button.click());
      };
      press();
      const asked = question();
      if (!asked) continue;

      const callsBefore = onAction.mock.calls.length;
      fireEvent.click(within(asked).getByRole('button', { name: 'Cancel' }));
      expect(onAction).toHaveBeenCalledTimes(callsBefore);
      expect(question()).toBeNull();

      press();
      fireEvent.click(
        within(question()!).getByRole('button', { name: /^Confirm / }),
      );
      expect(onAction).toHaveBeenCalledTimes(callsBefore + 1);
      confirmedCommands += 1;
    }

    // Turning left and right, and leaving the unit.
    expect(confirmedCommands).toBe(3);
    expect(onAction).toHaveBeenCalled();
    expect(confirmSpy).not.toHaveBeenCalled();
    confirmSpy.mockRestore();
  });
});
