/**
 * A host leaves a campaign while its save is on its way, and changes it again
 * before the answer. The answer belongs to the copy that was sent: edits made
 * on that copy are kept and saved after it, however often it was opened again.
 * It proves nothing about another copy, another room or a row that moved on.
 */
import {
  CAMPAIGN_WRITE_ID_HEADER,
  CAMPAIGN_WRITE_VERSION_HEADER,
} from '@/lib/campaign/persistence/campaignDelivery';
import { createHostCoopSession } from '@/types/campaign/CoopSession';

import {
  hold,
  installDelayedServer,
  openName,
  page,
  pass,
  puts,
  row,
  type Window,
} from './campaignLateAnswers.test-helpers';
import {
  newCampaign,
  openWindow,
  reply,
  rows,
} from './campaignWindows.test-helpers';
import { emptyCombatOutcome } from './emptyCombatOutcome.test-helpers';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

installDelayedServer();

const results = (w: Window) =>
  w.campaign.getState().pendingBattleOutcomes.map(({ matchId }) => matchId);
const rowResults = (id: string) =>
  (row(id).body.pendingBattleOutcomes ?? []).map(({ matchId }) => matchId);
const toasts = (w: Window) =>
  w.toast.mock.calls.map(([{ message }]) => message);
const revision = (w: Window) =>
  w.campaign.getState().cachedCampaignKey?.revision;

/** One edit of each kind: the campaign, its waiting results and its roster. */
function edit(w: Window): void {
  w.campaign.setState((state) => ({
    campaign: { ...state.campaign!, description: 'Later' },
  }));
  w.campaign.getState().enqueueOutcome(emptyCombatOutcome('battle-2'));
  w.roster.setState({ missionCount: 4 });
  page(w).markDirty();
}
const shown = (w: Window) => ({
  text: w.campaign.getState().campaign?.description,
  results: results(w),
  missions: w.roster.getState().missionCount,
});
const EDITED = {
  text: 'Later',
  results: ['battle-1', 'battle-2'],
  missions: 4,
};
const stored = (id: string) => ({
  text: row(id).body.description,
  results: rowResults(id),
  missions: row(id).body.rosterProjection?.missionCount,
});

/** A host's campaign with an empty roster, stored as version 1. */
async function hosting() {
  const b = await newCampaign('B');
  localStorage.clear();
  const host = openWindow();
  const id = host.campaign.getState().createCampaign(
    'Host',
    'davion',
    {},
    {
      coopSession: createHostCoopSession('ABC234', 'match-1'),
    },
  );
  host.roster.getState().initRoster(id);
  expect((await host.save()).status).toBe('saved');
  return { b, id, host };
}

/** A host's save of a battle result is on its way. */
async function sending() {
  const { b, id, host } = await hosting();
  host.campaign.getState().enqueueOutcome(emptyCombatOutcome('battle-1'));
  const save = hold(id, 'PUT');
  const saving = host.save();
  await save.reached;
  host.toast.mockClear();
  puts.length = 0;
  return { b, id, host, save, saving };
}
type Sent = Awaited<ReturnType<typeof sending>>;

async function leaveAndReturn({ b, id, host }: Sent): Promise<void> {
  await host.open(b);
  await host.open(id);
}

/** Changes the campaign by the room, on top of what the server has. */
function moveRow(id: string, changes: object = {}) {
  const { version, body, ...rest } = row(id);
  const moved = { ...body, name: 'By the room', ...changes };
  rows.set(id, { ...rest, version: version + 1, body: moved });
}

/** The save was stored as version 2, and the room has written version 3 since. */
function supersededAnswer(id: string): Response {
  const [, init] = (fetch as jest.Mock).mock.calls
    .filter(([, sent]) => sent?.method === 'PUT')
    .at(-1)!;
  const { envelope } = JSON.parse(init.body);
  rows.set(id, { ...row(id), version: 2, body: envelope.body });
  moveRow(id, {
    rosterProjection: { ...envelope.body.rosterProjection, missionCount: 7 },
  });
  const proof = new Map([
    [
      CAMPAIGN_WRITE_ID_HEADER.toLowerCase(),
      new Headers(init.headers).get(CAMPAIGN_WRITE_ID_HEADER),
    ],
    [CAMPAIGN_WRITE_VERSION_HEADER.toLowerCase(), '2'],
  ]);
  const answer = reply(409, {
    kind: 'conflict',
    reason: 'base-state-unavailable',
    recoveryAction: 'resync-to-active-head',
    conflictingFields: [],
    currentVersion: 3,
    current: row(id),
  });
  const headers = {
    get: (name: string) => proof.get(name.toLowerCase()) ?? null,
  };
  return { ...answer, headers } as Response;
}

