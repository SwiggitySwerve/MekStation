/**
 * Tests for `CampaignGmArbiter` — the host-as-GM arbitration layer
 * (CO2, tasks 4.4, 5.5).
 *
 * Covers: a guest proposal does not commit until approved; an approve
 * commits and broadcasts the CO1 event; auto-approve commits with no
 * host step; host-review waits for the host; a vetoed proposal commits
 * nothing; an over-balance proposal is rejected before review in both
 * modes; CO1 mechanical validation runs first.
 */

import type { ICampaignIntentContext } from '@/lib/multiplayer/server/CampaignMatchHostIntent';
import type {
  ICampaignAuthoritativeState,
  ICampaignEvent,
} from '@/types/campaign/CampaignSync';
import type { IGuestProposal } from '@/types/campaign/CoopCampaign';

import { campaignMarketIntentContext } from '@/lib/campaign/markets/authoritativeOffers';
import { InMemoryCampaignEventStore } from '@/lib/campaign/sync/InMemoryCampaignEventStore';
import { CampaignGmArbiter } from '@/lib/multiplayer/server/CampaignGmArbiter';
import { CampaignMatchHost } from '@/lib/multiplayer/server/CampaignMatchHost';
import { isStarMapLoaded } from '@/lib/starmap/starMap';
import { createCampaign } from '@/types/campaign/Campaign';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
import { PROPOSAL_VETOED } from '@/types/campaign/CoopCampaign';
import { getStandingLevel } from '@/types/campaign/factionStanding/IFactionStanding';

const CAMPAIGN_ID = 'campaign-gm';
const HOST_ID = 'host-player';
const GUEST_ID = 'guest-player';

describe('proposal identity and closure', () => {
  it('keeps the original timeout deadline when an id is reused', async () => {
    jest.useFakeTimers();
    const { arbiter } = await makeArbiterWithTimeout(
      'host-review',
      stateWith({ balance: 600_000 }),
      500,
    );
    try {
      const resolved = jest.fn();
      arbiter.subscribeResolved(resolved);
      await arbiter.submitProposal(spendProposal(50_000, 'timed'));
      jest.advanceTimersByTime(250);
      await arbiter.submitProposal(spendProposal(90_000, 'timed'));
      jest.advanceTimersByTime(250);
      expect(resolved).toHaveBeenCalledTimes(1);
      expect(arbiter.getPendingProposals()).toEqual([]);
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      arbiter.close();
      jest.useRealTimers();
    }
  });
  it('reserves the id before an auto-approved commit finishes', async () => {
    const { arbiter, host } = await makeArbiter(
      'auto-approve',
      stateWith({ balance: 600_000 }),
    );
    let release!: () => void;
    const waiting = new Promise<void>((resolve) => {
      release = resolve;
    });
    const apply = host.applyHostIntent;
    const commit = jest
      .spyOn(host, 'applyHostIntent')
      .mockImplementation(async (...args) => {
        await waiting;
        return apply(...args);
      });
    try {
      const first = arbiter.submitProposal(spendProposal(50_000, 'inflight'));
      const duplicate = arbiter.submitProposal(
        spendProposal(90_000, 'inflight'),
      );
      release();
      await first;
      await expect(duplicate).resolves.toMatchObject({
        reason: 'malformed-intent',
      });
      expect(commit).toHaveBeenCalledTimes(1);
    } finally {
      release();
      arbiter.close();
    }
  });

  it.each(['host-review', 'auto-approve'] as const)(
    'rejects reused ids in %s without replacing or committing twice',
    async (mode) => {
      const { arbiter, host } = await makeArbiter(
        mode,
        stateWith({ balance: 600_000 }),
      );
      try {
        await arbiter.submitProposal(spendProposal(50_000, 'same-id'));
        await expect(
          arbiter.submitProposal(spendProposal(90_000, 'same-id')),
        ).resolves.toMatchObject({
          status: 'mechanically-rejected',
          reason: 'malformed-intent',
          proposalId: 'same-id',
        });
        if (mode === 'host-review') {
          expect(arbiter.getPendingProposals()[0]?.proposal.intent).toEqual(
            spendProposal(50_000, 'same-id').intent,
          );
          await arbiter.decide('same-id', 'approve');
        }
        expect(host.getState().balance).toBe(550_000);
        await expect(
          arbiter.submitProposal(spendProposal(70_000, 'same-id')),
        ).resolves.toMatchObject({ reason: 'malformed-intent' });
      } finally {
        arbiter.close();
      }
    },
  );

  it('settles every queued proposal once, clears the queue, and refuses submissions after close', async () => {
    const { arbiter } = await makeArbiter(
      'host-review',
      stateWith({ balance: 600_000 }),
    );
    const resolved = jest.fn();
    arbiter.subscribeResolved(resolved);
    await arbiter.submitProposal(spendProposal(50_000, 'first'));
    await arbiter.submitProposal(spendProposal(50_000, 'second'));
    arbiter.close();
    arbiter.close();
    expect(resolved.mock.calls.map(([result]) => result)).toEqual([
      expect.objectContaining({
        proposalId: 'first',
        status: 'mechanically-rejected',
        reason: 'session-closed',
      }),
      expect.objectContaining({
        proposalId: 'second',
        status: 'mechanically-rejected',
        reason: 'session-closed',
      }),
    ]);
    expect(arbiter.getPendingProposals()).toEqual([]);
    await expect(arbiter.decide('first', 'approve')).resolves.toBeNull();
    await expect(
      arbiter.submitProposal(spendProposal(50_000, 'third')),
    ).resolves.toMatchObject({ reason: 'session-closed' });
  });
});

