/**
 * A page that has only the browser's copy reads the server's record before its
 * first save. The change then goes out once: a second save of the same campaign
 * costs a slow link the whole upload again, and moves the version under every
 * other device. A save that fails is still tried again.
 */
import 'fake-indexeddb/auto';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import {
  installCampaignPersistenceWiring,
  uninstallCampaignPersistenceWiring,
} from '../campaignPersistenceWiring';
import {
  hasUnsettledCampaignPersistence,
  useCampaignPersistenceStore,
} from '../useCampaignPersistenceStore';
import { useCampaignRosterStore } from '../useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as getCampaignStore,
} from '../useCampaignStore';
import { answerCampaignRequest } from './fakeCampaignRecord.test-helpers';
import { jsonResponse } from './stubCampaignStore.test-helpers';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

const persistence = () => useCampaignPersistenceStore.getState();
const pass = (ms: number) => jest.advanceTimersByTimeAsync(ms);
const LONGER_THAN_ANY_RETRY = 5 * 60_000;

/** A failure in place of an answer: a status, none, one that breaks off. */
type Failure =
  | number
  | 'no answer'
  | 'broken 409'
  | 'typed refusal'
  | '200 without a record';

interface ISent {
  method: 'GET' | 'PUT';
  at: number;
  name?: string;
}

/** The server's rows by campaign, and how it treats the next requests. */
let rows: Record<string, { record: SerializedCampaign | null }>;
let wait: Record<ISent['method'], number>;
let fails: Record<ISent['method'], Failure[]>;
/** An earlier save that reaches the server just before the next one. */
let late: string | undefined;

/** The requests sent, by time since the page opened, and what the PUTs carried. */
let sent: ISent[];
let bodies: string[];
let openedAt: number;
let savedId: string;

const row = () => rows[savedId].record!;
const methods = () => sent.map(({ method }) => method);
const names = () =>
  sent.filter(({ method }) => method === 'PUT').map(({ name }) => name);

function serve(): void {
  global.fetch = jest.fn(async (url: unknown, init?: RequestInit) => {
    const method = init?.method === 'PUT' ? 'PUT' : 'GET';
    const body = init?.body as string | undefined;
    const name = body && JSON.parse(body).envelope.body.name;
    sent.push({ method, at: Date.now() - openedAt, ...(name && { name }) });
    if (body) bodies.push(body);
    if (wait[method])
      await new Promise((resolve) => setTimeout(resolve, wait[method]));
    const failure = fails[method].shift();
    if (failure === 'no answer') throw new TypeError('network down');
    if (failure === 'broken 409')
      return {
        ...jsonResponse(409),
        json: () => Promise.reject(new TypeError('terminated')),
      } as Response;
    if (failure === '200 without a record') return jsonResponse(200, {});
    if (failure === 'typed refusal')
      return jsonResponse(403, {
        kind: 'refused',
        code: 'SESSION_LIVE',
        error: 'A session is live.',
      });
    if (failure) return jsonResponse(failure, { error: 'no' });
    const server = (rows[String(url).split('/').pop()!] ??= { record: null });
    if (method === 'PUT' && late) {
      answerCampaignRequest(server, { method, body: late });
      late = undefined;
    }
    return answerCampaignRequest(server, { method, body }, true);
  }) as unknown as typeof fetch;
}

const rename = (name: string): void => {
  const store = getCampaignStore();
  store.setState({ campaign: { ...store.getState().campaign!, name } });
};

/** Another device saves on the record as it read it; its answer's status. */
function saveElsewhere(read: SerializedCampaign): number {
  const envelope = { ...read, body: { ...read.body, name: 'Elsewhere' } };
  const body = JSON.stringify({ envelope, baseVersion: read.version });
  return answerCampaignRequest(rows[savedId], { method: 'PUT', body }).status;
}

/** Closes the page and opens it again with what the browser stored. */
async function openPageAgain(): Promise<void> {
  const stored = Object.entries({ ...localStorage });
  uninstallCampaignPersistenceWiring();
  persistence().reset();
  resetCampaignStore();
  localStorage.clear();
  stored.forEach(([key, value]) => localStorage.setItem(key, value));
  getCampaignStore();
  await useCampaignRosterStore.persist.rehydrate();
  installCampaignPersistenceWiring();
  openedAt = Date.now();
  sent = [];
  bodies = [];
  expect(persistence().baseVersion).toBe(0);
}

