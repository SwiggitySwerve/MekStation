import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';

import {
  makeEvent,
  makeStandardGameCreatedEvent,
} from '@/hooks/replay/__tests__/useHexMapStateFromEvents.test-helpers';
import { GameEventType, type IGameEvent } from '@/types/gameplay';

import { KeyMomentList } from '../KeyMomentList';

const opening = makeStandardGameCreatedEvent();
// Two neighbouring hits, then one a long way further on.
const recording = [
  opening,
  ...[2, 3, 90].map((sequence) =>
    makeEvent({
      id: `hit-${sequence}`,
      sequence,
      turn: 1,
      type: GameEventType.PilotHit,
      payload: {},
    }),
  ),
];

function renderList(events: readonly IGameEvent[], currentIndex: number) {
  const onSelect = jest.fn();
  render(
    <KeyMomentList
      events={events}
      currentIndex={currentIndex}
      onSelect={onSelect}
    />,
  );
  return onSelect;
}

it('offers no list for a recording without key moments', () => {
  renderList([opening], 0);
  expect(screen.queryByRole('button')).toBeNull();
});

it('reaches each of two neighbouring hits and returns to its button', () => {
  const onSelect = renderList(recording, 0);
  const button = screen.getByRole('button', { name: 'Key Moments' });
  for (const [name, index] of [
    ['Pilot Hit — Turn 1 · Event 2', 1],
    ['Pilot Hit — Turn 1 · Event 3', 2],
  ] as const) {
    button.focus();
    fireEvent.click(button);
    fireEvent.click(screen.getByRole('button', { name }));
    expect(onSelect).toHaveBeenLastCalledWith(index);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(button).toHaveFocus();
  }
});

it.each([
  [0, 2, false],
  [2, 3, true],
])(
  'opened at event index %i, starts on the hit at event %i',
  (currentIndex, event, current) => {
    renderList(recording, currentIndex);
    fireEvent.click(screen.getByRole('button', { name: 'Key Moments' }));
    const near = screen.getByRole('button', {
      name: new RegExp(`Event ${event}$`),
    });
    expect(near).toHaveFocus();
    expect(near.getAttribute('aria-current')).toBe(current ? 'true' : null);
  },
);
