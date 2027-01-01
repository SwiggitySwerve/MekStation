/**
 * Focused render tests for the Concede control: it reads as a match-level
 * destructive action distinct from unit withdrawal, and its inline confirmation
 * never lands keyboard focus on the commit button.
 */

import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { IGameSession } from '@/types/gameplay';

import { ConcedeButton } from '@/components/gameplay/ConcedeButton';
import { GameSide } from '@/types/gameplay';

jest.mock('next/router', () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

function fakeSession(): { session: InteractiveSession; concede: jest.Mock } {
  let ended = false;
  const concede = jest.fn(() => {
    ended = true;
  });
  const session = {
    concede,
    isGameOver: () => ended,
    getSession: () =>
      ({ id: 'test-session', events: [] }) as unknown as IGameSession,
  };
  return { session: session as unknown as InteractiveSession, concede };
}

function renderConcede(): jest.Mock {
  const { session, concede } = fakeSession();
  render(
    <ConcedeButton
      interactiveSession={session}
      sessionId="test-session"
      playerSide={GameSide.Player}
      onNavigate={jest.fn()}
    />,
  );
  return concede;
}

describe('ConcedeButton', () => {
  it('reads as a filled, match-level destructive action with an icon', () => {
    renderConcede();
    const button = screen.getByTestId('concede-button');
    expect(button.className).toContain('text-tactical-danger');
    expect(button.className).toContain('bg-tactical-danger/15');
    expect(button.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    expect(button).toHaveAccessibleName('Concede Match');
  });

  it('reviews the loss inline, focuses Cancel and returns to the trigger on Escape', () => {
    const concede = renderConcede();
    const trigger = screen.getByTestId('concede-button');
    fireEvent.click(trigger);
    const review = screen.getByRole('group', { name: 'Concede match?' });
    expect(screen.queryByRole('dialog')).toBeNull();
    // It takes the menu's place, as every question that loses a battle does.
    expect(review).toHaveAttribute('data-takes-over');
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(trigger).toHaveAttribute('aria-controls', review.id);
    const cancel = within(review).getByRole('button', { name: 'Cancel' });
    const confirm = within(review).getByTestId('concede-confirm');
    expect(cancel).toHaveFocus();
    expect(confirm).toHaveAccessibleName('Concede Match');
    expect(confirm).toHaveAttribute('data-danger-confirm');
    fireEvent.keyDown(confirm, { key: 'Escape' });
    expect(review).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(concede).not.toHaveBeenCalled();
  });

  it('states the whole-side loss once, before the commit button', () => {
    renderConcede();
    fireEvent.click(screen.getByTestId('concede-button'));
    const scope = screen.getByTestId('concede-confirm-scope');
    expect(scope).toHaveTextContent(
      'Your side loses and all its units withdraw. This cannot be undone.',
    );
    const review = screen.getByRole('group', { name: 'Concede match?' });
    expect(review.textContent?.match(/los(es|s)\b|withdraw/gi)).toEqual([
      'loses',
      'withdraw',
    ]);
    expect(scope.className).toContain('text-tactical-danger');
  });
});
