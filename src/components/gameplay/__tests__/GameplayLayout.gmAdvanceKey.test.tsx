/**
 * Enter ends the phase in GM mode, where no phase button is shown, and leaves
 * the key to every control, dialog and menu that answers it.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import '@testing-library/jest-dom';
import type { TacticalActionHandler } from '@/types/gameplay';

import { GamePhase } from '@/types/gameplay';

import { useGmAdvanceKey } from '../GameplayLayout.phaseAdvance';
import * as H from './addInteractiveCombatCoreUI.smoke.test-helpers';

function Owner({
  enabled = true,
  phase = GamePhase.Movement,
  onAction,
}: {
  readonly enabled?: boolean;
  readonly phase?: GamePhase;
  readonly onAction: TacticalActionHandler;
}): null {
  useGmAdvanceKey({ enabled, phase, onAction });
  return null;
}

function renderWith(
  extra: React.ReactNode,
  props: { enabled?: boolean; phase?: GamePhase } = {},
) {
  const onAction = jest.fn();
  render(
    <>
      {extra}
      <Owner {...props} onAction={onAction} />
    </>,
  );
  return onAction;
}

function pressEnterOn(target: Element, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', {
    key: 'Enter',
    bubbles: true,
    cancelable: true,
    ...init,
  });
  fireEvent(target, event);
  return event;
}

describe('useGmAdvanceKey', () => {
  it.each([
    [GamePhase.Movement, 'lock'],
    [GamePhase.WeaponAttack, 'lock'],
    [GamePhase.Heat, 'continue'],
    [GamePhase.End, 'next-turn'],
  ])('sends one advance in %s', (phase, actionId) => {
    const onAction = renderWith(null, { phase });
    const event = pressEnterOn(document.body);
    expect(event.defaultPrevented).toBe(true);
    expect(onAction.mock.calls).toEqual([[actionId]]);
  });

  it.each([GamePhase.Initiative, GamePhase.PhysicalAttack])(
    'has nothing to send in %s',
    (phase) => {
      const onAction = renderWith(null, { phase });
      expect(pressEnterOn(document.body).defaultPrevented).toBe(false);
      expect(onAction).not.toHaveBeenCalled();
    },
  );

  it('waits while the player may not act', () => {
    const onAction = renderWith(null, { enabled: false });
    expect(pressEnterOn(document.body).defaultPrevented).toBe(false);
    expect(onAction).not.toHaveBeenCalled();
  });

  it('answers no other key', () => {
    const onAction = renderWith(null);
    pressEnterOn(document.body, { key: ' ' });
    pressEnterOn(document.body, { key: 'z', ctrlKey: true });
    expect(onAction).not.toHaveBeenCalled();
  });

  it.each([
    [
      'button',
      <button key="b" type="button" data-testid="owner">
        Use 2D map
      </button>,
    ],
    ['summary', <summary key="s" tabIndex={0} data-testid="owner" />],
    [
      'radio',
      <div
        key="r"
        role="radio"
        aria-checked
        tabIndex={0}
        data-testid="owner"
      />,
    ],
    ['tab', <div key="t" role="tab" tabIndex={0} data-testid="owner" />],
    [
      'menu item radio inside a menu',
      <div key="m" role="menu">
        <div
          role="menuitemradio"
          aria-checked
          tabIndex={0}
          data-testid="owner"
        />
      </div>,
    ],
  ])('leaves Enter to a focused %s', (_name, control) => {
    const onAction = renderWith(control);
    const owner = screen.getByTestId('owner');
    owner.focus();
    const event = pressEnterOn(owner);
    expect(event.defaultPrevented).toBe(false);
    expect(onAction).not.toHaveBeenCalled();
  });

  it('ignores auto-repeat from a held Enter', () => {
    const onAction = renderWith(null);
    pressEnterOn(document.body, { repeat: true });
    expect(onAction).not.toHaveBeenCalled();
  });

  it.each([
    ['modal dialog', <div key="d" role="dialog" aria-modal="true" />],
    [
      'shortcuts help',
      <div
        key="h"
        role="dialog"
        aria-modal="true"
        aria-labelledby="hotkey-help-title"
      />,
    ],
    [
      'non-modal dialog',
      <div key="n" role="dialog" aria-label="Unit record sheet" />,
    ],
  ])('does not commit while a %s is open', (_name, overlay) => {
    const onAction = renderWith(overlay);
    const event = pressEnterOn(document.body);
    expect(event.defaultPrevented).toBe(false);
    expect(onAction).not.toHaveBeenCalled();
  });

  it('still commits Enter from the focused map board', () => {
    const onAction = renderWith(<svg tabIndex={0} data-testid="board" />);
    pressEnterOn(screen.getByTestId('board'));
    expect(onAction.mock.calls).toEqual([['lock']]);
  });
});

describe('GameplayLayout', () => {
  // The units still owe their move, so the phase button of combat is blocked.
  it.each([
    ['gm', true, [['lock']]],
    ['gm', false, []],
    ['combat', true, []],
  ] as const)(
    'in %s mode, with the turn open: %s, Enter sends %j',
    (shellMode, isPlayerTurn, sent) => {
      const demo = H.createDemoSession();
      const session: H.IGameSession = {
        ...demo,
        currentState: { ...demo.currentState, phase: GamePhase.Movement },
      };
      const onAction = jest.fn();
      render(
        <H.GameplayLayout
          session={session}
          selectedUnitId="unit-player-1"
          onUnitSelect={jest.fn()}
          onAction={onAction}
          isPlayerTurn={isPlayerTurn}
          shellMode={shellMode}
        />,
      );
      pressEnterOn(document.body);
      expect(onAction.mock.calls).toEqual(sent);
    },
  );
});