beforeEach(async () => {
  localStorage.clear();
  sent = [];
  bodies = [];
  rows = {};
  wait = { GET: 0, PUT: 0 };
  fails = { GET: [], PUT: [] };
  late = undefined;
  serve();
  savedId = getCampaignStore().getState().createCampaign('Saved', 'mercenary');
  useCampaignRosterStore.getState().initRoster(savedId);
  installCampaignPersistenceWiring();
  await persistence().saveCampaign();
  jest.useFakeTimers();
  await openPageAgain();
  expect(row().version).toBe(1);
});
afterEach(() => {
  uninstallCampaignPersistenceWiring();
  persistence().reset();
  resetCampaignStore();
  jest.useRealTimers();
});

/** However long the page stays open, this is what the server ends up with. */
async function expectSettled(name: string, version: number): Promise<void> {
  await pass(LONGER_THAN_ANY_RETRY);
  expect(persistence()).toMatchObject({ saveState: 'saved', dirty: false });
  expect(row()).toMatchObject({ version, body: { name } });
  expect(jest.getTimerCount()).toBe(0);
}

describe('a save that works is sent once', () => {
  it.each([0, 1500, 30_000])('answered after %i ms', async (ms) => {
    wait.PUT = ms;
    rename('Edited');
    await expectSettled('Edited', 2);
    expect(methods()).toEqual(['GET', 'PUT']);
  });

  it('when the server was away for the first two reads', async () => {
    fails.GET = ['no answer', 'no answer'];
    rename('Edited');
    await expectSettled('Edited', 2);
    // After the pause of an edit, then the waits of a failed save: 2 and 5 s.
    expect(sent).toEqual([
      { method: 'GET', at: 2000 },
      { method: 'GET', at: 4000 },
      { method: 'GET', at: 9000 },
      { method: 'PUT', at: 9000, name: 'Edited' },
    ]);
  });

  it('with what was changed while the record was read', async () => {
    wait.GET = 1000;
    rename('Edited');
    await pass(2500);
    rename('Edited again');
    await expectSettled('Edited again', 2);
    expect(methods()).toEqual(['GET', 'PUT']);
  });

  it('with what was changed early in a slow read', async () => {
    wait.GET = 5000;
    rename('Edited');
    await pass(2500);
    // Its autosave comes due at 4.5 s and waits behind the save.
    rename('Edited again');
    await expectSettled('Edited again', 2);
    expect(methods()).toEqual(['GET', 'PUT']);
  });

  it('when the page itself was still reading the record', async () => {
    wait.GET = 3000;
    const opened = persistence().loadCampaign(savedId);
    rename('Edited');
    await expectSettled('Edited', 2);
    expect(await opened).toBe(true);
    expect(sent).toEqual([
      { method: 'GET', at: 0 },
      { method: 'PUT', at: 3000, name: 'Edited' },
    ]);
  });

  it('with a change made while it waited for the save before it', async () => {
    wait.PUT = 5000;
    rename('Edited');
    await pass(2500);
    rename('Edited again');
    await pass(3000);
    rename('Edited last');
    await expectSettled('Edited last', 3);
    expect(sent.slice(1)).toEqual([
      { method: 'PUT', at: 2000, name: 'Edited' },
      { method: 'PUT', at: 7000, name: 'Edited last' },
    ]);
  });

  it('and leaves nothing to wait for once it is answered', async () => {
    rename('Edited');
    await pass(2000);
    expect(names()).toEqual(['Edited']);
    // Another campaign can be created now.
    expect(hasUnsettledCampaignPersistence()).toBe(false);
  });

  it('and shows no conflict when another device saves right after', async () => {
    rename('Edited');
    await pass(2000);
    expect(saveElsewhere(row())).toBe(200);
    await expectSettled('Elsewhere', 3);
  });

  it('and leaves the version to a device that read it', async () => {
    rename('Edited');
    await pass(2000);
    const read = row();
    await pass(5000);
    expect(saveElsewhere(read)).toBe(200);
  });
});