function stateWith(
  patch: Partial<ICampaignAuthoritativeState>,
): ICampaignAuthoritativeState {
  return { ...createEmptyCampaignState(CAMPAIGN_ID), ...patch };
}

async function makeArbiter(
  mode: 'auto-approve' | 'host-review',
  initialState: ICampaignAuthoritativeState,
  intentContext?: ICampaignIntentContext,
): Promise<{
  arbiter: CampaignGmArbiter;
  host: CampaignMatchHost;
  received: ICampaignEvent[];
}> {
  const host = new CampaignMatchHost({
    campaignId: CAMPAIGN_ID,
    hostPlayerId: HOST_ID,
    eventStore: new InMemoryCampaignEventStore(),
    initialState,
    ...(intentContext === undefined ? {} : { intentContext }),
  });
  const received: ICampaignEvent[] = [];
  host.subscribe((event) => received.push(event));
  await host.open();
  received.length = 0;
  return { arbiter: new CampaignGmArbiter(host, mode), host, received };
}

function spendProposal(amount: number, id = 'proposal-1'): IGuestProposal {
  return {
    proposalId: id,
    campaignId: CAMPAIGN_ID,
    proposingPlayerId: GUEST_ID,
    ts: '2026-05-19T10:00:00.000Z',
    intent: {
      kind: 'SpendFunds',
      campaignId: CAMPAIGN_ID,
      intentId: `intent-${id}`,
      payload: { amount, reason: 'Ammo' },
    },
  };
}

/** The host's market: one recruit at a price the guest never names. */
const HOST_MARKET: ICampaignIntentContext = {
  personnelOffer: (offerId) =>
    offerId === 'offer-1'
      ? {
          offerId,
          name: 'Pilot One',
          hireCost: 75_000,
          expirationDate: '3025-12-31',
          campaignDate: '3025-01-01',
        }
      : null,
};

function hireProposal(
  offerId = 'offer-1',
  id = 'proposal-hire',
): IGuestProposal {
  return {
    proposalId: id,
    campaignId: CAMPAIGN_ID,
    proposingPlayerId: GUEST_ID,
    ts: '2026-05-19T10:00:00.000Z',
    intent: {
      kind: 'HireOffer',
      campaignId: CAMPAIGN_ID,
      intentId: `intent-${id}`,
      payload: { offerId },
    },
  };
}