/** The host still has every edit, unsaved, and one Save Now stores them all. */
async function expectSavedOnTop({ id, host }: Sent) {
  expect(shown(host)).toEqual(EDITED);
  expect(page(host)).toMatchObject({ dirty: true, baseVersion: 2 });
  expect(revision(host)).toBe(2);
  // Nothing is sent before the host asks for it.
  puts.length = 0;
  await pass(10_000);
  expect(puts).toEqual([]);
  expect((await host.save()).status).toBe('saved');
  expect(row(id).version).toBe(3);
  expect(stored(id)).toEqual(EDITED);
  expect(shown(host)).toEqual(EDITED);
  expect(page(host).dirty).toBe(false);
  expect(toasts(host)).toEqual([]);
}

const orders: [string, (sent: Sent) => Promise<void>][] = [
  [
    'before leaving',
    async (sent) => {
      edit(sent.host);
      await leaveAndReturn(sent);
    },
  ],
  [
    'after returning',
    async (sent) => {
      await leaveAndReturn(sent);
      edit(sent.host);
    },
  ],
  [
    'between two visits of another campaign',
    async (sent) => {
      await leaveAndReturn(sent);
      edit(sent.host);
      await leaveAndReturn(sent);
    },
  ],
  [
    'before the campaign on the page is read again',
    async (sent) => {
      await leaveAndReturn(sent);
      edit(sent.host);
      await sent.host.open(sent.id);
      await sent.host.open(sent.id);
    },
  ],
];

describe('edits made while a save of a host is on its way', () => {
  it.each(orders)('are saved on top of it when made %s', async (_n, act) => {
    const sent = await sending();
    await act(sent);
    await sent.save.release();
    expect((await sent.saving).status).toBe('saved');
    await expectSavedOnTop(sent);
    sent.host.close();
  });

  it.each(['the page returns', 'a new page opens it'])(
    'are saved on top of it when the answer comes elsewhere and %s',
    async (how) => {
      const sent = await sending();
      edit(sent.host);
      await sent.host.open(sent.b);
      await sent.save.release();
      await sent.saving;
      expect(openName(sent.host)).toBe('B');
      expect(page(sent.host)).toMatchObject({ dirty: false, baseVersion: 1 });
      let { host } = sent;
      if (how === 'a new page opens it') {
        host.close();
        host = openWindow();
        host.toast.mockClear();
      }
      await host.open(sent.id);
      await expectSavedOnTop({ ...sent, host });
      host.close();
    },
  );

  it('leaves no name of the save in the shared copy', async () => {
    const sent = await sending();
    await leaveAndReturn(sent);
    edit(sent.host);
    expect(localStorage.getItem('campaign-store')).not.toContain('sentSave');
    sent.host.close();
  });
});

describe('a save of a host whose row has moved on since', () => {
  it.each(['once', 'twice'])(
    'puts the whole newer row on the page when nothing was changed, opened again %s',
    async (often) => {
      const sent = await sending();
      const { id, host } = sent;
      await leaveAndReturn(sent);
      if (often === 'twice') await leaveAndReturn(sent);
      await sent.save.release(supersededAnswer(id));
      expect((await sent.saving).status).toBe('saved');
      await pass(0);
      expect(openName(host)).toBe('By the room');
      expect(shown(host)).toMatchObject({ results: ['battle-1'], missions: 7 });
      expect(revision(host)).toBe(3);
      expect(page(host)).toMatchObject({
        dirty: false,
        baseVersion: 3,
        saveState: 'saved',
      });
      expect(toasts(host)).toEqual([]);
      host.close();
    },
  );

  it('keeps a later edit on the page, and its save does not replace the row', async () => {
    const sent = await sending();
    const { id, host } = sent;
    await leaveAndReturn(sent);
    edit(host);
    await sent.save.release(supersededAnswer(id));
    await sent.saving;
    await pass(10_000);
    expect(shown(host)).toEqual(EDITED);
    expect(page(host)).toMatchObject({ dirty: true, baseVersion: 1 });
    expect(puts).toEqual([]);
    expect(toasts(host)).toEqual([]);
    // Two writers changed the campaign. Only the battle result can go on.
    expect((await host.save()).status).toBe('conflict');
    expect(row(id)).toMatchObject({
      version: 3,
      body: { name: 'By the room', rosterProjection: { missionCount: 7 } },
    });
    expect(shown(host)).toMatchObject({
      results: ['battle-1', 'battle-2'],
      missions: 7,
    });
    expect(toasts(host)).toEqual([
      expect.stringMatching(/changed elsewhere.*waits for review/),
    ]);
    host.close();
  });

  it('gives an edit put aside no claim to the newer row', async () => {
    const sent = await sending();
    const { id, host } = sent;
    edit(host);
    await host.open(sent.b);
    await sent.save.release(supersededAnswer(id));
    await sent.saving;
    await host.open(id);
    expect(openName(host)).toBe('By the room');
    expect(shown(host)).toMatchObject({
      results: ['battle-1', 'battle-2'],
      missions: 7,
    });
    expect(toasts(host)).toEqual([
      expect.stringMatching(/saved campaign is newer/),
    ]);
    host.close();
  });
});

