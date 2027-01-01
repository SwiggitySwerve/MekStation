/**
 * Tests for `GuestProposalSurface` + `useGuestProposals` (CO2,
 * tasks 6.4).
 *
 * Covers: a guest control submits a proposal not a commit; the pending
 * indicator shows while unresolved and a duplicate submit is disabled;
 * the indicator clears on resolution; a veto and a mechanical rejection
 * are visually distinct.
 */

import {
  act,
  cleanup,
  render,
  renderHook,
  screen,
} from '@testing-library/react';
import React from 'react';

import type { ICampaignIntent } from '@/types/campaign/CampaignSync';
import type {
  GuestProposalResult,
  IGuestProposal,
} from '@/types/campaign/CoopCampaign';

import {
  _resetCampaignSyncTransportsForTest,
  connectStoredCampaignSyncTransport,
  registerCampaignSyncTransport,
  type ICampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import { storeCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import {
  _resetCoopRuntimeSessions,
  openCoopRuntimeSession,
} from '@/lib/campaign/coop/coopRuntimeSession';
import { useCampaignMirrorStore } from '@/lib/p2p/campaignMirrorStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { createCampaign } from '@/types/campaign/Campaign';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
import {
  createGuestCoopSession,
  createHostCoopSession,
} from '@/types/campaign/CoopSession';

import { CampaignCoopRouteSurfaceConnected } from '../CampaignCoopRouteSurfaceConnected';
import { GuestProposalSurface } from '../GuestProposalSurface';
import { useGuestProposals } from '../useGuestProposals';

const SPEND_INTENT: ICampaignIntent = {
  kind: 'SpendFunds',
  campaignId: 'campaign-1',
  intentId: 'intent-spend',
  payload: { amount: 50_000, reason: 'Ammo' },
};

/**
 * A controllable transport — `submit` returns a promise the test
 * resolves explicitly, so the pending window is observable.
 */
function deferredTransport(): {
  transport: (p: IGuestProposal) => Promise<GuestProposalResult>;
  resolveWith: (result: GuestProposalResult) => void;
} {
  let resolver: ((r: GuestProposalResult) => void) | null = null;
  return {
    transport: () =>
      new Promise<GuestProposalResult>((resolve) => {
        resolver = resolve;
      }),
    resolveWith: (result) => {
      resolver?.(result);
    },
  };
}

describe('useGuestProposals — proposal lifecycle', () => {
  it.each(['throw', 'reject'] as const)(
    'clears pending and permits retry when the transport fails by %s',
    async (failure) => {
      const transport = jest.fn((): Promise<GuestProposalResult> => {
        if (failure === 'throw') throw new Error('Connection lost');
        return Promise.reject(new Error('Connection lost'));
      });
      const { result } = renderHook(() =>
        useGuestProposals(transport, 'guest-player'),
      );
      await act(async () => {
        await expect(result.current.submit(SPEND_INTENT)).resolves.toBeNull();
      });
      expect(result.current.isPending('SpendFunds')).toBe(false);
      expect(result.current.proposals[0].outcomeLabel).toContain(
        'Connection lost',
      );
      expect(result.current.proposals[0].status).toBe('submission-failed');

      transport.mockResolvedValue({
        status: 'committed',
        proposalId: 'proposal-retry',
        events: [],
      });
      await act(async () => {
        await result.current.submit({ ...SPEND_INTENT, intentId: 'retry' });
      });
      expect(transport).toHaveBeenCalledTimes(2);
      expect(result.current.proposals[1].status).toBe('committed');
    },
  );

  it('marks a proposal pending then resolved', async () => {
    const { transport, resolveWith } = deferredTransport();
    const { result } = renderHook(() =>
      useGuestProposals(transport, 'guest-player'),
    );

    // Submit — the proposal is pending immediately.
    let submitPromise: Promise<GuestProposalResult | null>;
    act(() => {
      submitPromise = result.current.submit(SPEND_INTENT);
    });
    expect(result.current.isPending('SpendFunds')).toBe(true);

    // Resolve — pending clears.
    await act(async () => {
      resolveWith({
        status: 'committed',
        proposalId: 'proposal-intent-spend',
        events: [],
      });
      await submitPromise;
    });
    expect(result.current.isPending('SpendFunds')).toBe(false);
    expect(result.current.proposals[0].status).toBe('committed');
  });

  it('says nothing changed when the save failed, and lets the guest propose again', async () => {
    const { result } = renderHook(() =>
      useGuestProposals(
        async ({ proposalId }) => ({
          status: 'mechanically-rejected',
          proposalId,
          code: 'INVALID_CAMPAIGN_INTENT',
          reason: 'not-saved',
        }),
        'guest-1',
      ),
    );
    await act(async () => {
      await result.current.submit(SPEND_INTENT);
    });
    expect(result.current.proposals[0]?.outcomeLabel).toBe(
      'The campaign could not be saved, so nothing changed. Propose it again',
    );
    expect(result.current.isPending('SpendFunds')).toBe(false);
  });

  it('disables a duplicate submit while a proposal of the same kind is pending', async () => {
    const { transport } = deferredTransport();
    const { result } = renderHook(() =>
      useGuestProposals(transport, 'guest-player'),
    );

    act(() => {
      void result.current.submit(SPEND_INTENT);
    });
    expect(result.current.isPending('SpendFunds')).toBe(true);

    // A second submit of the same kind is a no-op (returns null).
    let duplicate: GuestProposalResult | null = {
      status: 'pending',
      proposalId: 'x',
    };
    await act(async () => {
      duplicate = await result.current.submit(SPEND_INTENT);
    });
    expect(duplicate).toBeNull();
    // Still exactly one tracked proposal.
    expect(result.current.proposals).toHaveLength(1);
  });
});

describe('GuestProposalSurface — rendering', () => {
  function ProbeSurface({
    transport,
  }: {
    transport: (p: IGuestProposal) => Promise<GuestProposalResult>;
  }): React.ReactElement {
    const api = useGuestProposals(transport, 'guest-player');
    return (
      <GuestProposalSurface
        api={api}
        actions={[
          {
            kind: 'SpendFunds',
            label: 'Spend Funds',
            buildIntent: () => SPEND_INTENT,
          },
        ]}
      />
    );
  }

  it('announces a failed submission and enables the action again', async () => {
    render(
      <ProbeSurface
        transport={() => Promise.reject(new Error('Connection lost'))}
      />,
    );
    await act(async () => {
      screen.getByTestId('guest-action-SpendFunds').click();
    });
    expect(
      screen.getByTestId('guest-proposal-submission-failed'),
    ).toHaveTextContent('Submission failed — Connection lost');
    expect(screen.getByTestId('guest-decision-announcement')).toHaveTextContent(
      'Submission failed — Connection lost',
    );
    expect(screen.getByTestId('guest-action-SpendFunds')).toBeEnabled();
    expect(screen.queryByTestId('guest-action-SpendFunds-pending')).toBeNull();
  });

  it('a guest control submits a proposal and shows the pending indicator', async () => {
    const { transport } = deferredTransport();
    render(<ProbeSurface transport={transport} />);

    await act(async () => {
      screen.getByTestId('guest-action-SpendFunds').click();
    });

    // The action is now pending — indicator visible, control disabled.
    expect(
      screen.getByTestId('guest-action-SpendFunds-pending'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('guest-action-SpendFunds')).toBeDisabled();
  });

  it('keeps the answer on screen when the action is no longer offered', async () => {
    const { transport, resolveWith } = deferredTransport();
    function Shrinking({ offered }: { offered: boolean }): React.ReactElement {
      const api = useGuestProposals(transport, 'guest-player');
      return (
        <GuestProposalSurface
          api={api}
          actions={
            offered
              ? [
                  {
                    kind: 'SpendFunds',
                    label: 'Spend Funds',
                    buildIntent: () => SPEND_INTENT,
                  },
                ]
              : []
          }
          note={offered ? undefined : 'Too little money.'}
        />
      );
    }
    const { rerender } = render(<Shrinking offered />);
    await act(async () => {
      screen.getByTestId('guest-action-SpendFunds').click();
    });
    await act(async () => {
      resolveWith({
        status: 'committed',
        proposalId: 'proposal-intent-spend',
        events: [],
      });
    });
    rerender(<Shrinking offered={false} />);

    expect(screen.getByTestId('guest-proposal-committed')).toBeVisible();
    expect(screen.getByText('Too little money.')).toBeVisible();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('renders a veto distinctly from a mechanical rejection', async () => {
    // Veto resolution.
    const veto = deferredTransport();
    const { unmount } = render(<ProbeSurface transport={veto.transport} />);
    await act(async () => {
      screen.getByTestId('guest-action-SpendFunds').click();
    });
    await act(async () => {
      veto.resolveWith({
        status: 'vetoed',
        proposalId: 'proposal-intent-spend',
        error: {
          ok: false,
          code: 'PROPOSAL_VETOED',
          proposalId: 'proposal-intent-spend',
        },
      });
    });
    expect(screen.getByTestId('guest-proposal-vetoed')).toBeInTheDocument();
    unmount();

    // Mechanical rejection resolution.
    const reject = deferredTransport();
    render(<ProbeSurface transport={reject.transport} />);
    await act(async () => {
      screen.getByTestId('guest-action-SpendFunds').click();
    });
    await act(async () => {
      reject.resolveWith({
        status: 'mechanically-rejected',
        proposalId: 'proposal-intent-spend',
        code: 'INVALID_CAMPAIGN_INTENT',
        reason: 'insufficient-funds',
      });
    });
    expect(
      screen.getByTestId('guest-proposal-mechanically-rejected'),
    ).toBeInTheDocument();
    // The two outcomes use distinct testids → visually distinct.
    expect(screen.queryByTestId('guest-proposal-vetoed')).toBeNull();
  });
});

describe('CampaignCoopRouteSurfaceConnected runtime proposal transport', () => {
  beforeEach(() => {
    _resetCoopRuntimeSessions();
    _resetCampaignSyncTransportsForTest();
    useCampaignMirrorStore.getState().reset();
    resetCampaignStore();
    window.sessionStorage.clear();
  });

  afterEach(() => {
    cleanup();
    _resetCoopRuntimeSessions();
    _resetCampaignSyncTransportsForTest();
    useCampaignMirrorStore.getState().reset();
    resetCampaignStore();
    window.sessionStorage.clear();
  });

  it('submits guest proposals through the runtime arbiter and resolves committed', async () => {
    const host = {
      ...createCampaign('Host Campaign', 'mercenary', {
        startingFunds: 1_000_000,
      }),
      id: 'campaign-1',
      coopSession: createHostCoopSession('ABC234', 'match-1'),
    };
    await openCoopRuntimeSession(host, {
      matchId: 'match-1',
      roomCode: 'ABC234',
      arbitrationMode: 'auto-approve',
    });
    const guest = {
      ...createCampaign('Guest Mirror', 'mercenary'),
      id: 'campaign-1',
      coopSession: createGuestCoopSession('match-1', 'ABC234'),
    };

    // Task 5.6 gates guest controls on a converged replica, so this
    // setup now seeds the synced mirror it always implied: a guest with
    // NO mirror has nothing to propose against, and testing the proposal
    // transport from that state was testing an unreachable situation.
    useCampaignMirrorStore.getState().applySnapshot({
      sequence: 0,
      campaignId: 'campaign-1',
      ts: '3025-01-01T00:00:00.000Z',
      authorPlayerId: 'host',
      type: 'CampaignSnapshotPublished',
      scope: 'campaign',
      payload: {
        matchId: 'match-1',
        revision: 0,
        state: {
          ...createEmptyCampaignState('campaign-1'),
          balance: 1_000_000,
        },
      },
    } as never);

    render(
      <CampaignCoopRouteSurfaceConnected campaign={guest} routeId="finances" />,
    );

    await act(async () => {
      screen.getByTestId('guest-action-SpendFunds').click();
    });

    expect(
      await screen.findByTestId('guest-proposal-committed'),
    ).toHaveTextContent('Approved by the GM');
    expect(
      screen.queryByTestId('guest-action-SpendFunds-pending'),
    ).not.toBeInTheDocument();
  });

  it('does not project an older reconnect snapshot over a freshly refetched guest date', async () => {
    const guest = {
      ...createCampaign('Guest Reload', 'mercenary'),
      id: 'campaign-reload',
      campaignStartDate: new Date('3025-07-01T00:00:00.000Z'),
      currentDate: new Date('3025-07-10T00:00:00.000Z'),
      coopSession: createGuestCoopSession('match-reload', 'ABC234'),
    };
    useCampaignStore().getState().switchCampaign(guest);
    useCampaignMirrorStore
      .getState()
      .beginMirror(
        { hostPeerId: 'host-player', guestPeerId: 'guest-player' },
        'guest-player',
      );
    useCampaignMirrorStore.getState().applySnapshot({
      type: 'CampaignSnapshotPublished',
      sequence: -1,
      campaignId: guest.id,
      ts: '3025-07-09T00:00:00.000Z',
      authorPlayerId: 'host-player',
      scope: 'campaign',
      payload: {
        state: {
          ...createEmptyCampaignState(guest.id),
          day: 8,
          balance: guest.finances.balance.amount,
        },
      },
    });
    storeCoopCampaignToken({
      matchId: 'match-reload',
      playerId: 'guest-player',
      wireToken: 'wire-token',
      displayName: 'Guest Player',
    });
    // The mounted campaign's id, so a creator bound to it (P2CG1G2)
    // reuses this transport instead of detaching it.
    const transport: ICampaignSyncTransport = {
      matchId: 'match-reload',
      campaignId: guest.id,
      playerId: 'guest-player',
      role: 'guest',
      sendProposal: jest.fn(),
      sendDecision: jest.fn(),
      sendHostIntent: jest.fn(),
      sendParticipation: jest.fn(),
      onFrame: jest.fn(() => () => undefined),
      onError: jest.fn(() => () => undefined),
      close: jest.fn(),
      lastSeq: jest.fn(() => -1),
    };
    registerCampaignSyncTransport(transport);
    expect(
      connectStoredCampaignSyncTransport({
        matchId: 'match-reload',
        role: 'guest',
        roomCode: 'ABC234',
        expectedCampaignId: guest.id,
      }),
    ).toBe(transport);

    render(
      <CampaignCoopRouteSurfaceConnected
        campaign={guest}
        routeId="dashboard"
      />,
    );
    await act(async () => {
      await Promise.resolve();
    });

    expect(
      useCampaignStore().getState().campaign?.currentDate.toISOString(),
    ).toBe('3025-07-10T00:00:00.000Z');
  });
});
