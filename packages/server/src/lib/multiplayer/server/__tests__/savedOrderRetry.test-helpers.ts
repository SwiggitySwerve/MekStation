import type { CrewBattle } from './coopUnitControl.test-helpers';

/** The first pause before the server tries again is a quarter of a second. */
const PAUSE_MS = 250;

/**
 * The pause passes in simulated time (`fakeTimeouts`). Until it is over nobody
 * is sent anything; then the server tries once, and plans no further try.
 */
export async function retried({ host, sockets }: CrewBattle): Promise<void> {
  // The heartbeat runs in real time and has nothing to do with the order.
  const sent = () =>
    Array.from(sockets.values(), ({ kinds }) =>
      kinds().filter((kind) => kind !== 'Heartbeat'),
    );
  await host.whenIdle();
  expect(jest.getTimerCount()).toBe(1);
  const before = sent();
  jest.advanceTimersByTime(PAUSE_MS - 1);
  await host.whenIdle();
  expect(sent()).toEqual(before);
  jest.advanceTimersByTime(1);
  await host.whenIdle();
  expect(jest.getTimerCount()).toBe(0);
}
