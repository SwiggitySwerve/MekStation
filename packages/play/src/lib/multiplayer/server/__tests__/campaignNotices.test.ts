/**
 * The campaign notice watcher on its own: the seed ordering and failure
 * branches the socket rows cannot time deterministically.
 */
import type { ICampaignEvent } from '@/types/campaign/CampaignSync';
import type { SerializedCampaignBody } from '@/types/campaign/SerializedCampaign';

import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
import { DEFAULT_HOUSE_RULES_DRAFT } from '@/types/gameplay/HouseRules';

import {
  announceForceDetails,
  campaignNoticeHub,
  watchCampaignNotices,
  type ICampaignNoticeSource,
} from '../campaignNotices';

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

function forces(sequence: number, commanderId: string): ICampaignEvent {
  const event = snapshot(sequence, RULES_A);
  return {
    ...event,
    payload: {
      ...event.payload,
      state: {
        ...createEmptyCampaignState(CAMPAIGN_ID),
        houseRules: RULES_A,
        forceUnits: { lance: ['u1'] },
        forceCommand: { lance: { commanderId } },
      },
    },
  } as ICampaignEvent;
}

function privateFact(sequence: number, ts: string): ICampaignEvent {
  return {
    sequence,
    campaignId: CAMPAIGN_ID,
    ts,
    authorPlayerId: 'gm',
    scope: 'gm',
    type: 'PilotHired',
    payload: { pilot: { pilotId: 'p', name: 'Secret' }, cost: 0 },
  } as ICampaignEvent;
}