describe('a later change is sent as well', () => {
  it('2 seconds after it was made during the save', async () => {
    wait.PUT = 1000;
    rename('Edited');
    await pass(2500);
    rename('Edited again');
    await expectSettled('Edited again', 3);
    expect(sent.slice(1)).toEqual([
      { method: 'PUT', at: 2000, name: 'Edited' },
      { method: 'PUT', at: 4500, name: 'Edited again' },
    ]);
  });

  it('2 seconds after it was made during a read that failed', async () => {
    wait.GET = 1000;
    fails.GET = ['no answer'];
    rename('Edited');
    await pass(2500);
    rename('Edited again');
    await expectSettled('Edited again', 2);
    expect(sent[1]).toEqual({ method: 'GET', at: 4500 });
    expect(names()).toEqual(['Edited again']);
  });
});

describe('a save that fails is tried again', () => {
  it.each(['no answer', 503] as const)(
    'after 2 and 5 seconds: %s',
    async (failure) => {
      fails = { GET: ['no answer'], PUT: [failure, failure] };
      rename('Edited');
      await expectSettled('Edited', 2);
      expect(sent.map(({ at }) => at)).toEqual([
        2000, 4000, 4000, 6000, 11_000,
      ]);
      expect(methods()).toEqual(['GET', 'GET', 'PUT', 'PUT', 'PUT']);
    },
  );

  it('when its refusal breaks off', async () => {
    fails.PUT = ['broken 409'];
    rename('Edited');
    await expectSettled('Edited', 2);
    expect(names()).toEqual(['Edited', 'Edited']);
  });

  it('when a load failed while it was on its way', async () => {
    wait.PUT = 3000;
    fails.PUT = ['no answer'];
    rename('Edited');
    await pass(2500);
    fails.GET = ['no answer'];
    expect(await persistence().loadCampaign(savedId)).toBe(false);
    await expectSettled('Edited', 2);
    expect(names()).toEqual(['Edited', 'Edited']);
  });

  it('when a load fails right after it', async () => {
    fails.PUT = ['no answer'];
    rename('Edited');
    await pass(2500);
    fails.GET = ['no answer'];
    expect(await persistence().loadCampaign(savedId)).toBe(false);
    await expectSettled('Edited', 2);
    expect(names()).toEqual(['Edited', 'Edited']);
  });

  it('when it followed an earlier save that arrived late, and a load failed', async () => {
    // The page before this one sent a change and closed without an answer.
    rename('Unanswered');
    fails.PUT = ['no answer'];
    await pass(2000);
    late = bodies[0];
    await openPageAgain();

    rename('Edited');
    wait.PUT = 1000;
    await pass(3500);
    // The late save took the version; the change is on its way over it.
    expect(row()).toMatchObject({ version: 2, body: { name: 'Unanswered' } });
    expect(names()).toEqual(['Edited', 'Edited']);
    fails = { GET: ['no answer'], PUT: ['no answer'] };
    expect(await persistence().loadCampaign(savedId)).toBe(false);
    await expectSettled('Edited', 3);
    expect(names()).toEqual(['Edited', 'Edited', 'Edited']);
  });
});

