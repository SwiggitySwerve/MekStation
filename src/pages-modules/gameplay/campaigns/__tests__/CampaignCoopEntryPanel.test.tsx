import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import React from 'react';

import type {
  ICampaignSyncTransport,
  ICampaignSyncWebSocket,
  IConnectCampaignSyncOptions,
} from '@/lib/campaign/coop/campaignSyncTransport';

import {
  _resetCampaignSyncTransportsForTest,
  connectCampaignSyncTransport,
  getActiveCampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import { modeAvailability } from '@/lib/multiplayer/modeAvailability';
import { useCampaignMirrorStore } from '@/lib/p2p/campaignMirrorStore';
import {
  openIdentity,
  protectIdentity,
} from '@/stores/__tests__/identity.test-helpers';
import { noteOpenCampaign } from '@/stores/campaign/campaignVisit';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';

import { CampaignCoopEntryPanel } from '../CampaignCoopEntryPanel';

const mockRouterPush = jest.fn();
const mockFetch = jest.fn();

jest.mock('next/router', () => ({
  useRouter: () => ({ push: mockRouterPush }),
}));

jest.mock('@/components/ui', () => ({
  ...jest.requireActual('@/components/ui'),
  Button: ({
    children,
    variant: _variant,
    ...props
  }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: string }) => (
    <button {...props}>{children}</button>
  ),
}));

const mockCreateCampaign = jest.fn(() => 'campaign-host');
const mockGetCampaign = jest.fn<unknown, []>(() => null);
const mockUpdateCampaign = jest.fn();
const mockCreateGuestMirrorCampaign = jest.fn(() => 'guest-campaign-1');
const mockCampaignSetState = jest.fn();
const mockPersistenceSetState = jest.fn();
const mockPersistenceReset = jest.fn();
const mockPersistenceRestore = jest.fn((snapshot: unknown) => {
  mockPersistenceSetState(snapshot);
});
let mockPreviousCampaign: { id: string } | null = null;
let mockEditSeq = 0;

jest.mock('@/stores/campaign/useCampaignStore', () => ({
  useCampaignStore: () => ({
    setState: mockCampaignSetState,
    getState: () => ({
      campaign: mockPreviousCampaign,
      createCampaign: mockCreateCampaign,
      getCampaign: mockGetCampaign,
      updateCampaign: mockUpdateCampaign,
      createGuestMirrorCampaign: mockCreateGuestMirrorCampaign,
    }),
  }),
}));

const mockLoadCampaign = jest.fn(async (_id: string) => true);
const mockSaveCampaign = jest.fn(async () => ({
  status: 'saved' as const,
  record: { campaignId: 'campaign-host' } as never,
  retriedConflict: false,
}));

jest.mock('@/stores/campaign/useCampaignPersistenceStore', () => ({
  hasUnsettledCampaignPersistence: () => false,
  useCampaignPersistenceStore: {
    setState: (...args: unknown[]) => mockPersistenceSetState(...args),
    getState: () => ({
      campaignId: 'campaign-host',
      editSeq: mockEditSeq,
      saveCampaign: mockSaveCampaign,
      loadCampaign: mockLoadCampaign,
      reset: mockPersistenceReset,
      restoreAfterFailedCreation: mockPersistenceRestore,
    }),
  },
}));

jest.mock('@/lib/campaign/coop/campaignAuthoritativeState', () => ({
  buildCampaignAuthoritativeState: jest.fn(() => ({})),
}));

jest.mock('@/stores/campaign/useCampaignRosterStore', () => ({
  useCampaignRosterStore: {
    getState: () => ({ units: [] }),
  },
}));

interface IEntrySocket extends ICampaignSyncWebSocket {
  inject(message: unknown): void;
}
const mockEntrySockets: IEntrySocket[] = [];
function mockEntrySocket(): IEntrySocket {
  const socket: IEntrySocket = {
    readyState: 1,
    onopen: null,
    onmessage: null,
    onerror: null,
    onclose: null,
    send: () => undefined,
    close() {
      socket.readyState = 3;
      socket.onclose?.({});
    },
    inject(message: unknown) {
      socket.onmessage?.({ data: JSON.stringify(message) });
    },
  };
  mockEntrySockets.push(socket);
  return socket;
}

// The real transport, registry and seat follower over in-file sockets: only
// the direct guest creator is wrapped, to record its options.
const mockConnectGuest = jest.fn();
jest.mock('@/lib/campaign/coop/campaignSyncTransport', () => {
  const actual = jest.requireActual(
    '@/lib/campaign/coop/campaignSyncTransport',
  );
  return {
    ...actual,
    connectCampaignSyncTransport: (options: IConnectCampaignSyncOptions) => {
      mockConnectGuest(options);
      return actual.connectCampaignSyncTransport({
        ...options,
        socketFactory: options.socketFactory ?? (() => mockEntrySocket()),
      });
    },
  };
});

// A live token: the shared mint adapter refuses expired or disagreeing tokens.
const mockLiveToken = {
  playerId: 'pid_host',
  issuedAt: new Date(Date.now() - 1_000).toISOString(),
  expiresAt: new Date(Date.now() + 50 * 60_000).toISOString(),
  publicKey: 'public-key',
  signature: 'signature',
};
function mintBody(displayName: string) {
  return {
    token: 'wire-token',
    playerId: mockLiveToken.playerId,
    displayName,
    expiresAt: mockLiveToken.expiresAt,
  };
}

jest.mock('@/types/multiplayer/Player', () => ({
  ...jest.requireActual('@/types/multiplayer/Player'),
  decodeTokenFromWire: jest.fn(() => mockLiveToken),
}));

beforeEach(protectIdentity);

/** Why the join was refused: at a field, or by itself when no field is wrong. */
const joinRefusal = () => {
  const dialog = screen.queryByTestId('join-coop-dialog');
  return dialog && within(dialog).queryByRole('alert');
};
const findJoinRefusal = () =>
  within(screen.getByTestId('join-coop-dialog')).findByRole('alert');

