/**
 * A loan the host was told was not saved, and that is kept and stored later. It
 * is one loan with one line in the activity log, also when its campaign was
 * left or the page was loaded again meanwhile.
 */
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';

import { createHostCoopSession } from '@/types/campaign/CoopSession';

import {
  hold,
  installDelayedServer,
  page,
  pass,
  puts,
  row,
  type Answer,
  type Window,
} from './campaignLateAnswers.test-helpers';
import {
  newCampaign,
  openWindow,
  reply,
  rows,
} from './campaignWindows.test-helpers';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

installDelayedServer();

const loan = {
  principal: 100_000,
  interestRate: 0.1,
  termDays: 365,
  withoutLimits: true,
};

const signIn = () =>
  reply(401, {
    error: 'refused',
    kind: 'refused',
    code: 'HOST_SESSION_EXPIRED',
    reason: 'expired',
    matchId: 'match-1',
  });

/** The answer to the loan's save, and whether the server had stored it. */
const FAILURES: [string, boolean, () => Answer][] = [
  ['refused with an error', false, () => reply(500, {})],
  ['refused until the host signs in', false, signIn],
  ['without an answer', false, () => new TypeError('Failed to fetch')],
  ['stored without an answer', true, () => new TypeError('Failed to fetch')],
];

async function hosting(isSolo = false) {
  const b = await newCampaign('B');
  localStorage.clear();
  const w = openWindow();
  const id = w.campaign
    .getState()
    .createCampaign(
      'Host',
      'davion',
      { useLoanSystem: true },
      isSolo
        ? undefined
        : { coopSession: createHostCoopSession('ABC234', 'match-1') },
    );
  w.roster.getState().initRoster(id);
  expect((await w.save()).status).toBe('saved');
  puts.length = 0;
  return { b, id, w };
}

const known = (w: Window, id: string) => ({
  loans:
    (w.campaign.getState().campaign as ICampaignWithCommand | null)?.loans
      ?.length ?? 0,
  onServer: row(id).body.loans?.length ?? 0,
  lines: w.campaign
    .getState()
    .activityLog.filter(
      (entry) =>
        entry.campaignId === id &&
        entry.message === 'Loan disbursement: 100,000 C-bills',
    ).length,
  dirty: page(w).dirty,
});

const ONCE = { loans: 1, onServer: 1, lines: 1, dirty: false };

describe.each(FAILURES)(
  'a loan whose save is %s',
  (_what, isStored, answer) => {
    it('is logged once when its campaign is opened again and saved', async () => {
      const { b, id, w } = await hosting();
      const put = hold(id, 'PUT', isStored);
      const result = w.loans.takeLoan(loan);
      await put.reached;
      await w.open(b);
      await put.release(answer());
      expect(await result).toMatchObject({ applied: false });
      expect(known(w, id).lines).toBe(0);

      await w.open(id);
      expect(known(w, id)).toMatchObject({ loans: 1, lines: isStored ? 1 : 0 });
      await w.save();
      expect(known(w, id)).toEqual(ONCE);
      await w.open(b);
      await w.open(id);
      await w.save();
      expect(known(w, id)).toEqual(ONCE);
      w.close();
    });

    it('is logged once when its campaign was open again before the answer', async () => {
      const { b, id, w } = await hosting();
      const put = hold(id, 'PUT', isStored);
      const result = w.loans.takeLoan(loan);
      await put.reached;
      await w.open(b);
      await w.open(id);
      await put.release(answer());
      expect(await result).toMatchObject({ applied: false });
      await w.save();
      expect(known(w, id)).toEqual(ONCE);
      w.close();
    });
  },
);

it('is logged once when the page was loaded again before it could be saved', async () => {
  const { b, id, w } = await hosting();
  const put = hold(id, 'PUT');
  const result = w.loans.takeLoan(loan);
  await put.reached;
  await w.open(b);
  await put.release(signIn());
  expect(await result).toMatchObject({ applied: false });
  w.close();

  const reloaded = openWindow();
  await reloaded.open(id);
  expect(known(reloaded, id)).toMatchObject({ loans: 1, lines: 0 });
  await reloaded.save();
  expect(known(reloaded, id)).toEqual(ONCE);
  reloaded.close();
});

it('is logged once when its save worked while its campaign was away', async () => {
  const { b, id, w } = await hosting();
  const put = hold(id, 'PUT');
  const result = w.loans.takeLoan(loan);
  await put.reached;
  await w.open(b);
  await put.release();
  expect(await result).toEqual({ applied: true });
  const log = w.campaign.getState().activityLog;
  await pass(1000);
  await w.open(id);
  await w.save();
  expect(known(w, id)).toEqual(ONCE);
  expect(w.campaign.getState().activityLog).toEqual(log);
  w.close();
});

it('is logged on the day it was taken, also when it is found on a later one', async () => {
  const { id, w } = await hosting();
  const put = hold(id, 'PUT', true);
  const result = w.loans.takeLoan(loan);
  await put.reached;
  await put.release(new TypeError('Failed to fetch'));
  expect(await result).toMatchObject({ applied: false });
  const taken = row(id);
  const day = new Date(taken.body.currentDate);
  const later = new Date(day.getTime() + 86_400_000);
  rows.set(id, {
    ...taken,
    version: taken.version + 1,
    body: { ...taken.body, currentDate: later.toISOString() },
  });

  await w.open(id);
  expect(w.campaign.getState().campaign?.currentDate).toEqual(later);
  expect(known(w, id)).toEqual(ONCE);
  expect(w.campaign.getState().activityLog.at(-1)).toMatchObject({
    campaignDate: day.toISOString().slice(0, 10),
    campaignDay: 0,
  });
  w.close();
});

it('logs no loan that was there when the campaign was first opened', async () => {
  const { id, w } = await hosting();
  await w.loans.takeLoan(loan);
  w.close();
  localStorage.clear();

  const elsewhere = openWindow();
  await elsewhere.open(id);
  elsewhere.rename('Renamed');
  await elsewhere.save();
  expect(known(elsewhere, id)).toEqual({ ...ONCE, lines: 0 });
  elsewhere.close();
});

it('logs no loan for a guest, whose copy the host saves', async () => {
  const { w } = await hosting();
  const host = page(w).lastPersistedCampaign!;
  const guest = {
    ...host,
    coopSession: { ...host.coopSession!, mode: 'guest' as const },
  };
  await w.loans.takeLoan(loan);
  const { loans } = page(w).lastPersistedCampaign as { loans?: unknown };
  w.campaign.setState({ activityLog: [] });
  w.persistence.setState({ lastPersistedCampaign: guest });
  w.persistence.setState({
    lastPersistedCampaign: { ...guest, loans } as typeof guest,
  });
  expect(w.campaign.getState().activityLog).toEqual([]);
  w.close();
});

it('is logged at once in a solo campaign, and no second time when it is saved', async () => {
  const { b, id, w } = await hosting(true);
  expect(w.loans.takeLoan(loan)).toEqual({ applied: true });
  expect(known(w, id)).toMatchObject({ onServer: 0, lines: 1 });
  await w.save();
  await w.open(b);
  await w.open(id);
  expect(known(w, id)).toEqual(ONCE);
  w.close();
});
