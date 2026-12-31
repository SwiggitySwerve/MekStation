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

  it('never runs a proposal again after its commit threw', async () => {
    const { arbiter } = await openArbiter('host-review');
    const lost = new Error('append threw');
    const commit = jest.fn().mockRejectedValue(lost);
    await arbiter.submitProposal(spend(10, 'p'));
    await expect(arbiter.decide('p', 'approve', commit)).rejects.toBe(lost);
    expect(await arbiter.decide('p', 'approve', commit)).toBeNull();
    expect(arbiter.autoVetoForTimeout('p')).toBeNull();
    await expect(arbiter.submitProposal(spend(10, 'p'))).resolves.toMatchObject(
      USED,
    );
    expect(commit).toHaveBeenCalledTimes(1);
    arbiter.close();
  });
});
