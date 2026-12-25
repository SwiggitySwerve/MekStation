import { act, renderHook } from '@testing-library/react';

import type { CoopBattle } from '@/lib/campaign/coop/coopBattles';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { storeCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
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
const read = jest.fn<Promise<Response>, []>();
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

it('keeps the newest list when an older answer comes later', async () => {
  let late: (response: Response) => void = () => undefined;
  read.mockReturnValueOnce(new Promise((resolve) => (late = resolve)));
  const { result } = open();
  read.mockResolvedValue(answer([LINKED]));
  await act(() => result.current.refresh());
  await act(async () => late(answer([])));
  expect(result.current.battles).toEqual([LINKED]);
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