describe('CampaignGmArbiter — auto-approve mode', () => {
  it('commits a valid proposal immediately with no host step', async () => {
    const { arbiter, host, received } = await makeArbiter(
      'auto-approve',
      stateWith({ balance: 600_000 }),
    );

    const result = await arbiter.submitProposal(spendProposal(100_000));

    expect(result.status).toBe('committed');
    // No host review step — the pending queue stays empty.
    expect(arbiter.getPendingProposals()).toHaveLength(0);
    // The CO1 event committed and broadcast.
    expect(received).toHaveLength(1);
    expect(received[0].type).toBe('FundsChanged');
    expect(host.getState().balance).toBe(500_000);
  });

  it('rejects an over-balance proposal before any review', async () => {
    const { arbiter, received } = await makeArbiter(
      'auto-approve',
      stateWith({ balance: 600_000 }),
    );

    const result = await arbiter.submitProposal(spendProposal(700_000));

    expect(result.status).toBe('mechanically-rejected');
    if (result.status === 'mechanically-rejected') {
      expect(result.code).toBe('INVALID_CAMPAIGN_INTENT');
      expect(result.reason).toBe('insufficient-funds');
    }
    // Nothing committed, queue empty.
    expect(received).toHaveLength(0);
    expect(arbiter.getPendingProposals()).toHaveLength(0);
  });

  it('rejects a malformed proposal as mechanically-rejected', async () => {
    const { arbiter } = await makeArbiter(
      'auto-approve',
      stateWith({ balance: 600_000 }),
    );
    const result = await arbiter.submitProposal({ nonsense: true });
    expect(result.status).toBe('mechanically-rejected');
    if (result.status === 'mechanically-rejected') {
      expect(result.reason).toBe('malformed-intent');
    }
  });
});

describe('CampaignGmArbiter - a journey before the star map is loaded', () => {
  it('refuses a closed destination at submit instead of queueing it', async () => {
    // Outlawed by the Draconis Combine, which holds Luthien.
    const campaign = {
      ...createCampaign('Access Company', 'Davion'),
      id: CAMPAIGN_ID,
      currentDate: new Date('3025-01-01T00:00:00.000Z'),
      currentSystemId: 'terra',
      factionStandings: {
        Kurita: {
          factionId: 'Kurita',
          regard: -50,
          level: getStandingLevel(-50),
          accoladeLevel: 0,
          censureLevel: 0,
          history: [],
        },
      },
    };
    const { arbiter } = await makeArbiter(
      'host-review',
      stateWith({ balance: 600_000 }),
      campaignMarketIntentContext(CAMPAIGN_ID, () => campaign),
    );
    expect(isStarMapLoaded()).toBe(false);

    await expect(
      arbiter.submitProposal({
        proposalId: 'journey',
        campaignId: CAMPAIGN_ID,
        proposingPlayerId: GUEST_ID,
        ts: '2026-05-19T10:00:00.000Z',
        intent: {
          kind: 'AdvanceDay',
          campaignId: CAMPAIGN_ID,
          intentId: 'intent-journey',
          payload: { travelToSystemId: 'luthien' },
        },
      }),
    ).resolves.toMatchObject({
      status: 'mechanically-rejected',
      reason: 'system-closed',
    });
    expect(arbiter.getPendingProposals()).toEqual([]);
    arbiter.close();
  });
});

