/**
 * What a guest proposal may still do in each phase of its life, seen from
 * outside the arbiter. The table: `campaignProposalLifecycle.RULES.md`.
 */

import type { IGuestProposal } from '@/types/campaign/CoopCampaign';

import { InMemoryCampaignEventStore } from '@/lib/campaign/sync/InMemoryCampaignEventStore';
import { CampaignGmArbiter } from '@/lib/multiplayer/server/CampaignGmArbiter';
import { CampaignMatchHost } from '@/lib/multiplayer/server/CampaignMatchHost';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';

const CAMPAIGN_ID = 'campaign-proposal-life';
const TIMEOUT_MS = 500;

function spend(amount: number, proposalId: string): IGuestProposal {
  return {
    proposalId,
    campaignId: CAMPAIGN_ID,
    proposingPlayerId: 'guest-player',
    ts: '2026-05-19T10:00:00.000Z',
    intent: {
      kind: 'SpendFunds',
      campaignId: CAMPAIGN_ID,
      intentId: `intent-${proposalId}`,
      payload: { amount, reason: 'Ammo' },
    },
  };
}

/** An arbiter whose commits wait until `release`, with a log of what it told. */
async function openArbiter(mode: 'host-review' | 'auto-approve') {
  const host = new CampaignMatchHost({
    campaignId: CAMPAIGN_ID,
    hostPlayerId: 'host-player',
    eventStore: new InMemoryCampaignEventStore(),
    initialState: {
      ...createEmptyCampaignState(CAMPAIGN_ID),
      balance: 600_000,
    },
  });
  await host.open();
  const arbiter = new CampaignGmArbiter(host, mode, {
    proposalTimeoutMs: TIMEOUT_MS,
  });
  const told: string[] = [];
  arbiter.subscribePending((pending) =>
    told.push(
      `queue [${pending.map((entry) => entry.proposal.proposalId).join()}]`,
    ),
  );
  arbiter.subscribeResolved((result) => {
    const why = 'reason' in result ? result.reason : undefined;
    told.push(`${result.proposalId} ${result.status} ${why ?? ''}`.trim());
  });
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const commit = jest.fn(
    async (intent: Parameters<typeof host.applyHostIntent>[0]) => {
      told.push('commit');
      await held;
      return host.applyHostIntent(intent);
    },
  );
  return { arbiter, host, told, commit, release };
}

const USED = { status: 'mechanically-rejected', reason: 'malformed-intent' };

