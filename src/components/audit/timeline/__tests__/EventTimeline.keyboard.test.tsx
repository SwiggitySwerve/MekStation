/**
 * Keyboard access for the All Events timeline list.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { EventCategory, type IBaseEvent } from '@/types/events';

import { EventTimeline } from '../EventTimeline';

function makeEvent(
  id: string,
  sequence: number,
  category: EventCategory,
  type: string,
): IBaseEvent {
  return {
    id,
    sequence,
    timestamp: '2026-11-16T12:00:00.000Z',
    category,
    type,
    payload: {},
    context: {},
  };
}

const EVENTS: readonly IBaseEvent[] = [
  makeEvent('evt-1', 1, EventCategory.Game, 'game.attack_declared'),
  makeEvent('evt-2', 2, EventCategory.Campaign, 'campaign.mission_started'),
  makeEvent('evt-3', 3, EventCategory.Pilot, 'pilot.skill_improved'),
];

const EXPECTED_NAMES = [
  /attack declared/i,
  /mission started/i,
  /skill improved/i,
];

describe('EventTimeline keyboard interaction', () => {
  it('reaches each actionable event by Tab with a name that includes its event type', async () => {
    const user = userEvent.setup();
    render(<EventTimeline events={EVENTS} onEventClick={jest.fn()} />);

    for (const name of EXPECTED_NAMES) {
      await user.tab();
      const focused = document.activeElement as HTMLElement;
      expect(focused).toBe(screen.getByRole('button', { name }));
    }
  });

  it.each([
    ['Enter', '{Enter}'],
    ['Space', ' '],
  ])(
    'activates exactly once with the focused event on %s',
    async (_label, key) => {
      const user = userEvent.setup();
      const onEventClick = jest.fn();
      render(<EventTimeline events={EVENTS} onEventClick={onEventClick} />);

      screen.getByRole('button', { name: /mission started/i }).focus();
      await user.keyboard(key);

      expect(onEventClick).toHaveBeenCalledTimes(1);
      expect(onEventClick).toHaveBeenCalledWith(EVENTS[1]);
    },
  );

  it('keeps events inert when the timeline has no event action', async () => {
    const user = userEvent.setup();
    render(<EventTimeline events={EVENTS} />);

    expect(screen.queryAllByRole('button')).toHaveLength(0);
    await user.tab();
    expect(document.activeElement).toBe(document.body);
  });
});
