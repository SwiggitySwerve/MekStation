import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';

import type { IPlayerToken } from '@/types/multiplayer/Player';

import { CreateMultiplayerMatchBodySchema } from '@/lib/api/securitySchemas';
import {
  NEW_MATCH_DRAFT,
  updateMatchDraft,
} from '@/lib/multiplayer/client/matchDraft';
import { modeAvailability } from '@/lib/multiplayer/modeAvailability';

const router = { push: jest.fn(async () => true) };
jest.mock('next/router', () => ({ useRouter: () => router }));
jest.mock('@/components/multiplayer/AwayGames', () => ({
  AwayGames: () => <div data-testid="away-games" />,
}));
jest.mock('@/components/multiplayer/CreateMatchForm', () => ({
  CreateMatchForm: ({ onSubmit }: { onSubmit: () => void }) => (
    <button onClick={onSubmit}>Submit Form</button>
  ),
}));
jest.mock('@/components/multiplayer/JoinMatchForm', () => ({
  JoinMatchForm: () => <div data-testid="join-match-form" />,
}));
jest.mock('@/components/multiplayer/MatchBrowser', () => ({
  MatchBrowser: () => <div data-testid="match-browser" />,
}));
jest.mock('@/components/multiplayer/MatchHistory', () => ({
  MatchHistory: () => <div data-testid="match-history" />,
}));
jest.mock('@/types/multiplayer/Player', () => ({
  ...jest.requireActual<object>('@/types/multiplayer/Player'),
  decodeTokenFromWire: jest.fn(),
}));

import MultiplayerHubPage from '@/pages/multiplayer/index';
import { decodeTokenFromWire } from '@/types/multiplayer/Player';

describe('MultiplayerHubPage vault gate', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
    jest.restoreAllMocks();
  });
  it.each(['preview', 'available'] as const)(
    'discloses hosted availability for %s',
    (status) => {
      jest.replaceProperty(modeAvailability.hosted, 'status', status);
      render(<MultiplayerHubPage />);
      if (status === 'available') {
        expect(
          screen.queryByText(modeAvailability.hosted.sentence),
        ).not.toBeInTheDocument();
      } else {
        expect(
          screen.getByText(modeAvailability.hosted.sentence),
        ).toBeVisible();
      }
    },
  );
  it('asks for the password, says why and links to the first-time setup', () => {
    render(<MultiplayerHubPage />);

    // Match history is the player's own, so it waits for the sign-in.
    expect(screen.queryByTestId('match-history')).toBeNull();
    expect(screen.getByLabelText('Vault Password')).toHaveAccessibleDescription(
      'Your vault password shows the other players that it is you. Once it is typed, joining or creating a match also signs you in.',
    );
    expect(
      screen.getByRole('link', { name: /set up your identity/i }),
    ).toHaveAttribute('href', '/settings#vault');
  });

  const signIn = (status: number, body: object) => {
    const fetchMock = jest.fn(async () => ({
      ok: status < 400,
      status,
      json: async () => body,
    }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    render(<MultiplayerHubPage />);
    fireEvent.change(screen.getByLabelText('Vault Password'), {
      target: { value: 'a password' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));
    return fetchMock;
  };

  it('offers Sign In only once a password is typed', () => {
    render(<MultiplayerHubPage />);
    const button = screen.getByRole('button', { name: 'Sign In' });
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Vault Password'), {
      target: { value: 'a password' },
    });
    expect(button).toBeEnabled();
  });

  it('takes no space once the player is signed in', async () => {
    jest
      .mocked(decodeTokenFromWire)
      .mockReturnValue({ playerId: 'p1' } as IPlayerToken);
    const fetchMock = signIn(200, {
      token: 'wire',
      playerId: 'p1',
      displayName: 'Hana',
    });

    await waitFor(() =>
      expect(screen.queryByLabelText('Vault Password')).toBeNull(),
    );
    expect(screen.queryByRole('heading', { name: 'Sign In' })).toBeNull();
    expect(screen.getByTestId('match-history')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('creates a match with hidden information without naming a unit', async () => {
    jest
      .mocked(decodeTokenFromWire)
      .mockReturnValue({ playerId: 'p1' } as IPlayerToken);
    updateMatchDraft({ ...NEW_MATCH_DRAFT, hiddenInformation: 'identified' });
    const fetchMock = signIn(200, {
      token: 'wire',
      playerId: 'p1',
      displayName: 'Hana',
      meta: { roomCode: 'ROOM01' },
    });
    await waitFor(() =>
      expect(screen.queryByLabelText('Vault Password')).toBeNull(),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Submit Form' }));
    await waitFor(() =>
      expect(router.push).toHaveBeenCalledWith('/multiplayer/lobby/ROOM01'),
    );
    const [url, init] = (
      fetchMock.mock.calls as unknown as [string, RequestInit][]
    )[1];
    expect(url).toBe('/api/multiplayer/matches');
    const body = CreateMultiplayerMatchBodySchema.parse(
      JSON.parse(String(init.body)),
    );
    expect(body.config).toMatchObject({
      fogOfWar: true,
      fogDetail: 'identified',
    });
    expect(body.unitBootstrap).toBeUndefined();
    updateMatchDraft({ hiddenInformation: undefined });
  });

  it('names a wrong password at its field and returns there', async () => {
    signIn(401, { error: 'Wrong password' });

    const field = screen.getByLabelText('Vault Password');
    await waitFor(() => expect(field).toBeInvalid());
    expect(field).toHaveAccessibleDescription(/Wrong password/);
    expect(field).toHaveFocus();
  });
});
