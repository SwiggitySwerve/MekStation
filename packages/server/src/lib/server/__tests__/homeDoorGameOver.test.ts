/**
 * @jest-environment node
 */
import { HOME_DOOR_LINGER_MINUTES } from '@/lib/multiplayer/homeDoorStatus';
import { MatchNotFoundError } from '@/lib/multiplayer/server/IMatchStore';

import { watchGameOver } from '../homeDoorGameOver';

const mockMeta = jest.fn();
jest.mock('@/lib/multiplayer/server/getDefaultMatchStore', () => ({
  getDefaultMatchStore: () => ({ getMatchMeta: mockMeta }),
}));

const MINUTE = 60_000;
const onOver = jest.fn();
let stop: () => void;
beforeEach(() => {
  jest.useFakeTimers();
  onOver.mockReset();
  mockMeta.mockReset().mockResolvedValue({ status: 'active' });
  stop = watchGameOver('m1', onOver);
});
afterEach(() => {
  stop();
  jest.useRealTimers();
});

it('waits ten minutes after the end, and tells once', async () => {
  await jest.advanceTimersByTimeAsync(60 * MINUTE);
  mockMeta.mockResolvedValue({ status: 'completed' });
  expect(HOME_DOOR_LINGER_MINUTES).toBe(10);
  // The next poll sees completion. Give guests the full advertised interval.
  await jest.advanceTimersByTimeAsync(
    30_000 + HOME_DOOR_LINGER_MINUTES * MINUTE - 1,
  );
  expect(onOver).not.toHaveBeenCalled();
  await jest.advanceTimersByTimeAsync(1);
  expect(onOver).toHaveBeenCalledTimes(1);
  await jest.advanceTimersByTimeAsync(20 * MINUTE);
  expect(onOver).toHaveBeenCalledTimes(1);
});

it('takes a deleted game as over, and a store in trouble as nothing', async () => {
  mockMeta.mockRejectedValue(new Error('busy'));
  await jest.advanceTimersByTimeAsync(60 * MINUTE);
  expect(onOver).not.toHaveBeenCalled();
  mockMeta.mockRejectedValue(new MatchNotFoundError('m1'));
  await jest.advanceTimersByTimeAsync(11 * MINUTE);
  expect(onOver).toHaveBeenCalledTimes(1);
});
