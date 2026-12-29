import { fireEvent, render, screen } from '@testing-library/react';

import { getModeNotice } from '@/lib/multiplayer/modeAvailability';

import { LobbyMatchHeader } from '../LobbyMatchFrame';

it('labels the room code in view and keeps the preview warning available', () => {
  render(<LobbyMatchHeader roomCode="J6UTTY" />);
  const code = screen.getByRole('group', { name: 'Local room code J6UTTY' });
  expect(code).toHaveTextContent('Local Room Code J6UTTY');
  expect(code).toHaveAccessibleDescription('This computer only');
  expect(code).toContainElement(screen.getByText('This computer only'));
  expect(
    screen.getByRole('link', { name: 'Back to Multiplayer' }),
  ).toHaveAttribute('href', '/multiplayer');
  const summary = screen.getByTitle('Preview · May Stop Early');
  expect(summary).toHaveAccessibleName('Preview · May Stop Early');
  expect(summary.querySelector('[data-icon-name="warning"]')).not.toBeNull();
  expect(screen.getByText('Preview · May Stop Early')).toHaveClass('sr-only');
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
  expect(screen.queryByText('This computer only')).toBeNull();
  expect(screen.queryByLabelText(/Room code/)).toBeNull();
});
