/**
 * When a lost connection is tried again: growing waits up to a steady pace,
 * spread at random, and at once when the browser returns or the player asks.
 */
import {
  HEARTBEAT_INTERVAL_MS,
  RECONNECT_INITIAL_MS,
  RECONNECT_MAX_MS,
} from '@/types/multiplayer/Protocol';

import { createReconnector, reconnectDelayMs } from '../reconnector';
import { startSilenceDeadline } from '../silenceDeadline';

function showTab(state: 'visible' | 'hidden'): void {
  jest.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('the reconnect rule', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('spreads each wait over the upper half of a bound that stops growing', () => {
    const waits = (random: number) => {
      jest.spyOn(Math, 'random').mockReturnValue(random);
      return [1, 2, 3, 4, 5, 6, 60].map(reconnectDelayMs);
    };
    expect(waits(0)).toEqual([250, 500, 1000, 2000, 4000, 5000, 5000]);
    expect(waits(1)).toEqual([500, 1000, 2000, 4000, 8000, 10_000, 10_000]);
  });

  it.each([
    ['online', () => window.dispatchEvent(new Event('online'))],
    ['visible', () => showTab('visible')],
  ])('tries once and at once when the browser is %s again', (_name, event) => {
    const open = jest.fn();
    const reconnector = createReconnector(open);
    event();
    expect(open).not.toHaveBeenCalled();

    reconnector.lost();
    event();
    event();
    expect(open).toHaveBeenCalledTimes(1);
    // The wait it replaced does not fire as well.
    jest.advanceTimersByTime(RECONNECT_MAX_MS);
    expect(open).toHaveBeenCalledTimes(1);

    reconnector.stop();
    event();
    expect(open).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('does nothing when the tab is hidden', () => {
    const open = jest.fn();
    const reconnector = createReconnector(open);
    reconnector.lost();
    showTab('hidden');
    expect(open).not.toHaveBeenCalled();
    jest.advanceTimersByTime(RECONNECT_INITIAL_MS);
    expect(open).toHaveBeenCalledTimes(1);
    reconnector.stop();
  });

  it('waits longer each time while connections are lost as soon as they are made', () => {
    jest.spyOn(Math, 'random').mockReturnValue(1);
    const reconnector = createReconnector(jest.fn());
    const connectFor = (ms: number): number => {
      reconnector.stop();
      expect(reconnector.attempt()).toBe(0);
      jest.advanceTimersByTime(ms);
      return reconnector.lost();
    };
    reconnector.lost();
    expect([100, 100, 100].map(connectFor)).toEqual([1000, 2000, 4000]);
    // One that worked for a while starts the quick tries again.
    expect(connectFor(RECONNECT_MAX_MS)).toBe(RECONNECT_INITIAL_MS);
    reconnector.stop();
  });

  it('slows the steady pace, not the quick tries, in a hidden tab', () => {
    jest.spyOn(Math, 'random').mockReturnValue(1);
    showTab('hidden');
    expect([1, 5, 6].map(reconnectDelayMs)).toEqual([500, 8000, 30_000]);
  });

  it('gives up a connection that missed two heartbeats when the browser returns', () => {
    const silent = jest.fn();
    startSilenceDeadline(silent);
    jest.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);
    window.dispatchEvent(new Event('online'));
    expect(silent).not.toHaveBeenCalled();
    jest.advanceTimersByTime(HEARTBEAT_INTERVAL_MS + 1);
    window.dispatchEvent(new Event('online'));
    window.dispatchEvent(new Event('online'));
    expect(silent).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
  });
});
