/**
 * A host edits on while a save is on its way, and a read of the campaign comes
 * back before the answer to that save. The row it reads can be that very save:
 * the edits then go on from it. A row of another writer still wins over them,
 * and a row nothing is known of waits for the player's choice.
 */
import {
  CAMPAIGN_WRITE_ID_HEADER,
  CAMPAIGN_WRITE_VERSION_HEADER,
} from '@/lib/campaign/persistence/campaignDelivery';
import { createHostCoopSession } from '@/types/campaign/CoopSession';

import {
  asked,
  hold,
  installDelayedServer,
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
  server,
} from './campaignWindows.test-helpers';
import { emptyCombatOutcome } from './emptyCombatOutcome.test-helpers';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

installDelayedServer();

const REPLACED = 'The saved campaign is newer than your unsaved changes';
const KEPT = { text: 'Later', missions: 4, dirty: true, base: 2 };

function edit(w: Window): void {
  w.campaign.setState((s) => ({
    campaign: { ...s.campaign!, description: 'Later' },
  }));
  w.roster.setState({ missionCount: 4 });
  page(w).markDirty();
}

const shown = (w: Window) => ({
  text: w.campaign.getState().campaign?.description,
  missions: w.roster.getState().missionCount,
  dirty: page(w).dirty,
  base: page(w).baseVersion,
});

const notices = (w: Window): string[] =>
  w.toast.mock.calls.map(([{ message }]) => message);

/** A saved room of a host whose next save is on its way. */
async function sending(stored: boolean) {
  const b = await newCampaign('B');
  localStorage.clear();
  const host = openWindow();
  const id = host.campaign
    .getState()
    .createCampaign(
      'Host',
      'davion',
      {},
      { coopSession: createHostCoopSession('ABC234', 'match-1') },
    );
  host.roster.getState().initRoster(id);
  expect((await host.save()).status).toBe('saved');
  host.campaign.setState((s) => ({
    campaign: { ...s.campaign!, description: 'Sent' },
  }));
  host.campaign.getState().enqueueOutcome(emptyCombatOutcome('battle-1'));
  const save = hold(id, 'PUT', stored);
  const saving = host.save();
  await save.reached;
  host.toast.mockClear();
  puts.length = 0;
  asked.length = 0;
  return { b, id, host, save, saving };
}

type Sending = Awaited<ReturnType<typeof sending>>;

/** The ways back to the campaign; each gives the page that shows it. */
const returns: [string, (s: Sending) => Promise<Window>][] = [
  [
    'opened again',
    async ({ b, id, host }) => {
      await host.open(b);
      await host.open(id);
      return host;
    },
  ],
  [
    'read again in place',
    async ({ id, host }) => {
      await host.open(id);
      return host;
    },
  ],
  [
    'reloaded',
    async ({ id, host }) => {
      host.close();
      const next = openWindow();
      next.toast.mockClear();
      await next.open(id);
      return next;
    },
  ],
];

/** Another writer takes the next version with the same money and text. */
function competing(id: string): void {
  const savedAt = '2026-12-31T00:00:00.000Z';
  const { version, body } = row(id);
  rows.set(id, {
    ...row(id),
    version: version + 1,
    savedAt,
    originDeviceId: 'other-device',
    body: { ...body, updatedAt: savedAt },
  });
}

async function saveLater(w: Window, id: string): Promise<void> {
  expect((await w.save()).status).toBe('saved');
  expect(row(id)).toMatchObject({
    version: 3,
    body: { description: 'Later', rosterProjection: { missionCount: 4 } },
  });
  expect(
    row(id).body.pendingBattleOutcomes?.map(({ matchId }) => matchId),
  ).toEqual(['battle-1']);
}

