/**
 * Render tests for the WithdrawControl component.
 *
 * @spec openspec/changes/add-combat-morale-and-withdrawal/tasks.md § 4.4
 * @spec openspec/specs/combat-morale-and-withdrawal/spec.md (Player Withdrawal Declaration — sticky, cannot cancel)
 * @spec openspec/specs/tactical-map-interface/spec.md (Command Preview Lifecycle — irreversible outcomes previewed before commit)
 */

import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';

import { WithdrawControl, WithdrawDisclosure } from '../WithdrawControl';

describe('WithdrawControl', () => {
  it('renders the edge picker and Withdraw button when idle', () => {
    render(
      <WithdrawControl
        unitId="player-1"
        isWithdrawing={false}
        enabled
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
        enabled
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
        enabled
        onDeclareWithdrawal={onDeclare}
      />,
    );
    fireEvent.click(screen.getByTestId('withdraw-declare-button'));
    expect(onDeclare).toHaveBeenCalledWith('player-1', 'north');
  });

  it('does not declare while disabled', () => {
    const onDeclare = jest.fn();
    render(
      <WithdrawControl
        unitId="player-1"
        isWithdrawing={false}
        enabled={false}
        onDeclareWithdrawal={onDeclare}
      />,
    );
    fireEvent.click(screen.getByTestId('withdraw-declare-button'));
    expect(onDeclare).not.toHaveBeenCalled();
  });

  it('renders a read-only badge once the unit is withdrawing', () => {
    render(
      <WithdrawControl
        unitId="player-1"
        isWithdrawing
        enabled
        onDeclareWithdrawal={() => {}}
      />,
    );
    expect(screen.getByTestId('withdraw-status')).toHaveTextContent(
      'Withdrawing',
    );
    expect(
      screen.queryByTestId('withdraw-declare-button'),
    ).not.toBeInTheDocument();
  });

  it('warns that withdrawal is permanent in a danger tone before the commit button', () => {
    render(
      <WithdrawControl
        unitId="player-1"
        isWithdrawing={false}
        enabled
        onDeclareWithdrawal={() => {}}
      />,
    );
    const note = screen.getByTestId('withdraw-irreversible-note');
    expect(note).toHaveTextContent(
      'Withdrawal cannot be cancelled once declared.',
    );
    expect(note.className).toContain('text-tactical-danger');
    expect(note.className).not.toContain('text-tactical-allied');
    const declare = screen.getByTestId('withdraw-declare-button');
    expect(declare.getAttribute('aria-describedby')).toBe(note.id);
    expect(
      note.compareDocumentPosition(declare) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('names the chosen edge on the commit button so the outcome is explicit', () => {
    render(
      <WithdrawControl
        unitId="player-1"
        isWithdrawing={false}
        enabled
        onDeclareWithdrawal={() => {}}
      />,
    );
    const declare = screen.getByTestId('withdraw-declare-button');
    expect(declare).toHaveTextContent('Withdraw north');
    fireEvent.click(screen.getByTestId('withdraw-edge-west'));
    expect(declare).toHaveTextContent('Withdraw west');
    expect(declare).toHaveAccessibleName('Withdraw unit toward west edge');
    expect(declare.className).toContain('text-tactical-danger');
  });

  it('shows the permanence warning once inside the disclosure', () => {
    render(<WithdrawDisclosure unitId="u1" onDeclareWithdrawal={() => {}} />);
    expect(screen.getAllByTestId('withdraw-irreversible-note')).toHaveLength(1);
  });

  it('gives the unit-scoped disclosure toggle a warning tone distinct from concede', () => {
    render(<WithdrawDisclosure unitId="u1" onDeclareWithdrawal={() => {}} />);
    const toggle = screen.getByTestId('withdraw-disclosure-toggle');
    expect(toggle.className).toContain('text-tactical-warning');
    expect(toggle.className).not.toContain('text-tactical-danger');
    expect(toggle.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    expect(toggle).toHaveAccessibleName('Withdraw unit (choose an edge)');
  });

  it('keeps a disclosure declaration to one call and closes the picker', () => {
    const onDeclare = jest.fn();
    render(<WithdrawDisclosure unitId="u1" onDeclareWithdrawal={onDeclare} />);
    const toggle = screen.getByTestId('withdraw-disclosure-toggle');
    fireEvent.click(toggle);
    fireEvent.keyDown(screen.getByTestId('withdraw-edge-south'), {
      key: 'Escape',
    });
    expect(screen.getByTestId('withdraw-disclosure')).not.toBeVisible();
    expect(onDeclare).not.toHaveBeenCalled();
    fireEvent.click(toggle);
    fireEvent.click(screen.getByTestId('withdraw-edge-south'));
    fireEvent.click(screen.getByTestId('withdraw-declare-button'));
    expect(onDeclare).toHaveBeenCalledTimes(1);
    expect(onDeclare).toHaveBeenCalledWith('u1', 'south');
    expect(screen.getByTestId('withdraw-disclosure')).not.toBeVisible();
  });
});