describe('CampaignGmArbiter — host-review mode', () => {
  it('queues a valid proposal as pending without committing', async () => {
    const { arbiter, host, received } = await makeArbiter(
      'host-review',
      stateWith({ balance: 600_000 }),
    );

    const result = await arbiter.submitProposal(spendProposal(100_000));

    expect(result.status).toBe('pending');
    // The proposal does NOT commit until approved.
    expect(received).toHaveLength(0);
    expect(host.getState().balance).toBe(600_000);
    // It is surfaced on the host review queue with context.
    const pending = arbiter.getPendingProposals();
    expect(pending).toHaveLength(1);
    expect(pending[0].balanceAtSubmit).toBe(600_000);
    expect(pending[0].effectSummary).toContain('Spend');
  });

  it('an approve decision commits and broadcasts the CO1 event', async () => {
    const { arbiter, host, received } = await makeArbiter(
      'host-review',
      stateWith({ balance: 600_000 }),
    );
    await arbiter.submitProposal(spendProposal(100_000));

    const decision = await arbiter.decide('proposal-1', 'approve');

    expect(decision?.status).toBe('committed');
    expect(received).toHaveLength(1);
    expect(received[0].type).toBe('FundsChanged');
    expect(host.getState().balance).toBe(500_000);
    // The proposal left the queue.
    expect(arbiter.getPendingProposals()).toHaveLength(0);
  });

  it('a veto commits nothing and returns PROPOSAL_VETOED', async () => {
    const { arbiter, host, received } = await makeArbiter(
      'host-review',
      stateWith({ balance: 600_000 }),
    );
    await arbiter.submitProposal(spendProposal(100_000));

    const decision = await arbiter.decide('proposal-1', 'veto');

    expect(decision?.status).toBe('vetoed');
    if (decision?.status === 'vetoed') {
      expect(decision.error.code).toBe(PROPOSAL_VETOED);
      expect(decision.error.code).not.toBe('INVALID_CAMPAIGN_INTENT');
      expect(decision.error.proposalId).toBe('proposal-1');
    }
    // Nothing committed; balance unchanged; connection still open.
    expect(received).toHaveLength(0);
    expect(host.getState().balance).toBe(600_000);
    expect(host.isClosed()).toBe(false);
    expect(arbiter.getPendingProposals()).toHaveLength(0);
  });

  it('an over-balance proposal is rejected before it reaches the review queue', async () => {
    const { arbiter } = await makeArbiter(
      'host-review',
      stateWith({ balance: 600_000 }),
    );

    const result = await arbiter.submitProposal(spendProposal(700_000));

    expect(result.status).toBe('mechanically-rejected');
    if (result.status === 'mechanically-rejected') {
      expect(result.reason).toBe('insufficient-funds');
    }
    // The host is never asked to approve an over-balance spend.
    expect(arbiter.getPendingProposals()).toHaveLength(0);
  });

  it('decide returns null for an unknown proposal id', async () => {
    const { arbiter } = await makeArbiter(
      'host-review',
      stateWith({ balance: 600_000 }),
    );
    expect(await arbiter.decide('no-such-proposal', 'approve')).toBeNull();
  });

  it('an approval that drifted over-balance resolves mechanically-rejected', async () => {
    const { arbiter, host } = await makeArbiter(
      'host-review',
      stateWith({ balance: 600_000 }),
    );
    // Queue a 500k proposal — valid at submit.
    await arbiter.submitProposal(spendProposal(500_000, 'proposal-big'));
    // Meanwhile the host spends 400k directly.
    await host.applyHostIntent({
      kind: 'SpendFunds',
      campaignId: CAMPAIGN_ID,
      intentId: 'host-spend',
      payload: { amount: 400_000, reason: 'Direct host spend' },
    });
    expect(host.getState().balance).toBe(200_000);

    // Approving the now-stale 500k proposal no longer fits the balance.
    const decision = await arbiter.decide('proposal-big', 'approve');
    expect(decision?.status).toBe('mechanically-rejected');
    expect(host.getState().balance).toBe(200_000);
  });

  it('notifies pending-queue subscribers on enqueue and decide', async () => {
    const { arbiter } = await makeArbiter(
      'host-review',
      stateWith({ balance: 600_000 }),
    );
    const snapshots: number[] = [];
    arbiter.subscribePending((pending) => snapshots.push(pending.length));

    await arbiter.submitProposal(spendProposal(100_000));
    await arbiter.decide('proposal-1', 'veto');

    expect(snapshots).toEqual([1, 0]);
  });
});

