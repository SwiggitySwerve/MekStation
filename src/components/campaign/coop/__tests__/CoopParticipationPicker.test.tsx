/**
 * Tests for `CoopParticipationPicker` (CO2, tasks 3.4).
 *
 * Covers: a player can pick deploy or command-hq; the picker surfaces
 * the launch-blocking warning when both players are in command-hq.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';

import { CoopParticipationPicker } from '../CoopParticipationPicker';

describe('CoopParticipationPicker — choice', () => {
  it('marks the current choice as selected', () => {
    const { rerender } = render(
      <CoopParticipationPicker
        playerName="Host Commander"
        value="deploy"
        onChange={() => {}}
      />,
    );
    expect(screen.getByTestId('participation-deploy')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByTestId('participation-command-hq')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    const mark = (choice: string) =>
      screen
        .getByTestId(`participation-${choice}`)
        .querySelector('[data-icon-name]');
    expect(mark('deploy')).toHaveAttribute('data-icon-name', 'check');
    expect(mark('command-hq')).toHaveAttribute('data-icon-name', 'circle');
    rerender(
      <CoopParticipationPicker
        playerName="Host Commander"
        value="command-hq"
        onChange={() => {}}
      />,
    );
    expect(mark('command-hq')).toHaveAttribute('data-icon-name', 'check');
    expect(mark('deploy')).toHaveAttribute('data-icon-name', 'circle');
    expect(
      screen
        .getByTestId('coop-participation-picker')
        .querySelectorAll('[data-icon-name="check"]'),
    ).toHaveLength(1);
  });

  it('forwards a choice change', () => {
    const onChange = jest.fn();
    render(
      <CoopParticipationPicker
        playerName="Host Commander"
        value="deploy"
        onChange={onChange}
      />,
    );
    screen.getByTestId('participation-command-hq').click();
    expect(onChange).toHaveBeenCalledWith('command-hq');
  });
});

describe('CoopParticipationPicker — launch-blocking warning', () => {
  it('explains the hidden custom objective restriction only for that objective', () => {
    const props = {
      playerName: 'Host',
      hostHiddenInformation: 'identified',
      value: 'command-hq' as const,
      onChange: jest.fn(),
    };
    const { rerender } = render(
      <CoopParticipationPicker {...props} customObjective />,
    );
    const picker = screen.getByTestId('coop-participation-picker');
    expect(picker).toHaveTextContent(
      /custom objective.*stay in Command HQ or turn off hidden information/i,
    );
    expect(screen.getByTestId('participation-command-hq')).toHaveTextContent(
      /decide the result/i,
    );
    rerender(<CoopParticipationPicker {...props} customObjective={false} />);
    expect(picker).not.toHaveTextContent(/custom objective/i);
  });

  it('warns when both players chose command-hq', () => {
    render(
      <CoopParticipationPicker
        playerName="Guest Commander"
        value="command-hq"
        otherPlayerChoice="command-hq"
        onChange={() => {}}
      />,
    );
    expect(
      screen.getByTestId('participation-block-warning'),
    ).toBeInTheDocument();
  });

  it('shows no warning when at least one player deploys', () => {
    render(
      <CoopParticipationPicker
        playerName="Guest Commander"
        value="command-hq"
        otherPlayerChoice="deploy"
        onChange={() => {}}
      />,
    );
    expect(screen.queryByTestId('participation-block-warning')).toBeNull();
  });
});
