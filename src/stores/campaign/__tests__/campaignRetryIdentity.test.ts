/**
 * What an automatic retry of a campaign save sends: the real save queue, with
 * `fetch` as the browser's request boundary. The server shares its decision
 * only between copies with the same ID and the same bytes.
 */
import type { StoreApi } from 'zustand';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { storeCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { CAMPAIGN_WRITE_ID_HEADER } from '@/lib/campaign/persistence/campaignDelivery';
import { createHostCoopSession } from '@/types/campaign/CoopSession';
import { isValidUUID } from '@/utils/uuid';

import {
  __resetCampaignPersistenceCoordinationForTests,
  type ICampaignSaveOptions,
  tradeConfirmation,
  useCampaignPersistenceStore,
} from '../useCampaignPersistenceStore';
import { useCampaignRosterStore } from '../useCampaignRosterStore';
import {
  jsonResponse,
  registerStubCampaignStore,
  type StubCampaignStore,
} from './stubCampaignStore.test-helpers';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

interface ISent {
  readonly id: string | null;
  readonly json: string;
  readonly authorization: string | null;
}

const page = () => useCampaignPersistenceStore.getState();
const pass = (ms: number) => jest.advanceTimersByTimeAsync(ms);
const body = ({ json }: ISent) =>
  JSON.parse(json) as {
    envelope: SerializedCampaign;
    baseVersion: number;
    pilotRecords?: unknown;
  };

let live: StoreApi<StubCampaignStore>;
let sent: ISent[];
let answer: () => Promise<Response>;
const lost = async (): Promise<Response> => {
  throw new TypeError('Failed to fetch');
};
const refused = async () =>
  jsonResponse(403, { kind: 'refused', code: 'MONEY_MISMATCH', error: 'No' });

const change = (updates: Partial<ICampaign>) =>
  live.setState(({ campaign }) => ({ campaign: { ...campaign!, ...updates } }));

/** The first automatic save, which gets no answer. */
async function loseAutoSave(): Promise<void> {
  page().markDirty();
  await pass(2000);
  expect(sent).toHaveLength(1);
}

function expectSameWrite([first, ...copies]: ISent[]): void {
  expect(isValidUUID(first.id!)).toBe(true);
  expect(copies.length).toBeGreaterThan(0);
  for (const copy of copies) expect(copy).toEqual(first);
}

function expectNewWrite(first: ISent, later: ISent): void {
  expect(isValidUUID(later.id!)).toBe(true);
  expect(later.id).not.toBe(first.id);
  expect(body(later).envelope.savedAt).not.toBe(body(first).envelope.savedAt);
}

beforeEach(() => {
  jest.useFakeTimers();
  sessionStorage.clear();
  live = registerStubCampaignStore(buildPopulatedCampaign());
  const { id } = live.getState().campaign!;
  useCampaignRosterStore.getState().initRoster(id);
  __resetCampaignPersistenceCoordinationForTests();
  page().reset();
  page().initializeCreatedCampaign(id);
  sent = [];
  answer = lost;
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (_, init) => {
    if (init?.method !== 'PUT') throw new TypeError('Failed to fetch');
    const headers = new Headers(init.headers);
    sent.push({
      id: headers.get(CAMPAIGN_WRITE_ID_HEADER),
      json: String(init.body),
      authorization: headers.get('Authorization'),
    });
    return answer();
  });
});

