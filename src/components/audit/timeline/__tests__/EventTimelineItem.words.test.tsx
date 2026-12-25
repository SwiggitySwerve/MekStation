/** The standard words of a recorded event are icons; names are not touched. */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';

import { EventCategory, type IBaseEvent } from '@/types/events';

import { EventTimelineItem } from '../EventTimelineItem';

it.each([
  ['damage_applied', { damage: 5 }, 'impact impact', 'Damage Applied 5 damage'],
  ['turn_started', {}, 'clock', 'Turn Started'],
  ['phase_changed', { result: 'victory' }, 'step-forward trophy', 'victory'],
  [
    'unit_destroyed',
    { name: 'Heat Sink Destroyed' },
    'destroyed',
    'Heat Sink Destroyed',
  ],
])('shows %s with its icons', (type, payload, icons, said) => {
  const event: IBaseEvent = {
    id: type,
    sequence: 1,
    timestamp: '2026-11-16T12:00:00.000Z',
    category: EventCategory.Game,
    type,
    payload,
    context: {},
  };
  render(<EventTimelineItem event={event} />);
  const row = screen.getByTitle('Battle');
  expect(
    Array.from(row.querySelectorAll('[data-icon-name]'), (icon) =>
      icon.getAttribute('data-icon-name'),
    )
      // The first is the icon of the row.
      .slice(1)
      .join(' '),
  ).toBe(icons);
  expect(row).toHaveTextContent(said);
});