describe('a late answer proves nothing about', () => {
  /** The next save cannot put this page over the row by this answer. */
  function expectNoClaim(host: Window, baseVersion = 1) {
    expect(page(host)).toMatchObject({ dirty: true, baseVersion });
    expect(revision(host)).toBe(baseVersion);
  }

  it('a copy that another window took and changed', async () => {
    const sent = await sending();
    await sent.host.open(sent.b);
    const other = openWindow();
    await other.open(sent.id);
    edit(other);
    await other.open(sent.b);
    // This page now opens the copy the other window put aside.
    await sent.host.open(sent.id);
    expect(shown(sent.host)).toEqual(EDITED);
    await sent.save.release();
    await sent.saving;
    expectNoClaim(sent.host);
    other.close();
    sent.host.close();
  });

  it('the campaign in another room', async () => {
    const sent = await sending();
    await leaveAndReturn(sent);
    sent.host.campaign.setState((state) => ({
      campaign: {
        ...state.campaign!,
        coopSession: createHostCoopSession('XYZ234', 'match-2'),
      },
    }));
    await sent.save.release();
    await sent.saving;
    expectNoClaim(sent.host);
    sent.host.close();
  });

  it('a page that took the roster of the row from before the save', async () => {
    const { b, id, host: first } = await hosting();
    const other = openWindow();
    await other.open(b);
    first.rename('Renamed');
    expect((await first.save()).status).toBe('saved');
    // The stored campaign and roster are now of two windows. A page that starts
    // from them takes the roster of the row each time it opens the campaign.
    const host = openWindow();
    expect(host.copies.startedWithForeignRoster()).toBe(true);
    await host.open(id);
    const { baseVersion } = page(host);
    host.campaign.getState().enqueueOutcome(emptyCombatOutcome('battle-1'));
    host.roster.setState({ missionCount: 2 });
    const save = hold(id, 'PUT');
    const saving = host.save();
    await save.reached;
    await host.open(b);
    await host.open(id);
    expect(shown(host)).toMatchObject({ results: ['battle-1'], missions: 0 });
    await save.release();
    expect((await saving).status).toBe('saved');
    expectNoClaim(host, baseVersion);
    // Saving that roster would undo what the server has just stored.
    expect((await host.save()).status).toBe('conflict');
    expect(stored(id)).toMatchObject({ results: ['battle-1'], missions: 2 });
    [first, other, host].forEach((w) => w.close());
  });

  it('a row that has more than was sent', async () => {
    const sent = await sending();
    await leaveAndReturn(sent);
    edit(sent.host);
    const [, init] = (fetch as jest.Mock).mock.calls
      .filter(([, one]) => one?.method === 'PUT')
      .at(-1)!;
    const { envelope } = JSON.parse(init.body);
    const { instanceId, authority } = row(sent.id);
    const body = { ...envelope.body, name: 'By the room' };
    const record = { ...envelope, version: 2, instanceId, authority, body };
    rows.set(sent.id, record);
    await sent.save.release(reply(200, record));
    expect((await sent.saving).status).toBe('saved');
    expectNoClaim(sent.host);
    sent.host.close();
  });

  it('the copy from before a day that was being saved', async () => {
    const sent = await sending();
    const { b, id, host } = sent;
    await sent.save.release();
    await sent.saving;
    host.campaign.getState().enqueueOutcome(emptyCombatOutcome('battle-3'));
    const before = host.campaign.getState().campaign!.currentDate;
    const first = hold(id, 'PUT');
    const day = host.campaign.getState().advanceDay();
    await first.reached;
    const second = hold(id, 'PUT');
    await first.release();
    await second.reached;
    host.campaign.getState().enqueueOutcome(emptyCombatOutcome('battle-4'));
    await host.open(b);
    await host.open(id);
    expect(host.campaign.getState().campaign!.currentDate).toEqual(before);
    edit(host);
    const { baseVersion } = page(host);
    await second.release();
    await day;
    // The edit was made on the campaign without the day.
    expect(row(id).version).toBe(baseVersion + 1);
    expect(page(host)).toMatchObject({ dirty: true, baseVersion });
    host.close();
  });
});