afterEach(() => {
  page().reset();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it('repeats the exact save on every automatic retry', async () => {
  await loseAutoSave();
  await pass(2000);
  answer = async () => jsonResponse(503);
  await pass(5000);
  page().retryFailedSaveNow();
  await pass(0);
  expect(sent).toHaveLength(4);
  expectSameWrite(sent);
});

it('ends the retries at a refusal, and does not repeat the refused save by hand', async () => {
  await loseAutoSave();
  answer = refused;
  await pass(2000);
  expectSameWrite(sent);
  expect(page().saveRefusal?.code).toBe('MONEY_MISMATCH');
  await pass(10 * 60_000);
  expect(sent).toHaveLength(2);
  await page().saveCampaign();
  expect(sent).toHaveLength(3);
  expectNewWrite(sent[0], sent[2]);
});

it('sends a new save for Save Now, and repeats that one afterwards', async () => {
  await loseAutoSave();
  await pass(1);
  await page().saveCampaign();
  expectNewWrite(sent[0], sent[1]);
  await pass(2000);
  expect(sent).toHaveLength(3);
  expectSameWrite(sent.slice(1));
});

it.each<[string, () => void, (later: ISent) => void]>([
  [
    'a later edit',
    () => {
      change({ name: 'Later' });
      page().markDirty();
    },
    (later) => expect(body(later).envelope.body.name).toBe('Later'),
  ],
  [
    'an edit nothing marked',
    () => change({ name: 'Later' }),
    (later) => expect(body(later).envelope.body.name).toBe('Later'),
  ],
  [
    'an edit that ends at the same content',
    () => page().markDirty(),
    () => undefined,
  ],
  [
    'a changed roster',
    () =>
      useCampaignRosterStore.setState(({ pilots }) => ({
        pilots: [...pilots, { pilotId: 'later', pilotName: 'Later' }] as never,
      })),
    (later) =>
      expect(body(later).envelope.body.rosterProjection?.pilots).toHaveLength(
        1,
      ),
  ],
  [
    'another base version',
    () => useCampaignPersistenceStore.setState({ baseVersion: 6 }),
    (later) => expect(body(later).baseVersion).toBe(6),
  ],
  [
    'another server instance',
    () =>
      useCampaignPersistenceStore.setState(({ metadata }) => ({
        metadata: { ...metadata, instanceId: 'other-host' },
      })),
    () => undefined,
  ],
])('never repeats the older save after %s', async (_, act, holds) => {
  await loseAutoSave();
  act();
  await pass(2000);
  expect(sent).toHaveLength(2);
  expectNewWrite(sent[0], sent[1]);
  holds(sent[1]);
});

describe('the retries of one trade', () => {
  const trade = () => {
    const confirmTrade = tradeConfirmation(
      () => true,
      () => true,
    );
    return {
      ask: async (more?: ICampaignSaveOptions) => {
        const result = await page().saveCampaign({
          quiet: true,
          confirmTrade,
          ...more,
        });
        await pass(2000);
        return result;
      },
      finish: () => confirmTrade.finish(),
    };
  };
  const signIn = (wireToken: string) =>
    storeCoopCampaignToken({
      matchId: 'match-1',
      playerId: 'host',
      displayName: 'Host',
      wireToken,
    });

  beforeEach(() => {
    change({ coopSession: createHostCoopSession('ROOM42', 'match-1') });
    signIn('first');
  });

  it('repeats the exact save, and the next trade sends its own', async () => {
    const first = trade();
    expect(await first.ask()).toMatchObject({ temporary: 'unanswered' });
    await first.ask();
    first.finish();
    expectSameWrite(sent);
    expect(sent[1].authorization).toBe('Bearer first');
    const second = trade();
    await second.ask();
    second.finish();
    expectNewWrite(sent[0], sent[2]);
  });

  it('sends a new save under a changed sign-in', async () => {
    const { ask, finish } = trade();
    await ask();
    signIn('second');
    await ask();
    finish();
    expectNewWrite(sent[0], sent[1]);
    expect(sent[1].authorization).toBe('Bearer second');
  });

  it('sends a new save after an edit, even one with the same content', async () => {
    const { ask, finish } = trade();
    await ask();
    page().markDirty();
    await ask();
    finish();
    expectNewWrite(sent[0], sent[1]);
  });

  it('sends a new save for other pilot awards', async () => {
    const award = (xp: number) => ({
      pilotRecords: [{ pilotId: 'p1', xp }] as never,
    });
    const { ask, finish } = trade();
    await ask(award(1));
    await ask(award(1));
    await ask(award(2));
    finish();
    expectSameWrite(sent.slice(0, 2));
    expectNewWrite(sent[0], sent[2]);
    expect(body(sent[2]).pilotRecords).toEqual([{ pilotId: 'p1', xp: 2 }]);
  });
});