describe('a slow save that fails', () => {
  beforeEach(() => {
    wait.PUT = 5000;
    rename('Edited');
  });

  const FAILURES = [
    'no answer',
    503,
    413,
    'broken 409',
    '200 without a record',
  ] as const;

  it.each(FAILURES)(
    'leaves the rest to the autosave behind it: %s',
    async (failure) => {
      fails.PUT = [failure];
      await pass(2500);
      rename('Edited again');
      await expectSettled('Edited again', 2);
      expect(sent.slice(1)).toEqual([
        { method: 'PUT', at: 2000, name: 'Edited' },
        { method: 'PUT', at: 7000, name: 'Edited again' },
      ]);
    },
  );

  it.each(FAILURES)(
    'leaves the rest to a save asked for meanwhile: %s',
    async (failure) => {
      fails.PUT = [failure];
      await pass(2500);
      void persistence().saveCampaign();
      await expectSettled('Edited', 2);
      expect(names()).toEqual(['Edited', 'Edited']);
    },
  );

  it.each([...FAILURES, 'typed refusal'] as const)(
    'is followed at once by the autosave that came due: %s',
    async (failure) => {
      fails.PUT = [failure];
      await expectSettled('Edited', 2);
      expect(sent.map(({ at }) => at)).toEqual([2000, 2000, 7000]);
    },
  );

  it('waits longer each time it fails again', async () => {
    fails.PUT = ['no answer', 'no answer', 'no answer'];
    await expectSettled('Edited', 2);
    // Each takes 5 seconds; then at once, after 5 and after 15 seconds.
    expect(sent.slice(1).map(({ at }) => at)).toEqual([
      2000, 7000, 17_000, 37_000,
    ]);
  });
});

it('sends a change once although two autosaves wait behind the save', async () => {
  wait = { GET: 5000, PUT: 1000 };
  rename('Edited');
  await pass(2500);
  rename('Edited again');
  await pass(5000);
  // One autosave is queued since 4.5 s. This one is armed during the save,
  // which runs from 7 to 8 s, and only this one has something to send.
  rename('Edited last');
  await expectSettled('Edited last', 3);
  expect(names()).toEqual(['Edited again', 'Edited last']);
});

it('writes when asked although nothing changed since the last save', async () => {
  rename('Edited');
  await pass(2000);
  await persistence().saveCampaign();
  expect(names()).toEqual(['Edited', 'Edited']);
});

it('sends a typed refusal once more with the autosave, then waits', async () => {
  fails.PUT = ['typed refusal', 'typed refusal'];
  rename('Edited');
  await pass(LONGER_THAN_ANY_RETRY);
  expect(sent.map(({ at }) => at)).toEqual([2000, 2000, 4000]);
  expect(persistence()).toMatchObject({ saveState: 'error', dirty: true });
  expect(getCampaignStore().getState().pendingWrite).not.toBeNull();
});

it('keeps a save apart from one sent before the campaign was reopened', async () => {
  wait.PUT = 3500;
  fails.PUT = ['no answer'];
  rename('Edited');
  await pass(2500);
  persistence().reset();
  rename('Edited again');
  // The first fails at 5.5 s, while the second is on its way from 4.5 to 8 s.
  await expectSettled('Edited again', 2);
  expect(names()).toEqual(['Edited', 'Edited again']);
});

describe('a save that fails after its campaign was closed', () => {
  beforeEach(async () => {
    wait.PUT = 3000;
    fails.PUT = ['no answer'];
    rename('Edited');
    await pass(2500);
    expect(names()).toEqual(['Edited']);
    wait.PUT = 0;
  });

  it('is not tried again', async () => {
    persistence().reset();
    await pass(LONGER_THAN_ANY_RETRY);
    expect(names()).toEqual(['Edited']);
  });

  it('is not tried again on another campaign that was loaded', async () => {
    const other = JSON.stringify(row()).replaceAll(savedId, 'other-campaign');
    rows['other-campaign'] = { record: JSON.parse(other) };
    expect(await persistence().loadCampaign('other-campaign')).toBe(true);
    await pass(LONGER_THAN_ANY_RETRY);
    expect(names()).toEqual(['Edited']);
    expect(rows['other-campaign'].record!.version).toBe(1);
  });

  it('leaves the waiting retry of a new campaign alone', async () => {
    fails.PUT = ['no answer', 'no answer'];
    // Joining a shared campaign resets first; creating alone waits for the save.
    persistence().reset();
    const id = getCampaignStore().getState().createCampaign('New', 'mercenary');
    rename('New, edited');
    // Its own save fails first, then the one of the closed campaign.
    await pass(LONGER_THAN_ANY_RETRY);
    expect(persistence()).toMatchObject({ saveState: 'saved', dirty: false });
    expect(rows[id].record?.body.name).toBe('New, edited');
    expect(names()).toEqual(['Edited', 'New, edited', 'New, edited']);
  });
});
