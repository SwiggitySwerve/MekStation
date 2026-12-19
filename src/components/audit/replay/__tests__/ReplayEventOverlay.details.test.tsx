/** @spec openspec/specs/audit-timeline/spec.md */
import { render, screen } from '@testing-library/react';

import { EventCategory, type IBaseEvent } from '@/types/events';

import { ReplayEventOverlay } from '../ReplayEventOverlay';

function show(payload: unknown) {
  const event: IBaseEvent = {
    id: 'move',
    type: 'movement_declared',
    category: EventCategory.Game,
    timestamp: '2026-12-16T00:00:00.000Z',
    sequence: 1,
    context: {},
    payload,
  };
  render(<ReplayEventOverlay position="inline" event={event} />);
}

it('shows both endpoints of a movement in current event details', () => {
  show({ unitId: 'atlas', from: { q: 0, r: -2 }, to: { q: -1, r: 0 } });
  expect(screen.getByText('from:').parentElement).toHaveTextContent('(0, -2)');
  expect(screen.getByText('to:').parentElement).toHaveTextContent('(-1, 0)');
});

it('keeps incomplete coordinates and arbitrary nested details summarized', () => {
  show({
    from: { q: 0 },
    to: { q: 0.3, r: 1 },
    details: { nested: 'hidden field' },
  });
  expect(screen.getAllByText('{...}')).toHaveLength(3);
  expect(screen.queryByText('hidden field')).toBeNull();
});