describe('CampaignCoopEntryPanel onboarding affordances', () => {
  beforeEach(() => {
    mockPreviousCampaign = null;
    mockEditSeq = 0;
    mockRouterPush.mockReset();
    mockFetch.mockReset();
    mockCreateCampaign.mockClear();
    mockGetCampaign.mockReset().mockReturnValue(null);
    mockUpdateCampaign.mockClear();
    mockSaveCampaign.mockClear().mockResolvedValue({
      status: 'saved' as const,
      record: { campaignId: 'campaign-host' } as never,
      retriedConflict: false,
    });
    global.fetch = mockFetch as unknown as typeof fetch;
  });

  function serveCreationRequests(
    matchResponse: () => Promise<Response>,
    deleteResponse: () => Promise<Response> = async () =>
      ({ ok: true, status: 204 }) as Response,
  ): void {
    mockGetCampaign.mockReturnValue({ id: 'campaign-host' });
    mockFetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/multiplayer/auth/token') {
        return {
          ok: true,
          status: 200,
          json: async () => mintBody('Host'),
        } as Response;
      }
      if (url === '/api/multiplayer/matches') return matchResponse();
      if (init?.method === 'DELETE') return deleteResponse();
      return { ok: false, status: 404, json: async () => ({}) } as Response;
    });
  }

  /** The one message for a campaign that is still to be removed. */
  const LEFT_OVER =
    /^Unfinished Campaign Not RemovedCo-op did not start, and its new campaign may still be on the server\. Check that MekStation is running, then remove it to create another\./;

  function submitCreation(onCleanupOwed?: (owed: boolean) => void): void {
    render(<CampaignCoopEntryPanel onCleanupOwed={onCleanupOwed} />);
    fireEvent.click(screen.getByTestId('create-coop-campaign-btn'));
    fireEvent.change(screen.getByTestId('create-coop-password-input'), {
      target: { value: 'vault-password' },
    });
    fireEvent.click(screen.getByTestId('create-coop-submit-btn'));
  }

  function deletedCampaignUrls(): string[] {
    return mockFetch.mock.calls
      .filter(([, init]) => init?.method === 'DELETE')
      .map(([url]) => String(url));
  }

  const refusedMatch = async (): Promise<Response> =>
    ({
      ok: false,
      status: 500,
      json: async () => ({ error: 'Room creation failed' }),
    }) as Response;

  /** What a crash of the server becomes. */
  const REFUSED =
    'The campaign could not be opened for others. Check that MekStation is running, then try again.';

  const createdMatch = async (): Promise<Response> =>
    ({
      ok: true,
      status: 201,
      json: async () => ({
        matchId: 'match-1',
        roomCode: 'ROOMAA',
        meta: { roomCode: 'ROOMAA' },
      }),
    }) as Response;

  it('deletes only the campaign saved by this attempt and restores the pre-existing campaign', async () => {
    mockPreviousCampaign = { id: 'pre-existing-campaign' };
    serveCreationRequests(refusedMatch);
    submitCreation();
    await screen.findByTestId('create-coop-unavailable');
    await waitFor(() =>
      expect(deletedCampaignUrls()).toEqual(['/api/campaigns/campaign-host']),
    );
    expect(mockCampaignSetState).toHaveBeenCalledWith(
      expect.objectContaining({ campaign: mockPreviousCampaign }),
    );
    expect(mockPersistenceReset).toHaveBeenCalledTimes(1);
    expect(mockPersistenceSetState).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('create-coop-submit-btn')).toBeEnabled();

    fireEvent.click(screen.getByTestId('create-coop-submit-btn'));
    await waitFor(() => expect(deletedCampaignUrls()).toHaveLength(2));
    expect(mockCreateCampaign).toHaveBeenCalledTimes(2);
  });

  it('never deletes a pre-existing id returned by a mismatched save acknowledgement', async () => {
    mockPreviousCampaign = { id: 'pre-existing-campaign' };
    mockSaveCampaign.mockResolvedValueOnce({
      status: 'saved',
      record: { campaignId: 'pre-existing-campaign' } as never,
      retriedConflict: false,
    });
    serveCreationRequests(refusedMatch);
    submitCreation();
    const errorNotice = await screen.findByTestId('create-coop-unavailable');
    expect(errorNotice).toHaveTextContent('confirmed another campaign');
    expect(deletedCampaignUrls()).toEqual([]);
    expect(
      mockFetch.mock.calls.some(([url]) => url === '/api/multiplayer/matches'),
    ).toBe(false);
  });

  it('leaves the later save in place when the server reports the campaign changed', async () => {
    serveCreationRequests(
      refusedMatch,
      async () => ({ ok: false, status: 412 }) as Response,
    );
    submitCreation();
    const error = await screen.findByTestId('create-coop-unavailable');
    expect(mockFetch).toHaveBeenCalledWith('/api/campaigns/campaign-host', {
      method: 'DELETE',
      headers: { 'If-Match': expect.stringMatching(/^"[0-9a-f]{64}"$/) },
    });
    expect(error).not.toHaveTextContent(/unfinished|remove/i);
    expect(mockCampaignSetState).not.toHaveBeenCalled();
    expect(mockPersistenceReset).not.toHaveBeenCalled();
  });

  it('keeps an edit in the new campaign made while the room was opening', async () => {
    serveCreationRequests(async () => {
      mockEditSeq += 1;
      return refusedMatch();
    });
    submitCreation();
    await screen.findByTestId('create-coop-unavailable');
    expect(deletedCampaignUrls()).toEqual([]);
    expect(mockCampaignSetState).not.toHaveBeenCalled();
  });

  it('leaves the campaign alone after a different window wrote the browser copy', async () => {
    const key = 'open-campaign-writer';
    serveCreationRequests(async () => {
      localStorage.setItem(
        key,
        JSON.stringify({
          window: 'other',
          stamp: 'another-write',
          campaignId: 'campaign-b',
          unsaved: false,
        }),
      );
      return refusedMatch();
    });
    try {
      submitCreation();
      await screen.findByTestId('create-coop-unavailable');
      expect(deletedCampaignUrls()).toEqual([]);
      expect(mockCampaignSetState).not.toHaveBeenCalled();
    } finally {
      localStorage.removeItem(key);
    }
  });

  it('restores persistence through its named action after reset and campaign restore', async () => {
    mockPreviousCampaign = { id: 'pre-existing-campaign' };
    serveCreationRequests(refusedMatch);
    submitCreation();
    await screen.findByTestId('create-coop-unavailable');
    expect(mockPersistenceRestore).toHaveBeenCalledTimes(1);
    expect(mockPersistenceRestore).toHaveBeenCalledWith(
      expect.objectContaining({
        campaignId: 'campaign-host',
        saveCampaign: mockSaveCampaign,
        reset: mockPersistenceReset,
        restoreAfterFailedCreation: mockPersistenceRestore,
      }),
    );
    expect(mockPersistenceReset.mock.invocationCallOrder[0]).toBeLessThan(
      mockCampaignSetState.mock.invocationCallOrder[0],
    );
    expect(mockCampaignSetState.mock.invocationCallOrder[0]).toBeLessThan(
      mockPersistenceRestore.mock.invocationCallOrder[0],
    );
    expect(deletedCampaignUrls()).toEqual(['/api/campaigns/campaign-host']);
  });

  it('restores local state after a refused save without deleting an unacknowledged campaign', async () => {
    mockPreviousCampaign = { id: 'pre-existing-campaign' };
    mockSaveCampaign.mockResolvedValueOnce({
      status: 'error',
      errorMessage: 'Save refused',
    } as never);
    serveCreationRequests(refusedMatch);
    submitCreation();
    expect(
      await screen.findByTestId('create-coop-unavailable'),
    ).toHaveTextContent('Save refused');
    expect(deletedCampaignUrls()).toEqual([]);
    expect(mockCampaignSetState).toHaveBeenCalledWith(
      expect.objectContaining({ campaign: mockPreviousCampaign }),
    );
  });

  it('surfaces cleanup failure and retries cleanup before allowing another creation', async () => {
    const cleanupResponse = jest
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 500 })
      .mockResolvedValue({ ok: true, status: 204 });
    serveCreationRequests(refusedMatch, cleanupResponse);
    submitCreation();
    const failure = await screen.findByTestId('create-coop-unavailable');
    expect(failure).toHaveTextContent(LEFT_OVER);
    const submit = screen.getByTestId('create-coop-submit-btn');
    expect(submit).toHaveTextContent('Remove Unfinished Campaign');
    expect(mockCampaignSetState).not.toHaveBeenCalled();
    fireEvent.click(submit);
    await waitFor(() => expect(mockCampaignSetState).toHaveBeenCalledTimes(1));
    expect(cleanupResponse).toHaveBeenCalledTimes(2);
    expect(mockCreateCampaign).toHaveBeenCalledTimes(1);
    // Then the form is back, with the reason that was held back.
    expect(submit).toHaveTextContent('Create Campaign');
    expect(submit).toBeEnabled();
    expect(screen.getByTestId('create-coop-unavailable')).toHaveTextContent(
      REFUSED,
    );
    expect(screen.getByLabelText('Start Era')).toBeVisible();
  });

  it('shows only what is left to do while an unfinished campaign is there', async () => {
    let answer!: (response: Response) => void;
    const cleanupResponse = jest
      .fn<Promise<Response>, []>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockReturnValueOnce(
        new Promise((resolve) => {
          answer = resolve;
        }),
      );
    serveCreationRequests(async () => {
      // Cleared meanwhile: the date is hidden, so it must not stop the removal.
      fireEvent.change(screen.getByLabelText('Start Date'), {
        target: { value: '' },
      });
      return refusedMatch();
    }, cleanupResponse);
    submitCreation();
    await screen.findByRole('alert');
    const dialog = screen.getByTestId('create-coop-dialog');
    // One message in the words of the app: none of the form or the browser.
    expect(dialog.querySelectorAll('input, select')).toHaveLength(0);
    expect(within(dialog).queryByText('Co-op Preview Limits')).toBeNull();
    expect(dialog).not.toHaveTextContent(
      /fetch|cleanup|error \d|Room creation/i,
    );
    const submit = screen.getByTestId('create-coop-submit-btn');
    expect(submit).toBeEnabled();

    submit.focus();
    fireEvent.click(submit);
    expect(submit).toBeDisabled();
    expect(submit).toHaveTextContent('Removing…');
    expect(within(dialog).getByRole('status')).toHaveTextContent(
      'Removing Unfinished CampaignWaiting for the server…',
    );
    // A browser drops the focus of a button that is switched off.
    submit.blur();
    await act(async () => answer({ ok: false, status: 500 } as Response));
    expect(screen.getByRole('alert')).toHaveTextContent(LEFT_OVER);
    expect(submit).toHaveFocus();
  });

  it.each([
    ['a browser error', new TypeError('Failed to fetch')],
    ['an unreadable answer', new SyntaxError('Unexpected token <')],
  ])('puts %s in words of its own', async (_what, thrown) => {
    mockSaveCampaign.mockRejectedValueOnce(thrown);
    serveCreationRequests(refusedMatch);
    submitCreation();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The co-op campaign could not be created. Check that MekStation is running, then try again.',
    );
  });

  it('says what to do about a save that a later try can get past', async () => {
    mockSaveCampaign.mockResolvedValueOnce({
      status: 'error',
      errorMessage: 'MekStation answered with error 500',
      temporary: 'busy',
    } as never);
    serveCreationRequests(refusedMatch);
    submitCreation();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The new campaign could not be saved. Check that MekStation is running, then try again.',
    );
  });

  it('preserves an acknowledged room when navigation fails and offers the created campaign', async () => {
    mockRouterPush.mockRejectedValueOnce(new Error('Navigation failed'));
    serveCreationRequests(createdMatch);
    submitCreation();
    expect(
      await screen.findByTestId('create-coop-unavailable'),
    ).toHaveTextContent('was created, but did not open');
    expect(deletedCampaignUrls()).toEqual([]);
    expect(mockCampaignSetState).not.toHaveBeenCalled();
    expect(
      screen.getByRole('link', { name: 'Open created co-op campaign' }),
    ).toHaveAttribute('href', '/gameplay/campaigns/campaign-host');
    expect(screen.getByTestId('create-coop-submit-btn')).toBeDisabled();
  });

  it('does not restore over another campaign selected while room creation was in flight', async () => {
    let finishMatch: ((response: Response) => void) | undefined;
    serveCreationRequests(
      () =>
        new Promise<Response>((resolve) => {
          finishMatch = resolve;
        }),
    );
    submitCreation();
    await waitFor(() => expect(finishMatch).toBeDefined());
    const other = { id: 'another-pre-existing-campaign' };
    mockGetCampaign.mockReturnValue(other);
    noteOpenCampaign(
      { campaign: other },
      { campaign: { id: 'campaign-host' } },
    );
    await act(async () => {
      finishMatch?.(await refusedMatch());
    });
    await screen.findByTestId('create-coop-unavailable');
    expect(deletedCampaignUrls()).toEqual([]);
    expect(mockCampaignSetState).not.toHaveBeenCalled();
    expect(mockPersistenceReset).not.toHaveBeenCalled();
  });

  it.each(['sign in', 'save', 'room', 'update'])(
    'leaves the selected campaign alone after switching during %s',
    async (stage) => {
      const leave = () => {
        const other = { id: 'another-campaign' };
        mockGetCampaign.mockReturnValue(other);
        noteOpenCampaign(
          { campaign: other },
          { campaign: { id: 'campaign-host' } },
        );
      };
      serveCreationRequests(async () => {
        if (stage === 'room') leave();
        return createdMatch();
      });
      if (stage === 'sign in') {
        mockFetch.mockImplementationOnce(async () => {
          leave();
          return { ok: true, status: 200, json: async () => mintBody('Host') };
        });
      }
      if (stage === 'save') {
        mockSaveCampaign.mockImplementationOnce(async () => {
          leave();
          return {
            status: 'saved',
            record: { campaignId: 'campaign-host' } as never,
            retriedConflict: false,
          };
        });
      }
      if (stage === 'update') mockUpdateCampaign.mockImplementationOnce(leave);
      submitCreation();
      await act(async () => undefined);

      expect(mockFetch).toHaveBeenCalledWith(
        '/api/multiplayer/auth/token',
        expect.objectContaining({ method: 'POST' }),
      );
      if (stage === 'sign in')
        expect(mockCreateCampaign).not.toHaveBeenCalled();
      if (stage === 'sign in' || stage === 'save') {
        expect(
          mockFetch.mock.calls.some(
            ([url]) => url === '/api/multiplayer/matches',
          ),
        ).toBe(false);
      }
      expect(deletedCampaignUrls()).toEqual(
        stage === 'room' ? ['/api/multiplayer/matches/match-1'] : [],
      );
      if (stage !== 'update') expect(mockUpdateCampaign).not.toHaveBeenCalled();
      expect(mockCampaignSetState).not.toHaveBeenCalled();
      expect(mockRouterPush).not.toHaveBeenCalled();
    },
  );

  it.each([true, false])(
    'keeps the campaign a player reopened before room creation failed (stayed: %s)',
    async (stayed) => {
      serveCreationRequests(async () => {
        const created = { campaign: { id: 'campaign-host' } };
        const other = { campaign: { id: 'another-campaign' } };
        noteOpenCampaign(other, created);
        noteOpenCampaign(created, other);
        if (!stayed) {
          noteOpenCampaign(other, created);
          mockGetCampaign.mockReturnValue(other.campaign);
        }
        return refusedMatch();
      });
      submitCreation();
      await screen.findByTestId('create-coop-unavailable');
      expect(deletedCampaignUrls()).toEqual([]);
      expect(mockCampaignSetState).not.toHaveBeenCalled();
    },
  );

  it.each(['room', 'cleanup', 'cleanup after switching'])(
    'keeps edits put aside while the %s answer was delayed',
    async (stage) => {
      const key = 'unsaved-campaign-campaign-host';
      const edit = JSON.stringify({ window: 'later', campaign: 'newer copy' });
      serveCreationRequests(
        async () => {
          if (stage === 'room') localStorage.setItem(key, edit);
          return refusedMatch();
        },
        async () => {
          if (stage === 'cleanup after switching') {
            const other = { id: 'another-campaign' };
            noteOpenCampaign(
              { campaign: other },
              { campaign: { id: 'campaign-host' } },
            );
            mockGetCampaign.mockReturnValue(other);
          }
          localStorage.setItem(key, edit);
          return { ok: true, status: 204 } as Response;
        },
      );
      try {
        submitCreation();
        await screen.findByTestId('create-coop-unavailable');
        expect(deletedCampaignUrls()).toEqual(
          stage === 'room' ? [] : ['/api/campaigns/campaign-host'],
        );
        expect(localStorage.getItem(key)).toBe(edit);
        expect(mockCampaignSetState).not.toHaveBeenCalled();
      } finally {
        localStorage.removeItem(key);
      }
    },
  );

  it('opens the mounted operator controls without changing initial create/join requests', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        seats: [
          {
            seatId: 'local-seat-1',
            status: 'unprovisioned',
            generation: 0,
            label: null,
            playerId: null,
            lockedUntil: null,
          },
          {
            seatId: 'local-seat-2',
            status: 'unprovisioned',
            generation: 0,
            label: null,
            playerId: null,
            lockedUntil: null,
          },
        ],
      }),
    });
    render(<CampaignCoopEntryPanel />);
    expect(mockFetch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Manage Local Seats' }));
    expect(
      await screen.findByRole('group', { name: 'Local Seat Credentials' }),
    ).toBeInTheDocument();
    await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(1));
    expect(mockFetch).toHaveBeenCalledWith(
      '/api/multiplayer/auth/local-seats',
      {
        method: 'GET',
        cache: 'no-store',
        credentials: 'same-origin',
      },
    );
  });

  describe('the two choices', () => {
    const choices = () => [
      screen.getByTestId('create-coop-campaign-btn'),
      screen.getByTestId('join-coop-campaign-btn'),
    ];
    const warning = modeAvailability.coop.sentence;

    it('stand alone under the warning until one is chosen', () => {
      render(<CampaignCoopEntryPanel />);
      const [create, join] = choices();
      expect(create).toHaveTextContent('Create Co-op');
      expect(join).toHaveTextContent('Join Co-op');
      expect(create.parentElement).toBe(join.parentElement);
      expect(
        screen.getByText(warning).compareDocumentPosition(create) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      // The preview is named once, and the warning says what it is about.
      expect(screen.getAllByText('Preview')).toHaveLength(1);
      expect(screen.getByText('While Playing Co-op')).toBeVisible();
      // The seats are a group of their own under the two choices.
      const seats = screen.getByRole('region', {
        name: 'Local Players',
      });
      expect(
        within(seats).getByRole('button', { name: 'Manage Local Seats' }),
      ).toBeVisible();
      expect(seats).not.toContainElement(join);
      // What only one of them needs is not on the page.
      expect(document.querySelector('input, select')).toBeNull();
      expect(screen.queryByRole('group')).toBeNull();
    });

    it('repeats the warning and asks for era, date and password before creating', () => {
      render(<CampaignCoopEntryPanel />);
      fireEvent.click(choices()[0]);
      const dialog = within(screen.getByTestId('create-coop-dialog'));
      expect(dialog.getByText(warning)).toBeInTheDocument();
      // A warning here; beside the list the triangle is for a campaign at risk.
      const icons = screen
        .getAllByText(warning)
        .map(
          (text) => text.parentElement!.parentElement!.querySelector('svg')!,
        );
      expect(
        icons.map((icon) => icon.classList.contains('text-accent')),
      ).toEqual([false, true]);
      expect(dialog.getByText('Co-op Preview Limits')).toBeInTheDocument();
      const password = dialog.getByLabelText('Vault Password');
      expect(password).toHaveAccessibleDescription(
        // jsdom puts a space behind the link.
        /^Signs you in as the host\. You set it in Settings ?\.$/,
      );
      expect(dialog.getByRole('link', { name: 'Settings' })).toHaveAttribute(
        'href',
        '/settings#vault',
      );
      // No role yet, so neither a step nor a way to a campaign's missions.
      expect(dialog.queryByRole('link', { name: 'Check Missions' })).toBeNull();
      // Both explanations have one size.
      for (const text of [/^Starts with/, /^Signs you in/])
        expect(dialog.getByText(text)).toHaveClass('text-sm');
      const era = dialog.getByLabelText('Start Era');
      const date = dialog.getByLabelText('Start Date');
      const eraName = () =>
        (era as HTMLSelectElement).selectedOptions[0].textContent;
      expect(eraName()).toBe('3025 Renaissance');
      // What the campaign starts with stands with the start, before the password.
      const start = dialog.getByText(/^Starts with the Mercenary faction/);
      for (const [first, second] of [
        [date, start],
        [start, password],
      ])
        expect(
          first.compareDocumentPosition(second) &
            Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
      fireEvent.change(era, { target: { value: '3050-01-01' } });
      expect(date).toHaveValue('3050-01-01');
      fireEvent.change(date, { target: { value: '3051-05-05' } });
      expect(eraName()).toBe('Another Date');
      expect(screen.getByTestId('create-coop-submit-btn')).toBeEnabled();
      fireEvent.change(date, { target: { value: '' } });
      expect(dialog.getByText('Choose a start date.')).toBeInTheDocument();
      expect(screen.getByTestId('create-coop-submit-btn')).toBeDisabled();
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('forgets an ordinary error when the dialog is closed', async () => {
      serveCreationRequests(refusedMatch);
      submitCreation();
      await screen.findByTestId('create-coop-unavailable');
      await waitFor(() =>
        expect(screen.getByTestId('create-coop-cancel-btn')).toBeEnabled(),
      );
      fireEvent.click(screen.getByTestId('create-coop-cancel-btn'));
      expect(screen.queryByTestId('create-coop-dialog')).toBeNull();
      expect(screen.queryByTestId('create-coop-unavailable')).toBeNull();
    });

    it.each(['create', 'join'])(
      'can be closed with the cross: %s',
      (choice) => {
        render(<CampaignCoopEntryPanel />);
        fireEvent.click(screen.getByTestId(`${choice}-coop-campaign-btn`));
        fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
        expect(screen.queryByTestId(`${choice}-coop-dialog`)).toBeNull();
        expect(mockFetch).not.toHaveBeenCalled();
      },
    );

    it('stays open while the campaign is being created', async () => {
      serveCreationRequests(() => new Promise<Response>(() => undefined));
      submitCreation();
      const dialog = screen.getByTestId('create-coop-dialog');
      fireEvent.keyDown(dialog, { key: 'Escape' });
      fireEvent.mouseDown(dialog.parentElement!);
      fireEvent.click(dialog.parentElement!);
      expect(screen.getByTestId('create-coop-dialog')).toBeInTheDocument();
      expect(screen.getByTestId('create-coop-cancel-btn')).toBeDisabled();
    });

    it('keeps an unfinished cleanup on the page, one press away', async () => {
      const cleanup = jest
        .fn()
        .mockResolvedValueOnce({ ok: false, status: 500 })
        .mockResolvedValue({ ok: true, status: 204 });
      const owed = jest.fn();
      serveCreationRequests(refusedMatch, cleanup);
      submitCreation(owed);
      await screen.findByTestId('create-coop-unavailable');
      expect(owed).toHaveBeenLastCalledWith(true);
      // The dialog has its own button for it; the page follows when it closes.
      expect(screen.queryByTestId('create-coop-cleanup-btn')).toBeNull();
      fireEvent.click(screen.getByTestId('create-coop-cancel-btn'));
      expect(screen.queryByTestId('create-coop-dialog')).toBeNull();
      const failure = screen.getByTestId('create-coop-unavailable');
      expect(failure).toHaveTextContent(LEFT_OVER);
      const remove = within(failure).getByRole('button', {
        name: 'Remove Unfinished Campaign',
      });
      expect(remove).toHaveFocus();
      // It comes before the choices. Create waits and says why; Join does not.
      const [create, join] = choices();
      expect(
        failure.compareDocumentPosition(screen.getByText(warning)) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(create).toHaveTextContent('Create Co-op');
      expect(create).toBeDisabled();
      expect(create).toHaveAccessibleDescription(/remove it to create another/);
      expect(join).toBeEnabled();
      fireEvent.click(remove);
      await waitFor(() => expect(create).toBeEnabled());
      expect(create).toHaveFocus();
      expect(create).not.toHaveAccessibleDescription();
      expect(owed).toHaveBeenLastCalledWith(false);
      expect(cleanup).toHaveBeenCalledTimes(2);
      expect(screen.queryByTestId('create-coop-unavailable')).toBeNull();
      expect(mockCreateCampaign).toHaveBeenCalledTimes(1);
    });

    it('offers no way out to Settings while it creates', async () => {
      mockFetch.mockReturnValue(new Promise(() => undefined));
      submitCreation();
      const dialog = within(screen.getByTestId('create-coop-dialog'));
      await waitFor(() =>
        expect(dialog.getByTestId('create-coop-submit-btn')).toBeDisabled(),
      );
      expect(
        dialog.getByLabelText('Vault Password'),
      ).toHaveAccessibleDescription(
        'Signs you in as the host. You set it in Settings.',
      );
      expect(dialog.queryByRole('link', { name: 'Settings' })).toBeNull();
    });

    it('keeps the way to a created campaign on the page', async () => {
      mockRouterPush.mockRejectedValueOnce(new Error('Navigation failed'));
      serveCreationRequests(createdMatch);
      submitCreation();
      await screen.findByText(/was created, but did not open/);
      fireEvent.click(screen.getByTestId('create-coop-cancel-btn'));
      expect(screen.queryByTestId('create-coop-dialog')).toBeNull();
      expect(
        screen.getByRole('link', { name: 'Open created co-op campaign' }),
      ).toHaveAttribute('href', '/gameplay/campaigns/campaign-host');
      expect(choices()[0]).toBeDisabled();
    });
  });

  it('discloses the one-click co-op defaults near the create control', () => {
    render(<CampaignCoopEntryPanel />);
    expect(screen.queryByText(/standard campaign options/)).toBeNull();
    fireEvent.click(screen.getByTestId('create-coop-campaign-btn'));

    expect(screen.getByTestId('create-coop-submit-btn')).toBeInTheDocument();
    expect(
      screen.getByText(
        /Mercenary faction, standard campaign options, and an empty roster/i,
      ),
    ).toBeInTheDocument();
    // Neither the faction nor the name can be changed afterwards.
    expect(
      screen.getByText(/You can change the options later\.$/),
    ).toBeInTheDocument();
  });

  it('links to vault settings after a create token-mint failure', async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 404,
      headers: { get: () => null },
      json: async () => ({ error: 'Vault identity is unavailable' }),
    } as unknown as Response);

    render(<CampaignCoopEntryPanel />);
    fireEvent.click(screen.getByTestId('create-coop-campaign-btn'));
    fireEvent.change(screen.getByTestId('create-coop-password-input'), {
      target: { value: 'vault-password' },
    });
    fireEvent.click(screen.getByTestId('create-coop-submit-btn'));

    const errorNotice = await screen.findByTestId('create-coop-unavailable');
    expect(
      within(errorNotice).getByRole('link', {
        name: 'Set up your vault identity in Settings',
      }),
    ).toHaveAttribute('href', '/settings#vault');
  });

  it('links to vault settings after a join token-mint failure', async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 404,
      headers: { get: () => null },
      json: async () => ({ error: 'Vault identity is unavailable' }),
    } as unknown as Response);

    render(<CampaignCoopEntryPanel />);
    fireEvent.click(screen.getByTestId('join-coop-campaign-btn'));
    fireEvent.change(screen.getByTestId('join-coop-room-code-input'), {
      target: { value: 'ABCDEF' },
    });
    fireEvent.change(screen.getByTestId('join-coop-password-input'), {
      target: { value: 'vault-password' },
    });
    fireEvent.click(screen.getByTestId('join-coop-submit-btn'));

    const errorNotice = await findJoinRefusal();
    expect(
      within(errorNotice).getByRole('link', {
        name: 'Set up your vault identity in Settings',
      }),
    ).toHaveAttribute('href', '/settings#vault');
  });

  it('stays open on Escape or a backdrop click while the join runs', async () => {
    mockFetch.mockReturnValue(new Promise(() => undefined));
    render(<CampaignCoopEntryPanel />);
    fireEvent.click(screen.getByTestId('join-coop-campaign-btn'));
    fireEvent.change(screen.getByTestId('join-coop-room-code-input'), {
      target: { value: 'ABCDEF' },
    });
    fireEvent.change(screen.getByTestId('join-coop-password-input'), {
      target: { value: 'vault-password' },
    });
    fireEvent.click(screen.getByTestId('join-coop-submit-btn'));
    const dialog = screen.getByTestId('join-coop-dialog');

    fireEvent.keyDown(screen.getByTestId('join-coop-room-code-input'), {
      key: 'Escape',
    });
    // The backdrop is the dialog's parent.
    fireEvent.mouseDown(dialog.parentElement!);
    fireEvent.click(dialog.parentElement!);

    expect(screen.queryByTestId('join-coop-dialog')).toBeInTheDocument();
  });

  it('keeps the join error generic when invite lookup fails after minting', async () => {
    mockFetch.mockImplementation(async (url: string) => {
      if (url === '/api/multiplayer/auth/token') {
        return {
          ok: true,
          status: 200,
          json: async () => mintBody('Host'),
        } as Response;
      }

      return {
        ok: false,
        status: 404,
        json: async () => ({}),
      } as Response;
    });

    render(<CampaignCoopEntryPanel />);
    fireEvent.click(screen.getByTestId('join-coop-campaign-btn'));
    fireEvent.change(screen.getByTestId('join-coop-room-code-input'), {
      target: { value: 'ABCDEF' },
    });
    fireEvent.change(screen.getByTestId('join-coop-password-input'), {
      target: { value: 'vault-password' },
    });
    fireEvent.click(screen.getByTestId('join-coop-submit-btn'));

    const errorNotice = await findJoinRefusal();
    expect(errorNotice).toHaveTextContent(
      'No active co-op campaign with room code ABCDEF',
    );
    expect(
      within(errorNotice).queryByRole('link', {
        name: 'Set up your vault identity in Settings',
      }),
    ).not.toBeInTheDocument();
  });

  it('persists the host campaign to the server before registering the match', async () => {
    // Per campaign-authority "Creation lands in the server store
    // immediately": the campaign save must be accepted before the match
    // POST references it and before the lobby acknowledges creation.
    serveCreationRequests(createdMatch);
    submitCreation();

    await waitFor(() => {
      expect(mockRouterPush).toHaveBeenCalledWith(
        '/gameplay/campaigns/campaign-host',
      );
    });
    expect(mockSaveCampaign).toHaveBeenCalledTimes(1);
    const matchesCall = mockFetch.mock.calls.find(
      ([url]) => url === '/api/multiplayer/matches',
    );
    expect(matchesCall).toBeDefined();
    const saveOrder = mockSaveCampaign.mock.invocationCallOrder[0];
    const matchesOrder =
      mockFetch.mock.invocationCallOrder[
        mockFetch.mock.calls.findIndex(
          ([url]) => url === '/api/multiplayer/matches',
        )
      ];
    expect(saveOrder).toBeLessThan(matchesOrder);
  });

  it('fails creation closed when the server save is not accepted', async () => {
    mockGetCampaign.mockReturnValue({ id: 'campaign-host' });
    mockSaveCampaign.mockResolvedValue({
      status: 'error' as const,
      errorMessage: 'MekStation answered with error 500',
      retriedConflict: false,
    } as never);
    mockFetch.mockImplementation(async (url: string) => {
      if (url === '/api/multiplayer/auth/token') {
        return {
          ok: true,
          status: 200,
          json: async () => mintBody('Host'),
        } as Response;
      }
      return { ok: false, status: 404, json: async () => ({}) } as Response;
    });

    submitCreation();

    const errorNotice = await screen.findByTestId('create-coop-unavailable');
    expect(errorNotice).toHaveTextContent('MekStation answered with error 500');
    expect(
      mockFetch.mock.calls.some(([url]) => url === '/api/multiplayer/matches'),
    ).toBe(false);
    expect(mockRouterPush).not.toHaveBeenCalled();
  });

  it('keeps an empty create password error generic', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        hasIdentity: true,
        hasPassword: true,
        publicIdentity: { displayName: 'Host' },
      }),
    });
    render(<CampaignCoopEntryPanel />);
    fireEvent.click(screen.getByTestId('create-coop-campaign-btn'));
    fireEvent.click(screen.getByTestId('create-coop-submit-btn'));

    const errorNotice = await screen.findByTestId('create-coop-unavailable');
    expect(errorNotice).toHaveTextContent(
      'Enter your vault password to host co-op.',
    );
    expect(
      within(errorNotice).queryByRole('link', {
        name: 'Set up your vault identity in Settings',
      }),
    ).not.toBeInTheDocument();
  });

  it('surfaces an unsettled-campaign create refusal without saving or registering a match', async () => {
    const message =
      'Your current campaign is still saving. Try again in a moment.';
    mockCreateCampaign.mockImplementationOnce(() => {
      throw new Error(message);
    });
    mockFetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => mintBody('Host'),
    });
    submitCreation();

    expect(
      await screen.findByTestId('create-coop-unavailable'),
    ).toHaveTextContent(message);
    expect(mockSaveCampaign).not.toHaveBeenCalled();
    expect(
      mockFetch.mock.calls.some(([url]) => url === '/api/multiplayer/matches'),
    ).toBe(false);
    expect(mockRouterPush).not.toHaveBeenCalled();
  });
});

