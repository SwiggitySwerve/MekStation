/**
 * Render tests for the WithdrawControl component.
 */

import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';

import {
  BattleSurface,
  type IBattleSurface,
} from '../compactBattle/BattleSurface';
import { battleWindowClass } from '../compactBattle/BattleWindow';
import { isAnyDialogOpen } from '../help/tacticalShortcuts';
import { WithdrawControl, WithdrawDisclosure } from '../WithdrawControl';

describe('WithdrawControl', () => {
  it('renders the edge picker and Withdraw button when idle', () => {
    render(
      <WithdrawControl
        unitId="player-1"
        isWithdrawing={false}
        onDeclareWithdrawal={() => {}}
      />,
    );
    expect(screen.getByTestId('withdraw-edge-picker')).toBeInTheDocument();
    expect(screen.getByTestId('withdraw-declare-button')).toBeInTheDocument();
    expect(screen.getByTestId('withdraw-edge-north')).toBeInTheDocument();
    expect(screen.getByTestId('withdraw-edge-south')).toBeInTheDocument();
  });

  it('declares withdrawal toward the selected edge', () => {
    const onDeclare = jest.fn();
    render(
      <WithdrawControl
        unitId="player-1"
        isWithdrawing={false}
        onDeclareWithdrawal={onDeclare}
      />,
    );
    fireEvent.click(screen.getByTestId('withdraw-edge-east'));
    fireEvent.click(screen.getByTestId('withdraw-declare-button'));
    expect(onDeclare).toHaveBeenCalledWith('player-1', 'east');
  });

  it('defaults to the north edge when none is picked', () => {
    const onDeclare = jest.fn();
    render(
      <WithdrawControl
        unitId="player-1"
        isWithdrawing={false}
        onDeclareWithdrawal={onDeclare}
      />,
    );
    fireEvent.click(screen.getByTestId('withdraw-declare-button'));
    expect(onDeclare).toHaveBeenCalledWith('player-1', 'north');
  });

  it('makes the four edges a single keyboard stop without submitting the order', () => {
    const onDeclare = jest.fn();
    render(
      <WithdrawControl
        unitId="u1"
        isWithdrawing={false}
        onDeclareWithdrawal={onDeclare}
      />,
    );
    const edge = (name: string) => screen.getByRole('radio', { name });
    expect(
      screen.getAllByRole('radio').filter((node) => node.tabIndex === 0),
    ).toEqual([edge('north')]);
    edge('north').focus();
    for (const [key, name] of [
      ['End', 'east'],
      ['ArrowRight', 'west'],
      ['ArrowDown', 'north'],
      ['ArrowLeft', 'west'],
      ['ArrowUp', 'east'],
      ['Home', 'west'],
    ]) {
      fireEvent.keyDown(document.activeElement!, { key });
      expect(edge(name)).toHaveFocus();
      expect(edge(name)).toBeChecked();
      expect(edge(name)).toHaveAttribute('tabindex', '0');
    }
    fireEvent.keyDown(edge('west'), { key: 'ArrowRight', altKey: true });
    expect(edge('west')).toBeChecked();
    expect(onDeclare).not.toHaveBeenCalled();
  });

  it('renders a read-only badge once the unit is withdrawing', () => {
    render(
      <WithdrawControl
        unitId="player-1"
        isWithdrawing
        edge="north"
        onDeclareWithdrawal={() => {}}
      />,
    );
    expect(screen.getByTestId('withdraw-status')).toHaveTextContent(
      'Withdrawing to north Edge',
    );
    expect(
      screen.queryByTestId('withdraw-declare-button'),
    ).not.toBeInTheDocument();
  });

  it('puts the permanent warning beside the question and describes the red check', () => {
    render(
      <WithdrawControl
        unitId="player-1"
        isWithdrawing={false}
        onDeclareWithdrawal={() => {}}
      />,
    );
    const note = screen.getByTestId('withdraw-irreversible-note');
    expect(note).toHaveTextContent('Cannot be undone.');
    expect(note).toHaveAttribute(
      'title',
      'Withdrawal cannot be cancelled once declared.',
    );
    expect(note.closest('[data-battle-row]')).toContainElement(
      screen.getByText('Withdraw north?'),
    );
    const declare = screen.getByTestId('withdraw-declare-button');
    expect(declare.getAttribute('aria-describedby')).toBe(note.id);
    expect(
      note.compareDocumentPosition(declare) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('names the chosen edge beside the final red check and on its tooltip', () => {
    render(
      <WithdrawControl
        unitId="player-1"
        isWithdrawing={false}
        onDeclareWithdrawal={() => {}}
      />,
    );
    const declare = screen.getByTestId('withdraw-declare-button');
    expect(screen.getByText('Withdraw north?')).toBeVisible();
    expect(declare).toHaveAccessibleName('Withdraw unit toward north edge');
    fireEvent.click(screen.getByTestId('withdraw-edge-west'));
    expect(screen.getByText('Withdraw west?')).toBeVisible();
    expect(declare).toHaveAccessibleName('Withdraw unit toward west edge');
    expect(declare).toHaveAttribute('title', 'Withdraw unit toward west edge');
    expect(declare).toHaveAttribute('data-danger-confirm');
    expect(declare.querySelector('[data-icon-name="check"]')).toBeVisible();
    expect(declare).toHaveTextContent(/^$/);
  });

  it('shows the permanence warning once inside the disclosure', () => {
    render(<WithdrawDisclosure unitId="u1" onDeclareWithdrawal={() => {}} />);
    fireEvent.click(screen.getByTestId('withdraw-disclosure-toggle'));
    expect(screen.getByTestId('withdraw-disclosure')).toHaveClass(
      battleWindowClass,
    );
    expect(screen.getAllByTestId('withdraw-irreversible-note')).toHaveLength(1);
  });

  it('starts on Cancel, returns to the opener and clears the uncommitted direction', () => {
    const onDeclare = jest.fn();
    render(
      <BattleSurface.Provider value={{ panel: 'menu' } as IBattleSurface}>
        <WithdrawDisclosure unitId="u1" onDeclareWithdrawal={onDeclare} />
      </BattleSurface.Provider>,
    );
    const toggle = screen.getByTestId('withdraw-disclosure-toggle');
    expect(isAnyDialogOpen()).toBe(false);
    fireEvent.click(toggle);
    expect(isAnyDialogOpen()).toBe(true);
    const cancel = screen.getByRole('button', { name: 'Cancel withdrawal' });
    expect(cancel).toHaveFocus();
    fireEvent.click(screen.getByRole('radio', { name: 'east' }));
    fireEvent.click(cancel);
    expect(toggle).toHaveFocus();
    expect(isAnyDialogOpen()).toBe(false);
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    fireEvent.click(toggle);
    expect(screen.getByRole('radio', { name: 'north' })).toBeChecked();
    expect(onDeclare).not.toHaveBeenCalled();
  });

  it('disarms the confirmation when the menu closes from the keyboard', () => {
    const panel = (name: IBattleSurface['panel']) => (
      <BattleSurface.Provider value={{ panel: name } as IBattleSurface}>
        <WithdrawDisclosure unitId="u1" onDeclareWithdrawal={jest.fn()} />
      </BattleSurface.Provider>
    );
    const { rerender } = render(panel('menu'));
    const toggle = screen.getByTestId('withdraw-disclosure-toggle');
    fireEvent.click(toggle);
    rerender(panel(null));
    rerender(panel('menu'));
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(
      screen.queryByTestId('withdraw-declare-button'),
    ).not.toBeInTheDocument();
  });

  it('releases the board when focus leaves the chooser without stealing it back', () => {
    const onDeclare = jest.fn();
    render(
      <>
        <WithdrawDisclosure unitId="u1" onDeclareWithdrawal={onDeclare} />
        <button type="button">Outside</button>
      </>,
    );
    fireEvent.click(screen.getByTestId('withdraw-disclosure-toggle'));
    const cancel = screen.getByTestId('withdraw-cancel');
    expect(cancel).toHaveFocus();
    const outside = screen.getByText('Outside');
    fireEvent.blur(cancel, { relatedTarget: outside });
    expect(isAnyDialogOpen()).toBe(false);
    expect(screen.getByTestId('withdraw-disclosure-toggle')).not.toHaveFocus();
    expect(onDeclare).not.toHaveBeenCalled();
  });

  it('gives the unit-scoped disclosure toggle a warning tone distinct from concede', () => {
    render(<WithdrawDisclosure unitId="u1" onDeclareWithdrawal={() => {}} />);
    const toggle = screen.getByTestId('withdraw-disclosure-toggle');
    expect(toggle.className).toContain('text-tactical-warning');
    expect(toggle.className).not.toContain('text-tactical-danger');
    expect(toggle.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    expect(toggle).toHaveAccessibleName('Withdraw unit (choose an edge)');
  });

  it('uses one menu section and the shared light selection rim for each compass direction', () => {
    render(
      <BattleSurface.Provider value={{ panel: 'menu' } as IBattleSurface}>
        <WithdrawDisclosure unitId="u1" onDeclareWithdrawal={() => {}} />
      </BattleSurface.Provider>,
    );
    const toggle = screen.getByTestId('withdraw-disclosure-toggle');
    expect(toggle).toHaveAttribute('title', 'Withdraw unit (choose an edge)');
    expect(toggle).toHaveTextContent(/^$/);
    expect(toggle).not.toHaveAttribute('data-danger-confirm');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const panel = screen.getByTestId('withdraw-disclosure');
    expect(panel).toHaveAttribute('data-battle-section');
    expect(panel).not.toHaveClass(battleWindowClass);
    for (const [edge, arrow] of Object.entries({
      north: 'up',
      south: 'down',
      west: 'left',
      east: 'right',
    })) {
      const choice = screen.getByRole('radio', { name: edge });
      expect(choice).toHaveAttribute('title', edge);
      expect(choice).toHaveTextContent(/^$/);
      expect(
        choice.querySelector(`[data-icon-name="arrow-${arrow}"]`),
      ).toBeVisible();
      expect(choice).toHaveAttribute('data-battle-action', 'quiet');
      expect(choice).not.toHaveClass(battleWindowClass);
      fireEvent.click(choice);
      expect(screen.getByRole('radio', { checked: true })).toBe(choice);
      expect(choice.className).not.toMatch(/bg-|tactical-primary/);
    }
    const declare = screen.getByTestId('withdraw-declare-button');
    expect(declare).toHaveAttribute('data-battle-action', 'danger');
    expect(declare).toHaveAttribute('data-danger-confirm');
    expect(toggle.className).not.toMatch(/bg-|tactical-primary/);
  });

  it('keeps a disclosure declaration to one call and closes the picker', () => {
    const onDeclare = jest.fn();
    render(<WithdrawDisclosure unitId="u1" onDeclareWithdrawal={onDeclare} />);
    const toggle = screen.getByTestId('withdraw-disclosure-toggle');
    fireEvent.click(toggle);
    fireEvent.keyDown(screen.getByTestId('withdraw-edge-south'), {
      key: 'Escape',
    });
    expect(screen.queryByTestId('withdraw-disclosure')).not.toBeInTheDocument();
    expect(toggle).toHaveFocus();
    expect(onDeclare).not.toHaveBeenCalled();
    fireEvent.click(toggle);
    fireEvent.click(screen.getByTestId('withdraw-edge-south'));
    fireEvent.click(screen.getByTestId('withdraw-declare-button'));
    expect(onDeclare).toHaveBeenCalledTimes(1);
    expect(onDeclare).toHaveBeenCalledWith('u1', 'south');
    expect(screen.queryByTestId('withdraw-disclosure')).not.toBeInTheDocument();
  });
});
