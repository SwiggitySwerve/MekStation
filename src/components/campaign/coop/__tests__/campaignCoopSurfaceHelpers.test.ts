import type {
  ICampaignSyncTransport,
  CampaignSyncFrameHandler,
} from '@/lib/campaign/coop/campaignSyncTransport';
import type {
  IGuestProposal,
  GuestProposalResult,
} from '@/types/campaign/CoopCampaign';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import {
  registerCampaignSyncTransport,
  _resetCampaignSyncTransportsForTest,
} from '@/lib/campaign/coop/campaignSyncTransport';

import { submitGuestProposalOverTransport } from '../campaignCoopSurfaceHelpers';

function fixture() {
  const frames = new Set<CampaignSyncFrameHandler>();
  const errors = new Set<(error: unknown) => void>();
  const closes = new Set<() => void>();
  const transport: ICampaignSyncTransport = {
    matchId: 'match',
    playerId: 'guest',
    role: 'guest',
    sendProposal: jest.fn(),
    sendDecision: jest.fn(),
    sendHostIntent: jest.fn(),
    sendParticipation: jest.fn(),
    lastSeq: () => -1,
    onFrame: (handler) => {
      frames.add(handler);
      return () => {
        frames.delete(handler);
      };
    },
    onError: (handler) => {
      errors.add(handler);
      return () => {
        errors.delete(handler);
      };
    },
    onClose: (handler) => {
      closes.add(handler);
      return () => {
        closes.delete(handler);
      };
    },
    close: () => {
      [...closes].forEach((handler) => handler());
    },
  };
  const proposal: IGuestProposal = {
    proposalId: 'proposal',
    campaignId: 'campaign',
    proposingPlayerId: 'guest',
    ts: '2026-11-08T00:00:00.000Z',
    intent: {
      kind: 'SpendFunds',
      intentId: 'intent',
      campaignId: 'campaign',
      payload: { amount: 50, reason: 'Ammo' },
    },
  };
  const decision = (result: GuestProposalResult): IServerMessage => ({
    kind: 'CampaignDecision',
    matchId: 'match',
    ts: proposal.ts,
    proposalId: result.proposalId,
    result,
  });
  return { transport, proposal, frames, errors, closes, decision };
}

