/**
 * Create Encounter page: after a successful create, the page opens the
 * new encounter's detail page; Cancel returns to the encounter list.
 */

import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

const mockRouterPush = jest.fn();
jest.mock('next/router', () => ({
  useRouter: () => ({
    push: mockRouterPush,
    query: {},
    pathname: '/gameplay/encounters/create',
  }),
}));

const mockShowToast = jest.fn();
jest.mock('@/components/shared/Toast', () => ({
  useToast: () => ({ showToast: mockShowToast }),
}));

import CreateEncounterPage from '@/pages/gameplay/encounters/create';
import { useEncounterStore } from '@/stores/useEncounterStore';

const mockCreateEncounter = jest.fn<Promise<string | null>, [unknown]>();

beforeEach(() => {
  jest.clearAllMocks();
  useEncounterStore.setState({
    isLoading: false,
    error: null,
    createEncounter: mockCreateEncounter,
  });
});

async function submitNamed(name: string): Promise<void> {
  render(<CreateEncounterPage />);
  await userEvent.type(screen.getByTestId('encounter-name-input'), name);
  await act(async () => {
    await userEvent.click(screen.getByTestId('submit-encounter-btn'));
  });
  await waitFor(() => expect(mockCreateEncounter).toHaveBeenCalledTimes(1));
}

describe('CreateEncounterPage navigation', () => {
  it('opens the created encounter', async () => {
    mockCreateEncounter.mockResolvedValue('enc-1');
    await submitNamed('Ridge Fight');
    await waitFor(() =>
      expect(mockRouterPush).toHaveBeenCalledWith('/gameplay/encounters/enc-1'),
    );
  });

  it('escapes a created encounter id with path and query characters', async () => {
    mockCreateEncounter.mockResolvedValue('enc/1 #a?b');
    await submitNamed('Ridge Fight');
    await waitFor(() =>
      expect(mockRouterPush).toHaveBeenCalledWith(
        '/gameplay/encounters/enc%2F1%20%23a%3Fb',
      ),
    );
  });

  it('stays on the page when the create fails', async () => {
    mockCreateEncounter.mockResolvedValue(null);
    await submitNamed('Ridge Fight');
    await waitFor(() =>
      expect(mockShowToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: 'error' }),
      ),
    );
    expect(mockRouterPush).not.toHaveBeenCalled();
  });

  it('creates from the template chosen with the keyboard', async () => {
    mockCreateEncounter.mockResolvedValue('enc-1');
    const user = userEvent.setup();
    render(<CreateEncounterPage />);
    await user.type(screen.getByTestId('encounter-name-input'), 'Ridge Fight');
    const duel = screen.getByRole('button', { name: 'Duel' });
    duel.focus();
    await user.keyboard('{Enter}');
    expect(duel.getAttribute('aria-pressed')).toBe('true');

    await user.click(screen.getByTestId('submit-encounter-btn'));
    await waitFor(() =>
      expect(mockCreateEncounter).toHaveBeenCalledWith(
        expect.objectContaining({ template: 'duel' }),
      ),
    );
  });

  it('returns to the encounter list on cancel', async () => {
    render(<CreateEncounterPage />);
    await userEvent.click(screen.getByTestId('cancel-btn'));
    expect(mockRouterPush).toHaveBeenCalledWith('/gameplay/encounters');
  });
});