describe('CampaignGmArbiter — guest holds no write authority', () => {
  it('a queued host-review proposal is the only path to a commit', async () => {
    const { arbiter, host } = await makeArbiter(
      'host-review',
      stateWith({ balance: 600_000 }),
      HOST_MARKET,
    );
    await arbiter.submitProposal(hireProposal());
    // Before the host decides, nothing is on the roster.
    expect(host.getState().pilots['hired-offer-1']).toBeUndefined();

    await arbiter.decide('proposal-hire', 'approve');
    // Only after the GM approves does the pilot land, at the host's price.
    expect(host.getState().pilots['hired-offer-1']).toStrictEqual({
      pilotId: 'hired-offer-1',
      name: 'Pilot One',
    });
    expect(host.getState().balance).toBe(525_000);
  });

  // K14b: the pre-check judges a hire against the HOST's market, so an
  // offer the host does not hold never reaches the review queue.
  it('mechanically rejects a guest hire of an offer the host market lacks', async () => {
    const { arbiter, host } = await makeArbiter(
      'host-review',
      stateWith({ balance: 600_000 }),
      HOST_MARKET,
    );

    const result = await arbiter.submitProposal(hireProposal('offer-forged'));

    expect(result).toMatchObject({
      status: 'mechanically-rejected',
      reason: 'offer-not-found',
    });
    expect(arbiter.getPendingProposals()).toHaveLength(0);
    expect(host.getState().balance).toBe(600_000);
  });
});

// =============================================================================
// polish-wave-6.2-gaps (gap #3) — host-review proposal timeout
// =============================================================================
//
// A proposal that sits in `pending` longer than `proposalTimeoutMs` auto-
// resolves with `{ status: 'vetoed', reason: 'host-review-timeout' }`
// so the guest's pending overlay doesn't hang forever when the host
// goes AFK / disconnects. Manual host vetoes carry no `reason`, so the
// guest UI can label the badge distinctly.

async function makeArbiterWithTimeout(
  mode: 'auto-approve' | 'host-review',
  initialState: ICampaignAuthoritativeState,
  proposalTimeoutMs: number,
): Promise<{
  arbiter: CampaignGmArbiter;
  host: CampaignMatchHost;
}> {
  const host = new CampaignMatchHost({
    campaignId: CAMPAIGN_ID,
    hostPlayerId: HOST_ID,
    eventStore: new InMemoryCampaignEventStore(),
    initialState,
  });
  await host.open();
  return {
    arbiter: new CampaignGmArbiter(host, mode, { proposalTimeoutMs }),
    host,
  };
}