describe('the life of a guest proposal', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('answers nothing to a decision, a timeout or a copy while the commit runs', async () => {
    const { arbiter, host, told, commit, release } =
      await openArbiter('host-review');
    await arbiter.submitProposal(spend(50_000, 'p'));
    const approved = arbiter.decide('p', 'approve', commit);

    expect(jest.getTimerCount()).toBe(0);
    jest.advanceTimersByTime(TIMEOUT_MS * 2);
    expect(await arbiter.decide('p', 'approve', commit)).toBeNull();
    expect(await arbiter.decide('p', 'veto')).toBeNull();
    expect(arbiter.autoVetoForTimeout('p')).toBeNull();
    await expect(
      arbiter.submitProposal(spend(90_000, 'p')),
    ).resolves.toMatchObject(USED);

    release();
    await expect(approved).resolves.toMatchObject({ status: 'committed' });
    expect(commit).toHaveBeenCalledTimes(1);
    expect(host.getState().balance).toBe(550_000);
    expect(told).toEqual(['queue [p]', 'queue []', 'commit']);
    arbiter.close();
  });

  it.each(['host-review', 'auto-approve'] as const)(
    'leaves a running commit its own answer when a %s session closes',
    async (mode) => {
      const { arbiter, told, commit, release } = await openArbiter(mode);
      const submitted = arbiter.submitProposal(spend(50_000, 'p'), commit);
      if (mode === 'host-review') await submitted;
      else while (commit.mock.calls.length === 0) await Promise.resolve();
      const running =
        mode === 'host-review'
          ? arbiter.decide('p', 'approve', commit)
          : submitted;

      expect(arbiter.hasSubmittedProposal('p')).toBe(true);
      arbiter.close();
      expect(arbiter.hasSubmittedProposal('p')).toBe(false);
      await expect(
        arbiter.submitProposal(spend(50_000, 'p')),
      ).resolves.toMatchObject({ reason: 'session-closed' });

      release();
      await expect(running).resolves.toMatchObject({ status: 'committed' });
      expect(told.join()).not.toContain('session-closed');
    },
  );

  it('keeps the id of a proposal that failed the mechanical check', async () => {
    const { arbiter, told } = await openArbiter('host-review');
    await expect(
      arbiter.submitProposal(spend(900_000, 'p')),
    ).resolves.toMatchObject({ reason: 'insufficient-funds' });
    expect(arbiter.hasSubmittedProposal('p')).toBe(true);
    expect(await arbiter.decide('p', 'approve')).toBeNull();
    await expect(arbiter.submitProposal(spend(1, 'p'))).resolves.toMatchObject(
      USED,
    );
    expect(told).toEqual([]);
    arbiter.close();
  });

  it.each(['veto', 'timeout'] as const)(
    'commits nothing for an approval after the %s',
    async (end) => {
      const { arbiter, host, told, commit } = await openArbiter('host-review');
      await arbiter.submitProposal(spend(50_000, 'p'));
      if (end === 'veto') await arbiter.decide('p', 'veto');
      else jest.advanceTimersByTime(TIMEOUT_MS);

      expect(await arbiter.decide('p', 'approve', commit)).toBeNull();
      expect(arbiter.autoVetoForTimeout('p')).toBeNull();
      await expect(
        arbiter.submitProposal(spend(50_000, 'p')),
      ).resolves.toMatchObject(USED);
      expect(commit).not.toHaveBeenCalled();
      expect(host.getState().balance).toBe(600_000);
      // The queue is empty before the guest hears about the timeout.
      expect(told).toEqual(
        end === 'veto'
          ? ['queue [p]', 'queue []']
          : ['queue [p]', 'queue []', 'p vetoed'],
      );
      arbiter.close();
    },
  );

  it('gives a listener that decides again nothing to decide', async () => {
    const { arbiter, commit, release } = await openArbiter('host-review');
    const again: Promise<unknown>[] = [];
    arbiter.subscribePending((pending) => {
      if (pending.length === 0) {
        again.push(arbiter.decide('p', 'approve', commit));
      }
    });
    await arbiter.submitProposal(spend(50_000, 'p'));
    release();
    await arbiter.decide('p', 'approve', commit);
    expect(await Promise.all(again)).toEqual([null]);
    expect(commit).toHaveBeenCalledTimes(1);
    arbiter.close();
  });

  it('keeps the others queued in order, each with its own timer', async () => {
    const { arbiter, told } = await openArbiter('host-review');
    for (const id of ['a', 'b', 'c']) {
      await arbiter.submitProposal(spend(10, id));
    }
    await arbiter.decide('b', 'veto');
    expect(jest.getTimerCount()).toBe(2);
    arbiter.close();
    expect(jest.getTimerCount()).toBe(0);
    expect(told.slice(-4)).toEqual([
      'queue [a,c]',
      'a mechanically-rejected session-closed',
      'c mechanically-rejected session-closed',
      'queue []',
    ]);
  });

  it('never runs a proposal again whose commit threw and is not in the log', async () => {
    const { arbiter, host } = await openArbiter('host-review');
    const lost = new Error('append threw');
    const commit = jest.fn().mockRejectedValue(lost);
    await arbiter.submitProposal(spend(10, 'p'));
    // As the socket does it: under the host's lock, with a door of its own.
    await expect(
      host.runBatchExclusive(() => arbiter.decide('p', 'approve', commit)),
    ).resolves.toMatchObject({ reason: 'not-saved' });
    expect(await arbiter.decide('p', 'approve', commit)).toBeNull();
    expect(arbiter.autoVetoForTimeout('p')).toBeNull();
    await expect(arbiter.submitProposal(spend(10, 'p'))).resolves.toMatchObject(
      USED,
    );
    expect(commit).toHaveBeenCalledTimes(1);
    arbiter.close();
  });

  /** A proposal whose approval was saved or not, with a log nobody can read. */
  async function openUnconfirmed(saved: boolean) {
    const open = await openArbiter('host-review');
    const { arbiter, host } = open;
    const read = jest
      .spyOn(host, 'committedAnswer')
      .mockRejectedValue(new Error('log unreadable'));
    await arbiter.submitProposal(spend(50_000, 'p'));
    const first = await arbiter.decide('p', 'approve', async (intent) => {
      if (saved) await host.applyHostIntent(intent);
      throw new Error('answer lost');
    });
    expect(first).toEqual({ status: 'pending', proposalId: 'p' });
    expect(arbiter.getPendingProposals()).toHaveLength(1);
    open.told.length = 0;
    return { ...open, readable: () => read.mockRestore() };
  }
  const settle = async () => {
    for (let i = 0; i < 50; i += 1) await Promise.resolve();
  };

  it.each([
    ['approve', true, 'committed', 550_000],
    ['approve', false, 'committed', 550_000],
    ['veto', true, 'committed', 550_000],
    ['veto', false, 'vetoed', 600_000],
  ] as const)(
    'answers a later %s of an unconfirmed save (saved: %s) with %s',
    async (decision, saved, status, balance) => {
      const { arbiter, host, readable } = await openUnconfirmed(saved);
      // Still unreadable: neither charged nor called vetoed.
      await expect(arbiter.decide('p', decision)).resolves.toEqual({
        status: 'pending',
        proposalId: 'p',
      });
      readable();
      await expect(arbiter.decide('p', decision)).resolves.toMatchObject({
        status,
      });
      expect(host.getState().balance).toBe(balance);
      expect(await arbiter.decide('p', 'approve')).toBeNull();
      expect(jest.getTimerCount()).toBe(0);
      expect(await host.getEventLog().nextSequence()).toBe(
        balance === 550_000 ? 2 : 1,
      );
    },
  );

  it('answers a saved order as saved when its player has lost the seat', async () => {
    const { arbiter, host, readable } = await openUnconfirmed(true);
    readable();
    const refuse = jest.fn();
    await expect(
      host.runBatchExclusive(() => arbiter.decide('p', 'approve', refuse)),
    ).resolves.toMatchObject({ status: 'committed' });
    expect(refuse).not.toHaveBeenCalled();
  });

  it.each([
    [true, 'p committed'],
    [false, 'p mechanically-rejected not-saved'],
  ] as const)(
    'answers an unconfirmed save (saved: %s) by itself, and never as a timeout',
    async (saved, answer) => {
      const { arbiter, host, told, readable } = await openUnconfirmed(saved);
      const read = jest.mocked(host.committedAnswer);
      read.mockClear();
      expect(arbiter.autoVetoForTimeout('p')).toBeNull();
      // Each wait is twice as long, up to half a minute, under one timer.
      for (const wait of [
        250, 500, 1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000,
      ]) {
        read.mockClear();
        jest.advanceTimersByTime(wait - 1);
        await settle();
        expect(read).not.toHaveBeenCalled();
        jest.advanceTimersByTime(1);
        await settle();
        expect(read).toHaveBeenCalledTimes(1);
        expect(jest.getTimerCount()).toBe(1);
      }
      // Nobody was told anything, and it still waits for the GM.
      expect(told).toEqual([]);
      expect(arbiter.getPendingProposals()).toHaveLength(1);
      readable();
      jest.advanceTimersByTime(30_000);
      await settle();
      expect(told).toEqual(['queue []', answer]);
      expect(jest.getTimerCount()).toBe(0);
      expect(arbiter.getPendingProposals()).toEqual([]);
    },
  );

  it('leaves the answer to a decision made while it reads the log', async () => {
    const { arbiter, host, told, readable } = await openUnconfirmed(true);
    type Answer = Awaited<ReturnType<typeof host.committedAnswer>>;
    let finish!: (result: Answer) => void;
    jest
      .mocked(host.committedAnswer)
      .mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    jest.advanceTimersByTime(250);
    await settle();
    readable();
    const decided = arbiter.decide('p', 'approve');
    finish({ ok: true, events: [] });
    await expect(decided).resolves.toMatchObject({ status: 'committed' });
    await settle();
    expect(told).toEqual(['queue []']);
    expect(jest.getTimerCount()).toBe(0);
  });

  it.each(['host-review', 'auto-approve'] as const)(
    'answers an order the log already holds from its receipt (%s)',
    async (mode) => {
      const { arbiter: first, host } = await openArbiter(mode);
      // It takes all the money, so it could not be ordered again.
      await first.submitProposal(spend(600_000, 'p'));
      if (mode === 'host-review') await first.decide('p', 'approve');
      const next = new CampaignGmArbiter(host, mode);
      await expect(
        next.submitProposal(spend(600_000, 'p')),
      ).resolves.toMatchObject({ status: 'committed' });
      expect(next.getPendingProposals()).toEqual([]);
      expect(host.getState().balance).toBe(0);
      expect(await host.getEventLog().nextSequence()).toBe(2);
      // Other work under the same intent id is refused, not approved.
      await expect(
        next.submitProposal({
          ...spend(1, 'q'),
          intent: { ...spend(1, 'p').intent },
        }),
      ).resolves.toMatchObject({ status: 'mechanically-rejected' });
      expect(host.getState().balance).toBe(0);
    },
  );

  it('takes no proposal while the log cannot be read, and the same one after', async () => {
    const { arbiter, host } = await openArbiter('host-review');
    jest
      .spyOn(host, 'hasCommittedIntent')
      .mockRejectedValueOnce(new Error('no'));
    await expect(arbiter.submitProposal(spend(50_000, 'p'))).rejects.toThrow(
      'no',
    );
    expect(arbiter.getPendingProposals()).toEqual([]);
    await expect(
      arbiter.submitProposal(spend(50_000, 'p')),
    ).resolves.toMatchObject({ status: 'pending' });
    arbiter.close();
  });

  it('queues nothing and arms no timer when the session closed meanwhile', async () => {
    const { arbiter, host } = await openArbiter('host-review');
    jest
      .spyOn(host, 'committedAnswer')
      .mockRejectedValue(new Error('log unreadable'));
    await arbiter.submitProposal(spend(50_000, 'p'));
    await expect(
      arbiter.decide('p', 'approve', async () => {
        arbiter.close();
        throw new Error('answer lost');
      }),
    ).rejects.toThrow('log unreadable');
    expect(arbiter.getPendingProposals()).toEqual([]);
    expect(jest.getTimerCount()).toBe(0);
  });
});
