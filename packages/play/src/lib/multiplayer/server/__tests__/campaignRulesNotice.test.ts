/**
 * The rules-change watcher on its own: the seed ordering and failure
 * branches the socket rows cannot time deterministically.
 *
 * @spec openspec/specs/coop-campaign-sync/spec.md
 */
import type { ICampaignEvent } from '@/types/campaign/CampaignSync';

import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
import { DEFAULT_HOUSE_RULES_DRAFT } from '@/types/gameplay/HouseRules';

import {
  campaignRulesNoticeHub,
  watchPublicRulesChanges,
  type ICampaignRulesNoticeSource,
} from '../campaignRulesNotice';

const CAMPAIGN_ID = 'campaign-rules-notice';
const RULES_A = { ...DEFAULT_HOUSE_RULES_DRAFT, revision: 1 };
const RULES_B = {
  ...DEFAULT_HOUSE_RULES_DRAFT,
  overrides: { hullDownCover: 'stack' },
  revision: 2,
};

function snapshot(
  sequence: number,
  houseRules: unknown,
  scope: ICampaignEvent['scope'] = 'campaign',
): ICampaignEvent {
  return {
    sequence,
    campaignId: CAMPAIGN_ID,
    ts: '3025-01-01T00:00:00.000Z',
    authorPlayerId: 'gm',
    scope,
    type: 'CampaignSnapshotPublished',
    payload: {
      state: { ...createEmptyCampaignState(CAMPAIGN_ID), houseRules },
      revision: sequence,
    },
  } as ICampaignEvent;
}

function fakeSource() {
  const listeners = new Set<(event: ICampaignEvent) => void>();
  let resolve!: (history: readonly ICampaignEvent[]) => void;
  let reject!: (error: unknown) => void;
  let reads = 0;
  let unsubscribes = 0;
  const source: ICampaignRulesNoticeSource = {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        unsubscribes += 1;
        listeners.delete(listener);
      };
    },
    readHistory: () => {
      reads += 1;
      return new Promise((ok, fail) => {
        resolve = ok;
        reject = fail;
      });
    },
  };
  return {
    source,
    publish: (event: ICampaignEvent) => listeners.forEach((l) => l(event)),
    seed: async (history: readonly ICampaignEvent[]) => {
      resolve(history);
      await Promise.resolve();
    },
    fail: async () => {
      reject(new Error('unreadable'));
      await Promise.resolve();
    },
    reads: () => reads,
    unsubscribes: () => unsubscribes,
    listeners: () => listeners.size,
  };
}

describe('watchPublicRulesChanges', () => {
  it('holds live events until the seed, skips what the history holds, then notifies a move once', async () => {
    const log = fakeSource();
    const changed = jest.fn();
    watchPublicRulesChanges(log.source, changed, jest.fn());
    const genesis = snapshot(0, RULES_A);
    const moved = snapshot(1, RULES_B);
    log.publish(genesis);
    log.publish(moved);
    expect(changed).not.toHaveBeenCalled();

    await log.seed([genesis]);
    expect(changed).toHaveBeenCalledTimes(1);

    // The same rules again, a GM-only change, and a replayed sequence are silent.
    log.publish(snapshot(2, RULES_B));
    log.publish(snapshot(3, RULES_A, 'gm'));
    log.publish(snapshot(1, RULES_A));
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('does not notify for a move the seeded history already holds', async () => {
    const log = fakeSource();
    const changed = jest.fn();
    watchPublicRulesChanges(log.source, changed, jest.fn());
    const moved = snapshot(1, RULES_B);
    log.publish(moved);
    await log.seed([snapshot(0, RULES_A), moved]);
    expect(changed).not.toHaveBeenCalled();
  });

  it('unsubscribes and never notifies after a failed seed', async () => {
    const log = fakeSource();
    const changed = jest.fn();
    const failed = jest.fn();
    const stop = watchPublicRulesChanges(log.source, changed, failed);
    log.publish(snapshot(1, RULES_B));
    await log.fail();
    expect(failed).toHaveBeenCalledTimes(1);
    expect(log.listeners()).toBe(0);
    log.publish(snapshot(2, RULES_A));
    expect(changed).not.toHaveBeenCalled();
    stop();
    expect(log.unsubscribes()).toBe(1);
  });

  it('stops on request', () => {
    const log = fakeSource();
    const stop = watchPublicRulesChanges(log.source, jest.fn(), jest.fn());
    expect(log.listeners()).toBe(1);
    stop();
    stop();
    expect(log.listeners()).toBe(0);
    expect(log.unsubscribes()).toBe(1);
  });
});

describe('campaignRulesNoticeHub', () => {
  it('notifies admitted recipients only, survives one that throws, and restarts after a failed seed', async () => {
    const log = fakeSource();
    const owner = {};
    const hub = campaignRulesNoticeHub(owner, log.source);
    expect(campaignRulesNoticeHub(owner, fakeSource().source)).toBe(hub);

    const heard: string[] = [];
    const throwing = {
      admitted: () => true,
      notify: () => {
        throw new Error('socket gone');
      },
    };
    const first = {};
    hub.admit(first, throwing);
    expect(log.reads()).toBe(1);
    await log.fail();

    // The failed watch is gone; the next admission reads the log again.
    hub.admit({}, { admitted: () => false, notify: () => heard.push('out') });
    const detach = hub.admit(
      {},
      {
        admitted: () => true,
        notify: () => heard.push('in'),
      },
    );
    expect(log.reads()).toBe(2);
    await log.seed([snapshot(0, RULES_A)]);
    log.publish(snapshot(1, RULES_B));
    expect(heard).toEqual(['in']);

    detach();
    log.publish(snapshot(2, RULES_A));
    expect(heard).toEqual(['in']);
  });

  it('holds its commit subscription only while a recipient is admitted', async () => {
    const log = fakeSource();
    const hub = campaignRulesNoticeHub({}, log.source);
    const key = {};
    const recipient = { admitted: () => true, notify: jest.fn() };
    const first = hub.admit(key, recipient);
    const second = hub.admit({}, recipient);
    // A replaced admission's stale detach removes nothing.
    hub.admit(key, { ...recipient });
    first();
    second();
    expect(log.listeners()).toBe(1);

    const detachAll = [hub.admit(key, recipient)];
    detachAll.forEach((detach) => detach());
    expect(log.listeners()).toBe(0);

    // The next admission subscribes and seeds afresh.
    hub.admit({}, recipient);
    expect(log.listeners()).toBe(1);
    expect(log.reads()).toBe(2);
    await log.seed([snapshot(0, RULES_A)]);
    log.publish(snapshot(1, RULES_B));
    expect(recipient.notify).toHaveBeenCalledTimes(1);
  });
});