const MATCH = 'match-3';
const CAMPAIGN = 'campaign-7';
const TS = '2026-10-18T00:00:00.000Z';

function snapshot(campaignId = CAMPAIGN, stateCampaignId = campaignId) {
  return {
    kind: 'CampaignSnapshot',
    matchId: MATCH,
    ts: TS,
    event: {
      type: 'CampaignSnapshotPublished',
      campaignId,
      sequence: -1,
      ts: TS,
      authorPlayerId: 'pid_gm',
      scope: 'campaign',
      payload: {
        matchId: MATCH,
        revision: 0,
        state: createEmptyCampaignState(stateCampaignId),
      },
    },
  };
}

describe('CampaignCoopEntryPanel guest creator binding (P2CG1G2, G2-BOOT-1)', () => {
  const IDENTITY_URL = '/api/multiplayer/invites/ABCDEF?campaignIdentity=1';

  function respond(identity: { status: number; body: unknown }) {
    mockFetch.mockImplementation(async (url: string) => {
      if (url === '/api/multiplayer/auth/token') {
        return {
          ok: true,
          status: 200,
          json: async () => mintBody('Guest'),
        } as Response;
      }
      if (url.startsWith('/api/multiplayer/invites/ABCDEF')) {
        return {
          ok: identity.status === 200,
          status: identity.status,
          json: async () => identity.body,
        } as Response;
      }
      return { ok: false, status: 500, json: async () => ({}) } as Response;
    });
  }

  /** The guest seat the panel joins with (playerId from the minted token). */
  function connectSeat(campaignId = CAMPAIGN): {
    transport: ICampaignSyncTransport;
    socket: IEntrySocket;
  } {
    const socket = mockEntrySocket();
    const transport = connectCampaignSyncTransport({
      expectedCampaignId: campaignId,
      matchId: MATCH,
      role: 'guest',
      playerId: 'pid_host',
      wireToken: 'wire-token',
      socketFactory: () => socket,
    });
    socket.onopen?.({});
    return { transport, socket };
  }

  async function submitJoin() {
    const view = render(<CampaignCoopEntryPanel />);
    fireEvent.click(screen.getByTestId('join-coop-campaign-btn'));
    fireEvent.change(screen.getByTestId('join-coop-room-code-input'), {
      target: { value: 'ABCDEF' },
    });
    fireEvent.change(screen.getByTestId('join-coop-password-input'), {
      target: { value: 'vault-password' },
    });
    fireEvent.click(screen.getByTestId('join-coop-submit-btn'));
    return view;
  }

  /** Waits until the join failed visibly or took the next step. */
  async function joinOutcome(next: () => boolean): Promise<void> {
    await waitFor(() =>
      expect(
        screen.queryByTestId('join-coop-dialog') === null ||
          joinRefusal() !== null ||
          next(),
      ).toBe(true),
    );
  }

  const identity = {
    status: 200,
    body: {
      matchId: MATCH,
      status: 'lobby',
      layout: '1v1',
      campaignId: CAMPAIGN,
    },
  };

  beforeEach(() => {
    mockRouterPush.mockReset();
    mockFetch.mockReset();
    mockConnectGuest.mockReset();
    mockCreateGuestMirrorCampaign.mockClear();
    mockEntrySockets.length = 0;
    useCampaignMirrorStore.getState().reset();
    window.sessionStorage.clear();
    global.fetch = mockFetch as unknown as typeof fetch;
  });

  afterEach(() => {
    jest.useRealTimers();
    _resetCampaignSyncTransportsForTest();
    useCampaignMirrorStore.getState().reset();
  });

  it('resolves campaign identity with the minted bearer, never match metadata', async () => {
    respond(identity);
    await submitJoin();
    await waitFor(() => expect(mockEntrySockets).toHaveLength(1));

    expect(mockFetch).toHaveBeenCalledWith(IDENTITY_URL, {
      headers: { Authorization: 'Bearer wire-token' },
      cache: 'no-store',
    });
    expect(
      mockFetch.mock.calls.some(([url]) =>
        String(url).startsWith('/api/multiplayer/matches/'),
      ),
    ).toBe(false);
  });

  it('binds the guest creator to the resolved campaign and adopts its snapshot', async () => {
    respond(identity);
    await submitJoin();
    await waitFor(() => expect(mockEntrySockets).toHaveLength(1));

    expect(CAMPAIGN).not.toBe(MATCH);
    expect(mockConnectGuest).toHaveBeenCalledWith(
      expect.objectContaining({
        expectedCampaignId: CAMPAIGN,
        matchId: MATCH,
        role: 'guest',
        roomCode: 'ABCDEF',
      }),
    );
    expect(getActiveCampaignSyncTransport(MATCH)?.campaignId).toBe(CAMPAIGN);

    await act(async () => mockEntrySockets[0].inject(snapshot()));
    await waitFor(() =>
      expect(mockRouterPush).toHaveBeenCalledWith(
        '/gameplay/campaigns/guest-campaign-1',
      ),
    );
    expect(mockCreateGuestMirrorCampaign).toHaveBeenCalledWith(
      MATCH,
      expect.objectContaining({ campaignId: CAMPAIGN }),
    );
  });

  it.each([true, false])(
    'opens the campaign once the host record was asked for (answered: %s)',
    async (answered) => {
      let answer: (loaded: boolean) => void = () => undefined;
      mockLoadCampaign.mockImplementationOnce(
        () => new Promise((resolve) => (answer = resolve)),
      );
      respond(identity);
      await submitJoin();
      await waitFor(() => expect(mockEntrySockets).toHaveLength(1));
      await act(async () => mockEntrySockets[0].inject(snapshot()));
      await waitFor(() =>
        expect(mockLoadCampaign).toHaveBeenCalledWith('guest-campaign-1'),
      );
      expect(mockRouterPush).not.toHaveBeenCalled();
      await act(async () => answer(answered));
      expect(mockRouterPush).toHaveBeenCalledWith(
        '/gameplay/campaigns/guest-campaign-1',
      );
    },
  );

  it('leaves a player where they went during the read of the record', async () => {
    let answer: (loaded: boolean) => void = () => undefined;
    mockLoadCampaign.mockImplementationOnce(
      () => new Promise((resolve) => (answer = resolve)),
    );
    respond(identity);
    await submitJoin();
    await waitFor(() => expect(mockEntrySockets).toHaveLength(1));
    await act(async () => mockEntrySockets[0].inject(snapshot()));
    await waitFor(() =>
      expect(mockLoadCampaign).toHaveBeenCalledWith('guest-campaign-1'),
    );
    cleanup();
    await act(async () => answer(true));
    expect(mockRouterPush).not.toHaveBeenCalled();
  });

  it('surfaces an unsettled-campaign guest refusal and closes its join transport', async () => {
    const message =
      'Your current campaign is still saving. Try again in a moment.';
    mockCreateGuestMirrorCampaign.mockImplementationOnce(() => {
      throw new Error(message);
    });
    respond(identity);
    await submitJoin();
    await waitFor(() => expect(mockEntrySockets).toHaveLength(1));

    await act(async () => mockEntrySockets[0].inject(snapshot()));

    expect(await findJoinRefusal()).toHaveTextContent(message);
    expect(mockEntrySockets[0].readyState).toBe(3);
    expect(mockRouterPush).not.toHaveBeenCalled();
  });

  it.each<[string, unknown]>([
    ['a missing campaignId', { matchId: MATCH, status: 'lobby' }],
    [
      'an empty campaignId',
      { matchId: MATCH, status: 'lobby', campaignId: '' },
    ],
    [
      'a non-string campaignId',
      { matchId: MATCH, status: 'lobby', campaignId: 7 },
    ],
    [
      'an unknown status',
      { matchId: MATCH, status: 'bogus', campaignId: CAMPAIGN },
    ],
  ])('opens no socket for an identity with %s', async (_label, body) => {
    respond({ status: 200, body });
    await submitJoin();

    await joinOutcome(() => mockEntrySockets.length > 0);
    expect(mockEntrySockets).toHaveLength(0);
    expect(joinRefusal()).toBeInTheDocument();
    expect(mockCreateGuestMirrorCampaign).not.toHaveBeenCalled();
  });

  it.each<[number, string]>([
    [400, 'Missing or invalid room code'],
    [401, 'Authentication required'],
    [404, 'No active co-op campaign with room code ABCDEF'],
  ])(
    'treats a %s identity refusal as final: no socket and no anonymous fallback (CF-G2A-5)',
    async (status, message) => {
      respond({ status, body: { error: message } });
      await submitJoin();

      await joinOutcome(() => mockEntrySockets.length > 0);
      expect(mockEntrySockets).toHaveLength(0);
      expect(joinRefusal()).toHaveTextContent(message);
      const inviteCalls = mockFetch.mock.calls
        .map(([url]) => String(url))
        .filter((url) => url.startsWith('/api/multiplayer/invites/'));
      expect(inviteCalls).toEqual([IDENTITY_URL]);
      expect(inviteCalls.join(' ')).not.toContain('token=');
    },
  );

  it.each<[string, string, string]>([
    ['event', 'campaign-other', CAMPAIGN],
    ['state', CAMPAIGN, 'campaign-other'],
  ])(
    'adopts nothing from a snapshot whose %s names another campaign',
    async (_label, eventCampaign, stateCampaign) => {
      respond(identity);
      await submitJoin();
      await waitFor(() => expect(mockEntrySockets).toHaveLength(1));

      await act(async () =>
        mockEntrySockets[0].inject(snapshot(eventCampaign, stateCampaign)),
      );
      await joinOutcome(
        () => mockCreateGuestMirrorCampaign.mock.calls.length > 0,
      );
      expect(mockCreateGuestMirrorCampaign).not.toHaveBeenCalled();
      expect(joinRefusal()).toBeInTheDocument();
      expect(useCampaignMirrorStore.getState().peers).toBeNull();
      expect(mockRouterPush).not.toHaveBeenCalled();
    },
  );

  it('completes the join on a bound replacement B with no further render', async () => {
    respond(identity);
    await submitJoin();
    await waitFor(() => expect(mockEntrySockets).toHaveLength(1));

    const replacement = connectSeat();
    await act(async () => replacement.socket.inject(snapshot()));
    await waitFor(() =>
      expect(mockRouterPush).toHaveBeenCalledWith(
        '/gameplay/campaigns/guest-campaign-1',
      ),
    );
    expect(replacement.socket.readyState).toBe(1);
  });

  it('never adopts or closes a foreign replacement', async () => {
    jest.useFakeTimers();
    respond(identity);
    await submitJoin();
    await waitFor(() => expect(mockEntrySockets).toHaveLength(1));

    const foreign = connectSeat('campaign-other');
    await act(async () => {
      foreign.socket.inject(snapshot('campaign-other'));
      jest.advanceTimersByTime(10_000);
    });
    await findJoinRefusal();
    expect(mockCreateGuestMirrorCampaign).not.toHaveBeenCalled();
    expect(foreign.socket.readyState).toBe(1);
    expect(getActiveCampaignSyncTransport(MATCH)).toBe(foreign.transport);
  });

  it('a stale timeout closes only its own transport, never a bound B', async () => {
    jest.useFakeTimers();
    respond(identity);
    await submitJoin();
    await waitFor(() => expect(mockEntrySockets).toHaveLength(1));

    const replacement = connectSeat();
    await act(async () => {
      jest.advanceTimersByTime(10_000);
    });
    await findJoinRefusal();
    expect(mockEntrySockets[0].readyState).toBe(3);
    expect(replacement.socket.readyState).toBe(1);
    expect(getActiveCampaignSyncTransport(MATCH)).toBe(replacement.transport);
  });

  it('adopts nothing when the seat is replaced between its snapshot and adoption', async () => {
    respond(identity);
    await submitJoin();
    await waitFor(() => expect(mockEntrySockets).toHaveLength(1));

    await act(async () => {
      // The snapshot settles the wait; the foreign takeover lands before the
      // awaiting join resumes.
      mockEntrySockets[0].inject(snapshot());
      connectSeat('campaign-other');
    });
    await joinOutcome(
      () => mockCreateGuestMirrorCampaign.mock.calls.length > 0,
    );
    expect(mockCreateGuestMirrorCampaign).not.toHaveBeenCalled();
    expect(mockRouterPush).not.toHaveBeenCalled();
  });

  it('adopts nothing after the panel unmounts mid-join', async () => {
    respond(identity);
    const view = await submitJoin();
    await waitFor(() => expect(mockEntrySockets).toHaveLength(1));

    view.unmount();
    await act(async () => mockEntrySockets[0].inject(snapshot()));
    await act(async () => {
      for (let tick = 0; tick < 10; tick += 1) await Promise.resolve();
    });
    expect(mockCreateGuestMirrorCampaign).not.toHaveBeenCalled();
    expect(useCampaignMirrorStore.getState().peers).toBeNull();
    expect(mockRouterPush).not.toHaveBeenCalled();
  });
});