function fakeSource() {
  const listeners = new Set<(event: ICampaignEvent) => void>();
  let resolve!: (history: readonly ICampaignEvent[]) => void;
  let reject!: (error: unknown) => void;
  let reads = 0;
  let unsubscribes = 0;
  const source: ICampaignNoticeSource = {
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

describe('watchCampaignNotices', () => {
  it('holds live events until the seed, skips what the history holds, then notifies a move once', async () => {
    const log = fakeSource();
    const changed = jest.fn();
    watchCampaignNotices(log.source, changed, jest.fn());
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
    watchCampaignNotices(log.source, changed, jest.fn());
    const moved = snapshot(1, RULES_B);
    log.publish(moved);
    await log.seed([snapshot(0, RULES_A), moved]);
    expect(changed).not.toHaveBeenCalled();
  });

  it('unsubscribes and never notifies after a failed seed', async () => {
    const log = fakeSource();
    const changed = jest.fn();
    const failed = jest.fn();
    const { stop } = watchCampaignNotices(log.source, changed, failed);
    log.publish(snapshot(1, RULES_B));
    await log.fail();
    expect(failed).toHaveBeenCalledTimes(1);
    expect(log.listeners()).toBe(0);
    log.publish(snapshot(2, RULES_A));
    expect(changed).not.toHaveBeenCalled();
    stop();
    expect(log.unsubscribes()).toBe(1);
  });

  it('tells of moved public forces once, and not of a save that keeps them', async () => {
    const log = fakeSource();
    const changed = jest.fn();
    watchCampaignNotices(log.source, changed, jest.fn());
    await log.seed([forces(0, 'ari')]);
    log.publish(forces(1, 'ari'));
    expect(changed).not.toHaveBeenCalled();
    log.publish(forces(2, 'bo'));
    expect(changed.mock.calls).toEqual([['CampaignForcesChanged']]);
  });

  it('tells of a private act once, however many facts it has', async () => {
    const log = fakeSource();
    const changed = jest.fn();
    watchCampaignNotices(log.source, changed, jest.fn());
    await log.seed([privateFact(0, 'before')]);
    log.publish(privateFact(1, 'first'));
    log.publish(privateFact(2, 'first'));
    expect(changed.mock.calls).toEqual([['GameMasterActed']]);
    // A state saved for the game master alone is not an act.
    log.publish({ ...snapshot(3, undefined, 'gm'), ts: 'second' });
    expect(changed).toHaveBeenCalledTimes(1);
    log.publish(privateFact(4, 'third'));
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it('stops on request', () => {
    const log = fakeSource();
    const { stop } = watchCampaignNotices(log.source, jest.fn(), jest.fn());
    expect(log.listeners()).toBe(1);
    stop();
    stop();
    expect(log.listeners()).toBe(0);
    expect(log.unsubscribes()).toBe(1);
  });
});

describe('campaignNoticeHub', () => {
  it('notifies admitted recipients only, survives one that throws, and restarts after a failed seed', async () => {
    const log = fakeSource();
    const owner = {};
    const hub = campaignNoticeHub(owner, log.source);
    expect(campaignNoticeHub(owner, fakeSource().source)).toBe(hub);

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
    const hub = campaignNoticeHub({}, log.source);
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

describe('announceForceDetails', () => {
  const record = (names: Record<string, string>, role?: string) =>
    ({
      forces: Object.entries(names).map(([id, name]) => [id, { id, name }]),
      combatTeams: role ? [{ forceId: 'lance', role }] : undefined,
    }) as unknown as SerializedCampaignBody;
  const plain = record({ lance: 'Lance', hidden: 'Hidden' });

  function watched() {
    const log = fakeSource();
    const owner = {};
    const notify = jest.fn();
    campaignNoticeHub(owner, log.source).admit(
      {},
      { admitted: () => true, notify },
    );
    return { log, owner, notify };
  }

  it('tells of a public force that is renamed or gets a role', async () => {
    const { log, owner, notify } = watched();
    await log.seed([forces(0, 'ari')]);
    const renamed = record({ lance: 'Night Lance', hidden: 'Hidden' });
    announceForceDetails(owner, plain, renamed);
    expect(notify.mock.calls).toEqual([['CampaignForcesChanged']]);
    announceForceDetails(
      owner,
      renamed,
      record({ lance: 'Night Lance', hidden: 'Hidden' }, 'patrol'),
    );
    expect(notify).toHaveBeenCalledTimes(2);
  });

  it('tells of a House named later, and not of one that stays', async () => {
    const { log, owner, notify } = watched();
    await log.seed([forces(0, 'ari')]);
    const serving = { ...plain, factionId: 'Draconis Combine' };
    announceForceDetails(owner, plain, serving);
    expect(notify.mock.calls).toEqual([['CampaignForcesChanged']]);
    announceForceDetails(owner, serving, serving);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('tells a guest whom another copy of the module admitted', async () => {
    const { log, owner, notify } = watched();
    await log.seed([forces(0, 'ari')]);
    await jest.isolateModulesAsync(async () => {
      const route = await import('../campaignNotices');
      expect(route.announceForceDetails).not.toBe(announceForceDetails);
      const serving = { ...plain, factionId: 'Draconis Combine' };
      route.announceForceDetails(owner, plain, serving);
    });
    expect(notify.mock.calls).toEqual([['CampaignForcesChanged']]);
  });

  it('is silent for a force the log has not made public', async () => {
    const { log, owner, notify } = watched();
    await log.seed([forces(0, 'ari')]);
    announceForceDetails(
      owner,
      plain,
      record({ lance: 'Lance', hidden: 'Secret' }),
    );
    announceForceDetails(
      owner,
      plain,
      record({ lance: 'Lance', hidden: 'Hidden', added: 'Added' }),
    );
    expect(notify).not.toHaveBeenCalled();
  });

  it('judges a save that came before the history was read once it is', async () => {
    const { log, owner, notify } = watched();
    announceForceDetails(
      owner,
      plain,
      record({ lance: 'Lance', hidden: 'Secret' }),
    );
    announceForceDetails(
      owner,
      plain,
      record({ lance: 'Night Lance', hidden: 'Hidden' }),
    );
    expect(notify).not.toHaveBeenCalled();
    await log.seed([forces(0, 'ari')]);
    expect(notify.mock.calls).toEqual([['CampaignForcesChanged']]);
  });
});
