/**
 * An opened event shows what led to it and what followed, from everything
 * there is and not only the listed rows.
 */
import '@testing-library/jest-dom';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { EventCategory, type IBaseEvent } from '@/types/events';

import { eventChain } from '../eventChain';
import { EventTimeline } from '../EventTimeline';

function note(id: string, causedBy?: string): IBaseEvent {
  return {
    id,
    sequence: 1,
    timestamp: '2026-11-16T12:00:00.000Z',
    category: EventCategory.Campaign,
    type: 'campaign.battle',
    payload: { message: `Note ${id}` },
    context: {},
    ...(causedBy && {
      causedBy: { eventId: causedBy, relationship: 'triggered' as const },
    }),
  };
}

const HISTORY = [
  note('battle'),
  note('ending', 'battle'),
  note('payment', 'ending'),
  note('standing', 'ending'),
];

const section = (name: string) => within(screen.getByRole('region', { name }));

it('shows the steps back and what followed, unlisted events included', async () => {
  render(
    <EventTimeline
      events={[HISTORY[1]]}
      history={HISTORY}
      selectedEventId="ending"
    />,
  );
  expect(section('What Led to This').getByText('Note battle')).toBeVisible();
  const followed = section('What Followed');
  expect(followed.getByText('Note payment')).toBeVisible();
  expect(followed.getByText('Note standing')).toBeVisible();
});

it('opens a step of the chain in place', async () => {
  render(
    <EventTimeline
      events={[HISTORY[2]]}
      history={HISTORY}
      selectedEventId="payment"
      onEventClick={() => undefined}
    />,
  );
  const led = section('What Led to This');
  expect(led.queryByText(/^Recorded/)).not.toBeInTheDocument();
  await userEvent.click(led.getByRole('button', { name: /Note battle/ }));
  expect(led.getByText(/^Recorded/)).toBeVisible();
});

it('says a trimmed cause is an earlier event', () => {
  render(
    <EventTimeline events={[note('late', 'gone')]} selectedEventId="late" />,
  );
  expect(
    section('What Led to This').getByText('an earlier event'),
  ).toBeVisible();
});

it('ends where causes lead round in a circle', () => {
  const round = [note('a', 'b'), note('b', 'a')];
  const { causes, followers, startsEarlier } = eventChain(round[0], round);
  expect(causes.map(({ id }) => id)).toEqual(['b']);
  expect(followers).toEqual([]);
  expect(startsEarlier).toBe(false);
});
