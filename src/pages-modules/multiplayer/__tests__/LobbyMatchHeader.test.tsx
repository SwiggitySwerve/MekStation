import { fireEvent, render, screen } from '@testing-library/react';

import { getModeNotice } from '@/lib/multiplayer/modeAvailability';

import { LobbyMatchHeader } from '../LobbyMatchFrame';

it('labels the room code in view and keeps the preview warning available', () => {
  render(<LobbyMatchHeader roomCode="J6UTTY" />);
  const code = screen.getByRole('group', { name: 'Local room code J6UTTY' });
  expect(code).toHaveTextContent('Local Room Code J6UTTY');
  expect(code).toHaveAccessibleDescription('Join on this computer');
  expect(code).toContainElement(screen.getByText('Join on this computer'));
  expect(
    screen.getByRole('link', { name: 'Back to Multiplayer' }),
  ).toHaveAttribute('href', '/multiplayer');
  const summary = screen.getByTitle('Preview · May Stop Early');
  expect(summary).toHaveAccessibleName('Preview · May Stop Early');
  expect(summary.querySelector('[data-icon-name="warning"]')).not.toBeNull();
  expect(screen.getByText('Preview · May Stop Early')).not.toHaveClass(
    'sr-only',
  );
  expect(
    screen.getByRole('link').querySelector('[data-icon-name="sign-out"]'),
  ).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Copy Room Code' })).toBeVisible();
  expect(summary).toHaveAccessibleDescription(
    getModeNotice('hosted')!.sentence,
  );
  const warning = screen.getByText(getModeNotice('hosted')!.sentence);
  expect(warning).not.toBeVisible();
  fireEvent.click(summary);
  expect(warning).toBeVisible();
});

it('does not warn that a finished battle may stop early', () => {
  render(<LobbyMatchHeader finished />);
  expect(screen.getByText('Preview').closest('summary')).toHaveTextContent(
    /^Preview$/,
  );
});

it('shows no room code to a watcher', () => {
  render(<LobbyMatchHeader />);
  expect(screen.queryByText(/Room Code/)).toBeNull();
  expect(screen.queryByText('Join on this computer')).toBeNull();
  expect(screen.queryByLabelText(/Room code/)).toBeNull();
});
