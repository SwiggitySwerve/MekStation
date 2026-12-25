import { fireEvent, render, screen } from '@testing-library/react';

import { DamagedMatch } from '../DamagedMatch';

const fetchMock = jest.fn();
beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock;
});
const answer = (body: object, ok = true) =>
  fetchMock.mockResolvedValueOnce({ ok, json: async () => body });

it('names the entry to the host and saves the sound part', async () => {
  answer({ damage: 'Entry 7 is missing.', intact: 7 });
  render(<DamagedMatch matchId="m1" wireToken="wire" />);
  expect(await screen.findByText(/Entry 7 is missing/)).toBeInTheDocument();
  answer({ error: 'The replay could not be saved.' }, false);
  fireEvent.click(
    screen.getByRole('button', { name: 'Save the Undamaged Part' }),
  );
  expect(
    await screen.findByText('The replay could not be saved.'),
  ).toBeInTheDocument();
  answer({ damage: 'Entry 7 is missing.', intact: 7 });
  fireEvent.click(
    screen.getByRole('button', { name: 'Save the Undamaged Part' }),
  );
  expect(
    await screen.findByRole('link', { name: 'Open the Replay Library' }),
  ).toHaveAttribute('href', '/replay-library');
  expect(fetchMock).toHaveBeenLastCalledWith(
    '/api/multiplayer/matches/m1/damage',
    expect.objectContaining({
      method: 'POST',
      headers: { Authorization: 'Bearer wire' },
    }),
  );
});

it('speaks of a single sound entry in the singular', async () => {
  answer({ damage: 'Entry 1 is missing.', intact: 1 });
  render(<DamagedMatch matchId="m1" wireToken="wire" />);
  expect(
    await screen.findByText(
      'The entry before the damage is fine. You can keep it as a replay.',
    ),
  ).toBeInTheDocument();
});

it('offers a guest only the way back', async () => {
  answer({ error: 'You host no such battle.' }, false);
  render(<DamagedMatch matchId="m1" wireToken="wire" />);
  expect(
    await screen.findByText(/record on the host's computer is damaged/),
  ).toBeInTheDocument();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
  expect(
    screen.getByRole('link', { name: 'Back to Multiplayer' }),
  ).toBeInTheDocument();
});
