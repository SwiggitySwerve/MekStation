import { render, screen } from '@testing-library/react';

import { getModeNotice } from '@/lib/multiplayer/modeAvailability';

import { LobbyMatchHeader } from '../LobbyMatchFrame';

it('labels the room code in view and keeps the preview warning available', () => {
  render(<LobbyMatchHeader roomCode="J6UTTY" />);
  expect(screen.getByLabelText('Local room code J6UTTY')).toHaveTextContent(
    'Local Room Code J6UTTY',
  );
  expect(
    screen.getByRole('link', { name: 'Back to Multiplayer' }),
  ).toHaveAttribute('href', '/multiplayer');
  expect(
    screen.getByText('Preview').closest('summary'),
  ).toHaveAccessibleDescription(getModeNotice('hosted')!.sentence);
});

it('shows no room code to a watcher', () => {
  render(<LobbyMatchHeader />);
  expect(screen.queryByText(/Room Code/)).toBeNull();
  expect(screen.queryByLabelText(/Room code/)).toBeNull();
});