describe('guest proposal transport waiter ownership', () => {
  afterEach(() => {
    _resetCampaignSyncTransportsForTest();
  });

  it('does not send after a late close subscription immediately reports a closed connection', async () => {
    const { transport, proposal, frames, errors } = fixture();
    transport.onClose = (handler) => {
      handler();
      return () => undefined;
    };
    await expect(
      submitGuestProposalOverTransport(transport, proposal),
    ).resolves.toMatchObject({ reason: 'session-closed' });
    expect(transport.sendProposal).not.toHaveBeenCalled();
    expect([frames.size, errors.size]).toEqual([0, 0]);
  });

  it('registers before send and ignores pending or unrelated decisions', async () => {
    const { transport, proposal, frames, errors, closes, decision } = fixture();
    transport.sendProposal = () => {
      [...frames].forEach((handler) => {
        handler(decision({ status: 'pending', proposalId: 'proposal' }));
        handler(
          decision({
            status: 'mechanically-rejected',
            code: 'INVALID_CAMPAIGN_INTENT',
            reason: 'session-closed',
            proposalId: 'unrelated',
          }),
        );
        handler(
          decision({
            status: 'vetoed',
            proposalId: 'proposal',
            error: {
              ok: false,
              code: 'PROPOSAL_VETOED',
              proposalId: 'proposal',
            },
          }),
        );
      });
    };
    await expect(
      submitGuestProposalOverTransport(transport, proposal),
    ).resolves.toMatchObject({ status: 'vetoed' });
    expect([frames.size, errors.size, closes.size]).toEqual([0, 0, 0]);
  });

  it('sends a proposal again when the GM is back, also after a lost connection', async () => {
    const { transport, proposal, frames, errors, decision } = fixture();
    const say = (message: IServerMessage): void =>
      [...frames].forEach((handler) => handler(message));
    const result = submitGuestProposalOverTransport(transport, proposal);
    say({
      kind: 'Error',
      matchId: 'match',
      ts: proposal.ts,
      code: 'MATCH_PAUSED',
      intentId: 'proposal',
    });
    [...errors].forEach((handler) => handler(new Error('reconnecting')));
    expect(transport.sendProposal).toHaveBeenCalledTimes(1);
    say({ kind: 'MatchResumed', matchId: 'match', ts: proposal.ts });
    say({ kind: 'MatchResumed', matchId: 'match', ts: proposal.ts });
    expect(transport.sendProposal).toHaveBeenCalledTimes(2);
    say(decision({ status: 'committed', proposalId: 'proposal', events: [] }));
    await expect(result).resolves.toMatchObject({ status: 'committed' });
  });

  it('sends a proposal again after each lost connection until it is answered', async () => {
    const { transport, proposal, frames, errors, decision } = fixture();
    const retry = new Set<(retrying: boolean) => void>();
    transport.onReconnecting = (handler) => {
      retry.add(handler);
      return () => {
        retry.delete(handler);
      };
    };
    const say = (message: IServerMessage): void =>
      [...frames].forEach((handler) => handler(message));
    const drop = (): void => {
      // The order of a real loss: the socket's event, then the transport.
      [...errors].forEach((handler) => handler({ type: 'error' }));
      [...retry].forEach((handler) => handler(true));
      [...errors].forEach((handler) => handler(new Error('lost')));
      [...retry].forEach((handler) => handler(false));
    };
    const result = submitGuestProposalOverTransport(transport, proposal);
    for (const times of [2, 3]) {
      drop();
      say({
        kind: 'MatchPaused',
        matchId: 'match',
        ts: proposal.ts,
        reason: 'gm-absent',
        pendingSlots: [],
      });
      expect(transport.sendProposal).toHaveBeenCalledTimes(times - 1);
      say({ kind: 'MatchResumed', matchId: 'match', ts: proposal.ts });
      say({ kind: 'MatchResumed', matchId: 'match', ts: proposal.ts });
      expect(transport.sendProposal).toHaveBeenCalledTimes(times);
      expect(transport.sendProposal).toHaveBeenLastCalledWith(proposal);
      say(decision({ status: 'pending', proposalId: 'proposal' }));
    }
    say(decision({ status: 'committed', proposalId: 'proposal', events: [] }));
    await expect(result).resolves.toMatchObject({ status: 'committed' });
    expect([frames.size, errors.size, retry.size]).toEqual([0, 0, 0]);
  });

  it('stops waiting when an older server only refuses the used id', async () => {
    const { transport, proposal, frames } = fixture();
    const result = submitGuestProposalOverTransport(transport, proposal);
    const refuse = (intentId: string): void =>
      [...frames].forEach((handler) =>
        handler({
          kind: 'Error',
          matchId: 'match',
          ts: proposal.ts,
          code: 'INVALID_INTENT',
          reason: 'malformed-intent',
          intentId,
        }),
      );
    refuse('another');
    expect(frames.size).toBe(1);
    refuse('proposal');
    await expect(result).resolves.toMatchObject({ reason: 'session-closed' });
  });

  it.each([
    ['PROJECTION_REBUILDING', undefined, 'rebuilding the campaign'],
    ['CAMPAIGN_NOT_CONVERGED', 'behind', 'not every player has caught up'],
    ['AUTH_REJECTED', 'campaign-not-a-member', 'takes no proposals from you'],
    ['AUTH_REJECTED', 'membership-revoked', 'takes no proposals from you'],
    ['RATE_LIMITED', undefined, 'the server refused it (RATE_LIMITED)'],
  ] as const)(
    'ends only the refused proposal on %s (%s)',
    async (code, reason, text) => {
      const { transport, proposal, frames, errors, closes, decision } =
        fixture();
      const refuse = (intentId?: string): void =>
        [...frames].forEach((handler) =>
          handler({
            kind: 'Error',
            matchId: 'match',
            ts: proposal.ts,
            code,
            reason,
            intentId,
          }),
        );
      const outcome = jest.fn();
      void submitGuestProposalOverTransport(transport, proposal).then(
        outcome,
        (error: Error) => outcome(error.message),
      );
      const second = jest.fn();
      void submitGuestProposalOverTransport(transport, {
        ...proposal,
        proposalId: 'second',
      }).then(second, second);
      refuse('another');
      refuse();
      await Promise.resolve();
      expect(outcome).not.toHaveBeenCalled();

      refuse('proposal');
      await Promise.resolve();
      await Promise.resolve();
      expect(outcome.mock.calls).toEqual([[expect.stringContaining(text)]]);
      // Nothing is sent again, and the other proposal still waits.
      expect(transport.sendProposal).toHaveBeenCalledTimes(2);
      expect(frames.size).toBe(1);
      [...frames].forEach((handler) =>
        handler(
          decision({ status: 'committed', proposalId: 'second', events: [] }),
        ),
      );
      await Promise.resolve();
      expect(second.mock.calls).toEqual([
        [expect.objectContaining({ status: 'committed' })],
      ]);
      expect([frames.size, errors.size, closes.size]).toEqual([0, 0, 0]);
    },
  );

  it('waits on for an order that may be saved', async () => {
    const { transport, proposal, frames, decision } = fixture();
    const outcome = jest.fn();
    void submitGuestProposalOverTransport(transport, proposal).then(
      outcome,
      outcome,
    );
    const say = (message: IServerMessage): void =>
      [...frames].forEach((handler) => handler(message));
    say({
      kind: 'Error',
      matchId: 'match',
      ts: proposal.ts,
      code: 'STORE_FAILURE',
      reason: 'proposal-save-unconfirmed',
      intentId: 'proposal',
    });
    await Promise.resolve();
    expect(outcome).not.toHaveBeenCalled();
    say(decision({ status: 'committed', proposalId: 'proposal', events: [] }));
    await Promise.resolve();
    expect(outcome.mock.calls).toEqual([
      [expect.objectContaining({ status: 'committed' })],
    ]);
  });

  it('settles the old waiter on replacement without closing a foreign socket or replaying a proposal', async () => {
    const old = fixture();
    registerCampaignSyncTransport(old.transport);
    const listeningBefore = old.frames.size;
    let closed: GuestProposalResult | undefined;
    void submitGuestProposalOverTransport(old.transport, old.proposal).then(
      (r) => {
        closed = r;
      },
    );
    const fresh = fixture();
    registerCampaignSyncTransport(fresh.transport);
    await Promise.resolve();
    expect(closed).toMatchObject({ reason: 'session-closed' });
    expect(old.frames.size).toBe(listeningBefore);
    expect(fresh.transport.sendProposal).not.toHaveBeenCalled();
    const next = submitGuestProposalOverTransport(
      fresh.transport,
      fresh.proposal,
    );
    [...fresh.frames].forEach((handler) =>
      handler(
        fresh.decision({
          status: 'vetoed',
          proposalId: 'proposal',
          error: { ok: false, code: 'PROPOSAL_VETOED', proposalId: 'proposal' },
        }),
      ),
    );
    await expect(next).resolves.toMatchObject({ status: 'vetoed' });
  });
  it('rejects a reused id without sending or resolving the original twice', async () => {
    const { transport, proposal, frames, decision } = fixture();
    let original: GuestProposalResult | undefined;
    void submitGuestProposalOverTransport(transport, proposal).then((r) => {
      original = r;
    });
    await expect(
      submitGuestProposalOverTransport(transport, proposal),
    ).resolves.toMatchObject({
      status: 'mechanically-rejected',
      reason: 'malformed-intent',
    });
    expect(transport.sendProposal).toHaveBeenCalledTimes(1);
    expect(original).toBeUndefined();
    [...frames].forEach((handler) =>
      handler(
        decision({
          status: 'vetoed',
          proposalId: 'proposal',
          error: { ok: false, code: 'PROPOSAL_VETOED', proposalId: 'proposal' },
        }),
      ),
    );
    await Promise.resolve();
    expect(original?.status).toBe('vetoed');
    expect(frames.size).toBe(0);
    await expect(
      submitGuestProposalOverTransport(transport, proposal),
    ).resolves.toMatchObject({ reason: 'malformed-intent' });
  });

  it('settles every waiter and removes listeners on connection close', async () => {
    const { transport, proposal, frames, errors, closes } = fixture();
    const results: GuestProposalResult[] = [];
    void submitGuestProposalOverTransport(transport, proposal).then((r) =>
      results.push(r),
    );
    void submitGuestProposalOverTransport(transport, {
      ...proposal,
      proposalId: 'second',
    }).then((r) => results.push(r));
    transport.close();
    await Promise.resolve();
    expect(results).toHaveLength(2);
    expect(
      results.every(
        (r) =>
          r.status === 'mechanically-rejected' && r.reason === 'session-closed',
      ),
    ).toBe(true);
    expect([frames.size, errors.size, closes.size]).toEqual([0, 0, 0]);
  });

  it('settles an error as a terminal result so the guest hook can leave pending', async () => {
    const { transport, proposal, errors, frames } = fixture();
    const pending = submitGuestProposalOverTransport(transport, proposal);
    [...errors].forEach((handler) => handler(new Error('offline')));
    await expect(pending).resolves.toMatchObject({ reason: 'session-closed' });
    expect(frames.size).toBe(0);
  });

  it('cleans up if sending throws synchronously', async () => {
    const { transport, proposal, errors, frames, closes } = fixture();
    transport.sendProposal = () => {
      throw new Error('send failed');
    };
    await expect(
      submitGuestProposalOverTransport(transport, proposal),
    ).resolves.toMatchObject({ reason: 'session-closed' });
    expect([frames.size, errors.size, closes.size]).toEqual([0, 0, 0]);
  });
});
