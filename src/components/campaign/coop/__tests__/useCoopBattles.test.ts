import { act, renderHook } from '@testing-library/react';

import type { CoopBattle } from '@/lib/campaign/coop/coopBattles';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { storeCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { readGuestCampaignAgain } from '@/stores/campaign/coopCampaignProjection';
import { createGuestCoopSession } from '@/types/campaign/CoopSession';

import { promptsBattlesRead, useCoopBattles } from '../useCoopBattles';

jest.mock('@/stores/campaign/coopCampaignProjection', () => ({
  readGuestCampaignAgain: jest.fn(async () => undefined),
}));

const STARTED: CoopBattle = {
  matchId: 'coop-1',
  missionId: 'raid',
  state: 'fighting',
};
const LINKED: CoopBattle = { ...STARTED, encounterId: 'enc-1' };
const answer = (battles: readonly CoopBattle[]) =>
  ({ ok: true, json: async () => ({ battles }) }) as Response;
const read = jest.fn<Promise<Response>, Parameters<typeof fetch>>();
const pass = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));
const usual = global.fetch;

beforeEach(() => {
  jest.useFakeTimers();
  read.mockReset().mockResolvedValue(answer([]));
  global.fetch = read as unknown as typeof fetch;
  storeCoopCampaignToken({
    matchId: 'session',
    playerId: 'guest',
    wireToken: 'wire',
    displayName: 'Guest',
  });
});

afterEach(() => {
  jest.useRealTimers();
  global.fetch = usual;
  window.sessionStorage.clear();
  window.localStorage.clear();
});

const open = () => {
  const session = createGuestCoopSession('session', 'ABC234');
  return renderHook(() => useCoopBattles('camp', session));
};

it('asks once while there is no battle', async () => {
  open();
  await pass(60_000);
  expect(read).toHaveBeenCalledTimes(1);
});

it('asks once more soon for a battle that is not linked yet', async () => {
  const { result } = open();
  await pass(0);
  read.mockResolvedValue(answer([STARTED]));
  await act(() => result.current.refresh());
  expect(result.current.battles).toEqual([STARTED]);
  read.mockResolvedValue(answer([LINKED]));
  await pass(2_000);
  expect(result.current.battles).toEqual([LINKED]);
  await pass(7_000);
  expect(read).toHaveBeenCalledTimes(3);
});

// Each launch of the past comes again when the page connects.
it('asks at most once more, however much news comes during a read', async () => {
  let late: (response: Response) => void = () => undefined;
  read.mockReturnValueOnce(new Promise((resolve) => (late = resolve)));
  const { result } = open();
  read.mockResolvedValue(answer([LINKED]));
  const news = Array.from({ length: 10 }, () => result.current.refresh());
  await pass(0);
  expect(read).toHaveBeenCalledTimes(1);
  await act(async () => {
    late(answer([]));
    await Promise.all(news);
  });
  expect(read).toHaveBeenCalledTimes(2);
  expect(result.current.battles).toEqual([LINKED]);
});

it('keeps the first answer when the read after it fails', async () => {
  let first: (response: Response) => void = () => undefined;
  read.mockReturnValueOnce(new Promise((resolve) => (first = resolve)));
  const { result } = open();
  read.mockRejectedValueOnce(new Error('offline'));
  const news = result.current.refresh();
  await act(async () => {
    first(answer([LINKED]));
    await news;
  });
  expect(read).toHaveBeenCalledTimes(2);
  expect(result.current.battles).toEqual([LINKED]);
});

it.each([
  ['fails', () => Promise.reject(new Error('offline')), true],
  ['is refused', async () => ({ ok: false, status: 503 }) as Response, true],
  ['makes no sense', async () => answer([{} as CoopBattle]), true],
  // The server answered: this session is not open, so nothing runs in it.
  ['finds none', async () => ({ ok: false, status: 404 }) as Response, false],
])(
  'says that it could not check when a read %s',
  async (_, reply, unchecked) => {
    read.mockImplementationOnce(reply);
    const { result } = open();
    expect(result.current.unchecked).toBe(false);
    await pass(0);
    expect(result.current.unchecked).toBe(unchecked);
    await act(() => result.current.refresh());
    expect(result.current.unchecked).toBe(false);
  },
);

it('gives up a read that never gets an answer, and asks again', async () => {
  const limit = new AbortController();
  jest.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(limit.signal);
  read.mockImplementationOnce(
    (_url, init) =>
      new Promise<never>((_done, fail) => {
        init?.signal?.addEventListener('abort', () => fail(new Error('late')));
      }),
  );
  const { result } = open();
  read.mockResolvedValue(answer([LINKED]));
  const news = result.current.refresh();
  await pass(0);
  expect(read).toHaveBeenCalledTimes(1);
  await act(async () => {
    limit.abort();
    await news;
  });
  expect(read).toHaveBeenCalledTimes(2);
  expect(result.current.battles).toEqual([LINKED]);
});

it('drops an answer for a session the page has left', async () => {
  let late: (response: Response) => void = () => undefined;
  read.mockReturnValueOnce(new Promise((resolve) => (late = resolve)));
  storeCoopCampaignToken({
    matchId: 'other',
    playerId: 'guest',
    wireToken: 'wire',
    displayName: 'Guest',
  });
  const { result, rerender } = renderHook(
    ({ id }) => useCoopBattles('camp', createGuestCoopSession(id, 'ABC234')),
    { initialProps: { id: 'session' } },
  );
  rerender({ id: 'other' });
  await pass(0);
  await act(async () => late(answer([LINKED])));
  expect(result.current.battles).toEqual([]);
});

it('reads nothing more once the page is closed', async () => {
  let late: (response: Response) => void = () => undefined;
  read.mockReturnValueOnce(new Promise((resolve) => (late = resolve)));
  const { result, unmount } = open();
  const news = result.current.refresh();
  jest.mocked(readGuestCampaignAgain).mockClear();
  unmount();
  late(answer([]));
  await news;
  expect(read).toHaveBeenCalledTimes(1);
  // It would bring back a campaign the player may have left.
  expect(readGuestCampaignAgain).not.toHaveBeenCalled();
});

it.each([
  ['CampaignMissionLaunched', 7, true],
  ['BattleResultRecorded', 7, true],
  ['CampaignSnapshotPublished', -1, true],
  ['CampaignSnapshotPublished', 7, false],
  ['CampaignDayAdvanced', 7, false],
])('a %s frame at %i asks for the list: %s', (type, sequence, asks) => {
  const message = {
    kind: 'CampaignEvent',
    matchId: 'session',
    ts: '3025-01-01T00:00:00.000Z',
    event: {
      sequence,
      campaignId: 'camp',
      ts: '3025-01-01T00:00:00.000Z',
      authorPlayerId: 'host',
      type,
      scope: 'campaign',
      payload: {},
    },
  } as unknown as IServerMessage;
  expect(promptsBattlesRead(message)).toBe(asks);
});