describe.each([true, false])('with receipts: %s', (receipts) => {
  beforeEach(() => {
    server.receipts = receipts;
  });

  it.each(returns)(
    'keeps later edits on the save a read found: %s',
    async (_, back) => {
      const s = await sending(true);
      edit(s.host);
      const w = await back(s);
      expect(shown(w)).toEqual(KEPT);
      await s.save.release();
      await s.saving;
      await pass(0);
      expect(shown(w)).toEqual(KEPT);
      expect(notices(w)).toEqual([]);
      await saveLater(w, s.id);
      w.close();
    },
  );

  it('keeps them when the answer comes during that read', async () => {
    const s = await sending(false);
    edit(s.host);
    await s.host.open(s.b);
    const read = hold(s.id, 'GET');
    const back = s.host.open(s.id);
    await read.reached;
    await s.save.release();
    await pass(0);
    await read.release();
    await back;
    await s.saving;
    await pass(0);
    expect(shown(s.host)).toEqual(KEPT);
    expect(notices(s.host)).toEqual([]);
    await saveLater(s.host, s.id);
    s.host.close();
  });

  it.each([true, false])(
    'keeps a later edit of the roster alone (save stored first: %s)',
    async (stored) => {
      const s = await sending(stored);
      s.host.roster.setState({ missionCount: 4 });
      await s.host.open(s.id);
      await s.save.release();
      await s.saving;
      await pass(0);
      expect(shown(s.host)).toMatchObject({
        missions: 4,
        dirty: true,
        base: 2,
      });
      expect(notices(s.host)).toEqual([]);
      s.host.close();
    },
  );

  it('has nothing left to save without a later edit', async () => {
    const s = await sending(true);
    await s.host.open(s.id);
    await s.save.release();
    await s.saving;
    expect(page(s.host)).toMatchObject({ dirty: false, baseVersion: 2 });
    s.host.close();
  });

  it('asks and sends nothing by itself afterwards', async () => {
    const s = await sending(true);
    edit(s.host);
    await s.host.open(s.b);
    await s.host.open(s.id);
    await s.save.release();
    await s.saving;
    await pass(0);
    const reads = asked.length;
    await pass(10 * 60_000);
    expect(puts).toEqual([]);
    expect(asked).toHaveLength(reads);
    s.host.close();
  });

  it('saves once more for a Save Now during the read', async () => {
    const s = await sending(true);
    edit(s.host);
    await s.host.open(s.b);
    const read = hold(s.id, 'GET');
    const back = s.host.open(s.id);
    await read.reached;
    await read.release();
    await back;
    const second = s.host.save();
    await s.save.release();
    await s.saving;
    expect((await second).status).toBe('saved');
    await pass(0);
    expect(puts).toHaveLength(1);
    expect(shown(s.host)).toEqual({ ...KEPT, dirty: false, base: 3 });
    s.host.close();
  });

  it('stores a loan taken on the found save once', async () => {
    const s = await sending(true);
    s.host.campaign.setState(({ campaign }) => ({
      campaign: {
        ...campaign!,
        options: { ...campaign!.options, useLoanSystem: true },
      },
    }));
    page(s.host).markDirty();
    await s.host.open(s.b);
    await s.host.open(s.id);
    const before = row(s.id).body.finances.balance;
    const taken = s.host.loans.takeLoan({
      principal: 1000,
      interestRate: 0.1,
      termDays: 100,
      withoutLimits: true,
    });
    await s.save.release();
    await s.saving;
    expect(await taken).toMatchObject({ applied: true });
    await pass(0);
    expect(row(s.id)).toMatchObject({
      version: 3,
      body: { finances: { balance: before + 1000 } },
    });
    expect(row(s.id).body.loans).toHaveLength(1);
    expect(s.host.campaign.getState().campaign?.finances.balance.amount).toBe(
      before + 1000,
    );
    s.host.close();
  });

  it.each(returns)(
    'lets a newer row than that save win over the edits: %s',
    async (_, back) => {
      const s = await sending(true);
      competing(s.id);
      edit(s.host);
      const w = await back(s);
      expect(shown(w)).toMatchObject({ missions: 0, base: 3 });
      expect(notices(w).join()).toContain(REPLACED);
      w.close();
    },
  );
});

it.each(returns)(
  'lets the row of another writer win, however alike: %s',
  async (_, back) => {
    server.receipts = true;
    const s = await sending(false);
    competing(s.id);
    edit(s.host);
    const w = await back(s);
    expect(shown(w)).toMatchObject({ missions: 0, base: 2 });
    expect(notices(w).join()).toContain(REPLACED);
    w.close();
  },
);

describe('a next row that nothing is known of', () => {
  it.each(returns)('waits for the player: %s', async (_, back) => {
    const s = await sending(false);
    competing(s.id);
    edit(s.host);
    const w = await back(s);
    const there = row(s.id);
    expect(shown(w)).toMatchObject({ text: 'Later', missions: 4, dirty: true });
    expect(page(w)).toMatchObject({
      saveState: 'conflict',
      conflictServerRecord: { version: 2, originDeviceId: 'other-device' },
    });
    await w.open(s.id);
    await pass(30_000);
    expect(puts).toEqual([]);
    expect(row(s.id)).toBe(there);
    expect(shown(w)).toMatchObject({ text: 'Later', missions: 4, dirty: true });
    expect(notices(w)).toEqual([]);

    await page(w).resolveConflictTakeServer();
    expect(shown(w)).toMatchObject({ missions: 0, base: 2 });
    w.close();
  });

  it('waits after an unrelated receipt, until the own answer', async () => {
    const s = await sending(true);
    edit(s.host);
    await s.host.open(s.b);
    const read = hold(s.id, 'GET');
    const back = s.host.open(s.id);
    await read.reached;
    await read.release(
      reply(200, row(s.id), {
        [CAMPAIGN_WRITE_ID_HEADER]: 'another-save',
        [CAMPAIGN_WRITE_VERSION_HEADER]: '2',
      }),
    );
    await back;
    expect(page(s.host).saveState).toBe('conflict');
    expect(shown(s.host)).toMatchObject({ text: 'Later', missions: 4 });

    await s.save.release();
    await s.saving;
    await pass(0);
    expect(shown(s.host)).toEqual(KEPT);
    expect(page(s.host).saveState).not.toBe('conflict');
    await saveLater(s.host, s.id);
    s.host.close();
  });

  it('keeps the edits when that save then fails in place', async () => {
    const s = await sending(false);
    competing(s.id);
    edit(s.host);
    await s.host.open(s.id);
    await s.save.release(new TypeError('Failed to fetch'));
    await s.saving;
    expect(shown(s.host)).toMatchObject({ text: 'Later', missions: 4 });
    expect(page(s.host).saveState).toBe('conflict');
    s.host.close();
  });

  it('lets that row win once the server refuses the save', async () => {
    const s = await sending(false);
    competing(s.id);
    edit(s.host);
    await s.host.open(s.id);
    await s.save.release();
    await s.saving;
    expect(shown(s.host)).toMatchObject({ missions: 0, base: 2 });
    s.host.campaign.setState((c) => ({
      campaign: { ...c.campaign!, description: 'Again' },
    }));
    page(s.host).markDirty();
    expect((await s.host.save()).status).toBe('saved');
    s.host.close();
  });
});

it('does not take a save that was undone for the open copy', async () => {
  const s = await sending(true);
  edit(s.host);
  await s.save.release(new TypeError('Failed to fetch'));
  await s.saving;
  await s.host.open(s.id);
  expect(shown(s.host)).toMatchObject({ text: 'Sent', missions: 0, base: 2 });
  s.host.close();
});