/** A response the test settles when it chooses. */
function deferredResponse() {
  let resolve!: (value: Response) => void;
  const promise = new Promise<Response>((yes) => {
    resolve = yes;
  });
  return { promise, resolve };
}

describe('CampaignCoopEntryPanel credential choice (LSC-2)', () => {
  const CHOICE_KEY = 'mekstation.coopCredential.choice';
  const BINDING_KEY = 'mekstation.coopCredential.joined.match-3';
  const TOKEN_URL = '/api/multiplayer/auth/token';
  const SEATS_URL = '/api/multiplayer/auth/local-seats';
  const baseToken = { ...mockLiveToken };

  function reply(status: number, body: unknown = {}, headers = {}) {
    const lookup = headers as Record<string, string>;
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: { get: (name: string) => lookup[name] ?? null },
      json: async () => body,
    } as unknown as Response;
  }

  interface IRoutes {
    token?: () => Promise<Response> | Response;
    seat?: () => Promise<Response> | Response;
    seatList?: () => Promise<Response> | Response;
  }

  /** Mint on either route succeeds unless overridden; the invite resolves to match-3. */
  function route(overrides: IRoutes = {}) {
    mockFetch.mockImplementation(
      async (url: string, init?: { method?: string }) => {
        if (url === TOKEN_URL) {
          return (overrides.token ?? (() => reply(200, mintBody('Guest'))))();
        }
        if (url === SEATS_URL && init?.method === 'GET') {
          return overrides.seatList?.() ?? reply(404);
        }
        if (url === SEATS_URL && init?.method === 'POST') {
          const body = JSON.parse(String((init as { body?: string }).body));
          if (body.action === 'mint') {
            return (overrides.seat ?? (() => reply(200, mintBody('Guest'))))();
          }
          return reply(404);
        }
        if (url.startsWith('/api/multiplayer/invites/ABCDEF')) {
          return reply(200, {
            matchId: MATCH,
            status: 'lobby',
            layout: '1v1',
            campaignId: CAMPAIGN,
          });
        }
        if (url === '/api/multiplayer/matches') {
          return reply(201, {
            matchId: 'match-1',
            roomCode: 'ROOMAA',
            meta: { roomCode: 'ROOMAA' },
          });
        }
        return reply(404);
      },
    );
  }

  const mintCalls = () =>
    mockFetch.mock.calls.filter(
      ([url, init]) =>
        url === TOKEN_URL ||
        (url === SEATS_URL &&
          JSON.parse(String(init?.body ?? '{}')).action === 'mint'),
    );
  const bodies = () =>
    mockFetch.mock.calls
      .filter(([, init]) => init?.body)
      .map(([, init]) => JSON.parse(String(init.body)));

  function openJoin() {
    fireEvent.click(screen.getByTestId('join-coop-campaign-btn'));
    fireEvent.change(screen.getByTestId('join-coop-room-code-input'), {
      target: { value: 'ABCDEF' },
    });
  }
  const chooser = () =>
    screen.getByRole('combobox', { name: 'Join As', hidden: true });
  // Primary is the default; only a seat choice needs the chooser.
  const choose = (value: string) => {
    if (value !== 'primary') fireEvent.change(chooser(), { target: { value } });
  };
  function submitJoin(secret = 'vault-password') {
    fireEvent.change(screen.getByTestId('join-coop-password-input'), {
      target: { value: secret },
    });
    fireEvent.click(screen.getByTestId('join-coop-submit-btn'));
  }
  function submitCreate(secret = 'vault-password') {
    fireEvent.click(screen.getByTestId('create-coop-campaign-btn'));
    fireEvent.change(screen.getByTestId('create-coop-password-input'), {
      target: { value: secret },
    });
    fireEvent.click(screen.getByTestId('create-coop-submit-btn'));
  }
  const storageDump = () =>
    JSON.stringify([{ ...window.localStorage }, { ...window.sessionStorage }]);

  beforeEach(() => {
    mockRouterPush.mockReset();
    mockFetch.mockReset();
    mockConnectGuest.mockReset();
    mockCreateCampaign.mockClear();
    mockGetCampaign.mockReset().mockReturnValue({ id: 'campaign-host' });
    mockUpdateCampaign.mockClear();
    mockCreateGuestMirrorCampaign.mockClear();
    mockSaveCampaign.mockClear().mockResolvedValue({
      status: 'saved' as const,
      record: { campaignId: 'campaign-host' } as never,
      retriedConflict: false,
    });
    mockEntrySockets.length = 0;
    useCampaignMirrorStore.getState().reset();
    window.localStorage.clear();
    window.sessionStorage.clear();
    Object.assign(mockLiveToken, baseToken);
    global.fetch = mockFetch as unknown as typeof fetch;
  });

  afterEach(() => {
    jest.useRealTimers();
    Object.assign(mockLiveToken, baseToken);
    _resetCampaignSyncTransportsForTest();
    useCampaignMirrorStore.getState().reset();
  });

  it('LS01 mounts the credential chooser in the join panel; opening or changing it mints nothing and stores only the public choice', () => {
    render(<CampaignCoopEntryPanel />);
    expect(screen.queryByRole('region', { name: 'Who Joins' })).toBeNull();
    openJoin();
    expect(
      screen.getByRole('region', { name: 'Who Joins' }),
    ).toBeInTheDocument();
    expect(chooser()).toHaveValue('primary');
    choose('seat2');
    choose('seat1');

    expect(mockFetch).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(CHOICE_KEY)).toBe('seat1');
    expect(window.localStorage.length).toBe(1);
    expect(window.sessionStorage.length).toBe(0);
  });

  it.each<[string, string, unknown]>([
    ['primary', TOKEN_URL, { password: 'join-secret' }],
    [
      'seat1',
      SEATS_URL,
      { action: 'mint', seatId: 'local-seat-1', password: 'join-secret' },
    ],
    [
      'seat2',
      SEATS_URL,
      { action: 'mint', seatId: 'local-seat-2', password: 'join-secret' },
    ],
  ])(
    'LS02 join with %s mints through the matching route and grants no role',
    async (choice, url, expectedBody) => {
      route();
      render(<CampaignCoopEntryPanel />);
      openJoin();
      choose(choice);
      submitJoin('join-secret');
      await waitFor(() => expect(mockEntrySockets).toHaveLength(1));

      expect(mintCalls()).toHaveLength(1);
      expect(mintCalls()[0][0]).toBe(url);
      expect(JSON.parse(String(mintCalls()[0][1].body))).toEqual(expectedBody);
      const postBodies = JSON.stringify(bodies());
      const stored = storageDump();
      for (const text of [postBodies, stored]) {
        expect(text).not.toMatch(/role|seatKind|seat_kind|hostSeatKind/i);
      }
      expect(
        JSON.parse(window.sessionStorage.getItem(BINDING_KEY) ?? 'null'),
      ).toEqual({ matchId: MATCH, choice, playerId: 'pid_host' });
    },
  );

  it('hosts without a password and shows the name first', async () => {
    openIdentity();
    route();
    render(<CampaignCoopEntryPanel />);
    expect(screen.getByTestId('device-name')).toHaveTextContent('den-pc');
    fireEvent.click(screen.getByTestId('create-coop-campaign-btn'));
    expect(screen.queryByTestId('create-coop-password-input')).toBeNull();
    fireEvent.click(screen.getByTestId('create-coop-submit-btn'));
    await waitFor(() =>
      expect(mockRouterPush).toHaveBeenCalledWith(
        '/gameplay/campaigns/campaign-host',
      ),
    );
    expect(JSON.parse(String(mintCalls()[0][1].body))).toEqual({});
  });

  it('asks for a password to join only for a local seat, which has its own', async () => {
    openIdentity();
    route();
    render(<CampaignCoopEntryPanel />);
    openJoin();
    expect(screen.queryByTestId('join-coop-password-input')).toBeNull();
    choose('seat1');
    expect(screen.getByTestId('join-coop-password-input')).toBeVisible();
    fireEvent.click(screen.getByTestId('join-coop-submit-btn'));
    expect(await findJoinRefusal()).toHaveTextContent(
      'Enter your password to join.',
    );
    expect(mintCalls()).toHaveLength(0);

    fireEvent.change(chooser(), { target: { value: 'primary' } });
    fireEvent.click(screen.getByTestId('join-coop-submit-btn'));
    await waitFor(() => expect(mockEntrySockets).toHaveLength(1));
    expect(mintCalls()).toHaveLength(1);
    expect(mintCalls()[0][0]).toBe(TOKEN_URL);
  });

  describe('what the guest has to correct', () => {
    const code = () => screen.getByTestId('join-coop-room-code-input');
    const password = () => screen.getByTestId('join-coop-password-input');
    const wrong = () =>
      [code(), password()].filter(
        (field) => field.getAttribute('aria-invalid') === 'true',
      );
    const whoJoins = () => screen.getByRole('region', { name: 'Who Joins' });
    const isOpen = () => whoJoins().querySelector('details')!.open;

    it('opens on the code, says what is missing and keeps the password beside it', () => {
      route();
      render(<CampaignCoopEntryPanel />);
      fireEvent.click(screen.getByTestId('join-coop-campaign-btn'));
      expect(code()).toHaveFocus();
      expect(screen.getByTestId('join-coop-submit-btn')).toBeDisabled();
      expect(
        screen.getByTestId('join-coop-submit-btn'),
      ).toHaveAccessibleDescription('Enter the room code.');
      const inOrder = [code(), password(), whoJoins()];
      for (const [i, later] of inOrder.slice(1).entries())
        expect(
          inOrder[i].compareDocumentPosition(later) &
            Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
      fireEvent.change(code(), { target: { value: 'ABC' } });
      expect(screen.getByTestId('join-coop-submit-btn')).toBeEnabled();
      expect(
        screen.getByTestId('join-coop-submit-btn'),
      ).not.toHaveAccessibleDescription();
    });

    it('returns to a code that cannot be one, before anything is sent', () => {
      route();
      render(<CampaignCoopEntryPanel />);
      openJoin();
      fireEvent.change(code(), { target: { value: 'ABC' } });
      password().focus();
      submitJoin('join-secret');
      expect(wrong()).toEqual([code()]);
      expect(code()).toHaveFocus();
      expect(code()).toHaveValue('ABC');
      expect(code()).toHaveAccessibleDescription(
        /Enter all 6 letters and numbers/,
      );
      expect(password()).toHaveValue('');
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it.each<[string, string, IRoutes, () => HTMLElement]>([
      ['a code nobody hosts', 'GHJKLM', {}, code],
      ['a refused password', 'ABCDEF', { token: () => reply(401) }, password],
    ])(
      'returns to the field of %s once the answer is there',
      async (_label, typed, routes, field) => {
        route(routes);
        render(<CampaignCoopEntryPanel />);
        openJoin();
        fireEvent.change(code(), { target: { value: typed } });
        submitJoin();
        expect(field()).toBeDisabled();
        await findJoinRefusal();
        expect(wrong()).toEqual([field()]);
        expect(field()).toHaveFocus();
        expect(code()).toHaveValue(typed);
      },
    );

    it('blames no field when none is wrong, and is ready for the password again', async () => {
      route({ token: () => reply(500) });
      render(<CampaignCoopEntryPanel />);
      openJoin();
      submitJoin();
      expect(await screen.findByTestId('join-coop-error')).toHaveTextContent(
        'Local seat request failed.',
      );
      expect(wrong()).toEqual([]);
      expect(password()).toHaveFocus();
    });

    it('shows a refused password that no field asks for', async () => {
      openIdentity();
      route({ token: () => reply(401) });
      render(<CampaignCoopEntryPanel />);
      openJoin();
      fireEvent.click(screen.getByTestId('join-coop-submit-btn'));
      expect(await screen.findByTestId('join-coop-error')).toHaveTextContent(
        'Primary vault password was refused.',
      );
      expect(screen.getByTestId('join-coop-submit-btn')).toHaveFocus();
    });

    it('names who joins, keeps the rest folded and opens it for a player who cannot join', async () => {
      openIdentity();
      route();
      window.sessionStorage.setItem(
        'mekstation.coopCampaign.token.match-3',
        JSON.stringify({
          matchId: MATCH,
          playerId: 'pid_earlier',
          wireToken: 'earlier-token',
          displayName: 'Earlier',
        }),
      );
      render(<CampaignCoopEntryPanel />);
      openJoin();
      expect(whoJoins()).toHaveTextContent('Joining as den-pc');
      expect(isOpen()).toBe(false);
      fireEvent.click(screen.getByTestId('join-coop-submit-btn'));
      expect(await findJoinRefusal()).toHaveTextContent(
        'This credential now belongs to a different player.',
      );
      await waitFor(() => expect(chooser()).toHaveFocus());
      expect(isOpen()).toBe(true);
      expect(mockEntrySockets).toHaveLength(0);

      choose('seat1');
      expect(joinRefusal()).toBeNull();
      expect(whoJoins()).toHaveTextContent('Joining as Local Seat 1');
    });
  });

  it('LS03 create-host mints once through the shared adapter, sends the same bearer to the match route and binds choice primary', async () => {
    route();
    render(<CampaignCoopEntryPanel />);
    submitCreate('host-secret');
    await waitFor(() =>
      expect(mockRouterPush).toHaveBeenCalledWith(
        '/gameplay/campaigns/campaign-host',
      ),
    );

    const mints = mintCalls();
    expect(mints).toHaveLength(1);
    expect(mints[0][0]).toBe(TOKEN_URL);
    expect(mints[0][1]).toMatchObject({
      method: 'POST',
      cache: 'no-store',
      credentials: 'same-origin',
    });
    expect(JSON.parse(String(mints[0][1].body))).toEqual({
      password: 'host-secret',
    });
    const [, matchInit] = mockFetch.mock.calls.find(
      ([url]) => url === '/api/multiplayer/matches',
    )!;
    expect(matchInit.headers.Authorization).toBe('Bearer wire-token');
    expect(JSON.parse(matchInit.body).displayName).toBe('Guest');
    expect(
      JSON.parse(
        window.sessionStorage.getItem('mekstation.coopCampaign.token.match-1')!,
      ),
    ).toMatchObject({
      playerId: 'pid_host',
      wireToken: 'wire-token',
      displayName: 'Guest',
    });
    expect(
      JSON.parse(
        window.sessionStorage.getItem(
          'mekstation.coopCredential.joined.match-1',
        )!,
      ),
    ).toEqual({ matchId: 'match-1', choice: 'primary', playerId: 'pid_host' });
  });

  it.each<[string, string, number, string, boolean]>([
    [
      'create',
      'primary',
      404,
      'Create a primary vault identity in Settings first.',
      true,
    ],
    ['create', 'primary', 401, 'Primary vault password was refused.', false],
    [
      'join',
      'primary',
      404,
      'Create a primary vault identity in Settings first.',
      true,
    ],
    ['join', 'primary', 401, 'Primary vault password was refused.', false],
    ['join', 'seat1', 401, 'Local seat credentials were refused.', false],
  ])(
    'LS04 %s with %s and status %s shows the mapped sanitized message (vault link: %s)',
    async (flow, choice, status, expected, link) => {
      route({
        token: () => reply(status, { error: 'SERVER-DETAIL-LEAK' }),
        seat: () => reply(status, { error: 'SERVER-DETAIL-LEAK' }),
      });
      render(<CampaignCoopEntryPanel />);
      let notice: HTMLElement;
      if (flow === 'create') {
        submitCreate();
        notice = await screen.findByTestId('create-coop-unavailable');
      } else {
        openJoin();
        choose(choice);
        submitJoin();
        notice = await findJoinRefusal();
      }
      expect(notice).toHaveTextContent(expected);
      expect(notice).not.toHaveTextContent('SERVER-DETAIL-LEAK');
      expect(notice).not.toHaveTextContent(/HTTP \d+/);
      const vaultLink = within(notice).queryByRole('link', {
        name: 'Set up your vault identity in Settings',
      });
      expect(vaultLink !== null).toBe(link);
    },
  );

  it.each<[string, string, () => Promise<Response> | Response, string]>([
    ['seat1', '401', () => reply(401), 'Local seat credentials were refused.'],
    [
      'seat1',
      '429',
      () => reply(429, {}, { 'Retry-After': '7' }),
      'Local seat requests are throttled. Retry after 7 seconds.',
    ],
    ['seat2', '503', () => reply(503), 'Local seat request failed.'],
    ['primary', '500', () => reply(500), 'Local seat request failed.'],
    [
      'primary',
      '429',
      () => reply(429, {}, { 'Retry-After': '30' }),
      'Local seat requests are throttled. Retry after 30 seconds.',
    ],
    [
      'seat1',
      'status 0',
      () => Promise.reject(new Error('SECRET-NETWORK-DETAIL')),
      'Local seat request failed.',
    ],
  ])(
    'LS05 %s mint failure %s is distinct and sanitized and is never retried automatically',
    async (choice, _label, failure, expected) => {
      jest.useFakeTimers();
      route({ token: failure, seat: failure });
      render(<CampaignCoopEntryPanel />);
      openJoin();
      choose(choice);
      submitJoin();
      const notice = await findJoinRefusal();
      expect(notice).toHaveTextContent(expected);
      expect(notice).not.toHaveTextContent('SECRET-NETWORK-DETAIL');

      await act(async () => {
        jest.advanceTimersByTime(10 * 60_000);
      });
      expect(mintCalls()).toHaveLength(1);
      submitJoin();
      await waitFor(() => expect(mintCalls()).toHaveLength(2));
      await act(async () => {
        jest.advanceTimersByTime(10 * 60_000);
      });
      expect(mintCalls()).toHaveLength(2);
    },
  );

  it('LS06 keeps create and join passwords in uncontrolled unnamed password inputs cleared before the first await', async () => {
    const pending = deferredResponse();
    route({ token: () => pending.promise });
    render(<CampaignCoopEntryPanel />);
    fireEvent.click(screen.getByTestId('create-coop-campaign-btn'));
    openJoin();

    for (const id of [
      'create-coop-password-input',
      'join-coop-password-input',
    ]) {
      const input = screen.getByTestId(id) as HTMLInputElement;
      expect(input).toHaveAttribute('type', 'password');
      expect(input).toHaveAttribute('autocomplete', 'current-password');
      expect(input).not.toHaveAttribute('name');
    }

    const join = screen.getByTestId(
      'join-coop-password-input',
    ) as HTMLInputElement;
    submitJoin('join-secret');
    // Cleared synchronously: the mint is still pending.
    expect(join.value).toBe('');
    expect(mintCalls()).toHaveLength(1);
    await act(async () => {
      pending.resolve(reply(401));
    });
    await findJoinRefusal();
    expect(join.value).toBe('');
    // A re-render must not bring it back from state.
    fireEvent.change(screen.getByTestId('join-coop-room-code-input'), {
      target: { value: 'ABCDEG' },
    });
    expect(join.value).toBe('');

    const create = screen.getByTestId(
      'create-coop-password-input',
    ) as HTMLInputElement;
    route({ token: () => reply(404) });
    submitCreate('create-secret');
    expect(create.value).toBe('');
    await screen.findByTestId('create-coop-unavailable');
    expect(create.value).toBe('');

    const everything = [
      storageDump(),
      ...mockFetch.mock.calls.map(([url]) => String(url)),
      ...mockRouterPush.mock.calls.map(([href]) => String(href)),
    ].join('\n');
    expect(everything).not.toContain('join-secret');
    expect(everything).not.toContain('create-secret');
  });

  it('LS06 clears the join password before the first await on success', async () => {
    route();
    render(<CampaignCoopEntryPanel />);
    openJoin();
    const join = screen.getByTestId(
      'join-coop-password-input',
    ) as HTMLInputElement;
    submitJoin('join-secret');
    expect(join.value).toBe('');
    await waitFor(() => expect(mockEntrySockets).toHaveLength(1));
    expect(join.value).toBe('');
    expect(storageDump()).not.toContain('join-secret');
  });

  describe('LS07 primary clock behavior (CF-LSC2C-2/L-3 panel side)', () => {
    const ahead = (ms: number) => {
      const issued = Date.now() + ms;
      mockLiveToken.issuedAt = new Date(issued).toISOString();
      mockLiveToken.expiresAt = new Date(issued + 50 * 60_000).toISOString();
    };

    it('accepts a primary token issued 30 s ahead of the browser clock', async () => {
      ahead(30_000);
      route();
      render(<CampaignCoopEntryPanel />);
      openJoin();
      submitJoin();
      await waitFor(() => expect(mockEntrySockets).toHaveLength(1));
      expect(
        mockFetch.mock.calls.some(([url]) =>
          String(url).startsWith('/api/multiplayer/invites/ABCDEF'),
        ),
      ).toBe(true);
      expect(
        window.sessionStorage.getItem('mekstation.coopCampaign.token.match-3'),
      ).not.toBeNull();
    });

    it.each(['seat1', 'seat2'])(
      'refuses the same token through %s with no stored bearer',
      async (choice) => {
        ahead(30_000);
        route();
        render(<CampaignCoopEntryPanel />);
        openJoin();
        choose(choice);
        submitJoin();
        expect(await findJoinRefusal()).toHaveTextContent(
          'The server returned an invalid or expired sign-in.',
        );
        expect(window.sessionStorage.length).toBe(0);
        expect(mockEntrySockets).toHaveLength(0);
        expect(
          mockFetch.mock.calls.some(([url]) =>
            String(url).includes('/invites/'),
          ),
        ).toBe(false);
      },
    );

    const bad: Array<[string, () => void, (choice: string) => boolean]> = [
      [
        'an expired token',
        () => {
          mockLiveToken.issuedAt = new Date(
            Date.now() - 2 * 60_000,
          ).toISOString();
          mockLiveToken.expiresAt = new Date(Date.now() - 60_000).toISOString();
        },
        () => true,
      ],
      [
        'a token that outlives the lifetime cap',
        () => {
          mockLiveToken.expiresAt = new Date(
            Date.now() + 7 * 3600_000,
          ).toISOString();
        },
        () => true,
      ],
      [
        'a one-hour-plus seat token',
        () => {
          mockLiveToken.expiresAt = new Date(
            Date.now() + 90 * 60_000,
          ).toISOString();
        },
        (choice) => choice !== 'primary',
      ],
    ];
    it.each(
      bad.flatMap(([label, mutate, applies]) =>
        ['primary', 'seat1']
          .filter(applies)
          .map((choice) => [label, choice, mutate] as const),
      ),
    )('refuses %s for %s', async (_label, choice, mutate) => {
      mutate();
      route();
      render(<CampaignCoopEntryPanel />);
      openJoin();
      choose(choice);
      submitJoin();
      expect(await findJoinRefusal()).toHaveTextContent(
        'The server returned an invalid or expired sign-in.',
      );
      expect(window.sessionStorage.length).toBe(0);
      expect(mockEntrySockets).toHaveLength(0);
    });

    it.each(['primary', 'seat1'])(
      'refuses a body that disagrees with its token for %s',
      async (choice) => {
        route({
          token: () =>
            reply(200, { ...mintBody('Guest'), playerId: 'pid_other' }),
          seat: () =>
            reply(200, {
              ...mintBody('Guest'),
              expiresAt: '2099-01-01T00:00:00.000Z',
            }),
        });
        render(<CampaignCoopEntryPanel />);
        openJoin();
        choose(choice);
        submitJoin();
        expect(await findJoinRefusal()).toHaveTextContent(
          'The server returned an invalid or expired sign-in.',
        );
        expect(window.sessionStorage.length).toBe(0);
      },
    );
  });

  it('LS08 records the public binding and per-match bearer on join and refuses a different identity for the same match', async () => {
    route();
    const view = render(<CampaignCoopEntryPanel />);
    openJoin();
    choose('seat1');
    submitJoin('join-secret');
    await waitFor(() => expect(mockEntrySockets).toHaveLength(1));

    expect(JSON.parse(window.sessionStorage.getItem(BINDING_KEY)!)).toEqual({
      matchId: MATCH,
      choice: 'seat1',
      playerId: 'pid_host',
    });
    const bearer = JSON.parse(
      window.sessionStorage.getItem('mekstation.coopCampaign.token.match-3')!,
    );
    expect(bearer).toMatchObject({
      matchId: MATCH,
      playerId: 'pid_host',
      wireToken: 'wire-token',
    });
    expect(storageDump()).not.toContain('join-secret');
    expect(storageDump()).not.toMatch(/privateKey|private_key|password/i);

    // Finish the first join so the dialog closes, then try another identity.
    await act(async () => {
      mockEntrySockets[0].inject(snapshot());
    });
    await waitFor(() => expect(mockRouterPush).toHaveBeenCalled());

    mockLiveToken.playerId = 'pid_other';
    openJoin();
    choose('seat2');
    submitJoin('join-secret');
    expect(await findJoinRefusal()).toHaveTextContent(
      'This credential now belongs to a different player. Forget this sign-in and reclaim through co-op entry; the GM must admit the new identity.',
    );
    expect(
      JSON.parse(window.sessionStorage.getItem(BINDING_KEY)!).playerId,
    ).toBe('pid_host');
    expect(
      JSON.parse(
        window.sessionStorage.getItem('mekstation.coopCampaign.token.match-3')!,
      ).playerId,
    ).toBe('pid_host');
    expect(mockEntrySockets).toHaveLength(1);
    view.unmount();
  });

  it('LS13 join with an invalid stored choice mints nothing and shows the stored-choice message', async () => {
    window.localStorage.setItem(CHOICE_KEY, 'seat9');
    route();
    render(<CampaignCoopEntryPanel />);
    openJoin();
    submitJoin('join-secret');
    expect(await findJoinRefusal()).toHaveTextContent(
      'Saved credential choice is invalid. Forget it and choose again.',
    );
    expect(mintCalls()).toHaveLength(0);
    expect(mockEntrySockets).toHaveLength(0);
    expect(window.sessionStorage.length).toBe(0);
  });

  it('LS08 a second join for the same match with the same identity is not refused', async () => {
    route();
    const view = render(<CampaignCoopEntryPanel />);
    for (const round of [1, 2]) {
      openJoin();
      choose('seat1');
      submitJoin('join-secret');
      await waitFor(() => expect(mockEntrySockets).toHaveLength(round));
      await act(async () => {
        mockEntrySockets[round - 1].inject(snapshot());
      });
      await waitFor(() => expect(mockRouterPush).toHaveBeenCalledTimes(round));
    }
    expect(joinRefusal()).toBeNull();
    expect(JSON.parse(window.sessionStorage.getItem(BINDING_KEY)!)).toEqual({
      matchId: MATCH,
      choice: 'seat1',
      playerId: 'pid_host',
    });
    view.unmount();
  });

  it('LS09 keeps the primary host create request, host session and navigation unchanged', async () => {
    route();
    render(<CampaignCoopEntryPanel />);
    submitCreate('host-secret');
    await waitFor(() =>
      expect(mockRouterPush).toHaveBeenCalledWith(
        '/gameplay/campaigns/campaign-host',
      ),
    );
    const [, init] = mockFetch.mock.calls.find(
      ([url]) => url === '/api/multiplayer/matches',
    )!;
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({
      config: { mapRadius: 8, turnLimit: 20, fogOfWar: false },
      layout: '1v1',
      hostSeatKind: 'spectator',
      displayName: 'Guest',
      coopCampaign: {
        campaignId: 'campaign-host',
        arbitrationMode: 'host-review',
      },
    });
    expect(init.headers['Content-Type']).toBe('application/json');
    expect(mockUpdateCampaign).toHaveBeenCalledWith({
      name: 'Co-op Campaign ROOMAA',
      coopSession: { mode: 'host', roomCode: 'ROOMAA', matchId: 'match-1' },
    });
  });

  it('LS11 refreshes seats after an unknown-outcome write before any second write, through the mounted operator panel', async () => {
    let lists = 0;
    const pendingList = deferredResponse();
    const seatsBody = (generation: number) => ({
      generation,
      replayed: false,
      seats: [
        {
          seatId: 'local-seat-1',
          status: generation ? 'active' : 'unprovisioned',
          label: generation ? 'Scout' : null,
          playerId: generation ? 'pid_seatone' : null,
          generation,
          lockedUntil: null,
        },
        {
          seatId: 'local-seat-2',
          status: 'unprovisioned',
          label: null,
          playerId: null,
          generation: 0,
          lockedUntil: null,
        },
      ],
    });
    const writes: Array<{ expectedGeneration: number }> = [];
    route({
      seatList: () => {
        lists += 1;
        return lists === 2 ? pendingList.promise : reply(200, seatsBody(0));
      },
    });
    const base = mockFetch.getMockImplementation()!;
    mockFetch.mockImplementation(
      async (url: string, init?: { method?: string; body?: string }) => {
        if (url === SEATS_URL && init?.method === 'POST') {
          const body = JSON.parse(String(init.body));
          if (body.action !== 'mint') {
            writes.push(body);
            return writes.length === 1
              ? reply(503, {})
              : reply(200, seatsBody(4));
          }
        }
        return base(url, init);
      },
    );

    render(<CampaignCoopEntryPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Manage Local Seats' }));
    await screen.findByRole('group', { name: 'Local Seat Credentials' });
    const fill = () => {
      fireEvent.change(screen.getByLabelText('Seat Label'), {
        target: { value: 'Scout' },
      });
      fireEvent.change(screen.getByLabelText('Primary Vault Password'), {
        target: { value: 'operator-secret' },
      });
      fireEvent.change(screen.getByLabelText('New Seat Password'), {
        target: { value: 'seat-secret-1' },
      });
    };
    fill();
    fireEvent.click(screen.getByRole('button', { name: 'Provision Seat' }));
    await waitFor(() => expect(lists).toBe(2));
    expect(writes).toHaveLength(1);

    const provision = () =>
      screen.getByRole('button', { name: /provision seat/i });
    expect(provision()).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Revoke Seat' })).toBeDisabled();
    fireEvent.submit(provision().closest('form')!);
    expect(writes).toHaveLength(1);

    await act(async () => {
      pendingList.resolve(reply(200, seatsBody(3)));
    });
    await waitFor(() => expect(provision()).toBeEnabled());
    fill();
    // The refreshed seat is active now: re-provisioning needs its confirmation.
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(provision());
    await waitFor(() => expect(writes).toHaveLength(2));
    expect(writes[1].expectedGeneration).toBe(3);
  });
});