describe('CampaignGmArbiter — host-review proposal timeout (gap #3)', () => {
  it('autoVetoForTimeout emits a veto with reason "host-review-timeout"', async () => {
    // A 0-ms timeout would also work but we want to exercise the public
    // autoVetoForTimeout entry point directly (the timer-fired callback).
    const { arbiter } = await makeArbiterWithTimeout(
      'host-review',
      stateWith({ balance: 600_000 }),
      10_000,
    );

    await arbiter.submitProposal(spendProposal(50_000, 'p-timeout'));
    expect(arbiter.getPendingProposals()).toHaveLength(1);

    const result = arbiter.autoVetoForTimeout('p-timeout');

    expect(result).not.toBeNull();
    expect(result?.status).toBe('vetoed');
    if (result?.status === 'vetoed') {
      expect(result.error.code).toBe(PROPOSAL_VETOED);
      expect(result.error.reason).toBe('host-review-timeout');
    }
    expect(arbiter.getPendingProposals()).toHaveLength(0);
  });

  it('a host-driven veto omits the reason field (label-distinguishable from auto-veto)', async () => {
    const { arbiter } = await makeArbiterWithTimeout(
      'host-review',
      stateWith({ balance: 600_000 }),
      10_000,
    );
    await arbiter.submitProposal(spendProposal(50_000, 'p-manual'));

    const result = await arbiter.decide('p-manual', 'veto');

    expect(result?.status).toBe('vetoed');
    if (result?.status === 'vetoed') {
      expect(result.error.code).toBe(PROPOSAL_VETOED);
      // No reason on a host-driven veto — the guest UI labels it as
      // "host vetoed", not "host didn't respond".
      expect(result.error.reason).toBeUndefined();
    }
  });

  it('autoVetoForTimeout is a no-op for a proposal already resolved by the host', async () => {
    const { arbiter } = await makeArbiterWithTimeout(
      'host-review',
      stateWith({ balance: 600_000 }),
      10_000,
    );
    await arbiter.submitProposal(spendProposal(50_000, 'p-resolved'));
    await arbiter.decide('p-resolved', 'approve');

    // Host already resolved — the auto-veto path returns null and does
    // not double-veto.
    const result = arbiter.autoVetoForTimeout('p-resolved');
    expect(result).toBeNull();
  });

  it('a manually-resolved proposal cancels its timer (no stale auto-veto fires)', async () => {
    jest.useFakeTimers();
    try {
      const { arbiter } = await makeArbiterWithTimeout(
        'host-review',
        stateWith({ balance: 600_000 }),
        10_000,
      );
      await arbiter.submitProposal(spendProposal(50_000, 'p-cancel'));
      // Resolve before timeout fires.
      await arbiter.decide('p-cancel', 'veto');
      // Advance past the original timeout — no auto-veto should fire.
      jest.advanceTimersByTime(20_000);
      // Auto-veto path returns null because the entry is gone.
      expect(arbiter.autoVetoForTimeout('p-cancel')).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it('proposalTimeoutMs is configurable — fake timers fire auto-veto at the configured interval', async () => {
    jest.useFakeTimers();
    try {
      const { arbiter } = await makeArbiterWithTimeout(
        'host-review',
        stateWith({ balance: 600_000 }),
        500, // 500 ms — much shorter than default 5 min
      );
      await arbiter.submitProposal(spendProposal(50_000, 'p-fast'));
      expect(arbiter.getPendingProposals()).toHaveLength(1);

      // Advance just past the configured interval — timer should fire.
      jest.advanceTimersByTime(600);

      // Auto-veto fired automatically; pending queue cleared.
      expect(arbiter.getPendingProposals()).toHaveLength(0);
    } finally {
      jest.useRealTimers();
    }
  });

  it('proposalTimeoutMs: 0 disables the auto-veto entirely (legacy behavior)', async () => {
    jest.useFakeTimers();
    try {
      const { arbiter } = await makeArbiterWithTimeout(
        'host-review',
        stateWith({ balance: 600_000 }),
        0,
      );
      await arbiter.submitProposal(spendProposal(50_000, 'p-forever'));
      expect(arbiter.getPendingProposals()).toHaveLength(1);

      // Advance forever — no auto-veto fires.
      jest.advanceTimersByTime(10 * 60_000);

      expect(arbiter.getPendingProposals()).toHaveLength(1);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('CampaignGmArbiter - an approval whose commit throws', () => {
  it('rethrows and consumes the proposal, so it cannot be approved again', async () => {
    const { arbiter, host } = await makeArbiter(
      'host-review',
      stateWith({ balance: 600_000 }),
    );
    await arbiter.submitProposal(spendProposal(10, 'p-lost'));
    const lost = new Error('append threw');
    const commit = jest.spyOn(host, 'applyHostIntent');
    commit.mockRejectedValue(lost);

    await expect(arbiter.decide('p-lost', 'approve')).rejects.toBe(lost);

    expect(arbiter.getPendingProposals()).toEqual([]);
    expect(await arbiter.decide('p-lost', 'approve')).toBeNull();
    expect(commit).toHaveBeenCalledTimes(1);
  });
});
